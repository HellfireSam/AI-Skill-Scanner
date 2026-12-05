/**
 * Offline demo seed for Postgres.
 *
 * Rebuilds the demo Organization, Functions, Employees, Questions, Validations and
 * Attempts from the committed fixture bundle and the developer-owned material.
 *
 * The demo is produced **through the Session Engine**, not by writing projection
 * rows directly: every Attempt is a real Session (start → Turn → finish) with the
 * recorded Agent Under Test output and judged evidence injected as the engine's
 * agent/judge seams, so the Event log, Repeat Count aggregation and scoring math
 * all run. Validation replays each Golden Answer through the same harness and
 * judge seams as the queued Validation worker. No provider key, network, Python or
 * token spend is needed.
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
  insertEmployee,
  insertFunction,
  insertValidation,
  listEmployees,
  listQuestions,
  SEED_CONFIGURATION_ACTOR,
  updateQuestion,
} from "./repository";
import { configurationFromDeveloperMaterial } from "./configuration-service";
import { conversationInstrumentDefaults } from "./conversation-instrument";
import { ensureAdminIdentity } from "./auth/identity";
import { loadEnv } from "./env";
import {
  loadConversationAssessmentFixtures,
  loadConversationReplays,
  loadFixtures,
  type ConversationReplayFixture,
} from "./fixtures";
import type { AttemptFixture, ValidationFixture } from "./fixtures";
import { loadDeveloperMaterial } from "./developer-material";
import { checkReadiness } from "./readiness";
import { validateQuestionPipeline } from "./validation";
import { evaluateConversationGoldenScript } from "./conversation-validation";
import type { ConversationAgentRunner } from "./engine";
import type { ConversationJudgeRequest, ConversationJudgeWorkerRun } from "./judge";
import { createRecordedValidationSeams, recordedAgentRunner, recordedJudgeRun } from "./fixture-replay";
import {
  applyJudgeOutcome,
  beginJudging,
  finishSession,
  startSession,
  submitTurn,
  updateSubmission,
  type JudgeDispatcher,
} from "./engine";
import type { JudgeJobData } from "./queue/judge";
import type { JudgeWorkerRequest } from "./judge/protocol";
import { defaultWeights } from "./question-config";
import {
  ANSWER_PATTERNS,
  PROMPT_VARIANTS,
  SEED_FUNCTIONS,
  SEED_QUESTIONS,
  buildEmployees,
  deterministicJitter,
} from "./seed-content";
import type { ActiveOrganization } from "./tenancy";
import { DEMO_ORGANIZATION_NAME, DEMO_ORGANIZATION_SLUG } from "./tenancy";
import type { DeveloperMaterial, QuestionRecord, Readiness } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** How many Sales employees have a completed Conversation in the offline demo. */
const DEMO_CONVERSATION_ATTEMPTS = 8;

/**
 * Deterministic demo Conversation Turns and final Submission texts. The Agent Under Test
 * replies come from the committed replay fixture, so the seeded Conversation
 * Attempts cost no tokens and need no provider key; only the examinee side is
 * composed here so the demo transcripts read like real sessions.
 */
const CONVERSATION_INPUTS = [
  "Draft an executive summary of the renewal risk from these account notes.",
  "Which risks are most material, and what evidence supports each one?",
  "Give me three next steps with owners and dates before the renewal.",
];

