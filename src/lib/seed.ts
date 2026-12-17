/**
 * Offline demo seed for Postgres.
 *
 * Rebuilds the demo Organization, Functions, Departments, Employees, Questions,
 * Validations, Assessments and their history from the committed fixture bundle
 * and the developer-owned material.
 *
 * The delivered Assessments' history is **Assessment-level Attempts** (#347): each
 * Attempt is started through the real Attempt lifecycle, pinned to its Assessment's
 * published version and policy snapshot, runs its Questions as finished Sessions in
 * snapshot order through the Session Engine (`sessions.assessment_attempt_id`),
 * and is submitted by the employee, so the read models, Final Score and Assessment
 * report derive from real engine rows. The engine's per-Question `attempts` rows
 * remain Session records (start → Turn → finish with the recorded Agent Under Test
 * output and judged evidence injected as the engine's agent/judge seams), so the
 * Event log, Repeat Count aggregation and scoring math all run. Fixture-backed
 * Questions no delivered Assessment carries (the legacy Northwind Conversation,
 * the IT workbook Conversations) stay direct Session records and are never
 * presented as Attempts. Validation replays each Golden Answer through the same
 * harness and judge seams as the queued Validation worker. The Conversation
 * Question is seeded twice on the time axis: eight historical pre-instrument
 * Sessions stay unscored (no backfill), then the instrument is authored as the
 * next configuration version and four later Sessions are scored through the
 * protocol v5 path from committed judge fixtures. No provider key, network, Python
 * or token spend is needed.
 *
 * The seed is scoped to the demo Organization: it deletes and recreates only that
 * tenant's rows, so another Organization's data is never touched.
 *
 * The seed has two explicit profiles (#168). `pilot`, the default, creates the
 * trimmed pilot bank — exactly one Question per Question Type, each Ready with its
 * Validation certificate and the Assessments' demo Attempts. `full` recreates the
 * complete seeded demo catalogue (every Question, Session history and certificate,
 * including the historical pre-instrument Conversation Sessions) so the other
 * Question packs, fixtures and the Playwright acceptance stack keep working. There
 * is no implicit profile: every caller passes one.
 */

import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import {
  assessmentAttempts,
  assessments,
  attempts,
  departments,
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
  insertDepartment,
  insertEmployee,
  insertFunction,
  insertValidation,
  listEmployees,
  listQuestions,
  SEED_CONFIGURATION_ACTOR,
  updateQuestion,
} from "./repository";
import {
  createAssessment,
  getLatestAssessmentVersion,
  publishAssessment,
  updateAssessmentDraft,
} from "./assessment-repository";
import {
  startOrResumeAssessmentAttemptWithSessions,
  submitAssessmentAttemptWithSessions,
} from "./assessment-attempt-runtime";
import { configurationFromDeveloperMaterial } from "./configuration-service";
import { uploadQuestionAsset } from "./question-assets";
import { getObjectStorage } from "./storage";
import {
  conversationInstrumentDefaults,
  conversationInstrumentFromCatalogue,
  type ConversationInstrumentDefaults,
} from "./conversation-instrument";
import { DEMO_FALLBACK_DELIVERABLE, fixedConversationFields } from "./conversation-fixed-rubrics";
import { ensureAdminIdentity } from "./auth/identity";
import { hashPassword } from "./auth/passwords";
import { loadEnv } from "./env";
import {
  loadConversationReplays,
  loadFixtures,
  loadScoredConversationAttempts,
  type ConversationReplayFixture,
  type ScoredConversationAttemptBundle,
  type ScoredConversationAttemptFixture,
} from "./fixtures";
import type { AttemptFixture, ValidationFixture } from "./fixtures";
import { loadDeveloperMaterial, loadQuestionRubricCatalogue } from "./developer-material";
import { checkReadiness } from "./readiness";
import { validateQuestionPipeline } from "./validation";
import { evaluateConversationGoldenScript } from "./conversation-validation";
import type { ConversationAgentRunner } from "./engine";
import {
  CONVERSATION_JUDGE_PROTOCOL_VERSION,
  validateConversationJudgeResponse,
  type ConversationFieldVerdict,
  type ConversationJudgeRequest,
  type ConversationJudgeResponse,
  type ConversationJudgeWorkerRun,
} from "./judge";
import { conversationJudgeUsageModelId } from "./cost";
import {
  createRecordedValidationSeams,
  recordedAgentRunner,
  recordedConversationJudgeRun,
  recordedJudgeRun,
} from "./fixture-replay";
import { createFixtureScreeningClassifier } from "./screening";
import {
  applyJudgeOutcome,
  beginJudging,
  finishSession,
  startSession,
  submitTurn,
  type JudgeDispatcher,
} from "./engine";
import type { JudgeJobData } from "./queue/judge";
import type { JudgeWorkerRequest } from "./judge/protocol";
import { defaultWeights } from "./question-config";
import {
  ANSWER_PATTERNS,
  PROMPT_VARIANTS,
  SEED_DEPARTMENTS,
  SEED_FUNCTIONS,
  buildEmployees,
  deterministicJitter,
  seedQuestionsForProfile,
  type SeedProfile,
  type SeedQuestion,
} from "./seed-content";
import type { ActiveOrganization } from "./tenancy";
import { DEMO_ORGANIZATION_NAME, DEMO_ORGANIZATION_SLUG, LEGACY_DEMO_ORGANIZATION_SLUG } from "./tenancy";
import { orderingAnswerKeyIds } from "./ordering";
import { copyFieldCommentary, isAnswerKeyQuestionType } from "./types";
import type { AssessmentRecord, DeveloperMaterial, QuestionRecord, Readiness } from "./types";
/**
 * The demo's original Conversation Question: its historical Attempts predate the
 * instrument, so the seed authors its rubric as a second configuration version.
 * Every other seeded Conversation Question is instrumented at creation.
 */
const LEGACY_CONVERSATION_KEY = "sales-northwind-client-brief";

/**
 * The instrument a seeded Conversation Question starts from (#165): its own
 * committed seed-authored revision (`questions/<key>/rubric.json`) when one exists,
 * otherwise the constant documented default template. Only the seed resolves a
 * per-Question catalogue; the Admin authoring paths always use the constant
 * template, so a Question key collision can never supply an instrument.
 */
function seedConversationInstrument(questionKey: string): ConversationInstrumentDefaults {
  const authored = loadQuestionRubricCatalogue(questionKey);
  const instrument = authored
    ? conversationInstrumentFromCatalogue(authored)
    : conversationInstrumentDefaults();
  // The five default Prompting rubrics come from the canonical code module; a
  // seeded Question may add its long question-specific guidance for them, and
  // keeps its authored Deliverable rows (with their Behaviour tags).
  const authoredPrompt = new Map(
    instrument.fields.filter((field) => field.dimension === "prompt").map((field) => [field.key, field] as const),
  );
  const fixedPrompt = fixedConversationFields().map((field) => {
    const authoredGuidance = authoredPrompt.get(field.key)?.guidance;
    return authoredGuidance ? { ...field, guidance: authoredGuidance } : field;
  });
  const authoredOutput = instrument.fields.filter((field) => field.dimension === "output");
  const withFixed = { ...instrument, fields: [...fixedPrompt, ...authoredOutput] };
  // The Deliverable dimension has no platform default (#284). A seeded demo
  // Question must still author at least one case-specific Deliverable field, so
  // the demo remains Ready under the new gate; this is demo authoring, not a
  // platform default.
  if (authoredOutput.length > 0) return withFixed;
  return {
    ...withFixed,
    fields: [
      ...withFixed.fields,
      { ...DEMO_FALLBACK_DELIVERABLE, sortOrder: withFixed.fields.length },
    ],
  };
}


