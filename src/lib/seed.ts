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
 * judge seams as the queued Validation worker. The Conversation Question is seeded
 * twice on the time axis: eight historical pre-instrument Attempts stay unscored
 * (no backfill), then the instrument is authored as the next configuration version
 * and four later Attempts are scored through the protocol v3 path from committed
 * judge fixtures. No provider key, network, Python or token spend is needed.
 *
 * The seed is scoped to the demo Organization: it deletes and recreates only that
 * tenant's rows, so another Organization's data is never touched.
 */

import fs from "node:fs";
import path from "node:path";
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
import { uploadQuestionAsset } from "./question-assets";
import { artifactMimeTypeForFilename } from "./artifact-validation";
import { getObjectStorage } from "./storage";
import { conversationInstrumentDefaults } from "./conversation-instrument";
import { ensureAdminIdentity } from "./auth/identity";
import { loadEnv } from "./env";
import {
  loadConversationAssessmentFixtures,
  loadConversationReplays,
  loadFixtures,
  loadScoredConversationAttempts,
  type ConversationReplayFixture,
  type ScoredConversationAttemptBundle,
  type ScoredConversationAttemptFixture,
} from "./fixtures";
import type { AttemptFixture, ValidationFixture } from "./fixtures";
import { loadDeveloperMaterial } from "./developer-material";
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
import { createRecordedValidationSeams, recordedAgentRunner, recordedJudgeRun } from "./fixture-replay";
import {
  applyJudgeOutcome,
  beginJudging,
  finishSession,
  listSessionArtifacts,
  recordArtifact,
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
/**
 * The demo's original Conversation Question: its historical Attempts predate the
 * instrument, so the seed authors its rubric as a second configuration version.
 * Every other seeded Conversation Question is instrumented at creation.
 */
const LEGACY_CONVERSATION_KEY = "sales-northwind-client-brief";


const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** How many Sales employees took a Conversation before the instrument existed. */
const DEMO_PRE_INSTRUMENT_CONVERSATION_ATTEMPTS = 8;

/**
 * Where the scored, instrumented Conversation Attempts start in the Sales
 * employee list. The last eight accounts took the pre-instrument Attempts; the
 * four before them take the scored ones, which leaves the first eight as fresh
 * accounts for live demo runs and the test suites.
 */
const DEMO_SCORED_CONVERSATION_EMPLOYEE_OFFSET = 8;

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
  submission: string;
  /**
   * Files Out: generated Artifact filenames the examinee attaches to the
   * Submission, and/or uploaded files (already read from the Question directory).
   * The seed resolves/records the real Artifact ids so a file Submission is judged
   * exactly as a live one.
   */
  submissionAttachments?: {
    generated?: string[];
    files?: { filename: string; declaredMimeType: string; bytes: Uint8Array }[];
  };
  /** When the Session's finish lands on the demo's timeline (scripted clock). */
  finishedAt: number;
  /** Prefix for the per-Turn idempotency keys; unique per Attempt. */
  clientRequestPrefix: string;
  runner: ConversationAgentRunner;
}

/**
 * Drives one demo Conversation Attempt through the real engine (start → Turns →
 * Submission → finish) on a scripted clock, capturing any judge job the finish
 * dispatches. Shared by the historical unscored Attempts and the scored,
 * instrumented ones so the demo timeline is defined in one place; no queue,
 * provider or Python is touched.
 */