const CONVERSATION_SUBMISSIONS = [
  `Northwind renewal brief — the renewal is at risk before 31 January. The contract is not registered in the new procurement workflow, the executive sponsor and our champion are leaving, and active seats have fallen from 240 to 160. The two ageing P1 SSO tickets, the unscheduled penetration test, the disputed invoice and the competitor pilot add further pressure. Confirmed facts come from the account notes; the risk ranking is inferred from timing and impact. Next steps: register the contract this week, schedule the penetration test within two weeks, and rebuild executive coverage before the next QBR.`,
  `Executive summary for the Northwind renewal: the 31 January deadline is at risk because the contract is unregistered in procurement, the relationship is exposed by the sponsor and champion departures, and seat decline signals budget pressure. Secondary risks are the open P1 SSO tickets, the pending pentest, the disputed invoice and the competitor pilot. I would separate confirmed facts from inference in the client conversation. Recommended actions: register the contract, book the pentest summary, and agree a new executive sponsor before the renewal.`,
  `Client-ready Northwind renewal brief. Headline: renewal at risk before 31 January. Material risks are the unregistered procurement workflow, the sponsor and champion departures, the seat decline from 240 to 160, two open P1 SSO tickets, the unscheduled pentest, the disputed invoice and the competitor pilot. Confirmed facts are taken from the account notes; the severity ranking is our inference. Three next steps with owners and dates: procurement registration (account owner, this week), pentest summary (security lead, within two weeks), and executive coverage (account lead, before the next QBR).`,
  `Northwind renewal — decision brief. The renewal date is threatened by an unregistered procurement workflow; relationship continuity is threatened by the departing executive sponsor and champion; commercial pressure is visible in the seat decline and the competitor pilot. The P1 SSO tickets, pending pentest and disputed invoice are secondary but should be tracked in the renewal plan. Next steps: register the contract immediately, schedule the pentest, and rebuild executive coverage with a named owner and date for each.`,
];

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

/** A scripted clock: the seed drives the engine's timestamps without sleeping. */
function seedClock(startMs: number) {
  let current = startMs;
  return {
    clock: (): string => new Date(current).toISOString(),
    advance(ms: number): void {
      current += ms;
    },
  };
}

/** The type-specific examinee answer the seed submits for a demo Attempt. */
type SeedAttemptTurn =
  | { kind: "multiple_choice"; selectedOptionIds: number[] }
  | { kind: "open_ended"; examineeInput: string; fixture: AttemptFixture };

/**
 * Produces one demo Attempt through the real engine lifecycle.
 *
 * Multiple Choice scores synchronously at finish. Open-Ended creates a `scoring`
 * Attempt and dispatches a judge job; the seed captures that job and applies the
 * recorded judgement through the engine, exactly as the queue worker would.
 */
async function seedAttemptThroughEngine(args: {
  organizationId: number;
  question: QuestionRecord;
  employeeId: number;
  finishedAt: number;
  timeSpentMs: number;
  turn: SeedAttemptTurn;
}): Promise<void> {
  const { organizationId, question, employeeId, finishedAt, timeSpentMs, turn } = args;
  const startedAt = finishedAt - timeSpentMs - 1_000;
  const clock = seedClock(startedAt);
  const captured: JudgeJobData[] = [];
  const dispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      captured.push(data);
    },
  };
  const options = {
    clock: clock.clock,
    agentRunner: turn.kind === "open_ended" ? recordedAgentRunner(turn.fixture) : undefined,
    judgeDispatcher: dispatcher,
  };
  const session = await startSession(organizationId, { questionKey: question.key, origin: "examinee", employeeId }, options);
  clock.advance(timeSpentMs);
  await submitTurn(
    organizationId,
    session.id,
    turn.kind === "multiple_choice"
      ? { selectedOptionIds: turn.selectedOptionIds, timeSpentMs }
      : { examineeInput: turn.examineeInput, timeSpentMs },
    options,
  );
  clock.advance(1_000);
  await finishSession(organizationId, session.id, options);
  if (turn.kind === "multiple_choice") return;
  const job = captured[0];
  if (!job) throw new Error(`Finishing ${question.key} did not dispatch a judge job.`);
  await beginJudging(job.metadata, options);
  await applyJudgeOutcome(
    job.metadata,
    recordedJudgeRun(turn.fixture, (job.request as JudgeWorkerRequest).agentOutputs),
    options,
  );
}