const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** How many Business employees took a Conversation before the instrument existed. */
const DEMO_PRE_INSTRUMENT_CONVERSATION_ATTEMPTS = 8;

/**
 * Where the scored, instrumented Conversation Attempts start in the Business
 * employee list. The last eight accounts took the pre-instrument Attempts; the
 * four before them take the scored ones, which leaves the first eight as fresh
 * accounts for live demo runs and the test suites.
 */
const DEMO_SCORED_CONVERSATION_EMPLOYEE_OFFSET = 8;

/**
 * Deterministic demo Conversation examinee Turns. The Agent Under Test replies
 * come from the committed replay fixture, so the seeded Conversation Attempts
 * cost no tokens and need no provider key; only the examinee side is composed
 * here so the demo transcripts read like real sessions. The Submission is
 * composed from the Active Path at finish (#143), not authored here.
 */
const CONVERSATION_INPUTS = [
  "Draft an executive summary of the renewal risk from these account notes.",
  "Which risks are most material, and what evidence supports each one?",
  "Give me three next steps with owners and dates before the renewal.",
];

export const DEFAULT_SEED_ADMIN_EMAIL = "admin@hk.pwc.com";
export const DEFAULT_SEED_ADMIN_PASSWORD = "admin";

export interface SeedSummary {
  /** The profile this run seeded (the pilot bank or the full demo catalogue). */
  profile: SeedProfile;
  organization: ActiveOrganization;
  functions: number;
  departments: number;
  employees: number;
  questions: number;
  /** Per-Question Session records (the engine's `attempts` rows). */
  attempts: number;
  /** Assessment-level Attempts (`assessment_attempts`) the delivered Assessments carry. */
  assessmentAttempts: number;
  validations: number;
  adminEmail: string;
  readiness: { key: string; functionName: string; state: Readiness }[];
}

/** The explicit seed profile a caller must choose (#168). */
export interface SeedOptions {
  profile: SeedProfile;
}

type SeededEmployee = Awaited<ReturnType<typeof listEmployees>>[number];

/** The demo's scored-Conversation cohort size: five employees carry the recorded fixtures. */
const DEMO_ATTEMPT_COHORT_SIZE = 5;

/**
 * The fixed slice of a Function's employees that carries the recorded
 * Conversation fixtures (and the forecast-handover demo history). It mirrors
 * `seedScoredConversationAttempts`: the first eight accounts stay fresh for live
 * demo runs and the test suites.
 */
function scoredConversationCohort(employees: readonly SeededEmployee[], count: number): SeededEmployee[] {
  const offset = Math.min(
    DEMO_SCORED_CONVERSATION_EMPLOYEE_OFFSET,
    Math.max(0, employees.length - count),
  );
  return employees.slice(offset, offset + count);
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
  // The seed was branded PwC from the 2026 refresh: rename a pre-existing retired
  // Organization in place (keeping its id and history) instead of creating a
  // second seeded tenant; resetDemoData() then rebuilds its seeded content.
  const legacy = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, LEGACY_DEMO_ORGANIZATION_SLUG))
    .limit(1);
  if (legacy[0]) {
    await db
      .update(organizations)
      .set({ slug: DEMO_ORGANIZATION_SLUG, name: DEMO_ORGANIZATION_NAME })
      .where(eq(organizations.id, legacy[0].id));
    return { id: legacy[0].id, slug: DEMO_ORGANIZATION_SLUG, name: DEMO_ORGANIZATION_NAME };
  }
  const [row] = await db
    .insert(organizations)
    .values({ slug: DEMO_ORGANIZATION_SLUG, name: DEMO_ORGANIZATION_NAME, createdAt: new Date().toISOString() })
    .returning();
  return { id: row.id, slug: row.slug, name: row.name };
}

async function resetDemoData(organizationId: number): Promise<void> {
  const db = getDb();
  // Delivered Sessions and Attempts reference an Assessment with ON DELETE no
  // action (ADR-0062: delivery evidence outranks the container), so they must go
  // before the Assessments they pin. The Assessment's membership and versions
  // still cascade with it.
  await db.delete(attempts).where(eq(attempts.organizationId, organizationId));
  // The Event log is the root and has no foreign key to Sessions, so delete it
  // explicitly; deleting Sessions cascades to Turns.
  await db.delete(events).where(eq(events.organizationId, organizationId));
  // Sessions reference their Assessment-level Attempt (`sessions.assessment_attempt_id`),
  // so the Sessions go before the Attempts; the Attempts reference the Assessment and
  // its version, so they go before the Assessments.
  await db.delete(sessions).where(eq(sessions.organizationId, organizationId));
  await db.delete(assessmentAttempts).where(eq(assessmentAttempts.organizationId, organizationId));
  await db.delete(assessments).where(eq(assessments.organizationId, organizationId));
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
  // Departments reference Functions, so they go between the two.
  await db.delete(departments).where(eq(departments.organizationId, organizationId));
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
 * Produces one directly-delivered demo Session through the real engine lifecycle
 * for a fixture-backed Question no delivered Assessment carries. (An Assessment's
 * history is seeded as Assessment-level Attempts; this helper's engine `attempts`
 * row is the per-Question Session record, never an Attempt.)
 *
 * Multiple Choice scores synchronously at finish. Open-Ended creates a `scoring`
 * Session record and dispatches a judge job; the seed captures that job and applies
 * the recorded judgement through the engine, exactly as the queue worker would.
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
  /** The profile's Questions, in catalogue order. */
  seeds: SeedQuestion[];
  /** Restrict the run to these Question keys (the post-instrument revalidation). */
  keys?: string[];
}): Promise<number> {
  const { organizationId, questions, fixtures, seeds, keys } = args;
  let count = 0;
  for (const seed of seeds) {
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
        organizationId,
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
        effectiveWeights: outcome.effectiveWeights ?? null,
      });
      count += 1;
      continue;
    }
    const fixture = fixtures.find((entry) => entry.questionKey === seed.key);
    if (!fixture) {
      // Optional demo data: no committed Validation fixture means the Question
      // honestly stays Not Ready rather than receiving an invented certificate.
      console.warn(`  No recorded Validation fixture for ${seed.key}; leaving it Not Ready.`);
      continue;
    }
    await validateQuestionPipeline(organizationId, question, {
      ...createRecordedValidationSeams(material, fixture),
      actor: SEED_CONFIGURATION_ACTOR,
    });
    count += 1;
  }
  return count;
}

