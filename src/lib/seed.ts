/**
 * Offline demo seed for Postgres.
 *
 * Rebuilds the demo Organization, Functions, Employees, Questions, Attempts and
 * Validations from the committed fixture bundle and the developer-owned material.
 * It makes no model call and needs no provider key: every Attempt is re-scored
 * from a recorded fixture response by the legacy scoring path that parity freezes.
 *
 * The seed is scoped to the demo Organization: it deletes and recreates only that
 * tenant's rows, so another Organization's data is never touched.
 */

import { eq } from "drizzle-orm";
import { getDb } from "./db/client";
import {
  attempts,
  employees,
  events,
  functions,
  invites,
  memberships,
  organizations,
  questions,
  sessions,
  users,
  validations,
} from "./db/schema";
import {
  createQuestion,
  getLatestValidation,
  insertAttempt,
  insertEmployee,
  insertFunction,
  insertValidation,
  listEmployees,
  listQuestions,
} from "./repository";
import { ensureAdminIdentity } from "./auth/identity";
import { loadEnv } from "./env";
import { loadFixtures } from "./fixtures";
import { loadDeveloperMaterial } from "./developer-material";
import { checkReadiness } from "./readiness";
import { scoreMultipleChoice, scoreOpenEnded } from "./evaluation";
import { defaultWeights } from "./question-config";
import {
  ANSWER_PATTERNS,
  EMPLOYEE_COUNTS,
  PROMPT_VARIANTS,
  SEED_FUNCTIONS,
  SEED_QUESTIONS,
  buildEmployees,
  deterministicJitter,
} from "./seed-content";
import type { ActiveOrganization } from "./tenancy";
import { DEMO_ORGANIZATION_NAME, DEMO_ORGANIZATION_SLUG } from "./tenancy";
import type { EvaluationResult, QuestionRecord, Readiness } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export const DEFAULT_SEED_ADMIN_EMAIL = "admin@northstar-demo.com";
export const DEFAULT_SEED_ADMIN_PASSWORD = "northstar-admin";

export interface SeedSummary {
  organization: ActiveOrganization;
  functions: number;
  employees: number;
  questions: number;
  attempts: number;
  validations: number;
  adminEmail: string;
  readiness: { key: string; functionName: string; state: Readiness }[];
}

function dimensionScore(result: EvaluationResult, dimension: string): number | null {
  return result.dimensions.find((entry) => entry.dimension === dimension)?.score ?? null;
}

async function ensureDemoOrganization(): Promise<ActiveOrganization> {
  const db = getDb();
  const existing = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, DEMO_ORGANIZATION_SLUG))
    .limit(1);
  if (existing[0]) {
    if (existing[0].name !== DEMO_ORGANIZATION_NAME) {
      await db
        .update(organizations)
        .set({ name: DEMO_ORGANIZATION_NAME })
        .where(eq(organizations.id, existing[0].id));
    }
    return { id: existing[0].id, slug: existing[0].slug, name: DEMO_ORGANIZATION_NAME };
  }
  const [row] = await db
    .insert(organizations)
    .values({ slug: DEMO_ORGANIZATION_SLUG, name: DEMO_ORGANIZATION_NAME, createdAt: new Date().toISOString() })
    .returning();
  return { id: row.id, slug: row.slug, name: row.name };
}

async function resetDemoData(organizationId: number): Promise<void> {
  const db = getDb();
  await db.delete(attempts).where(eq(attempts.organizationId, organizationId));
  // The Event log is the root and has no foreign key to Sessions, so delete it
  // explicitly; deleting Sessions cascades to Turns.
  await db.delete(events).where(eq(events.organizationId, organizationId));
  await db.delete(sessions).where(eq(sessions.organizationId, organizationId));
  await db.delete(validations).where(eq(validations.organizationId, organizationId));
  // Deleting questions cascades to rubric fields and Multiple Choice options.
  await db.delete(questions).where(eq(questions.organizationId, organizationId));
  // Remove demo logins before the Employees they point at (membership.employeeId
  // is ON DELETE SET NULL, so deleting employees first would leave orphans).
  const memberRows = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(eq(memberships.organizationId, organizationId));
  await db.delete(invites).where(eq(invites.organizationId, organizationId));
  await db.delete(memberships).where(eq(memberships.organizationId, organizationId));
  const demoUserIds = new Set(memberRows.map((row) => row.userId));
  for (const userId of demoUserIds) {
    const remaining = await db.select().from(memberships).where(eq(memberships.userId, userId)).limit(1);
    if (remaining.length === 0) await db.delete(users).where(eq(users.id, userId));
  }
  await db.delete(employees).where(eq(employees.organizationId, organizationId));
  await db.delete(functions).where(eq(functions.organizationId, organizationId));
}