async function driveDemoConversationAttempt(
  args: DemoConversationAttemptArgs,
): Promise<{ judgeJobs: JudgeJobData[]; finishedClock: ReturnType<typeof seedClock> }> {
  const { organizationId, questionKey, employeeId, inputs, submission, submissionAttachments, finishedAt, clientRequestPrefix, runner } =
    args;
  const clock = seedClock(finishedAt - inputs.length * 90_000 - 60_000);
  const judgeJobs: JudgeJobData[] = [];
  const dispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      judgeJobs.push(data);
    },
  };
  const options = { clock: clock.clock, conversationAgentRunner: runner, judgeDispatcher: dispatcher };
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
  clock.advance(45_000);
  const attachmentIds: number[] = [];
  if (submissionAttachments !== undefined) {
    const sessionArtifacts = await listSessionArtifacts(organizationId, session.id);
    for (const filename of submissionAttachments.generated ?? []) {
      // Later generations replace earlier ones: the examinee attaches the latest
      // version of the deliverable, so match the most recently recorded Artifact.
      const match = [...sessionArtifacts]
        .reverse()
        .find((artifact) => artifact.kind === "generated" && artifact.filename.toLowerCase() === filename.toLowerCase());
      if (!match) {
        throw new Error(
          `The demo Submission declares the generated fix "${filename}", but the Session recorded no such Artifact.`,
        );
      }
      attachmentIds.push(match.id);
    }
    for (const file of submissionAttachments.files ?? []) {
      const recorded = await recordArtifact(
        organizationId,
        session.id,
        { filename: file.filename, declaredMimeType: file.declaredMimeType, bytes: file.bytes },
        options,
      );
      attachmentIds.push(recorded.id);
    }
  }
  await updateSubmission(
    organizationId,
    session.id,
    attachmentIds.length > 0 ? { text: submission, artifactIds: attachmentIds } : { text: submission },
    options,
  );
  clock.advance(5_000);
  await finishSession(organizationId, session.id, options);
  return { judgeJobs, finishedClock: clock };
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
      submission: CONVERSATION_SUBMISSIONS[index % CONVERSATION_SUBMISSIONS.length],
      finishedAt: now - 4 * DAY_MS - index * 17 * HOUR_MS,
      clientRequestPrefix: `seed-conversation-${employee.id}`,
      runner,
    });
    count += 1;
  }
  return count;
}