/** The recorded-shape Agent Under Test for an offline Conversation replay. */
function createRecordedConversationRunner(
  material: DeveloperMaterial,
  replay: ConversationReplayFixture,
): ConversationAgentRunner {
  return async ({ turnIndex, executeTool }) => {
    const recorded = replay.turns[turnIndex];
    if (!recorded) {
      throw new Error(`Conversation replay fixture for ${replay.questionKey} has no reply for Turn ${turnIndex + 1}.`);
    }
    const agentOutput = typeof recorded === "string" ? recorded : recorded.output;
    const toolCalls = typeof recorded === "string" ? [] : (recorded.toolCalls ?? []);
    const recordedCalls: Array<{ id: string; name: string; arguments: string; ok: boolean; result?: string }> = [];
    for (const [index, call] of toolCalls.entries()) {
      if (!executeTool) {
        throw new Error(
          `Conversation replay fixture for ${replay.questionKey} records a "${call.name}" Tool call on Turn ${turnIndex + 1}, but the Question does not offer that Tool (Files Out is disabled or the Model lacks tools).`,
        );
      }
      const id = `replay-${turnIndex + 1}-${index + 1}`;
      try {
        const result = await executeTool({ id, name: call.name, arguments: call.arguments });
        recordedCalls.push({ id, name: call.name, arguments: call.arguments, ok: true, result });
      } catch (error) {
        recordedCalls.push({
          id,
          name: call.name,
          arguments: call.arguments,
          ok: false,
          result: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return {
      agentOutput,
      tokens: { input: 40, output: 20, total: 60 },
      agentDurationMs: 100,
      model: replay.model || material.harness.model.id,
      ...(recordedCalls.length > 0 ? { toolCalls: recordedCalls, steps: recordedCalls.length + 1 } : {}),
    };
  };
}

interface DemoConversationAttemptArgs {
  organizationId: number;
  questionKey: string;
  employeeId: number;
  inputs: string[];
  /** When the Session's finish lands on the demo's timeline (scripted clock). */
  finishedAt: number;
  /** Prefix for the per-Turn idempotency keys; unique per Attempt. */
  clientRequestPrefix: string;
  runner: ConversationAgentRunner;
}

/**
 * Drives one demo Conversation Attempt through the real engine (start → Turns →
 * finish) on a scripted clock, capturing any judge job the finish dispatches. The
 * Submission is composed from the Active Path at finish (#143), so the demo shows
 * the shipped path: the last recorded Agent reply plus the Files Out workbooks the
 * replay generated on the active chain. Shared by the historical unscored
 * Attempts and the scored, instrumented ones so the demo timeline is defined in
 * one place; no queue, provider or Python is touched.
 */
async function driveDemoConversationAttempt(
  args: DemoConversationAttemptArgs,
): Promise<{ judgeJobs: JudgeJobData[]; finishedClock: ReturnType<typeof seedClock> }> {
  const { organizationId, questionKey, employeeId, inputs, finishedAt, clientRequestPrefix, runner } = args;
  const clock = seedClock(finishedAt - inputs.length * 90_000 - 60_000);
  const judgeJobs: JudgeJobData[] = [];
  const dispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      judgeJobs.push(data);
    },
  };
  // A Question may opt into the Guardrail Policies (the pilot Conversation does).
  // Recorded examinee Turns are trusted replay material, so the offline demo
  // screens them with the ADR-0033 fixture classifier (deterministic rules only):
  // the seed must never resolve the live classifier, and must never spend a
  // provider call or a token on material it already has.
  const options = {
    clock: clock.clock,
    conversationAgentRunner: runner,
    judgeDispatcher: dispatcher,
    screeningClassifier: createFixtureScreeningClassifier(),
  };
  const session = await startSession(
    organizationId,
    { questionKey, origin: "examinee", employeeId },
    options,
  );
  for (const [turnIndex, examineeInput] of inputs.entries()) {
    clock.advance(90_000);
    await submitTurn(
      organizationId,
      session.id,
      { examineeInput, clientRequestId: `${clientRequestPrefix}-${turnIndex}` },
      options,
    );
  }
  clock.advance(50_000);
  await finishSession(organizationId, session.id, options);
  return { judgeJobs, finishedClock: clock };
}

/** Direct Multiple Choice demo Sessions (fixture-backed Questions outside a delivered Assessment): synchronous answer-key scoring. */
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

/** Direct Open-Ended demo Sessions (fixture-backed Questions outside a delivered Assessment): recorded agent runs + recorded judgement through the engine. */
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
 * **unscored** Attempts — the historical, pre-instrument Sessions that are
 * never backfilled (ADR-0036) — and populate the dashboard's awaiting-assessment
 * count and the employee history offline (no provider key, network, Python or
 * token spend).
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
  const demoEmployees = employees.slice(-DEMO_PRE_INSTRUMENT_CONVERSATION_ATTEMPTS);
  let count = 0;
  for (const [index, employee] of demoEmployees.entries()) {
    const turnCount = 1 + (index % Math.min(replay.turns.length, 3));
    await driveDemoConversationAttempt({
      organizationId,
      questionKey: question.key,
      employeeId: employee.id,
      inputs: Array.from(
        { length: turnCount },
        (_, turnIndex) => CONVERSATION_INPUTS[(index + turnIndex) % CONVERSATION_INPUTS.length],
      ),
      finishedAt: now - 4 * DAY_MS - index * 17 * HOUR_MS,
      clientRequestPrefix: `seed-conversation-${employee.id}`,
      runner,
    });
    count += 1;
  }
  return count;
}

/**
 * Builds the protocol v4 judge run for one committed scored-Attempt fixture.
 *
 * The fixture stores 1-based Active-Path positions and verbatim quotes; this
 * maps them onto the real Turn ids and fails loudly if a quote is not really in
 * the Turn, so a stale recording can never become invented evidence. The
 * assembled response is then validated by the same protocol contract the queued
 * worker's client enforces.
 */
function conversationJudgeRunFor(
  fixture: ScoredConversationAttemptFixture,
  request: ConversationJudgeRequest,
): ConversationJudgeWorkerRun {
  const fields: Record<string, ConversationFieldVerdict> = {};
  for (const field of request.configuration.fields) {
    // The committed fixtures are regenerated on the fixed five-rubric instrument
    // (#287): every configured field has its own recorded verdict, and no seed
    // path aliases or synthesises a missing one.
    const recorded = fixture.verdicts[field.key];
    if (!recorded) {
      throw new Error(`The scored-Attempt fixture "${fixture.label}" has no verdict for field "${field.key}".`);
    }
    const verdict: ConversationFieldVerdict = { value: recorded.value, elicited: recorded.elicited };
    if (recorded.elicitReason !== undefined) verdict.elicitReason = recorded.elicitReason;
    if (recorded.evidence !== undefined) verdict.evidence = recorded.evidence;
    // Protocol v4 per-field commentary (#176): a recorded fixture may carry it, in
    // which case the seeded Attempt stores it exactly as a live worker reply would.
    copyFieldCommentary(recorded, verdict);
    if (recorded.turn !== undefined) {
      const turn = request.activePath[recorded.turn - 1];
      if (!turn) {
        throw new Error(
          `The scored-Attempt fixture "${fixture.label}" anchors field "${field.key}" to Turn ${recorded.turn}, but the Active Path has ${request.activePath.length} Turns.`,
        );
      }
      verdict.turnId = turn.turnId;
      if (recorded.quote !== undefined) {
        if (!turn.examineeInput.includes(recorded.quote)) {
          throw new Error(
            `The scored-Attempt fixture "${fixture.label}" quotes text that Turn ${recorded.turn} does not contain for field "${field.key}".`,
          );
        }
        verdict.quote = recorded.quote;
      }
    }
    fields[field.key] = verdict;
  }
  const response: ConversationJudgeResponse = {
    protocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION,
    ok: true,
    fields,
    warnings: [],
    judgeTokens: fixture.judgeTokens ?? { input: 0, output: 0, total: 0 },
    judgeDurationMs: fixture.judgeDurationMs ?? 0,
    judgeModel: conversationJudgeUsageModelId(),
    passes: 1,
  };
  // The protocol contract is the same one the queued worker client applies: one
  // verdict per field, an elicitation reason when not elicited, and an anchored
  // verbatim quote for a positive prompt verdict.
  const validated = validateConversationJudgeResponse(request, response);
  // Store the protocol validator's normalised verdicts (clamped quotes, rounded
  // values) so the seeded evidence has the same shape a live judged Attempt does.
  return {
    response: { ...response, fields: validated.verdicts },
    warnings: validated.warnings,
    wallMs: 1,
    stderr: "",
  };
}

/**
 * Seeds the demo's **scored** Conversation Attempts: after the instrument is
 * authored and validated, real Sessions run through the engine and finish, then
 * the committed protocol v4 verdicts are applied through the same scoring path
 * the worker uses. The pre-instrument Attempts stay untouched and unscored (no
 * backfill). Fully offline: recorded agent replies and judge verdicts, no provider
 * key, network, Python or token spend.
 */
async function seedScoredConversationAttempts(args: {
  organizationId: number;
  question: QuestionRecord;
  material: DeveloperMaterial;
  replay: ConversationReplayFixture;
  employees: Awaited<ReturnType<typeof listEmployees>>;
  fixtures: ScoredConversationAttemptBundle;
  now: number;
}): Promise<number> {
  const { organizationId, question, material, replay, employees, fixtures, now } = args;
  const runner = createRecordedConversationRunner(material, replay);
  // A Function with fewer employees than demo Attempts needs the offset clamped so
  // a Question still receives its demo Attempts instead of silently receiving none.
  const offset = Math.min(
    DEMO_SCORED_CONVERSATION_EMPLOYEE_OFFSET,
    Math.max(0, employees.length - fixtures.attempts.length),
  );
  const demoEmployees = employees.slice(offset, offset + fixtures.attempts.length);
  let count = 0;
  for (const [index, fixture] of fixtures.attempts.entries()) {
    const employee = demoEmployees[index];
    if (!employee) break;
    if (fixture.turns.length === 0) throw new Error(`The scored-Attempt fixture "${fixture.label}" has no Turns.`);
    // Recent work, after the historical pre-instrument Attempts. Session times are
    // backdated for a readable history; the configuration-version timestamp is the
    // seed run time, so the no-backfill story is read from the Attempt's pinned
    // configuration version (v1 pre-instrument vs v2 instrumented), not from the
    // ledger clock.
    const finishedAt = now - 2 * DAY_MS - index * 11 * HOUR_MS;
    const { judgeJobs, finishedClock } = await driveDemoConversationAttempt({
      organizationId,
      questionKey: question.key,
      employeeId: employee.id,
      inputs: fixture.turns,
      finishedAt,
      clientRequestPrefix: `seed-scored-conversation-${employee.id}`,
      runner,
    });
    const job = judgeJobs[0];
    if (!job) throw new Error(`Finishing the scored Conversation Attempt for ${employee.email} did not dispatch a judge job.`);
    const request = job.request as ConversationJudgeRequest;
    if (request.protocolVersion !== CONVERSATION_JUDGE_PROTOCOL_VERSION) {
      throw new Error(`The scored Conversation Attempt for ${employee.email} did not dispatch a protocol v4 job.`);
    }
    const judgeOptions = { clock: finishedClock.clock };
    await beginJudging(job.metadata, judgeOptions);
    await applyJudgeOutcome(job.metadata, conversationJudgeRunFor(fixture, request), judgeOptions);
    count += 1;
  }
  return count;
}

/** How a delivered Assessment's seeded Attempts pick their employees. */
type SeedAssessmentHistoryCohort = "all" | "conversation-cohort" | "outside-conversation-cohort";

interface SeedAssessmentPlan {
  name: string;
  description: string;
  type: "Foundational AI Skills" | "Using AI Skills" | "Building AI Skills";
  /** Seed-only authoring convenience: the audience is saved as explicit Examinee ids. */
  functionSlug: string;
  questionKeys: string[];
  maxAttempts: number;
  aggregation: "highest" | "average";
  publish: boolean;
  timeLimitSeconds?: number;
  /** The delivered Assessment's seeded Attempt cohort (absent on the draft). */
  history?: SeedAssessmentHistoryCohort;
}

export interface SeededAssessment {
  id: number;
  name: string;
  type: "Foundational AI Skills" | "Using AI Skills" | "Building AI Skills";
  examineeIds: number[];
  published: boolean;
  questionKeys: string[];
  history?: SeedAssessmentHistoryCohort;
}

/**
 * The five seeded demo Assessments (T-R1-242, #405), composed from the
 * fixture-backed Questions the profile creates so every published Assessment can
 * carry real Assessment-level Attempts (#347). Each one is authored through the
 * same repository seam an admin uses; only Assessments whose Questions are all
 * Ready are published and a draft stays a draft.
 *
 * The pilot profile keeps the pilot Business Assessments from the walkthrough
 * design: **Prompt foundations** carries the pilot Conversation and **Vendor
 * spend audit** carries the Single prompt. **Incident response essentials**
 * carries the deterministic Multiple choice Question for IT and **Ordering
 * essentials** carries the Ordering Question for IT, so both profiles cover all
 * four Question Types. The full catalogue splits the demo fixtures the same way: the
 * two whole-Function Single prompt Questions compose Prompt foundations for every
 * Business employee, while the recorded Conversation/workbook cohort (plus the
 * forecast-handover prompt) composes Vendor spend audit. The legacy Northwind
 * Conversation, the IT workbook Conversations and the remaining fixture-backed
 * Sessions stay as direct Session records (they are not presented as Attempts).
 */
function seedAssessmentPlans(profile: SeedProfile, questionKeys: ReadonlySet<string>): SeedAssessmentPlan[] {
  const keys = (list: readonly string[]): string[] => list.filter((key) => questionKeys.has(key));
  if (profile === "pilot") {
    return [
      {
        name: "Prompt foundations",
        description: "A short check of prompt foundations for the customer operations team.",
        type: "Foundational AI Skills",
        functionSlug: "business",
        questionKeys: keys(["operations-fix-prioritisation-evidence"]),
        maxAttempts: 2,
        aggregation: "highest",
        publish: true,
        history: "conversation-cohort",
      },
      {
        name: "Vendor spend audit",
        description: "Prompt practice grounded in the vendor-spend material.",
        type: "Using AI Skills",
        functionSlug: "business",
        questionKeys: keys(["finance-vendor-invoice-audit"]),
        maxAttempts: 1,
        aggregation: "highest",
        publish: true,
        history: "outside-conversation-cohort",
      },
      {
        name: "Incident response essentials",
        description: "Deterministic incident-response knowledge check for platform engineers.",
        type: "Foundational AI Skills",
        functionSlug: "it",
        questionKeys: keys(["it-json-incident-extraction"]),
        maxAttempts: 1,
        aggregation: "average",
        publish: true,
        history: "all",
      },
      {
        name: "Ordering essentials",
        description: "Arrange the steps of a suspected account compromise response in the correct order.",
        type: "Foundational AI Skills",
        functionSlug: "it",
        questionKeys: keys(["it-incident-response-order"]),
        maxAttempts: 1,
        aggregation: "highest",
        publish: true,
        history: "all",
      },
      {
        name: "Meeting notes to action list",
        description: "Turn a colleague's rough meeting notes into an action list for the team email.",
        type: "Using AI Skills",
        functionSlug: "business",
        questionKeys: keys(["meeting-notes-to-action-list"]),
        maxAttempts: 1,
        aggregation: "highest",
        publish: true,
        timeLimitSeconds: 1800,
        history: "conversation-cohort",
      },
      {
        name: "Q3 customer insight",
        description: "Quarterly customer-insight review, still being authored.",
        type: "Building AI Skills",
        functionSlug: "business",
        questionKeys: [],
        maxAttempts: 1,
        aggregation: "highest",
        publish: false,
      },
    ];
  }
  return [
    {
      name: "Prompt foundations",
      description: "A short check of prompt foundations for the customer operations team.",
      type: "Foundational AI Skills",
      functionSlug: "business",
      questionKeys: keys([
        "sales-northwind-risk-register",
        "finance-vendor-invoice-audit",
        "operations-forecast-handover-audit",
      ]),
      maxAttempts: 2,
      aggregation: "highest",
      publish: true,
      history: "all",
    },
    {
      name: "Vendor spend audit",
      description: "Prompt practice grounded in the vendor-spend material.",
      type: "Using AI Skills",
      functionSlug: "business",
      questionKeys: keys([
        "sales-northwind-client-brief",
        "finance-meridian-renewal-negotiation",
        "operations-harbor-supplier-replan",
        "sales-kestrel-save-plan",
        "finance-gross-margin-bridge-workbook",
        "sales-pipeline-commit-model-workbook",
        "operations-depot-maintenance-schedule",
        "operations-customer-fix-priority",
        "operations-fix-prioritisation-evidence",
      ]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      timeLimitSeconds: 5400,
      history: "conversation-cohort",
    },
    {
      name: "Incident response essentials",
      description: "Deterministic incident-response and IT reasoning checks for platform engineers.",
      type: "Foundational AI Skills",
      functionSlug: "it",
      questionKeys: keys([
        "it-json-incident-extraction",
        "it-prompt-reconciliation-techniques",
        "it-aurora-incident-postmortem",
        "it-saas-licence-rationalisation-workbook",
      ]),
      maxAttempts: 1,
      aggregation: "average",
      publish: true,
      history: "all",
    },
    {
      name: "Ordering essentials",
      description: "Arrange the steps of a suspected account compromise response in the correct order.",
      type: "Foundational AI Skills",
      functionSlug: "it",
      questionKeys: keys(["it-incident-response-order"]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      history: "all",
    },
    {
      name: "Meeting notes to action list",
      description: "Turn a colleague's rough meeting notes into an action list for the team email.",
      type: "Using AI Skills",
      functionSlug: "business",
      questionKeys: keys(["meeting-notes-to-action-list"]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: true,
      timeLimitSeconds: 1800,
      history: "conversation-cohort",
    },
    {
      name: "Q3 customer insight",
      description: "Quarterly customer-insight review, still being authored.",
      type: "Building AI Skills",
      functionSlug: "business",
      // The not-ready fixture-backed open-ended Question stays in the draft,
      // never in a published Assessment.
      questionKeys: keys([
        "sales-invented-figures-controls",
        "operations-supplier-escalation-summary",
        "finance-lease-classification-prompt",
      ]),
      maxAttempts: 1,
      aggregation: "highest",
      publish: false,
    },
  ];
}

/**
 * Creates the seeded Assessment drafts before any Question exists, so every
 * seeded Question can be created inside its owning Assessment (#394). The seed's
 * Function grouping is only an authoring convenience: the saved audience is the
 * explicit named Examinee list.
 */
async function createSeededAssessmentDrafts(args: {
  organizationId: number;
  plans: SeedAssessmentPlan[];
  employees: SeededEmployee[];
}): Promise<Map<string, AssessmentRecord>> {
  const assessments = new Map<string, AssessmentRecord>();
  for (const plan of args.plans) {
    const examineeIds = args.employees
      .filter((employee) => employee.functionSlug === plan.functionSlug)
      .map((employee) => employee.id);
    if (examineeIds.length === 0) continue;
    const assessment = await createAssessment(args.organizationId, {
      name: plan.name,
      description: plan.description,
      type: plan.type,
      ...(plan.timeLimitSeconds !== undefined ? { timeLimitSeconds: plan.timeLimitSeconds } : {}),
    });
    await updateAssessmentDraft(args.organizationId, assessment.id, {
      examineeIds,
      attemptPolicy: {
        maxAttempts: plan.maxAttempts,
        unlimitedAttempts: false,
        attemptAggregation: plan.aggregation,
      },
    });
    assessments.set(plan.name, assessment);
  }
  return assessments;
}

/**
 * Attaches the created Questions to their owning Assessments, publishes each
 * ready Assessment, and returns the seeded-Assessment summaries the Attempt
 * history seeder consumes. A Question appears in exactly one plan (its owner);
 * no seeded Question is shared, orphaned or delivered direct.
 */
async function publishSeededAssessments(args: {
  organizationId: number;
  plans: SeedAssessmentPlan[];
  assessments: Map<string, AssessmentRecord>;
  questions: Map<string, QuestionRecord>;
  readiness: SeedSummary["readiness"];
}): Promise<SeededAssessment[]> {
  const ready = new Set(
    args.readiness.filter((entry) => entry.state.status === "ready").map((entry) => entry.key),
  );
  const seeded: SeededAssessment[] = [];
  for (const plan of args.plans) {
    const assessment = args.assessments.get(plan.name);
    if (!assessment) continue;
    const planQuestions = plan.questionKeys
      .map((key) => args.questions.get(key))
      .filter((question): question is QuestionRecord => question !== undefined);
    const updated = await updateAssessmentDraft(args.organizationId, assessment.id, {
      ...(planQuestions.length > 0 ? { questionIds: planQuestions.map((question) => question.id) } : {}),
      attemptPolicy: { maxAttempts: plan.maxAttempts, unlimitedAttempts: false, attemptAggregation: plan.aggregation },
    });
    let published = false;
    if (
      plan.publish &&
      planQuestions.length > 0 &&
      planQuestions.every((question) => ready.has(question.key))
    ) {
      const result = await publishAssessment(args.organizationId, assessment.id, SEED_CONFIGURATION_ACTOR);
      if ("error" in result) {
        console.warn(`  Seeded Assessment "${plan.name}" could not publish: ${result.error}`);
      } else {
        published = true;
      }
    }
    seeded.push({
      id: assessment.id,
      name: plan.name,
      type: plan.type,
      examineeIds: updated?.examineeIds ?? [],
      published,
      questionKeys: planQuestions.map((question) => question.key),
      ...(plan.history ? { history: plan.history } : {}),
    });
  }
  return seeded;
}

/**
 * Seeds one finished Assessment Attempt through the real Attempt lifecycle:
 * start the Attempt (pinned version, policy snapshot and deadline), run every
 * pinned Question's Session in snapshot order with the committed fixtures, then
 * submit the Attempt explicitly as the employee. No provider key, network or
 * Python is touched.
 */
async function seedAssessmentAttemptThroughEngine(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  /** Index within the Attempt cohort (drives the per-cohort fixture choice). */
  planIndex: number;
  /** Index within the Function's alphabetical employee list (drives the per-Function history). */
  functionIndex: number;
  questions: QuestionRecord[];
  fixtures: AttemptFixture[];
  replays: ConversationReplayFixture[];
  scoredConversations: ScoredConversationAttemptBundle[];
  startedAt: number;
}): Promise<void> {
  const {
    organizationId,
    assessmentId,
    employeeId,
    planIndex,
    functionIndex,
    questions,
    fixtures,
    replays,
    scoredConversations,
    startedAt,
  } = args;
  const started = await startOrResumeAssessmentAttemptWithSessions({
    organizationId,
    assessmentId,
    employeeId,
    now: new Date(startedAt).toISOString(),
  });
  if (!started.created) {
    throw new Error(`Assessment ${assessmentId} already has an Attempt for employee ${employeeId}; the seed expects a fresh rebuild.`);
  }
  const attemptNumber = started.attempt.attemptNumber;
  const clock = seedClock(Date.parse(started.attempt.startedAt));

  // One fixture dispatcher collects the judge jobs Submit assessment enqueues
  // for every weighted Question (#366): finishing a Question inside the Attempt
  // records only a pending Session record, so the recorded judge outcomes are
  // applied from the submit-time jobs once the Attempt has submitted.
  const jobs: JudgeJobData[] = [];
  const dispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      jobs.push(data);
    },
  };
  const baseOptions = { clock: clock.clock, judgeDispatcher: dispatcher };
  const openEndedFixtures = new Map<string, AttemptFixture>();
  const conversationFixtures = new Map<string, ScoredConversationAttemptFixture>();

  for (const question of questions) {
    const startInput = {
      questionKey: question.key,
      origin: "examinee" as const,
      employeeId,
      assessmentId,
      assessmentAttemptNumber: attemptNumber,
    };

    if (isAnswerKeyQuestionType(question.type)) {
      const patterns = ANSWER_PATTERNS[question.key] ?? [];
      if (patterns.length === 0) {
        throw new Error(`No answer-key answer pattern exists for ${question.key}.`);
      }
      const pattern = patterns[functionIndex % patterns.length];
      let selected: number[];
      if (question.type === "ordering") {
        const keyIds = orderingAnswerKeyIds(question.options);
        if (keyIds.length < 2) {
          throw new Error(`The seeded Ordering Question ${question.key} needs at least two items.`);
        }
        // The correct pattern submits the authored key order; the incorrect
        // pattern reverses it, which is never the key for two or more items.
        selected = pattern.correct ? keyIds : [...keyIds].reverse();
      } else {
        const correctIds = question.options.filter((option) => option.isCorrect).map((option) => option.id);
        const wrongIds = question.options.filter((option) => !option.isCorrect).map((option) => option.id);
        if (correctIds.length === 0 || wrongIds.length === 0) {
          throw new Error(`The seeded Multiple Choice Question ${question.key} needs a correct and a wrong option.`);
        }
        selected = pattern.correct ? [correctIds[0]] : [wrongIds[functionIndex % wrongIds.length]];
      }
      const timeSpentMs = Math.round(pattern.timeSpentMs * deterministicJitter(`${employeeId}:${question.key}`));
      const session = await startSession(organizationId, startInput, baseOptions);
      clock.advance(timeSpentMs);
      await submitTurn(
        organizationId,
        session.id,
        { selectedOptionIds: selected, timeSpentMs },
        baseOptions,
      );
      clock.advance(1_000);
      const finished = await finishSession(organizationId, session.id, baseOptions);
      if (finished.status !== "finished") {
        throw new Error(
          `The seeded ${question.type === "ordering" ? "Ordering" : "Multiple Choice"} Session for ${question.key} did not finish (${finished.status}).`,
        );
      }
      continue;
    }

    if (question.type === "open_ended") {
      const candidates = fixtures.filter((entry) => entry.questionKey === question.key);
      if (candidates.length === 0) {
        throw new Error(`No recorded Attempt fixture exists for ${question.key}.`);
      }
      // Finance and the risk register keep the per-Function fixture rotation they
      // always had; forecast-handover is seeded on the demo cohort, so it rotates
      // across that cohort.
      const fixtureIndex =
        question.key === "operations-forecast-handover-audit" ? planIndex : functionIndex;
      const fixture = candidates[fixtureIndex % candidates.length];
      openEndedFixtures.set(question.key, fixture);
      const timeSpentMs = Math.round(
        fixture.baseTimeSpentMs * deterministicJitter(`${employeeId}:${question.key}:${fixture.variantId}`),
      );
      const options = { ...baseOptions, agentRunner: recordedAgentRunner(fixture) };
      const session = await startSession(organizationId, startInput, options);
      clock.advance(timeSpentMs);
      await submitTurn(organizationId, session.id, { examineeInput: fixture.prompt, timeSpentMs }, options);
      clock.advance(1_000);
      const finished = await finishSession(organizationId, session.id, options);
      if (finished.status !== "finished") {
        throw new Error(`The seeded Single prompt Session for ${question.key} did not finish (${finished.status}).`);
      }
      continue;
    }

    const replay = replays.find((entry) => entry.questionKey === question.key);
    const scored = scoredConversations.find((entry) => entry.questionKey === question.key);
    if (!replay || !scored || scored.attempts.length === 0) {
      throw new Error(`No committed Conversation fixture exists for ${question.key}.`);
    }
    const fixture = scored.attempts[planIndex % scored.attempts.length];
    if (fixture.turns.length === 0) {
      throw new Error(`The scored-Attempt fixture "${fixture.label}" for ${question.key} has no Turns.`);
    }
    conversationFixtures.set(question.key, fixture);
    const material = question.material;
    if (!material) throw new Error(`The seeded Conversation ${question.key} has no configuration.`);
    const runner = createRecordedConversationRunner(material, replay);
    const options = {
      ...baseOptions,
      conversationAgentRunner: runner,
      screeningClassifier: createFixtureScreeningClassifier(),
    };
    const session = await startSession(organizationId, startInput, options);
    for (const [turnIndex, examineeInput] of fixture.turns.entries()) {
      clock.advance(90_000);
      await submitTurn(
        organizationId,
        session.id,
        {
          examineeInput,
          clientRequestId: `seed-attempt-${assessmentId}-${employeeId}-${question.key}-${turnIndex}`,
        },
        options,
      );
    }
    clock.advance(50_000);
    const finished = await finishSession(organizationId, session.id, options);
    if (finished.status !== "finished") {
      throw new Error(`The seeded Conversation Session for ${question.key} did not finish (${finished.status}).`);
    }
  }

  const submitted = await submitAssessmentAttemptWithSessions({
    organizationId,
    assessmentId,
    employeeId,
    attemptNumber,
    now: clock.clock(),
    // Submit assessment scores the Multiple choice Questions and enqueues the
    // weighted Questions' judge jobs through the scoring port; the fixture
    // dispatcher captures them so the recorded judge outcomes can be applied.
    engineOptions: { clock: clock.clock, judgeDispatcher: dispatcher },
  });
  if (submitted.status !== "submitted" || submitted.submissionReason !== "employee") {
    throw new Error(
      `The seeded Attempt for employee ${employeeId} on Assessment ${assessmentId} did not submit cleanly (${submitted.status}/${submitted.submissionReason ?? "none"}).`,
    );
  }

  const expectedJudgeKeys = new Set([...openEndedFixtures.keys(), ...conversationFixtures.keys()]);
  const dispatchedKeys = new Set(jobs.map((job) => String(job.metadata.questionKey)));
  for (const key of expectedJudgeKeys) {
    if (!dispatchedKeys.has(key)) {
      throw new Error(
        `Submitting the seeded Attempt for employee ${employeeId} on Assessment ${assessmentId} did not enqueue the judge job for ${key}.`,
      );
    }
  }
  const judgeOptions = { clock: clock.clock, judgeDispatcher: dispatcher };
  for (const job of jobs) {
    const questionKey = String(job.metadata.questionKey);
    const openEndedFixture = openEndedFixtures.get(questionKey);
    if (openEndedFixture) {
      await beginJudging(job.metadata, judgeOptions);
      await applyJudgeOutcome(
        job.metadata,
        recordedJudgeRun(openEndedFixture, (job.request as JudgeWorkerRequest).agentOutputs),
        judgeOptions,
      );
      continue;
    }
    const conversationFixture = conversationFixtures.get(questionKey);
    if (!conversationFixture) {
      throw new Error(
        `The submit-time judge job for ${questionKey} has no recorded fixture for employee ${employeeId}.`,
      );
    }
    const request = job.request as ConversationJudgeRequest;
    if (request.protocolVersion !== CONVERSATION_JUDGE_PROTOCOL_VERSION) {
      throw new Error(`The scored Conversation Session for ${questionKey} did not dispatch a protocol v5 job.`);
    }
    await beginJudging(job.metadata, judgeOptions);
    await applyJudgeOutcome(
      job.metadata,
      conversationJudgeRunFor(conversationFixture, request),
      judgeOptions,
    );
  }
}

/**
 * Seeds the delivered Assessments' Attempt history. Every Attempt is a real
 * employee Submit: its Questions run in the pinned version's order, one finished
 * Session per Question, and its Sessions link `sessions.assessment_attempt_id`.
 * Returns the Assessment Attempt and Session-record counts it created.
 */
async function seedAssessmentAttemptHistory(args: {
  organizationId: number;
  assessments: SeededAssessment[];
  employees: SeededEmployee[];
  questions: Map<string, QuestionRecord>;
  fixtures: AttemptFixture[];
  replays: ConversationReplayFixture[];
  scoredConversations: ScoredConversationAttemptBundle[];
  now: number;
}): Promise<{ assessmentAttempts: number; sessions: number }> {
  const { organizationId, assessments, employees, questions, fixtures, replays, scoredConversations, now } = args;
  const questionsById = new Map(
    [...questions.values()].map((question) => [question.id, question] as const),
  );
  // The demo timeline offsets mirror the historical per-Question demo times: the
  // Attempt starts days ago and its Sessions progress on the scripted clock.
  const timing: Record<string, { baseDays: number; spacingHours: number }> = {
    "Prompt foundations": { baseDays: 3, spacingHours: 19 },
    "Vendor spend audit": { baseDays: 2, spacingHours: 11 },
    "Incident response essentials": { baseDays: 3, spacingHours: 13 },
    "Ordering essentials": { baseDays: 4, spacingHours: 15 },
  };
  let assessmentAttempts = 0;
  let sessions = 0;

  for (const assessment of assessments) {
    if (!assessment.published || !assessment.history) continue;
    const version = await getLatestAssessmentVersion(organizationId, assessment.id);
    if (!version) {
      throw new Error(`The seeded Assessment "${assessment.name}" has no published version to pin.`);
    }
    const orderedQuestions = version.snapshot.questions.map((entry) => {
      const question = questionsById.get(entry.questionId);
      if (!question) {
        throw new Error(`The seeded Assessment "${assessment.name}" pins a missing Question id ${entry.questionId}.`);
      }
      return question;
    });
    const examineeIdSet = new Set(version.snapshot.examinees.map((entry) => entry.employeeId));
    const functionEmployees = employees.filter((employee) => examineeIdSet.has(employee.id));
    if (functionEmployees.length === 0) continue;
    const functionIndexById = new Map(functionEmployees.map((employee, index) => [employee.id, index] as const));
    const cohort = scoredConversationCohort(functionEmployees, DEMO_ATTEMPT_COHORT_SIZE);
    const cohortIds = new Set(cohort.map((employee) => employee.id));
    const members =
      assessment.history === "all"
        ? functionEmployees
        : assessment.history === "conversation-cohort"
          ? cohort
          : functionEmployees.filter((employee) => !cohortIds.has(employee.id));
    const schedule = timing[assessment.name] ?? { baseDays: 3, spacingHours: 19 };
    for (const [planIndex, employee] of members.entries()) {
      const functionIndex = functionIndexById.get(employee.id) ?? planIndex;
      const startedAt = now - schedule.baseDays * DAY_MS - functionIndex * schedule.spacingHours * HOUR_MS;
      await seedAssessmentAttemptThroughEngine({
        organizationId,
        assessmentId: assessment.id,
        employeeId: employee.id,
        planIndex,
        functionIndex,
        questions: orderedQuestions,
        fixtures,
        replays,
        scoredConversations,
        startedAt,
      });
      assessmentAttempts += 1;
      sessions += orderedQuestions.length;
    }
  }
  return { assessmentAttempts, sessions };
}

/**
 * The dev review captures sign in as the seeded Amara and Keiko Employees
 * (`REVIEW_EMPLOYEE_*` / `REVIEW_IT_EMPLOYEE_*` in `.env.local`). The seed resets
 * the demo tenant's logins, so ensure those two accounts are active again whenever
 * the review credentials are configured and name a seeded Employee. With no
 * review environment, no Employee login is created (an Admin invites Employees
 * through Manage Accounts); the admin login keeps its own `ensureAdminIdentity`.
 */
const REVIEW_EMPLOYEE_ACCOUNT_ENV = [
  { emailVar: "REVIEW_EMPLOYEE_EMAIL", passwordVar: "REVIEW_EMPLOYEE_PASSWORD" },
  { emailVar: "REVIEW_IT_EMPLOYEE_EMAIL", passwordVar: "REVIEW_IT_EMPLOYEE_PASSWORD" },
] as const;

async function ensureReviewEmployeeAccounts(args: {
  organizationId: number;
  employees: SeededEmployee[];
}): Promise<void> {
  const db = getDb();
  const byEmail = new Map(args.employees.map((employee) => [employee.email.toLowerCase(), employee] as const));
  for (const pair of REVIEW_EMPLOYEE_ACCOUNT_ENV) {
    const email = (process.env[pair.emailVar] ?? "").trim().toLowerCase();
    const password = process.env[pair.passwordVar] ?? "";
    if (email === "" || password === "") continue;
    const employee = byEmail.get(email);
    if (!employee) {
      console.warn(`  ${pair.emailVar} names ${email}, which is not a seeded Employee; no login was created.`);
      continue;
    }
    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();
    const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    let userId: number;
    if (existing) {
      userId = existing.id;
      await db.update(users).set({ name: employee.name, passwordHash }).where(eq(users.id, userId));
    } else {
      const [created] = await db
        .insert(users)
        .values({ email, name: employee.name, passwordHash, createdAt: now })
        .returning();
      userId = created.id;
    }
    const [membership] = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.organizationId, args.organizationId), eq(memberships.userId, userId)))
      .limit(1);
    if (membership) {
      await db
        .update(memberships)
        .set({ role: "employee", employeeId: employee.id })
        .where(eq(memberships.id, membership.id));
    } else {
      await db
        .insert(memberships)
        .values({
          organizationId: args.organizationId,
          userId,
          role: "employee",
          employeeId: employee.id,
          createdAt: now,
        });
    }
  }
}

