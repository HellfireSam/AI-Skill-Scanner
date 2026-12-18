/**
 * Queued Ready/Validation integration test (ticket #14).
 *
 * Proves, against real Postgres and a real pg-boss queue, with **no provider key,
 * network or Python**:
 *
 * - Ready is derived per Question Type and carries the exact reason: an Open-Ended
 *   Prompt needs material, a settled passing Validation for the current config
 *   hash, material hash, Harness Profile version and model string; Multiple Choice
 *   needs only its answer key and applicable weights;
 * - a config, material, harness or model change makes the stored certificate stale
 *   and returns the Question to Not Ready with a reason;
 * - the Config View trigger queues the Validation rather than running it in the
 *   request: the POST returns 202 with a `queued` run, a second trigger conflicts,
 *   and the GET reports the in-flight state;
 * - the worker consumes the job, marks the run `running`, replays every Golden
 *   Answer through the injected harness/judge seams, and settles the run
 *   `passed`/`failed` with per-case results, hashes, harness version and model;
 * - a terminally failing run is recorded `failed` with its error instead of
 *   leaving the Question stuck in `queued`;
 * - archiving stops new Sessions without destroying recorded evidence.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL).
 *
 * Run with: npm run test:validation
 */
import { fullMarksFieldValue, shortOfFullMarksFieldValue } from "../src/lib/scoring-rules";
import type { FieldKind } from "../src/lib/types";
import { closeDb, getPool } from "../src/lib/db/client";
import { GET as getValidationRoute, POST as postValidationRoute } from "../src/app/api/questions/[key]/validate/route";
import { authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { startSession } from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../src/lib/judge";
import type { ConversationJudgeWorkerRun, ConversationJudgeRequest, JudgeWorkerRequest, JudgeWorkerRun } from "../src/lib/judge";
import { createLogger } from "../src/lib/logging";
import type { Provider, ProviderEvent } from "../src/lib/provider";
import { closeQueueClient } from "../src/lib/queue/client";
import { createQueueClient } from "../src/lib/queue";
import {
  VALIDATION_JOB,
  fixtureModeConversationJudgeRunner,
  sendValidationJob,
  registerValidationHandler,
  ensureValidationQueue,
} from "../src/lib/queue/validation";
import { checkReadiness } from "../src/lib/readiness";
import { getAssessment, getAssessmentWeights, updateAssessmentDraft } from "../src/lib/assessment-repository";
import { getPreviousValidationAtFingerprint } from "../src/lib/repository";
import {
  buildValidationDimensionRollup,
  conversationTurnFailures,
  conversationTurnNumberOf,
  referenceDrift,
  referenceScoreOfValidation,
} from "../src/lib/validation-report";
import { tokenEfficiencyTarget, weightedTotalFrom } from "../src/lib/scoring";
import {
  countAttempts,
  createQuestion,
  getLatestValidation,
  getLatestValidationRun,
  failStaleValidations,
  getQuestionByKey,
  getValidationById,
  insertQueuedValidation,
  insertValidation,
  settleValidation,
  updateQuestion,
} from "../src/lib/repository";
import { resolveValidationEffectiveWeights } from "../src/lib/validation-resolve";
import {
  legacyEffectiveWeights,
  validationWeightsStale,
  VALIDATION_WEIGHTS_INVALID_REASON,
  VALIDATION_WEIGHTS_NO_OWNER_REASON,
  VALIDATION_WEIGHTS_UNRESOLVED_REASON,
} from "../src/lib/validation-weights";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { FIXED_CONVERSATION_KEYS } from "../src/lib/conversation-fixed-rubrics";
import { loadConversationAssessmentFixtures, loadConversationReplays } from "../src/lib/fixtures";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { defaultWeights } from "../src/lib/question-config";
import { clearValidationsForQuestion, evaluateQuestionPipeline, validateQuestionPipeline } from "../src/lib/validation";
import type { ValidationFingerprint, ValidationRecord } from "../src/lib/types";
import { suite, assert, equal, database, sleep } from "../tests/harness/index";

suite("validation", async () => {


async function waitFor<T>(check: () => Promise<T | null>, timeoutMs: number, intervalMs = 250): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value !== null) return value;
    await sleep(intervalMs);
  }
  return null;
}

const BASE = "http://127.0.0.1:3100";