export async function seedDemoData(): Promise<SeedSummary> {
  const organization = await ensureDemoOrganization();
  await resetDemoData(organization.id);
  loadEnv();
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? DEFAULT_SEED_ADMIN_EMAIL).trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? DEFAULT_SEED_ADMIN_PASSWORD;
  await ensureAdminIdentity({ organizationId: organization.id, email: adminEmail, name: "Demo Admin", password: adminPassword });

  const functionIds = new Map<string, number>();
  for (const fn of SEED_FUNCTIONS) {
    functionIds.set(fn.slug, await insertFunction(organization.id, fn.slug, fn.name, fn.order));
  }

  const employees = buildEmployees();
  for (const employee of employees) {
    const functionId = functionIds.get(employee.functionSlug);
    if (!functionId) throw new Error(`Unknown function ${employee.functionSlug}`);
    await insertEmployee(organization.id, employee.name, employee.email, functionId, employee.seniority);
  }

  const created = new Map<string, QuestionRecord>();
  for (const seed of SEED_QUESTIONS) {
    const functionId = functionIds.get(seed.functionSlug);
    if (!functionId) throw new Error(`Unknown function ${seed.functionSlug}`);
    const record = await createQuestion(organization.id, {
      key: seed.key,
      functionId,
      title: seed.title,
      type: seed.type,
      statement: seed.statement,
      desiredAnswer: seed.desiredAnswer,
      timeLimitSeconds: seed.timeLimitSeconds,
      nRuns: seed.nRuns ?? 1,
      dimensionWeights: seed.dimensionWeights ?? defaultWeights(seed.type),
      fields: seed.fields.map((field, index) => ({ ...field, sortOrder: index })),
      options: seed.options,
    });
    created.set(seed.key, record);
  }

  const fixtures = loadFixtures();
  const now = Date.now();
  let validationCount = 0;
  for (const seed of SEED_QUESTIONS) {
    if (seed.type !== "open_ended" || !fixtures) continue;
    const question = created.get(seed.key);
    if (!question) continue;
    const fixture = fixtures.validations.find((entry) => entry.questionKey === seed.key);
    const { material } = loadDeveloperMaterial(seed.key);
    if (!fixture || !material) continue;
    const issuedAt = new Date(now - 2 * DAY_MS).toISOString();
    await insertValidation(organization.id, {
      questionId: question.id,
      configHash: question.configHash,
      materialHash: material.materialHash,
      harnessVersion: material.harness.version,
      modelId: material.harness.model.id,
      passed: fixture.passed,
      results: fixture.results,
      createdAt: issuedAt,
      completedAt: issuedAt,
    });
    validationCount += 1;
  }

  const allEmployees = await listEmployees(organization.id);
  let attemptTotal = 0;

  for (const seed of SEED_QUESTIONS) {
    const question = created.get(seed.key);
    if (!question) continue;
    const functionEmployees = allEmployees.filter((employee) => employee.functionSlug === seed.functionSlug);

    if (seed.type === "multiple_choice") {
      const patterns = ANSWER_PATTERNS[seed.key] ?? [];
      if (patterns.length === 0) continue;
      const correctIds = question.options.filter((option) => option.isCorrect).map((option) => option.id);
      const wrongIds = question.options.filter((option) => !option.isCorrect).map((option) => option.id);
      for (const [index, employee] of functionEmployees.entries()) {
        const pattern = patterns[index % patterns.length];
        const selected = pattern.correct ? [correctIds[0]] : [wrongIds[index % wrongIds.length]];
        const timeSpentMs = Math.round(pattern.timeSpentMs * deterministicJitter(`${employee.id}:${seed.key}`));
        const result = scoreMultipleChoice(question, selected, timeSpentMs);
        await insertAttempt(organization.id, {
          questionId: question.id,
          employeeId: employee.id,
          promptText: null,
          selectedOptions: selected,
          agentOutput: null,
          result,
          rubricSnapshot: {
            configHash: question.configHash,
            dimensionWeights: question.dimensionWeights,
            answerKey: correctIds,
          },
          weightedTotal: result.weightedTotal ?? 0,
          outputScore: dimensionScore(result, "output"),
          promptScore: dimensionScore(result, "prompt"),
          tokenScore: dimensionScore(result, "token_efficiency"),
          timeScore: dimensionScore(result, "time_spent"),
          executionScore: dimensionScore(result, "execution_time"),
          createdAt: new Date(now - 3 * DAY_MS - index * 13 * HOUR_MS).toISOString(),
        });
        attemptTotal += 1;
      }
      continue;
    }

    if (!fixtures) continue;
    const { material } = loadDeveloperMaterial(seed.key);
    if (!material) continue;
    const variants = PROMPT_VARIANTS[seed.key] ?? [];
    const questionFixtures = fixtures.attempts.filter((entry) => entry.questionKey === seed.key);
    if (questionFixtures.length === 0 || variants.length === 0) continue;

    for (const [index, employee] of functionEmployees.entries()) {
      const fixture = questionFixtures[index % questionFixtures.length];
      const jitter = deterministicJitter(`${employee.id}:${seed.key}:${fixture.variantId}`);
      const timeSpentMs = Math.round(fixture.baseTimeSpentMs * jitter);
      const result = scoreOpenEnded({
        question,
        material,
        prompt: fixture.prompt,
        response: fixture.response,
        timeSpentMs,
      });
      await insertAttempt(organization.id, {
        questionId: question.id,
        employeeId: employee.id,
        promptText: fixture.prompt,
        selectedOptions: null,
        agentOutput: fixture.response.agentOutput ?? null,
        result,
        rubricSnapshot: {
          configHash: question.configHash,
          materialHash: material.materialHash,
          dimensionWeights: question.dimensionWeights,
          fields: question.fields,
        },
        weightedTotal: result.weightedTotal ?? 0,
        outputScore: dimensionScore(result, "output"),
        promptScore: dimensionScore(result, "prompt"),
        tokenScore: dimensionScore(result, "token_efficiency"),
        timeScore: dimensionScore(result, "time_spent"),
        executionScore: dimensionScore(result, "execution_time"),
        createdAt: new Date(now - 3 * DAY_MS - index * 19 * HOUR_MS).toISOString(),
      });
      attemptTotal += 1;
    }
  }

  const readiness: SeedSummary["readiness"] = [];
  for (const question of await listQuestions(organization.id)) {
    const validation = await getLatestValidation(organization.id, question.id);
    readiness.push({
      key: question.key,
      functionName: question.functionName,
      state: checkReadiness(question, validation),
    });
  }

  return {
    organization,
    functions: SEED_FUNCTIONS.length,
    employees: employees.length,
    questions: created.size,
    attempts: attemptTotal,
    validations: validationCount,
    adminEmail,
    readiness,
  };
}