export async function seedDemoData(options: SeedOptions): Promise<SeedSummary> {
  const { profile } = options;
  const seeds = seedQuestionsForProfile(profile);
  const organization = await ensureDemoOrganization();
  await resetDemoData(organization.id);
  loadEnv();
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? DEFAULT_SEED_ADMIN_EMAIL).trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? DEFAULT_SEED_ADMIN_PASSWORD;
  await ensureAdminIdentity({ organizationId: organization.id, email: adminEmail, name: "Practice Admin", password: adminPassword, demoSeed: true });

  const functionIds = new Map<string, number>();
  for (const fn of SEED_FUNCTIONS) {
    functionIds.set(fn.slug, await insertFunction(organization.id, fn.slug, fn.name, fn.order));
  }

  const departmentIds = new Map<string, number>();
  for (const department of SEED_DEPARTMENTS) {
    const functionId = functionIds.get(department.functionSlug);
    if (!functionId) throw new Error(`Unknown function ${department.functionSlug}`);
    departmentIds.set(
      department.slug,
      await insertDepartment(organization.id, functionId, department.slug, department.name, department.order),
    );
  }

  const employees = buildEmployees();
  for (const employee of employees) {
    const functionId = functionIds.get(employee.functionSlug);
    if (!functionId) throw new Error(`Unknown function ${employee.functionSlug}`);
    const departmentId = departmentIds.get(employee.departmentSlug);
    if (!departmentId) throw new Error(`Unknown department ${employee.departmentSlug}`);
    await insertEmployee(
      organization.id,
      employee.name,
      employee.email,
      functionId,
      departmentId,
      employee.jobTitle,
    );
  }
  const allEmployees = await listEmployees(organization.id);
  await ensureReviewEmployeeAccounts({ organizationId: organization.id, employees: allEmployees });

  // Every seeded Question belongs to exactly one seeded Assessment (#394): the
  // Assessment drafts are created first, then each Question is created inside its
  // owning Assessment. No seeded Question is shared, orphaned or delivered direct.
  const questionKeySet = new Set(seeds.map((seed) => seed.key));
  const assessmentPlans = seedAssessmentPlans(profile, questionKeySet);
  const seededAssessmentsDraft = await createSeededAssessmentDrafts({
    organizationId: organization.id,
    plans: assessmentPlans,
    employees: allEmployees,
  });
  const ownerByQuestionKey = new Map<string, number>();
  for (const plan of assessmentPlans) {
    const assessment = seededAssessmentsDraft.get(plan.name);
    if (!assessment) continue;
    for (const key of plan.questionKeys) {
      if (ownerByQuestionKey.has(key)) {
        throw new Error(`Seed Question "${key}" is planned in more than one Assessment; Questions cannot be shared.`);
      }
      ownerByQuestionKey.set(key, assessment.id);
    }
  }
  for (const seed of seeds) {
    if (!ownerByQuestionKey.has(seed.key)) {
      throw new Error(`Seed Question "${seed.key}" is not owned by any seeded Assessment.`);
    }
  }

  const created = new Map<string, QuestionRecord>();
  for (const seed of seeds) {
    const functionId = functionIds.get(seed.functionSlug);
    if (!functionId) throw new Error(`Unknown function ${seed.functionSlug}`);
    const seedFields = seed.fields.map((field, index) => ({ ...field, sortOrder: index }));
    // A seeded Conversation Question starts from its **authored revision**
    // (`questions/<key>/rubric.json`) when one is committed, otherwise from the
    // constant documented template (#165). This explicit seed-time resolution is
    // the only place a per-Question catalogue is applied; it is never a default.
    const conversationInstrument =
      seed.type === "conversation" && seedFields.length === 0 ? seedConversationInstrument(seed.key) : null;
    const fields = conversationInstrument ? conversationInstrument.fields : seedFields;
    const { material } = loadDeveloperMaterial(seed.key);
    // Binary Material files (XLSX/DOCX/PDF/PNG) are uploaded as Question Assets,
    // which are Question-scoped, so they are migrated after the Question exists:
    // the shell is created without a configuration, the files are uploaded, then
    // the full configuration is saved as a version. A text-only Question keeps the
    // single-version migration (ADR-0026).
    const fileMaterialItems =
      material?.manifest.materials?.filter((item) => item.bytes !== undefined) ?? [];
    // The seed migrates the committed developer material into version 1 of the
    // database configuration (ADR-0026); the runtime then reads only the database.
    // A Question with no material gets the empty default and stays Not Ready.
    const migratedConfiguration =
      material && fileMaterialItems.length === 0
        ? configurationFromDeveloperMaterial({ type: seed.type, materials: "" }, material)
        : undefined;
    // A seed may author the per-Question Guardrail Policy (ADR-0042). It overrides
    // the migrated default (both off), is stored in `screening_policy`, and stays
    // outside the configuration/material hashes. File-material Questions take the
    // two-step save below, so the same override applies there too.
    const withSeedGuardrails = <T extends { guardrails: NonNullable<typeof migratedConfiguration>["guardrails"] }>(
      candidate: T,
    ): T =>
      seed.guardrails
        ? {
            ...candidate,
            guardrails: {
              modelId: seed.guardrails.modelId,
              promptInjection: { ...seed.guardrails.promptInjection },
              taskRelevance: { ...seed.guardrails.taskRelevance },
            },
          }
        : candidate;
    const configuration = migratedConfiguration ? withSeedGuardrails(migratedConfiguration) : migratedConfiguration;
    const record = await createQuestion(
      organization.id,
      {
        key: seed.key,
        functionId,
        ownerAssessmentId: ownerByQuestionKey.get(seed.key) ?? null,
        title: seed.title,
        type: seed.type,
        statement: seed.statement,
        desiredAnswer: seed.desiredAnswer,
        rationale: seed.rationale,
        timeLimitSeconds: seed.timeLimitSeconds,
        nRuns: seed.nRuns ?? 1,
        dimensionWeights:
          seed.dimensionWeights ?? conversationInstrument?.dimensionWeights ?? defaultWeights(seed.type),
        capabilities: seed.capabilities,
        fields,
        options: seed.options,
        configuration,
      },
      { actor: SEED_CONFIGURATION_ACTOR },
    );
    let effectiveRecord = record;
    if (material && fileMaterialItems.length > 0) {
      const materialAssetIds = new Map<string, number>();
      for (const item of fileMaterialItems) {
        if (item.mimeType === undefined || item.bytes === undefined) {
          throw new Error(`Material Item "${item.id}" of ${seed.key} declares no file bytes.`);
        }
        const asset = await uploadQuestionAsset(
          organization.id,
          seed.key,
          {
            filename: path.basename(item.file),
            declaredMimeType: item.mimeType,
            bytes: item.bytes,
          },
          {
            actor: { userId: SEED_CONFIGURATION_ACTOR.userId, name: SEED_CONFIGURATION_ACTOR.name },
          },
        );
        materialAssetIds.set(item.id, asset.id);
      }
      effectiveRecord = await updateQuestion(organization.id, seed.key, {
        configuration: withSeedGuardrails(
          configurationFromDeveloperMaterial(
            { type: seed.type, materials: "" },
            material,
            { materialAssetIds },
          ),
        ),
      });
      // The Asset rows now exist, but the bytes live wherever this process's
      // object store put them. A per-process memory store dies with the seed, so
      // the web/worker processes (and later Sessions) cannot read the image
      // Materials or generated Workbooks. Say so loudly instead of leaving a
      // demo that 404s only when someone clicks Validation or Preview.
      if (getObjectStorage().kind === "memory") {
        console.warn(
          `  Warning: ${seed.key} has file Materials, but OBJECT_STORAGE is the per-process memory store.\n` +
            "           The seed's file bytes will not exist for the web or worker process. Set\n" +
            "           OBJECT_STORAGE=filesystem (OBJECT_STORAGE_DIR=data/object-store) or s3 in .env.local,\n" +
            "           then re-run the seed (npm run seed:full for the full-bank profile) so the assets\n" +
            "           are written to the shared store.",
        );
      }
    }
    created.set(seed.key, effectiveRecord);
  }

  const fixtures = loadFixtures();
  if (!fixtures) {
    throw new Error("The committed fixture bundle (data/fixtures/fixtures.json) is required for the offline demo.");
  }

  const validationCount = await seedValidations({
    organizationId: organization.id,
    questions: created,
    fixtures: fixtures.validations,
    seeds,
  });

  const conversationReplays = loadConversationReplays() ?? [];
  const scoredConversationAttempts = loadScoredConversationAttempts();
  const now = Date.now();
  let attemptTotal = 0;

  // Readiness settles after the instrument's v2 certificate: the Assessments may
  // publish only when every Question they carry is Ready. Publishing happens
  // before any Assessment-level Attempt is seeded so each Attempt pins a frozen
  // version and its policy snapshot.
  const readiness: SeedSummary["readiness"] = [];
  for (const question of await listQuestions(organization.id)) {
    const validation = await getLatestValidation(organization.id, question.id);
    readiness.push({
      key: question.key,
      functionName: question.functionName ?? "Unassigned",
      state: checkReadiness(question, validation),
    });
  }

  const seededAssessments = await publishSeededAssessments({
    organizationId: organization.id,
    plans: assessmentPlans,
    assessments: seededAssessmentsDraft,
    questions: created,
    readiness,
  });

  // Seed each delivered Assessment's history as Assessment-level Attempts: the
  // Questions run in the pinned version's order as finished Sessions inside the
  // Attempt, then the employee Submits the Attempt. The per-Question `attempts`
  // rows stay the engine's Session records.
  const assessmentHistory = await seedAssessmentAttemptHistory({
    organizationId: organization.id,
    assessments: seededAssessments,
    employees: allEmployees,
    questions: created,
    fixtures: fixtures.attempts,
    replays: conversationReplays,
    scoredConversations: scoredConversationAttempts,
    now,
  });
  attemptTotal += assessmentHistory.sessions;

  return {
    profile,
    organization,
    functions: SEED_FUNCTIONS.length,
    departments: SEED_DEPARTMENTS.length,
    employees: employees.length,
    questions: created.size,
    attempts: attemptTotal,
    assessmentAttempts: assessmentHistory.assessmentAttempts,
    validations: validationCount,
    adminEmail,
    readiness,
  };
}