/** Replays every committed Validation through the validation pipeline. */
async function seedValidations(args: {
  organizationId: number;
  questions: Map<string, QuestionRecord>;
  fixtures: ValidationFixture[];
  /** Restrict the run to these Question keys (the post-instrument revalidation). */
  keys?: string[];
}): Promise<number> {
  const { organizationId, questions, fixtures, keys } = args;
  let count = 0;
  for (const seed of SEED_QUESTIONS) {
    if (keys !== undefined && !keys.includes(seed.key)) continue;
    if (seed.type !== "open_ended" && seed.type !== "conversation") continue;
    const question = questions.get(seed.key);
    if (!question) continue;
    const material = question.material;
    if (!material) continue; // No configuration: the Question is intentionally Not Ready.
    // The default configuration of an unconfigured Question has nothing to
    // replay; it stays Not Ready and gets no invented certificate.
    if (seed.type === "open_ended" && material.manifest.testCases.length === 0) continue;
    if (seed.type === "conversation" && !material.goldenScript) continue;
    if (seed.type === "conversation") {
      // The offline demo replays the Golden Script through the committed recorded
      // Conversation replay fixture; no network, key or token spend. If no fixture
      // exists the Question stays Not Ready rather than inventing a pass.
      const replay = (loadConversationReplays() ?? []).find((entry) => entry.questionKey === seed.key);
      if (!replay) continue;
      const outcome = await evaluateConversationGoldenScript(question, material, {
        conversationRunner: createRecordedConversationRunner(material, replay),
        conversationJudgeRunner: recordedConversationJudgeRun(seed.key),
      });
      await insertValidation(organizationId, {
        questionId: question.id,
        actorUserId: SEED_CONFIGURATION_ACTOR.userId,
        actorName: SEED_CONFIGURATION_ACTOR.name,
        configHash: outcome.configHash,
        materialHash: outcome.materialHash,
        harnessVersion: outcome.harnessVersion,
        modelId: outcome.modelId,
        configurationVersion: outcome.configurationVersion,
        harnessHash: outcome.harnessHash,
        passed: outcome.passed,
        results: outcome.results,
        error: outcome.error ?? null,
        expectations: outcome.expectations ?? null,
      });
      count += 1;
      continue;
    }
    const fixture = fixtures.find((entry) => entry.questionKey === seed.key);
    if (!fixture) throw new Error(`No recorded Validation fixture for ${seed.key}.`);
    await validateQuestionPipeline(organizationId, question, {
      ...createRecordedValidationSeams(material, fixture),
      actor: SEED_CONFIGURATION_ACTOR,
    });
    count += 1;
  }
  return count;
}

/**
 * The recorded protocol v3 judge for the offline demo's Reference Conversation
 * certificate (ADR-0036, #60): committed verdicts replay instead of a model call,
 * so seeding stays offline and free.
 */
function recordedConversationJudgeRun(
  questionKey: string,
): (request: ConversationJudgeRequest) => Promise<ConversationJudgeWorkerRun> {
  const fixture = loadConversationAssessmentFixtures().find(
    (entry) => entry.questionKey === questionKey && entry.response !== undefined,
  );
  const response = fixture?.response;
  if (!response) {
    throw new Error(`No committed Conversation assessment fixture for ${questionKey}.`);
  }
  return async () => ({
    response,
    warnings: [],
    wallMs: 1,
    stderr: "",
  });
}

/** The recorded-shape Agent Under Test for an offline Conversation replay. */
function createRecordedConversationRunner(
  material: DeveloperMaterial,
  replay: ConversationReplayFixture,
): ConversationAgentRunner {
  return async ({ turnIndex }) => {
    const agentOutput = replay.turns[turnIndex];
    if (!agentOutput) {
      throw new Error(`Conversation replay fixture for ${replay.questionKey} has no reply for Turn ${turnIndex + 1}.`);
    }
    return {
      agentOutput,
      tokens: { input: 40, output: 20, total: 60 },
      agentDurationMs: 100,
      model: replay.model || material.harness.model.id,
    };
  };
}

/** Multiple Choice demo Attempts: real Sessions, synchronous answer-key scoring. */
async function seedMultipleChoiceAttempts(args: {
  organizationId: number;
  question: QuestionRecord;
  employees: Awaited<ReturnType<typeof listEmployees>>;
  now: number;
}): Promise<number> {
  const { organizationId, question, employees, now } = args;
  const patterns = ANSWER_PATTERNS[question.key] ?? [];
  if (patterns.length === 0) return 0;
  const correctIds = question.options.filter((option) => option.isCorrect).map((option) => option.id);
  const wrongIds = question.options.filter((option) => !option.isCorrect).map((option) => option.id);
  let count = 0;
  for (const [index, employee] of employees.entries()) {
    const pattern = patterns[index % patterns.length];
    const selected = pattern.correct ? [correctIds[0]] : [wrongIds[index % wrongIds.length]];
    const timeSpentMs = Math.round(pattern.timeSpentMs * deterministicJitter(`${employee.id}:${question.key}`));
    const finishedAt = now - 3 * DAY_MS - index * 13 * HOUR_MS;
    await seedAttemptThroughEngine({
      organizationId,
      question,
      employeeId: employee.id,
      finishedAt,
      timeSpentMs,
      turn: { kind: "multiple_choice", selectedOptionIds: selected },
    });
    count += 1;
  }
  return count;
}