function requestWith(method: string, cookie: string | null): Request {
  const headers: Record<string, string> = { accept: "application/json", origin: BASE };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}/api/questions/probe/validate`, { method, headers });
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

async function expectNotReady(readiness: { status: string; reason: string }, message: string): Promise<void> {
  assert(readiness.status === "not_ready" && readiness.reason.length > 0, message);
}

/** A scripted Agent Under Test: one deterministic reply, no network. */
function scriptedProvider(): Provider {
  return {
    async *stream(request): AsyncIterable<ProviderEvent> {
      const output = "Recorded agent output.";
      yield { type: "token", text: output };
      yield {
        type: "done",
        output,
        usage: { input: 12, output: 4, total: 16 },
        model: request.model ?? "deepseek-flash",
        steps: 1,
        finishReason: "stop",
      };
    },
  };
}

// The judge seams for full marks / short of full marks derive from the canonical
// rule definition instead of re-coding each curve here (#206, ADR-0054).
function fullMarksValue(field: { kind: FieldKind; target: number }): number | boolean {
  return fullMarksFieldValue(field.kind, field.target);
}

function shortOfFullMarksValue(field: { kind: FieldKind; target: number }): number | boolean {
  return shortOfFullMarksFieldValue(field.kind, field.target);
}

/** A judge seam that returns full marks for every requested field, offline. */
function perfectJudge(request: JudgeWorkerRequest): Promise<JudgeWorkerRun> {
  const outputValues = Object.fromEntries(
    request.outputFields.map((field) => [
      field.key,
      { value: fullMarksValue(field), evidence: "recorded evidence" },
    ]),
  );
  const promptValues = Object.fromEntries(
    request.promptFields.map((field) => [
      field.key,
      { value: fullMarksValue(field), evidence: "recorded evidence" },
    ]),
  );
  return Promise.resolve({
    response: {
      protocolVersion: 2,
      ok: true,
      judged: request.agentOutputs.map((output) => ({
        run: output.run,
        outputValues,
        promptValues,
        judgeTokens: { input: 3, output: 3, total: 6 },
        judgeDurationMs: 1,
      })),
      warnings: [],
    },
    warnings: [],
    wallMs: 1,
    stderr: "",
  });
}

/**
 * A judge seam that gives Deliverable full marks and Prompting zero (#428): the
 * two dimension scores differ, so the resolved dimension weights move the
 * Reference Score away from both the per-field baseline and a flat mean.
 */
function outputFullPromptZeroJudge(request: JudgeWorkerRequest): Promise<JudgeWorkerRun> {
  const outputValues = Object.fromEntries(
    request.outputFields.map((field) => [field.key, { value: fullMarksValue(field), evidence: "recorded evidence" }]),
  );
  const promptValues = Object.fromEntries(
    request.promptFields.map((field) => [field.key, { value: shortOfFullMarksValue(field), evidence: "no" }]),
  );
  return Promise.resolve({
    response: {
      protocolVersion: 2,
      ok: true,
      judged: request.agentOutputs.map((output) => ({
        run: output.run,
        outputValues,
        promptValues,
        judgeTokens: { input: 1, output: 1, total: 2 },
      })),
      warnings: [],
    },
    warnings: [],
    wallMs: 1,
    stderr: "",
  });
}

/** A judge seam that misses full marks on every field, so Validation must fail. */
function failingJudge(request: JudgeWorkerRequest): Promise<JudgeWorkerRun> {
  const outputValues = Object.fromEntries(
    request.outputFields.map((field) => [field.key, { value: shortOfFullMarksValue(field), evidence: "no" }]),
  );
  const promptValues = Object.fromEntries(
    request.promptFields.map((field) => [field.key, { value: shortOfFullMarksValue(field), evidence: "no" }]),
  );
  return Promise.resolve({
    response: {
      protocolVersion: 2,
      ok: true,
      judged: request.agentOutputs.map((output) => ({
        run: output.run,
        outputValues,
        promptValues,
        judgeTokens: { input: 1, output: 1, total: 2 },
      })),
      warnings: [],
    },
    warnings: [],
    wallMs: 1,
    stderr: "",
  });
}

/** A judge seam that returns no judgement for any field, so the execution gate fails. */
function missingJudgementJudge(request: JudgeWorkerRequest): Promise<JudgeWorkerRun> {
  return Promise.resolve({
    response: {
      protocolVersion: 2,
      ok: true,
      judged: request.agentOutputs.map((output) => ({
        run: output.run,
        outputValues: {},
        promptValues: {},
        judgeTokens: { input: 1, output: 1, total: 2 },
      })),
      warnings: [],
    },
    warnings: [],
    wallMs: 1,
    stderr: "",
  });
}

/** The four inputs every queued run snapshots; keeps the test's literals short. */
function fingerprintOf(
  question: NonNullable<Awaited<ReturnType<typeof getQuestionByKey>>>,
  material: { materialHash: string; harness: { version: number; model: { id: string } } },
): ValidationFingerprint {
  return {
    configHash: question.configHash,
    materialHash: material.materialHash,
    harnessVersion: material.harness.version,
    modelId: material.harness.model.id,
  };
}

function queueRun(organizationId: number, questionId: number, fingerprint: ValidationFingerprint) {
  return insertQueuedValidation(organizationId, { questionId, ...fingerprint });
}

/**
 * The Validation dimension roll-up scores Token Efficiency against the resolved
 * Goal token usage (ADR-0044), not the Session token limit. Pure: no database.
 */
function testTokenGoalRollup(): void {
  console.log("Validation roll-up scores Token Efficiency against the Goal token usage (ADR-0044)");
  const weights = { output: 45, prompt: 45, token_efficiency: 10 };
  const goalRollup = buildValidationDimensionRollup({
    type: "conversation",
    weights,
    fields: [],
    promptFields: [],
    tokens: { input: 0, output: 0, total: 180 },
    tokenBudget: 90,
    tokenTarget: tokenEfficiencyTarget({ goalSessionTokens: 90, sessionTokenLimit: 12_000, goalRecorded: true }),
  });
  const goalTokenDimension = goalRollup.dimensions.find((dimension) => dimension.dimension === "token_efficiency");
  equal(
    goalTokenDimension?.score,
    50,
    "the roll-up's Token Efficiency uses the goal (180 of 90 goal tokens scores 50, not 100 against the cap)",
  );
  equal(
    goalTokenDimension?.measurement,
    "180 of 90 goal tokens (200% used)",
    "the roll-up measurement reads X of Y goal tokens (Z% used)",
  );
  equal(
    goalTokenDimension?.fullMarksRequires,
    "Use at most 90 target tokens across the replay.",
    "full marks requires using at most the goal number of tokens",
  );
  equal(
    goalRollup.weightedTotal,
    50,
    "the roll-up's weighted total carries the goal-scored Token Efficiency",
  );
  const fallbackRollup = buildValidationDimensionRollup({
    type: "conversation",
    weights,
    fields: [],
    promptFields: [],
    tokens: { input: 0, output: 0, total: 180 },
    tokenBudget: 12_000,
    tokenTarget: tokenEfficiencyTarget({ goalSessionTokens: 12_000, sessionTokenLimit: 12_000, goalRecorded: false }),
  });
  const fallbackTokenDimension = fallbackRollup.dimensions.find(
    (dimension) => dimension.dimension === "token_efficiency",
  );
  equal(
    fallbackTokenDimension?.measurement,
    "180 of 12,000 Session tokens (2% used)",
    "a Question with no recorded goal keeps the historic measurement wording",
  );
  equal(
    fallbackTokenDimension?.fullMarksRequires,
    "Use at most 12,000 target tokens across the replay.",
    "the full-marks line still states the resolved goal when it equals the cap",
  );
}

/** The retained pilot Conversation, which ships a committed Reference Conversation verdict fixture. */
const PILOT_CONVERSATION_KEY = "operations-fix-prioritisation-evidence";

/**
 * Fixture mode replays the committed Reference Conversation verdicts for the
 * Validation judge (#170). The offline acceptance stack has no Python judge and no
 * provider key, so an instrumented Conversation's certificate could never be
 * restored otherwise. A Question without a committed fixture must not invent one.
 */
async function testFixtureModeConversationJudgeReplay(): Promise<void> {
  console.log("Fixture mode replays the committed Conversation judge verdicts (#170)");
  const previousMode = process.env.PFE_PROVIDER_MODE;
  const setMode = (mode: string | undefined): void => {
    if (mode === undefined) delete process.env.PFE_PROVIDER_MODE;
    else process.env.PFE_PROVIDER_MODE = mode;
  };
  try {
    setMode(undefined);
    assert(
      fixtureModeConversationJudgeRunner(PILOT_CONVERSATION_KEY, "conversation", {}) === undefined,
      "live mode keeps the default (Python) Conversation judge",
    );
    setMode("fixture");
    const injected = fixtureModeConversationJudgeRunner(PILOT_CONVERSATION_KEY, "conversation", {});
    assert(
      injected !== undefined,
      "fixture mode injects the recorded judge for the pilot Conversation",
    );
    const run = await injected!({} as ConversationJudgeRequest);
    assert(
    run.response.protocolVersion === 4 || run.response.protocolVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION,
    "the recorded judge response is a readable Conversation verdict set (v4 evidence or v5)",
  );
    equal(run.response.ok, true, "the recorded judge response is a successful verdict");
    assert(
      Object.keys(run.response.fields ?? {}).length > 0,
      "the recorded judge response carries per-field verdicts",
    );
    assert(
      fixtureModeConversationJudgeRunner("no-such-question", "conversation", {}) === undefined,
      "a Conversation with no committed verdict fixture is never invented",
    );
    assert(
      fixtureModeConversationJudgeRunner(PILOT_CONVERSATION_KEY, "open_ended", {}) === undefined,
      "a non-Conversation Question keeps the Open-Ended judge path",
    );
    const injectedSeam = async (): Promise<ConversationJudgeWorkerRun> => ({
      response: { protocolVersion: CONVERSATION_JUDGE_PROTOCOL_VERSION, ok: false as const, error: "injected" },
      warnings: [],
      wallMs: 1,
      stderr: "",
    });
    assert(
      fixtureModeConversationJudgeRunner(PILOT_CONVERSATION_KEY, "conversation", {
        conversationJudgeRunner: injectedSeam,
      }) === injectedSeam,
      "an injected judge seam always wins over the recorded fixture replay",
    );
  } finally {
    setMode(previousMode);
  }
}

async function main(): Promise<void> {
  console.log("Queued Validation test");
  testTokenGoalRollup();
  await testFixtureModeConversationJudgeReplay();
  const { databaseName, summary } = await database("legacy");
  if (!databaseName.endsWith("_test")) {
    throw new Error(`Refusing to run against "${databaseName}": the database name must end in "_test".`);
  }
  console.log(`Validation test against database "${databaseName}"\n`);
  const organizationId = summary.organization.id;
  const adminIdentity = (await authenticateUser(
    DEFAULT_SEED_ADMIN_EMAIL,
    DEFAULT_SEED_ADMIN_PASSWORD,
  )) as AuthIdentity;
  const adminCookie = (await createSessionCookie(adminIdentity)).header;

  const salesQuestion = await getQuestionByKey(organizationId, "sales-northwind-risk-register");
  const conversationQuestion = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  const financeQuestion = await getQuestionByKey(organizationId, "finance-vendor-invoice-audit");
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  if (!salesQuestion || !financeQuestion || !mcQuestion || !conversationQuestion) {
    throw new Error("The seeded Questions are missing.");
  }
  const salesMaterial = loadDeveloperMaterial(salesQuestion.key).material;
  const financeMaterial = loadDeveloperMaterial(financeQuestion.key).material;
  const conversationMaterial = loadDeveloperMaterial(conversationQuestion.key).material;
  const conversationReplay = (loadConversationReplays() ?? []).find(
    (replay) => replay.questionKey === conversationQuestion.key,
  );
  if (!conversationMaterial || !conversationReplay) throw new Error("The seeded Conversation replay is missing.");
  const conversationAssessment = loadConversationAssessmentFixtures().find(
    (fixture) => fixture.questionKey === conversationQuestion.key && fixture.response !== undefined,
  );
  const conversationAssessmentResponse = conversationAssessment?.response;
  if (!conversationAssessmentResponse) throw new Error("The committed Conversation assessment fixture is missing.");
  // #287/#292: the loaded pipeline and the regenerated fixture both speak the fixed
  // five A1–A5 rubrics, and the committed verdicts elicit every one of them — the
  // certificate proves the real contract, not a synthesised one.
  equal(
    conversationQuestion.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the seeded Conversation instrument carries the fixed five Conversation rubrics",
  );
  equal(
    Object.keys(conversationAssessmentResponse.fields ?? {})
      .filter((key) => (conversationQuestion.fields.find((field) => field.key === key)?.dimension ?? "prompt") === "prompt"),
    [...FIXED_CONVERSATION_KEYS],
    "the committed reference-replay fixture judges the fixed five in order",
  );
  assert(
    FIXED_CONVERSATION_KEYS.every((key) => conversationAssessmentResponse.fields?.[key]?.elicited === true),
    "the committed Reference Conversation elicits every one of the fixed five rubrics",
  );
  const recordedConversationJudge = async () => ({
    response: conversationAssessmentResponse,
    warnings: [],
    wallMs: 1,
    stderr: "",
  });
  const recordedConversationRunner: ConversationAgentRunner = async ({ turnIndex }) => {
    const recorded = conversationReplay.turns[turnIndex];
    return {
      agentOutput: typeof recorded === "string" ? recorded : (recorded?.output ?? ""),
      tokens: { input: 40, output: 20, total: 60 },
      agentDurationMs: 100,
      model: conversationReplay.model,
    };
  };
  if (!salesMaterial || !financeMaterial) throw new Error("The seeded developer material is missing.");
  await getPool().query("DROP SCHEMA IF EXISTS pgboss CASCADE");
  // A realistic halted-replay message: a Turn whose spend crossed this Question's
  // own Session token limit. The limit comes from the seeded material, not a
  // literal that could drift away from the Question's harness.
  const haltedReason = `The replay passed the ${conversationMaterial.harness.limits.maxSessionTokens.toLocaleString()}-token Session token limit.`;

  console.log("Ready is derived per Question Type with the exact reason");
  const seeded = await getLatestValidation(organizationId, salesQuestion.id);
  assert(seeded !== null && seeded.status === "passed", "the seed ships a settled passing Validation");
  assert(
    seeded?.harnessVersion === salesMaterial.harness.version && seeded?.modelId === salesMaterial.harness.model.id,
    "the certificate records the Harness Profile version and model string",
  );
  const seededReady = checkReadiness(salesQuestion, seeded);
  assert(seededReady.status === "ready", "the seeded Open-Ended Question is Ready");
  assert(/validated/i.test(seededReady.reason), "the Ready reason names the last validation");

  await expectNotReady(checkReadiness(salesQuestion, null), "no stored Validation leaves the Question Not Ready");
  await expectNotReady(
    checkReadiness(salesQuestion, { ...(seeded as ValidationRecord), configHash: "stale" }),
    "a configuration change invalidates the certificate",
  );
  await expectNotReady(
    checkReadiness(salesQuestion, { ...(seeded as ValidationRecord), materialHash: "stale" }),
    "a developer-material change invalidates the certificate",
  );
  const harnessDrift = checkReadiness(salesQuestion, {
    ...(seeded as ValidationRecord),
    harnessVersion: (seeded?.harnessVersion ?? 0) + 1,
  });
  await expectNotReady(harnessDrift, "a Harness Profile version change invalidates the certificate");
  assert(/Harness Profile/.test(harnessDrift.reason), "the harness-drift reason names the Harness Profile");
  const modelDrift = checkReadiness(salesQuestion, { ...(seeded as ValidationRecord), modelId: "some-new-model" });
  await expectNotReady(modelDrift, "a provider model-string change invalidates the certificate");
  assert(/model string/.test(modelDrift.reason), "the model-drift reason names the model string");
  const failedCert = checkReadiness(salesQuestion, {
    ...(seeded as ValidationRecord),
    status: "failed",
    passed: false,
    error: "provider exploded",
  });
  await expectNotReady(failedCert, "a failed Validation leaves the Question Not Ready");
  assert(/provider exploded/.test(failedCert.reason), "a failed Validation surfaces its error");
  const inProgress = checkReadiness(salesQuestion, { ...(seeded as ValidationRecord), status: "queued" });
  await expectNotReady(inProgress, "an in-flight Validation is not treated as a certificate");
  const legacyHarness = checkReadiness(salesQuestion, { ...(seeded as ValidationRecord), harnessVersion: null });
  await expectNotReady(legacyHarness, "a certificate without a recorded Harness Profile version is not Ready");
  assert(/no Harness Profile version/.test(legacyHarness.reason), "the legacy-certificate reason is honest");
  const legacyModel = checkReadiness(salesQuestion, { ...(seeded as ValidationRecord), modelId: null });
  await expectNotReady(legacyModel, "a certificate without a recorded model string is not Ready");
  assert(/no provider model string/.test(legacyModel.reason), "the missing-model reason is honest");

  console.log("The Replay log can name the replayed Turn a Conversation run halted on");
  const turnCase = (overrides: {
    testCaseId: string;
    passed: boolean;
    error: string | null;
  }) => ({
    label: overrides.testCaseId,
    agentOutput: overrides.passed ? "draft" : null,
    fields: [],
    promptFields: [],
    tokens: null,
    model: null,
    ...overrides,
  });
  equal(
    conversationTurnFailures([
      turnCase({ testCaseId: "turn-1", passed: true, error: null }),
      // Deliberately out of Turn order: the helper must sort by Turn.
      turnCase({ testCaseId: "turn-3", passed: false, error: "Turn 3 failed: provider exploded" }),
      turnCase({ testCaseId: "turn-2", passed: false, error: haltedReason }),
      // A passed Turn with a warning-level message is not a failed Turn.
      turnCase({ testCaseId: "turn-4", passed: true, error: "a warning on a passing Turn" }),
      turnCase({ testCaseId: "reference-assessment", passed: false, error: "the judge exploded" }),
    ]),
    [
      { turn: 2, message: haltedReason },
      { turn: 3, message: "Turn 3 failed: provider exploded" },
    ],
    "only failed replayed Turns are reported, in Turn order",
  );
  equal(conversationTurnFailures([]), [], "a certificate with no replayed Turns carries no Turn failure");
  equal(conversationTurnNumberOf("turn-7"), 7, "a replayed Turn id resolves to its Turn number");
  equal(conversationTurnNumberOf("reference-assessment"), null, "the assessment case is not a replayed Turn");

  const mcReady = checkReadiness(mcQuestion, null);
  assert(mcReady.status === "ready", "a complete Multiple Choice answer key is Ready without Validation");

  const noKey = await createQuestion(organizationId, {
    key: "validation-no-answer-key",
    functionId: mcQuestion.functionId,
    title: "Validation answer-key probe",
    type: "multiple_choice",
    statement: "No correct option.",
    desiredAnswer: "",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "No", isCorrect: false },
      { label: "B", text: "Still no", isCorrect: false },
    ],
  });
  await expectNotReady(checkReadiness(noKey, null), "Multiple Choice without a correct option is Not Ready");

  console.log("Archiving stops new Sessions without destroying evidence");
  const attemptsBeforeArchive = await countAttempts(organizationId, mcQuestion.id);
  const archived = await updateQuestion(organizationId, mcQuestion.key, { archived: true });
  assert(archived.archived === true, "the admin can archive a Question");
  await expectNotReady(checkReadiness(archived, null), "an archived Question is Not Ready");
  let archivedStart: SessionEngineError | null = null;
  try {
    await startSession(organizationId, { questionKey: mcQuestion.key, origin: "preview" });
  } catch (error) {
    if (error instanceof SessionEngineError && error.code === "NOT_READY") archivedStart = error;
  }
  assert(archivedStart !== null && /Archived/.test(archivedStart.message), "starting an archived Question returns NOT_READY with the archive reason");
  await updateQuestion(organizationId, mcQuestion.key, { archived: false });
  assert(
    (await countAttempts(organizationId, mcQuestion.id)) === attemptsBeforeArchive,
    "archiving and restoring preserves the recorded Attempts",
  );
  assert((await getLatestValidation(organizationId, salesQuestion.id)) !== null, "archiving never touches stored Validations");

  const logger = createLogger({ component: "validation-test" }, { level: "error" });

  console.log("A run whose worker job is lost is reconciled by the stale sweep");
  const staleRun = await queueRun(organizationId, financeQuestion.id, fingerprintOf(financeQuestion, financeMaterial));
  const staleSwept = await failStaleValidations(new Date(Date.now() + 60_000).toISOString());
  assert(staleSwept >= 1, "the sweep finds an in-flight run past its timeout");
  const staleRecord = await getValidationById(organizationId, staleRun.id);
  assert(staleRecord?.status === "failed", "the stale run is recorded failed");
  assert(/timed out/.test(staleRecord?.error ?? ""), "the stale failure explains that the run timed out");

  console.log("A terminally failing run is recorded failed, not left queued");
  await clearValidationsForQuestion(organizationId, financeQuestion.id);
  const failureBoss = createQueueClient({ applicationName: "pfe-validation-failure-test" });
  failureBoss.on("error", (error: unknown) => console.error("pg-boss error", error));
  try {
    await failureBoss.start();
    await ensureValidationQueue(failureBoss, { retryLimit: 0, retryDelaySeconds: 0 });
    await registerValidationHandler(failureBoss, logger, {
      retryLimit: 0,
      retryDelaySeconds: 0,
      runner: async () => {
        throw new Error("judging pipeline exploded");
      },
    });
    const failureRun = await queueRun(
      organizationId,
      financeQuestion.id,
      fingerprintOf(financeQuestion, financeMaterial),
    );
    await sendValidationJob(failureBoss, {
      validationId: failureRun.id,
      organizationId,
      questionId: financeQuestion.id,
      questionKey: financeQuestion.key,
    });
    const failedRecord = await waitFor(async () => {
      const run = await getValidationById(organizationId, failureRun.id);
      return run && run.status === "failed" ? run : null;
    }, 30_000);
    assert(failedRecord !== null, "the worker settles a terminally failing run");
    assert(/judging pipeline exploded/.test(failedRecord?.error ?? ""), "the terminal failure records its error");
    const failedReadiness = checkReadiness(financeQuestion, await getLatestValidation(organizationId, financeQuestion.id));
    await expectNotReady(failedReadiness, "the Question is Not Ready after a failed Validation");
  } finally {
    await failureBoss.stop({ close: true, graceful: true, timeout: 15_000 }).catch(() => undefined);
  }
  await getPool().query("DROP SCHEMA IF EXISTS pgboss CASCADE");

  console.log("A queued run replays the Golden Answer through the worker and turns the Question Ready");
  const boss = createQueueClient({ applicationName: "pfe-validation-test" });
  boss.on("error", (error: unknown) => console.error("pg-boss error", error));
  try {
    await boss.start();
    await ensureValidationQueue(boss);
    const queue = await boss.getQueue(VALIDATION_JOB);
    assert(queue?.deadLetter !== null && queue?.deadLetter !== undefined, "the validation queue has a dead letter queue");
    assert(queue?.retryLimit === 1, "the validation queue retries a failed job once");

    const material = financeMaterial;
    const queuedRun = await queueRun(
      organizationId,
      financeQuestion.id,
      fingerprintOf(financeQuestion, financeMaterial),
    );
    await sendValidationJob(boss, {
      validationId: queuedRun.id,
      organizationId,
      questionId: financeQuestion.id,
      questionKey: financeQuestion.key,
    });
    await registerValidationHandler(boss, logger, {
      runOptions: {
        provider: scriptedProvider(),
        judgeRunner: perfectJudge,
        conversationRunner: recordedConversationRunner,
        conversationJudgeRunner: recordedConversationJudge,
      },
    });
    const settled = await waitFor(async () => {
      const run = await getValidationById(organizationId, queuedRun.id);
      return run && (run.status === "passed" || run.status === "failed") ? run : null;
    }, 60_000);
    assert(settled !== null && settled.status === "passed", "the worker runs the queued Validation and it passes");
    // #428: the queued settle path propagates the owning Assessment's resolved
    // effective weights (which differ from the Question's stored columns).
    const financeAssessment = await getAssessmentWeights(financeQuestion.ownerAssessmentId!, organizationId);
    assert(
      settled?.effectiveWeights?.source === "assessment" &&
        settled.effectiveWeights.assessmentId === financeQuestion.ownerAssessmentId,
      "the queued settle path records the owning Assessment as the weights source",
    );
    assert(
      JSON.stringify(settled?.effectiveWeights?.weights) === JSON.stringify(financeAssessment?.weights),
      "the queued settle path records the owning Assessment's current dimension weights",
    );
    assert(
      JSON.stringify(settled?.effectiveWeights?.weights) !== JSON.stringify(financeQuestion.dimensionWeights),
      "the queued result uses the Assessment weights rather than the Question's stored weights",
    );
    equal(settled?.results[0]?.dimensionRollup?.map((dimension) => dimension.weight), [45, 45, 10], "the Single prompt dimension roll-up uses the Assessment split");
    equal(settled?.results.length, material.manifest.testCases.length, "every Test Case is recorded");
    assert(
      settled?.results.every(
        (result) =>
          result.replayInput?.testCaseInput ===
            material.manifest.testCases.find((testCase) => testCase.id === result.testCaseId)?.input &&
          result.replayInput?.referenceAnswer ===
            material.manifest.testCases.find((testCase) => testCase.id === result.testCaseId)?.goldenAnswer,
      ) === true,
      "each stored case snapshots the Test Case input and Reference Answer it replayed (#118)",
    );
    assert(settled?.results.every((result) => result.passed) === true, "every per-case result passes the execution gate");
    assert(
      settled?.results.every((result) => typeof result.referenceScore === "number") === true,
      "every per-case Reference Score is recorded",
    );
    assert(
      referenceScoreOfValidation(settled ?? null) === 100,
      "a full-marks Reference Answer records a Reference Score of 100",
    );
    assert(settled?.results.every((result) => result.fields.length > 0) === true, "per-case output field evidence is stored");
    assert(settled?.results.every((result) => Boolean(result.model)) === true, "the provider model string is recorded per case");
    assert(settled?.harnessVersion === material.harness.version, "the run stores the Harness Profile version");
    assert(settled?.modelId === material.harness.model.id, "the run stores the model string");
    assert(
      settled?.configHash.length === 64 && settled?.materialHash === financeQuestion.material?.materialHash,
      "the run stores the configuration and material hashes",
    );
    assert(
      settled?.configurationVersion === financeQuestion.configurationVersion &&
        settled?.harnessHash === financeQuestion.material?.harnessHash,
      "the run stores the configuration version and harness hash",
    );
    const readyAfter = checkReadiness(financeQuestion, await getLatestValidation(organizationId, financeQuestion.id));
    assert(readyAfter.status === "ready", "the passed queued Validation makes the Question Ready");

    console.log("The Config View trigger queues rather than runs Validation");
    await clearValidationsForQuestion(organizationId, salesQuestion.id);
    const firstTrigger = await postValidationRoute(requestWith("POST", adminCookie), {
      params: Promise.resolve({ key: salesQuestion.key }),
    });
    const queuedBody = await body<{ ok: boolean; status: string; validation: ValidationRecord }>(firstTrigger);
    assert(firstTrigger.status === 202 && queuedBody.ok === true, "an admin trigger returns 202 Accepted");
    assert(queuedBody.validation.status === "queued", "the trigger inserts a queued run, not a result");
    const secondTrigger = await postValidationRoute(requestWith("POST", adminCookie), {
      params: Promise.resolve({ key: salesQuestion.key }),
    });
    const secondBody = await body<{ code?: string }>(secondTrigger);
    assert(secondTrigger.status === 409 && secondBody.code === "VALIDATION_IN_FLIGHT", "a second trigger while queued is a 409 conflict");

    const statusRead = await getValidationRoute(requestWith("GET", adminCookie), {
      params: Promise.resolve({ key: salesQuestion.key }),
    });
    const statusBody = await body<{
      ok: boolean;
      run: ValidationRecord;
      readiness: { status: string; reason: string };
    }>(statusRead);
    assert(statusRead.status === 200 && statusBody.run.status === "queued", "the Config View can read the in-flight run");
    assert(
      statusBody.readiness.reason === "Not validated — run validation in the Config View.",
      "the poll keeps the exact readiness reason (the run state is reported separately)",
    );

    const routeSettled = await waitFor(async () => {
      const run = await getLatestValidationRun(organizationId, salesQuestion.id);
      return run && (run.status === "passed" || run.status === "failed") ? run : null;
    }, 60_000);
    assert(routeSettled?.status === "passed", "the worker settles the admin-triggered run");
    assert(
      (await getLatestValidation(organizationId, salesQuestion.id))?.status === "passed",
      "the settled run becomes the latest certificate",
    );

    console.log("A queued Conversation run replays the Golden Script and turns the Question Ready");
    await clearValidationsForQuestion(organizationId, conversationQuestion.id);
    await expectNotReady(
      checkReadiness(conversationQuestion, await getLatestValidation(organizationId, conversationQuestion.id)),
      "without a certificate the Conversation is Not Ready",
    );
    const conversationTrigger = await postValidationRoute(requestWith("POST", adminCookie), {
      params: Promise.resolve({ key: conversationQuestion.key }),
    });
    const conversationQueued = await body<{ ok: boolean; status: string; validation: ValidationRecord }>(
      conversationTrigger,
    );
    assert(
      conversationTrigger.status === 202 && conversationQueued.ok && conversationQueued.status === "queued",
      "the Conversation Validation is queued, not run in the request",
    );
    const conversationSettled = await waitFor(async () => {
      const run = await getValidationById(organizationId, conversationQueued.validation.id);
      return run && (run.status === "passed" || run.status === "failed") ? run : null;
    }, 60_000);
    assert(conversationSettled?.status === "passed", "the worker replays the Golden Script and the run passes");
    const conversationAssessment = await getAssessmentWeights(conversationQuestion.ownerAssessmentId!, organizationId);
    assert(
      conversationSettled?.effectiveWeights?.source === "assessment" &&
        JSON.stringify(conversationSettled.effectiveWeights.weights) === JSON.stringify(conversationAssessment?.weights),
      "the queued Conversation settle path records the owning Assessment's effective weights",
    );
    const replayTurns = conversationSettled?.results.filter((result) => result.testCaseId.startsWith("turn-")) ?? [];
    equal(
      replayTurns.length,
      conversationMaterial.goldenScript?.turns.length ?? -1,
      "every Golden Script Turn is recorded as a replay case",
    );
    assert(
      replayTurns.every((result) => Boolean(result.model)) === true,
      "the replay records the provider model per Turn",
    );
    assert(
      conversationSettled?.harnessVersion === conversationQuestion.material?.harness.version &&
        conversationSettled?.modelId === conversationMaterial.harness.model.id,
      "the Conversation certificate stores the harness version and model string",
    );
    assert(
      (conversationSettled?.results.some((result) => result.testCaseId === "reference-assessment") ?? false),
      "the certificate stores the Reference Conversation assessment case",
    );
    assert(
      conversationSettled?.expectations !== null &&
        conversationSettled?.expectations?.completeWithinLimits === true &&
        conversationSettled?.expectations?.noGuardrailBlock === true,
      "the certificate stores the derived Golden Script expectations",
    );
    equal(
      replayTurns.every((result) => typeof result.agentOutput === "string") === true,
      true,
      "every replay Turn records its agent output",
    );
    // #129: the certificate stores the interleaved replay and the dimension roll-up.
    const assessmentCase = conversationSettled?.results.find(
      (result) => result.testCaseId === "reference-assessment",
    );
    const scriptTurnCount = conversationMaterial.goldenScript?.turns.length ?? 0;
    equal(
      assessmentCase?.replayTurns?.filter((entry) => entry.role === "examinee").length,
      scriptTurnCount,
      "the certificate stores every examinee Turn of the replay log",
    );
    equal(
      assessmentCase?.replayTurns?.filter((entry) => entry.role === "agent").length,
      scriptTurnCount,
      "the certificate stores the Agent reply to every examinee Turn",
    );
    assert(
      (assessmentCase?.replayTurns ?? []).every(
        (entry, index) => entry.role === (index % 2 === 0 ? "examinee" : "agent"),
      ),
      "the stored replay log interleaves examinee and Agent entries",
    );
    equal(
      assessmentCase?.dimensionRollup?.length,
      3,
      "the Conversation certificate stores the three-dimension roll-up",
    );
    const storedTokenRollup = assessmentCase?.dimensionRollup?.find(
      (dimension) => dimension.dimension === "token_efficiency",
    );
    const expectedGoal = conversationMaterial.harness.limits.maxSessionTokens;
    equal(
      storedTokenRollup?.fullMarksRequires,
      `Use at most ${expectedGoal.toLocaleString()} target tokens across the replay.`,
      "the stored certificate states full marks requires at most the resolved goal number of tokens",
    );
    assert(
      storedTokenRollup?.measurement.includes("Session tokens") === true,
      "a seeded Question with no recorded goal keeps the historic measurement wording (parity-preserving)",
    );
    assert(
      typeof assessmentCase?.weightedTotal === "number",
      "the Conversation certificate stores the weighted total",
    );
    assert(
      (assessmentCase?.agentOutput ?? "") ===
        (replayTurns[replayTurns.length - 1]?.agentOutput ?? "") &&
        (assessmentCase?.agentOutput ?? "").length > 0,
      "the stored replay records the replayed final reply as the judged deliverable (#145)",
    );
    const conversationReady = checkReadiness(
      conversationQuestion,
      await getLatestValidation(organizationId, conversationQuestion.id),
    );
    assert(conversationReady.status === "ready", "the passed Golden Script replay makes the Conversation Ready");

    // A Conversation run that halts during the replay (here, the Session token
    // limit) never reaches the judge, so its failed certificate records no judge
    // identity. The failure is the reason the operator needs, not a request to
    // revalidate for a judge the run never called.
    console.log("A failed Conversation run reports its failure, not a missing judge identity");
    const haltedConversation: ValidationRecord = {
      ...(conversationSettled as ValidationRecord),
      status: "failed",
      passed: false,
      error: haltedReason,
      results: (conversationSettled?.results ?? []).filter((result) => result.judge === undefined),
    };
    const haltedReadiness = checkReadiness(conversationQuestion, haltedConversation);
    await expectNotReady(haltedReadiness, "a Conversation run that halted before judging is Not Ready");
    assert(
      haltedReadiness.reason.includes("Validation failed") &&
        haltedReadiness.reason.includes(haltedReason),
      `a halted Conversation run reports its stored failure (got: ${haltedReadiness.reason})`,
    );
    assert(
      !haltedReadiness.reason.includes("judge identity"),
      "a failed run is not reported as a missing judge identity",
    );

    console.log("Route guards and clear errors");
    const mcTrigger = await postValidationRoute(requestWith("POST", adminCookie), {
      params: Promise.resolve({ key: mcQuestion.key }),
    });
    assert(mcTrigger.status === 422 && (await body(mcTrigger)).code === "VALIDATION_NOT_APPLICABLE", "Multiple Choice is not validatable");
    await updateQuestion(organizationId, salesQuestion.key, { archived: true });
    const archivedTrigger = await postValidationRoute(requestWith("POST", adminCookie), {
      params: Promise.resolve({ key: salesQuestion.key }),
    });
    assert(archivedTrigger.status === 409 && (await body(archivedTrigger)).code === "QUESTION_ARCHIVED", "an archived Question refuses validation");
    await updateQuestion(organizationId, salesQuestion.key, { archived: false });
    const noMaterialQuestion = await createQuestion(organizationId, {
      key: "validation-no-material-probe",
      functionId: salesQuestion.functionId,
      title: "Validation no-material probe",
      type: "open_ended",
      statement: "No developer material.",
      desiredAnswer: "",
      timeLimitSeconds: 60,
      nRuns: 1,
      dimensionWeights: defaultWeights("open_ended"),
      fields: [],
    });
    const blockedTrigger = await postValidationRoute(requestWith("POST", adminCookie), {
      params: Promise.resolve({ key: noMaterialQuestion.key }),
    });
    const blockedBody = await body<{ code?: string; error?: string }>(blockedTrigger);
    assert(blockedTrigger.status === 409 && blockedBody.code === "VALIDATION_BLOCKED", "missing developer material blocks validation with a reason");
    assert((blockedBody.error ?? "").length > 0, "the blocked response carries the reason");

    console.log("A low Reference Score passes the execution gate; a missing judgement fails it");
    const lowScoreOutcome = await evaluateQuestionPipeline(salesQuestion, {
      provider: scriptedProvider(),
      judgeRunner: failingJudge,
    });
    assert(
      lowScoreOutcome.passed === true,
      "a legitimate replay that scores well below full marks still passes the execution gate",
    );
    assert(
      lowScoreOutcome.results.every(
        (result) => typeof result.referenceScore === "number" && result.referenceScore < 100,
      ),
      "the low Reference Answer score is recorded per Test Case",
    );
    const lowScoreRun = await queueRun(organizationId, salesQuestion.id, lowScoreOutcome);
    await settleValidation(organizationId, lowScoreRun.id, lowScoreOutcome);
    const lowScoreSettled = await getValidationById(organizationId, lowScoreRun.id);
    assert(lowScoreSettled?.status === "passed", "the low-scoring replay settles passed");
    assert(
      checkReadiness(salesQuestion, await getLatestValidation(organizationId, salesQuestion.id)).status === "ready",
      "a low Reference Score leaves the Question Ready",
    );
    const previousAtFingerprint = await getPreviousValidationAtFingerprint(organizationId, lowScoreSettled!);
    const drift = referenceDrift(lowScoreSettled!, previousAtFingerprint);
    assert(
      drift !== null && drift.previousScore > drift.currentScore && drift.delta < 0,
      "a moved Reference Score against the previous run at the same configuration produces a drift flag",
    );

    const missingOutcome = await evaluateQuestionPipeline(salesQuestion, {
      provider: scriptedProvider(),
      judgeRunner: missingJudgementJudge,
    });
    assert(missingOutcome.passed === false, "a replay with a missing judgement fails the execution gate");
    assert(
      missingOutcome.results.some((result) => (result.error ?? "").includes("No judgement returned")),
      "the failure names the rubric field with no judgement",
    );
    const missingRun = await queueRun(organizationId, salesQuestion.id, missingOutcome);
    await settleValidation(organizationId, missingRun.id, missingOutcome);
    const failedSettled = await getValidationById(organizationId, missingRun.id);
    assert(failedSettled?.status === "failed" && failedSettled.passed === false, "the missing-judgement replay settles as failed");
    assert(
      failedSettled?.error === missingOutcome.error,
      `the settled run keeps the replay's failure reason (got: ${failedSettled?.error ?? "null"})`,
    );
    const failedOutcomeReadiness = checkReadiness(
      salesQuestion,
      await getLatestValidation(organizationId, salesQuestion.id),
    );
    await expectNotReady(
      failedOutcomeReadiness,
      "a failed certificate leaves the Question Not Ready",
    );
    assert(
      failedOutcomeReadiness.reason.includes("Validation failed") &&
        failedOutcomeReadiness.reason.includes(missingOutcome.error ?? "no reason"),
      `the Not Ready reason is the stored replay failure (got: ${failedOutcomeReadiness.reason})`,
    );

    console.log("Validation computes its Reference Score and roll-up from the owning Assessment's weights (#428)");
    const salesOwnerId = salesQuestion.ownerAssessmentId!;
    const originalSalesAssessment = await getAssessment(organizationId, salesOwnerId);
    const originalSalesWeights = originalSalesAssessment!.weights;
    const changedSalesWeights = { output: 80, prompt: 10, token_efficiency: 10 };
    try {
      await updateAssessmentDraft(organizationId, salesOwnerId, { weights: changedSalesWeights });
      const refreshedSales = await getQuestionByKey(organizationId, salesQuestion.key);
      if (!refreshedSales) throw new Error("The seeded sales Question disappeared.");
      const weightedSingle = await validateQuestionPipeline(organizationId, refreshedSales, {
        provider: scriptedProvider(),
        judgeRunner: outputFullPromptZeroJudge,
      });
      const singleResult = weightedSingle.results[0];
      assert(
        weightedSingle.effectiveWeights?.source === "assessment" &&
          weightedSingle.effectiveWeights.assessmentId === salesOwnerId &&
          JSON.stringify(weightedSingle.effectiveWeights.weights) === JSON.stringify(changedSalesWeights),
        "Single prompt Validation records the owning Assessment's current weights and source",
      );
      equal(
        singleResult?.referenceScore,
        88.9,
        "the Reference Score combines the Deliverable (100) and Prompting (0) dimensions by the Assessment's 80/10 split (not the per-field 66.7 baseline)",
      );
      equal(
        singleResult?.dimensionRollup?.map((dimension) => dimension.weight),
        [80, 10, 10],
        "the Single prompt dimension roll-up uses the Assessment's weights",
      );
      const expectedSingleTotal = weightedTotalFrom(
        (singleResult?.dimensionRollup ?? []).map((dimension) => ({
          dimension: dimension.dimension,
          label: dimension.label,
          score: dimension.score,
          weight: dimension.weight,
          applicable: dimension.score !== null && dimension.weight > 0,
          basis: dimension.measurement,
        })),
      );
      equal(
        singleResult?.weightedTotal,
        expectedSingleTotal,
        "the Single prompt weighted total uses the resolved weights and includes Token Efficiency",
      );
      assert(
        singleResult?.weightedTotal !== singleResult?.referenceScore,
        "Token Efficiency is in the dimension roll-up total but outside the Reference Score",
      );

      const storedSingle = await getLatestValidation(organizationId, refreshedSales.id);
      assert(
        storedSingle?.effectiveWeights?.source === "assessment" &&
          storedSingle.effectiveWeights.assessmentId === salesOwnerId &&
          JSON.stringify(storedSingle.effectiveWeights.weights) === JSON.stringify(changedSalesWeights) &&
          typeof storedSingle.effectiveWeights.resolvedAt === "string",
        "the stored Validation persists the effective weights, source and resolution time",
      );
      assert(
        !validationWeightsStale(storedSingle?.effectiveWeights, changedSalesWeights),
        "matching Assessment weights show no stale marker",
      );
      const readinessBeforeDrift = checkReadiness(refreshedSales, storedSingle);
      equal(readinessBeforeDrift.status, "ready", "the weighted Validation makes the Question Ready");
      const storedResultsBeforeDrift = JSON.stringify(storedSingle?.results);
      const driftedSalesWeights = { output: 40, prompt: 50, token_efficiency: 10 };
      await updateAssessmentDraft(organizationId, salesOwnerId, { weights: driftedSalesWeights });
      const storedAfterDrift = await getLatestValidation(organizationId, refreshedSales.id);
      assert(
        storedAfterDrift?.id === storedSingle?.id &&
          JSON.stringify(storedAfterDrift?.results) === storedResultsBeforeDrift,
        "changing the Assessment's weights never rewrites the stored Validation result",
      );
      assert(
        JSON.stringify(storedAfterDrift?.effectiveWeights?.weights) === JSON.stringify(changedSalesWeights),
        "the stored effective weights still name what the Result used",
      );
      assert(
        validationWeightsStale(storedAfterDrift?.effectiveWeights, driftedSalesWeights),
        "the stale marker appears when the Assessment's current weights differ from the stored/used weights",
      );
      equal(
        checkReadiness(refreshedSales, storedAfterDrift).status,
        readinessBeforeDrift.status,
        "Assessment weight drift does not change the Question's Ready status",
      );
      equal(
        referenceScoreOfValidation(storedAfterDrift),
        referenceScoreOfValidation(storedSingle),
        "Assessment weight drift does not change the historical Reference Score",
      );

      console.log("A Question with no owning Assessment falls back explicitly (#428)");
      const noOwnerOutcome = await evaluateQuestionPipeline(
        { ...refreshedSales, ownerAssessmentId: null },
        { provider: scriptedProvider(), judgeRunner: perfectJudge },
      );
      assert(
        noOwnerOutcome.effectiveWeights?.source === "question" &&
          noOwnerOutcome.effectiveWeights.assessmentId === null &&
          noOwnerOutcome.effectiveWeights.reason === VALIDATION_WEIGHTS_NO_OWNER_REASON &&
          JSON.stringify(noOwnerOutcome.effectiveWeights.weights) ===
            JSON.stringify(refreshedSales.dimensionWeights),
        "a Question with no owning Assessment uses its stored weights with the explicit no-owner reason",
      );
      const unresolvedWeights = await resolveValidationEffectiveWeights({
        question: refreshedSales,
        organizationId,
        resolvedAt: "2026-12-17T00:00:00.000Z",
        lookupAssessment: async () => null,
      });
      assert(
        unresolvedWeights?.source === "question" &&
          unresolvedWeights.reason === VALIDATION_WEIGHTS_UNRESOLVED_REASON &&
          JSON.stringify(unresolvedWeights.weights) === JSON.stringify(refreshedSales.dimensionWeights),
        "an unresolvable owning Assessment falls back with the explicit unresolved reason",
      );
      const invalidWeights = await resolveValidationEffectiveWeights({
        question: refreshedSales,
        organizationId,
        resolvedAt: "2026-12-17T00:00:00.000Z",
        lookupAssessment: async () => ({ id: salesOwnerId, weights: { output: 10, prompt: 10, token_efficiency: 10 } }),
      });
      assert(
        invalidWeights?.source === "question" && invalidWeights.reason === VALIDATION_WEIGHTS_INVALID_REASON,
        "an invalid Assessment split falls back with the explicit incomplete-weights reason",
      );

      console.log("Legacy Validation records read with the Question's recorded weights and keep their stored score (#428)");
      const legacyOutcomeResults = (singleResult ? [singleResult] : []).map((result) => ({
        ...result,
        referenceScore: 55,
        dimensionRollup: undefined,
        weightedTotal: undefined,
      }));
      const legacyRecord = await insertValidation(organizationId, {
        questionId: refreshedSales.id,
        configHash: refreshedSales.configHash,
        materialHash: refreshedSales.material?.materialHash ?? "",
        harnessVersion: refreshedSales.material?.harness.version ?? null,
        modelId: refreshedSales.material?.harness.model.id ?? null,
        configurationVersion: refreshedSales.configurationVersion,
        harnessHash: refreshedSales.material?.harnessHash ?? null,
        passed: true,
        results: legacyOutcomeResults,
        error: null,
        expectations: null,
      });
      const legacyRead = await getValidationById(organizationId, legacyRecord.id);
      assert(
        legacyRead?.effectiveWeights?.legacy === true &&
          legacyRead.effectiveWeights.source === "question" &&
          JSON.stringify(legacyRead.effectiveWeights.weights) === JSON.stringify(refreshedSales.dimensionWeights),
        "a legacy record with no stored effective weights reads with the Question's recorded weights",
      );
      equal(
        referenceScoreOfValidation(legacyRead),
        55,
        "a legacy record's stored Reference Score is historical truth and is not recomputed with new weights",
      );
      assert(legacyEffectiveWeights(null) === null, "a legacy record with no recorded weights reads as unknown");
    } finally {
      await updateAssessmentDraft(organizationId, salesOwnerId, { weights: originalSalesWeights });
    }

    console.log("Conversation Validation uses the owning Assessment's weights for the Reference Score and roll-up (#428)");
    const conversationOwnerId = conversationQuestion.ownerAssessmentId!;
    const originalConversationWeights = (await getAssessmentWeights(conversationOwnerId, organizationId))!.weights;
    const changedConversationWeights = { output: 20, prompt: 70, token_efficiency: 10 };
    try {
      await updateAssessmentDraft(organizationId, conversationOwnerId, { weights: changedConversationWeights });
      const refreshedConversation = await getQuestionByKey(organizationId, conversationQuestion.key);
      if (!refreshedConversation) throw new Error("The seeded Conversation Question disappeared.");
      const mixedFields = { ...(conversationAssessmentResponse.fields ?? {}) };
      for (const field of conversationQuestion.fields) {
        if (field.dimension !== "prompt") continue;
        const verdict = mixedFields[field.key];
        if (!verdict) continue;
        mixedFields[field.key] = { ...verdict, elicited: true, value: false };
      }
      const weightedConversation = await validateQuestionPipeline(organizationId, refreshedConversation, {
        conversationRunner: recordedConversationRunner,
        conversationJudgeRunner: async () => ({
          response: { ...conversationAssessmentResponse, fields: mixedFields },
          warnings: [],
          wallMs: 1,
          stderr: "",
        }),
      });
      assert(
        weightedConversation.effectiveWeights?.source === "assessment" &&
          weightedConversation.effectiveWeights.assessmentId === conversationOwnerId &&
          JSON.stringify(weightedConversation.effectiveWeights.weights) === JSON.stringify(changedConversationWeights),
        "Conversation Validation records the owning Assessment's current weights and source",
      );
      const conversationCase = weightedConversation.results.find(
        (result) => result.testCaseId === "reference-assessment",
      );
      equal(
        conversationCase?.referenceScore,
        22.2,
        "the Conversation Reference Score combines Deliverable (100) and Prompting (0) by the Assessment's 20/70 split (not the per-field 16.7 baseline)",
      );
      equal(
        conversationCase?.dimensionRollup?.map((dimension) => dimension.weight),
        [20, 70, 10],
        "the Conversation dimension roll-up uses the Assessment's weights",
      );
      const expectedConversationTotal = weightedTotalFrom(
        (conversationCase?.dimensionRollup ?? []).map((dimension) => ({
          dimension: dimension.dimension,
          label: dimension.label,
          score: dimension.score,
          weight: dimension.weight,
          applicable: dimension.score !== null && dimension.weight > 0,
          basis: dimension.measurement,
        })),
      );
      equal(
        conversationCase?.weightedTotal,
        expectedConversationTotal,
        "the Conversation weighted total uses the resolved weights and includes Token Efficiency",
      );
      const storedConversation = await getLatestValidation(organizationId, refreshedConversation.id);
      assert(
        storedConversation?.effectiveWeights?.source === "assessment" &&
          JSON.stringify(storedConversation.effectiveWeights.weights) === JSON.stringify(changedConversationWeights),
        "the Conversation certificate persists the effective weights",
      );
      assert(
        !validationWeightsStale(storedConversation?.effectiveWeights, changedConversationWeights),
        "matching Assessment weights show no stale marker on the Conversation certificate",
      );
      assert(
        validationWeightsStale(storedConversation?.effectiveWeights, originalConversationWeights),
        "the Conversation certificate shows stale when the Assessment's weights differ from what it used",
      );
    } finally {
      await updateAssessmentDraft(organizationId, conversationOwnerId, { weights: originalConversationWeights });
    }
  } finally {
    await closeQueueClient().catch(() => undefined);
    await boss.stop({ close: true, graceful: true, timeout: 15_000 }).catch(() => undefined);
    await getPool().query("DROP SCHEMA IF EXISTS pgboss CASCADE").catch(() => undefined);
    await closeDb();
  }

}

await main();
});