/**
 * Builds the protocol v3 judge run for one committed scored-Attempt fixture.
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
    const recorded = fixture.verdicts[field.key];
    if (!recorded) {
      throw new Error(
        `The scored-Attempt fixture "${fixture.label}" has no verdict for field "${field.key}".`,
      );
    }
    const verdict: ConversationFieldVerdict = { value: recorded.value, elicited: recorded.elicited };
    if (recorded.elicitReason !== undefined) verdict.elicitReason = recorded.elicitReason;
    if (recorded.evidence !== undefined) verdict.evidence = recorded.evidence;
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
 * the committed protocol v3 verdicts are applied through the same scoring path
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
  // Small Functions (Operations has eight employees) need the offset clamped so a
  // Question still receives its demo Attempts instead of silently receiving none.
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
    const submissionFiles = (fixture.submissionFiles ?? []).map((relative) => {
      const resolved = path.resolve(material.dir, relative);
      const inside = path.relative(path.resolve(material.dir), resolved);
      if (path.isAbsolute(inside) || inside.startsWith("..")) {
        throw new Error(`The scored-Attempt fixture "${fixture.label}" references a file outside the Question directory.`);
      }
      if (!fs.existsSync(resolved)) {
        throw new Error(`The scored-Attempt fixture "${fixture.label}" references missing file "${relative}".`);
      }
      const filename = path.basename(resolved);
      const declaredMimeType = artifactMimeTypeForFilename(filename);
      if (!declaredMimeType) {
        throw new Error(`The scored-Attempt fixture "${fixture.label}" attaches an unsupported file "${filename}".`);
      }
      return { filename, declaredMimeType, bytes: new Uint8Array(fs.readFileSync(resolved)) };
    });
    const hasSubmissionAttachments = (fixture.submissionArtifacts?.length ?? 0) > 0 || submissionFiles.length > 0;
    const { judgeJobs, finishedClock } = await driveDemoConversationAttempt({
      organizationId,
      questionKey: question.key,
      employeeId: employee.id,
      inputs: fixture.turns,
      submission: fixture.submission,
      ...(hasSubmissionAttachments
        ? {
            submissionAttachments: {
              ...(fixture.submissionArtifacts && fixture.submissionArtifacts.length > 0
                ? { generated: fixture.submissionArtifacts }
                : {}),
              ...(submissionFiles.length > 0 ? { files: submissionFiles } : {}),
            },
          }
        : {}),
      finishedAt,
      clientRequestPrefix: `seed-scored-conversation-${employee.id}`,
      runner,
    });
    const job = judgeJobs[0];
    if (!job) throw new Error(`Finishing the scored Conversation Attempt for ${employee.email} did not dispatch a judge job.`);
    const request = job.request as ConversationJudgeRequest;
    if (request.protocolVersion !== CONVERSATION_JUDGE_PROTOCOL_VERSION) {
      throw new Error(`The scored Conversation Attempt for ${employee.email} did not dispatch a protocol v3 job.`);
    }
    const judgeOptions = { clock: finishedClock.clock };
    await beginJudging(job.metadata, judgeOptions);
    await applyJudgeOutcome(job.metadata, conversationJudgeRunFor(fixture, request), judgeOptions);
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
    const seedFields = seed.fields.map((field, index) => ({ ...field, sortOrder: index }));
    // New Conversation Questions start with their own seed instrument
    // (questions/<key>/rubric.json, falling back to the default catalogue). The
    // demo's original Conversation Question keeps the historical two-phase dance
    // below: pre-instrument Attempts first, then the instrument as version 2.
    const conversationInstrument =
      seed.type === "conversation" && seedFields.length === 0 && seed.key !== LEGACY_CONVERSATION_KEY
        ? conversationInstrumentDefaults(seed.key)
        : null;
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
    const configuration =
      material && fileMaterialItems.length === 0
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
        dimensionWeights:
          seed.dimensionWeights ?? conversationInstrument?.dimensionWeights ?? defaultWeights(seed.type),
        capabilities: seed.capabilities,
        fields,
        options: seed.options,
        configuration,
      },
      {
        actor: SEED_CONFIGURATION_ACTOR,
        // The demo's historical Conversation Attempts were taken before the
        // instrument existed, so that one Question starts with the pre-instrument
        // configuration version (ADR-0036, no backfill). New Conversation
        // Questions are instrumented at creation from their own rubric file.
        skipConversationInstrument: seed.type === "conversation" && seed.key === LEGACY_CONVERSATION_KEY,
        useQuestionRubricCatalogue: seed.type === "conversation" && seed.key !== LEGACY_CONVERSATION_KEY,
      },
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
        configuration: configurationFromDeveloperMaterial(
          { type: seed.type, materials: "" },
          material,
          { materialAssetIds },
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
            "           then re-run npm run seed so the assets are written to the shared store.",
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
      // The demo's historical Conversation Attempts belong to the original
      // Conversation Question only: its replay fixture is a dedicated demo
      // transcript. New Conversation Questions have no invented Attempts; the
      // shared reference replay is evidence for their Validation, not Session data.
      if (seed.key !== LEGACY_CONVERSATION_KEY) continue;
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
      employees: seed.demoAttempts ? functionEmployees.slice(0, seed.demoAttempts) : functionEmployees,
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
    if (seed.type !== "conversation" || seed.key !== LEGACY_CONVERSATION_KEY) continue;
    const question = created.get(seed.key);
    if (!question) continue;
    const defaults = conversationInstrumentDefaults(seed.key);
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

  // Now that the instrument is authored and the v2 certificate is settled, seed
  // the demo's scored Conversation Attempts: real Sessions scored through the
  // protocol v3 path from committed judge fixtures. The earlier pre-instrument
  // Attempts above stay unscored — no backfill (ADR-0036).
  for (const seed of SEED_QUESTIONS) {
    if (seed.type !== "conversation") continue;
    const question = created.get(seed.key);
    if (!question) continue;
    const material = question.material;
    const replay = (loadConversationReplays() ?? []).find((entry) => entry.questionKey === seed.key);
    if (!material || !replay) continue; // No configuration/replay: no invented Conversation Attempts.
    const scoredFixtures = loadScoredConversationAttempts().find((entry) => entry.questionKey === seed.key);
    if (!scoredFixtures) {
      // Optional demo data: a Conversation Question with no committed
      // scored-Attempt fixture seeds with no invented Attempts.
      console.warn(`  No committed scored-Attempt fixture for ${seed.key}; seeding no demo Attempts.`);
      continue;
    }
    const functionEmployees = allEmployees.filter((employee) => employee.functionSlug === seed.functionSlug);
    attemptTotal += await seedScoredConversationAttempts({
      organizationId: organization.id,
      question,
      material,
      replay,
      employees: functionEmployees,
      fixtures: scoredFixtures,
      now,
    });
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
    validations: validationCount + instrumentedValidationCount,
    adminEmail,
    readiness,
  };
}