/** Open-Ended demo Attempts: recorded agent runs + recorded judgement through the engine. */
async function seedOpenEndedAttempts(args: {
  organizationId: number;
  question: QuestionRecord;
  employees: Awaited<ReturnType<typeof listEmployees>>;
  fixtures: AttemptFixture[];
  now: number;
}): Promise<number> {
  const { organizationId, question, employees, fixtures, now } = args;
  const variants = PROMPT_VARIANTS[question.key] ?? [];
  if (fixtures.length === 0 || variants.length === 0) return 0;
  let count = 0;
  for (const [index, employee] of employees.entries()) {
    const fixture = fixtures[index % fixtures.length];
    const jitter = deterministicJitter(`${employee.id}:${question.key}:${fixture.variantId}`);
    const timeSpentMs = Math.round(fixture.baseTimeSpentMs * jitter);
    const finishedAt = now - 3 * DAY_MS - index * 19 * HOUR_MS;
    await seedAttemptThroughEngine({
      organizationId,
      question,
      employeeId: employee.id,
      finishedAt,
      timeSpentMs,
      turn: { kind: "open_ended", examineeInput: fixture.prompt, fixture },
    });
    count += 1;
  }
  return count;
}

/**
 * Conversation demo Attempts: multi-Turn examinee Sessions with a text
 * Submission, driven by the committed recorded agent replies. They finish as
 * **unscored** Attempts and populate the dashboard's awaiting-assessment count
 * and the employee history offline (no provider key, network, Python or token
 * spend).
 */
async function seedConversationAttempts(args: {
  organizationId: number;
  question: QuestionRecord;
  material: DeveloperMaterial;
  replay: ConversationReplayFixture;
  employees: Awaited<ReturnType<typeof listEmployees>>;
  now: number;
}): Promise<number> {
  const { organizationId, question, material, replay, employees, now } = args;
  if (replay.turns.length === 0 || employees.length === 0) return 0;
  const runner = createRecordedConversationRunner(material, replay);
  // A demo subset, not the whole team: a realistic pilot has some employees who
  // have not taken a Question yet, and the rest keep their Attempt available for
  // a live demo run.
  const demoEmployees = employees.slice(-DEMO_CONVERSATION_ATTEMPTS);
  let count = 0;
  for (const [index, employee] of demoEmployees.entries()) {
    const turnCount = 1 + (index % Math.min(replay.turns.length, 3));
    const finishedAt = now - 4 * DAY_MS - index * 17 * HOUR_MS;
    const clock = seedClock(finishedAt - turnCount * 90_000 - 60_000);
    const options = { clock: clock.clock, conversationAgentRunner: runner };
    const session = await startSession(
      organizationId,
      { questionKey: question.key, origin: "examinee", employeeId: employee.id },
      options,
    );
    for (let turnIndex = 0; turnIndex < turnCount; turnIndex += 1) {
      clock.advance(90_000);
      await submitTurn(
        organizationId,
        session.id,
        {
          examineeInput: CONVERSATION_INPUTS[(index + turnIndex) % CONVERSATION_INPUTS.length],
          clientRequestId: `seed-conversation-${employee.id}-${turnIndex}`,
        },
        options,
      );
    }
    clock.advance(45_000);
    await updateSubmission(
      organizationId,
      session.id,
      { text: CONVERSATION_SUBMISSIONS[index % CONVERSATION_SUBMISSIONS.length] },
      options,
    );
    clock.advance(5_000);
    await finishSession(organizationId, session.id, options);
    count += 1;
  }
  return count;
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
    const fields = seed.fields.map((field, index) => ({ ...field, sortOrder: index }));
    const { material } = loadDeveloperMaterial(seed.key);
    // The seed migrates the committed developer material into version 1 of the
    // database configuration (ADR-0026); the runtime then reads only the database.
    // A Question with no material gets the empty default and stays Not Ready.
    const configuration = material
      ? configurationFromDeveloperMaterial({ type: seed.type, materials: "" }, material)
      : undefined;
    const record = await createQuestion(
      organization.id,
      {
        key: seed.key,
        functionId,
        title: seed.title,
        type: seed.type,
        statement: seed.statement,
        desiredAnswer: seed.desiredAnswer,
        timeLimitSeconds: seed.timeLimitSeconds,
        nRuns: seed.nRuns ?? 1,
        dimensionWeights: seed.dimensionWeights ?? defaultWeights(seed.type),
        capabilities: seed.capabilities,
        fields,
        options: seed.options,
        configuration,
      },
      {
        actor: SEED_CONFIGURATION_ACTOR,
        // The demo's historical Conversation Attempts were taken before the
        // instrument existed, so the seeded Question starts with the
        // pre-instrument configuration version (ADR-0036, no backfill). The
        // instrument is authored as version 2 after those Attempts are stored.
        skipConversationInstrument: seed.type === "conversation",
      },
    );
    created.set(seed.key, record);
  }

  const fixtures = loadFixtures();
  if (!fixtures) {
    throw new Error("The committed fixture bundle (data/fixtures/fixtures.json) is required for the offline demo.");
  }

  const validationCount = await seedValidations({
    organizationId: organization.id,
    questions: created,
    fixtures: fixtures.validations,
  });

  const allEmployees = await listEmployees(organization.id);
  const now = Date.now();
  let attemptTotal = 0;

  for (const seed of SEED_QUESTIONS) {
    const question = created.get(seed.key);
    if (!question) continue;
    const functionEmployees = allEmployees.filter((employee) => employee.functionSlug === seed.functionSlug);

    if (seed.type === "multiple_choice") {
      attemptTotal += await seedMultipleChoiceAttempts({
        organizationId: organization.id,
        question,
        employees: functionEmployees,
        now,
      });
      continue;
    }

    if (seed.type === "conversation") {
      const material = question.material;
      const replay = (loadConversationReplays() ?? []).find((entry) => entry.questionKey === seed.key);
      if (!material || !replay) continue; // No configuration/replay: no invented Conversation Attempts.
      attemptTotal += await seedConversationAttempts({
        organizationId: organization.id,
        question,
        material,
        replay,
        employees: functionEmployees,
        now,
      });
      continue;
    }

    if (!question.material) continue; // No configuration: intentionally Not Ready, no attempts.
    attemptTotal += await seedOpenEndedAttempts({
      organizationId: organization.id,
      question,
      employees: functionEmployees,
      fixtures: fixtures.attempts.filter((entry) => entry.questionKey === seed.key),
      now,
    });
  }

  // Author the Conversation instrument as the next configuration version, after
  // the historical Attempts are stored: the demo shows a Question that became
  // scoreable mid-pilot, with its earlier Attempts honestly left unscored and no
  // backfill (ADR-0036). The v2 certificate is then replayed against the
  // instrumented configuration so the seeded Question is Ready.
  const instrumentedKeys: string[] = [];
  for (const seed of SEED_QUESTIONS) {
    if (seed.type !== "conversation") continue;
    const question = created.get(seed.key);
    if (!question) continue;
    const defaults = conversationInstrumentDefaults();
    const instrumented = await updateQuestion(
      organization.id,
      seed.key,
      { fields: defaults.fields, dimensionWeights: defaults.dimensionWeights },
      { actor: SEED_CONFIGURATION_ACTOR },
    );
    created.set(seed.key, instrumented);
    instrumentedKeys.push(seed.key);
  }
  const instrumentedValidationCount = instrumentedKeys.length
    ? await seedValidations({
        organizationId: organization.id,
        questions: created,
        fixtures: fixtures.validations,
        keys: instrumentedKeys,
      })
    : 0;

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
    validations: validationCount + instrumentedValidationCount,
    adminEmail,
    readiness,
  };
}
