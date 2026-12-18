/**
 * Session Engine integration test (ticket #9).
 *
 * Proves, against real Postgres and with a scripted clock:
 *
 * - a Session can be started, read, answered and finished through the engine and
 *   through the authenticated Organization-scoped Session endpoints;
 * - the Event log is append-only and hash-chained, and the `sessions`/`turns`/
 *   `attempts` projections rebuild from it to an identical state (G3);
 * - Multiple Choice Selection scores synchronously and deterministically from the
 *   answer key, matching the legacy scoring path including negative marking;
 * - lifecycle rules: explicit finish, time-limit expiry (abandoned with zero
 *   Turns, Attempt with Turns), one active examinee Session per employee and
 *   Question, and preview Sessions that never become Attempts or analytics;
 * - Multiple Choice and Open-Ended Prompt both run through `/api/sessions`.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL). No provider key, network,
 * Python or wall-clock sleep is needed.
 *
 * Run with: npm run test:engine
 */
import { fullMarksFieldValue } from "../src/lib/scoring-rules";
import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { buildDashboard } from "../src/lib/analytics";
import { closeDb, getDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { events, functions, organizations, sessions } from "../src/lib/db/schema";
import {
  applyJudgeFailure,
  applyJudgeOutcome,
  beginJudging,
  finishSession,
  getSession,
  getSessionEvents,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
  startSession,
  submitTurn,
  sweepStaleJudging,
  verifyEventChain,
} from "../src/lib/engine";
import type { AgentRunner, JudgeDispatcher } from "../src/lib/engine";
import type { JudgeWorkerRequest } from "../src/lib/judge/protocol";
import type { JudgeWorkerRun } from "../src/lib/judge/worker";
import type { JudgeJobData } from "../src/lib/queue/judge";
import { deleteSessionRow } from "../src/lib/engine/repository";
import { SessionEngineError } from "../src/lib/engine/types";
import { POST as startSessionRoute } from "../src/app/api/sessions/route";
import { GET as readSessionRoute } from "../src/app/api/sessions/[id]/route";
import { POST as submitTurnRoute } from "../src/app/api/sessions/[id]/turns/route";
import { POST as finishSessionRoute } from "../src/app/api/sessions/[id]/finish/route";
import { createEmployeeAccount, exchangeInvite, authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import { scoreMultipleChoice } from "./parity/legacy-scoring";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import type { QuestionRecord } from "../src/lib/types";
import { defaultWeights } from "../src/lib/question-config";
import {
  countAttempts,
  createQuestion,
  insertEmployee,
  deleteQuestion,
  deleteQuestionForce,
  getLatestValidation,
  getQuestionByKey,
  listEmployees,
  updateQuestion,
} from "../src/lib/repository";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { MULTIPLE_CHOICE_CASES_RELATIVE_PATH, repoPath } from "./parity/paths";
import type { MultipleChoiceCaseFile } from "./parity/multiple-choice";
import { suite, assert, equal, database, makeClock } from "../tests/harness/index";
import { runEngineParityScenario } from "../tests/scenarios/engine-parity";

suite("engine", async () => {


async function expectEngineError(
  code: SessionEngineError["code"],
  run: () => Promise<unknown>,
  message: string,
): Promise<SessionEngineError | null> {
  try {
    await run();
    assert(false, message);
    return null;
  } catch (error) {
    if (error instanceof SessionEngineError && error.code === code) {
      assert(true, message);
      return error;
    }
    assert(false, `${message} (threw ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)})`);
    return null;
  }
}

const BASE = "http://127.0.0.1:3100";

function jsonRequest(cookie: string | null, body: unknown): Request {
  const headers: Record<string, string> = { "content-type": "application/json", origin: BASE };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}/api/sessions`, { method: "POST", headers, body: JSON.stringify(body) });
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

async function main(): Promise<void> {
  const { databaseName, summary } = await database("legacy");
  console.log(`Session Engine test against database "${databaseName}"\n`);
  const db = getDb();
  const organizationId = summary.organization.id;
  // G2: the frozen-oracle fixture replay runs first, on the freshly seeded
  // database, before this scenario's own Sessions (it no longer has its own seed).
  await runEngineParityScenario(organizationId);
  const adminIdentity = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const adminCookie = (await createSessionCookie(adminIdentity)).header;
  const itQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  if (!itQuestion) throw new Error("The seeded Multiple Choice Question is missing.");
  const correctIds = itQuestion.options.filter((option) => option.isCorrect).map((option) => option.id);
  const wrongId = itQuestion.options.find((option) => !option.isCorrect)?.id ?? -1;
  const itEmployees = (await listEmployees(organizationId)).filter((employee) => employee.functionSlug === "it");
  const itEmployee = itEmployees[0];
  const itFunctionId = itEmployee.functionId;
  // The demo seed intentionally ships finished Attempts for demo employees; these
  // lifecycle suites exercise many Sessions, so allow retries and use a fresh
  // employee for the repeated Multiple Choice lifecycle.
  const seededQuestionKeys = [
    "it-json-incident-extraction",
    "sales-northwind-risk-register",
    "finance-vendor-invoice-audit",
  ];
  for (const key of seededQuestionKeys) await updateQuestion(organizationId, key, { maxAttempts: 5 });
  const lifecycleEmployeeId = await insertEmployee(
    organizationId,
    "Engine Lifecycle Employee",
    "engine-lifecycle@hk.pwc.com",
    itFunctionId,
    itEmployee.departmentId,
    "Mid",
  );

  console.log("Multiple Choice Session lifecycle (examinee)");
  const attemptsBeforeFirstEngineAttempt = await countAttempts(organizationId, itQuestion.id);
  const clock = makeClock("2026-01-05T09:00:00.000Z");
  const started = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "examinee", employeeId: lifecycleEmployeeId },
    { clock: clock.clock },
  );
  assert(started.status === "active", "a Session starts active");
  assert(started.origin === "examinee", "the Session origin is examinee");
  assert(started.employeeId === lifecycleEmployeeId, "the examinee Session is linked to the Employee");
  assert(started.harnessVersion === null && started.modelId === null, "Multiple Choice has no Harness Profile or model");
  assert(started.configHash === itQuestion.configHash, "the Question config hash is snapshotted on the Session");
  assert(started.turns.length === 0, "a new Session has no Turns");
  assert(started.lastEventSeq === 1, "starting a Session appends exactly one Event");

  const startEvents = await getSessionEvents(organizationId, started.id);
  equal(
    startEvents.map((event) => event.kind),
    ["session_started"],
    "the Event log records session_started",
  );
  assert(verifyEventChain(startEvents).ok, "the single-event chain verifies");
  await expectEngineError(
    "SESSION_ACTIVE",
    () =>
      startSession(
        organizationId,
        { questionKey: itQuestion.key, origin: "examinee", employeeId: lifecycleEmployeeId },
        { clock: clock.clock },
      ),
    "a second active examinee Session on the same Question is rejected",
  );

  clock.advance(54_000);
  const afterTurn = await submitTurn(
    organizationId,
    started.id,
    { selectedOptionIds: correctIds, timeSpentMs: 54_000 },
    { clock: clock.clock },
  );
  assert(afterTurn.turns.length === 1, "submitting a Turn persists one Turn");
  equal(afterTurn.turns[0].selectedOptionIds, correctIds, "the Turn stores the selected option ids");
  assert(afterTurn.turns[0].timeSpentMs === 54_000, "the Turn stores the clamped writing time");
  assert(afterTurn.lastEventSeq === 4, "the Turn appends two guardrail verdicts and the user prompt Event");
  const turnEvents = await getSessionEvents(organizationId, started.id);
  equal(
    turnEvents.map((event) => event.kind),
    ["session_started", "guardrail_verdict", "guardrail_verdict", "user_prompt"],
    "the Event log records the guardrail verdicts then the user prompt",
  );
  assert(verifyEventChain(turnEvents).ok, "the Turn hash chain verifies");

  const blocked = await expectEngineError(
    "GUARDRAIL_BLOCKED",
    () => submitTurn(organizationId, started.id, { selectedOptionIds: [wrongId] }, { clock: clock.clock }),
    "a second Turn on a Multiple Choice Session is blocked by the guardrail chain",
  );
  assert(blocked?.status === 423, "a guardrail block is a 423-style failure");
  const afterBlocked = await getSession(organizationId, started.id, { clock: clock.clock });
  assert(afterBlocked.turns.length === 1, "a blocked Turn is not persisted");
  const blockedEvents = await getSessionEvents(organizationId, started.id);
  const blockVerdict = blockedEvents
    .filter((event) => event.kind === "guardrail_verdict")
    .map((event) => event.payload.outcome);
  assert(blockVerdict.includes("block"), "the blocked verdict is recorded as an Event");

  clock.advance(5_000);
  const finished = await finishSession(organizationId, started.id, { clock: clock.clock });
  assert(finished.status === "finished", "finishing the Session sets status finished");
  assert(finished.endedAt === clock.now(), "the injected clock stamps the end time");
  assert(finished.attempt !== null, "a finished examinee Session creates an Attempt");
  assert(finished.attempt?.status === "scored", "Multiple Choice is scored synchronously");
  assert(finished.attempt?.weightedTotal !== null, "the stored Attempt carries a Weighted Total");
  const expected = scoreMultipleChoice(itQuestion, correctIds, 54_000);
  equal(finished.result?.weightedTotal, expected.weightedTotal, "the engine score matches the legacy scoring path");
  equal(
    finished.result?.dimensions.map((dimension) => [dimension.dimension, dimension.score]),
    expected.dimensions.map((dimension) => [dimension.dimension, dimension.score]),
    "every Dimension Score matches the legacy scoring path",
  );
  assert(finished.result?.mc?.correct === true, "the answer-key correctness is recorded");
  equal(
    finished.result?.dimensions.map((dimension) => dimension.dimension),
    ["output"],
    "Multiple Choice Selection scores Output Scoring only",
  );
  equal(finished.result?.preview, false, "a real examinee Attempt is not flagged as a preview");
  const finishEvents = await getSessionEvents(organizationId, started.id);
  equal(
    finishEvents.map((event) => event.kind),
    [
      "session_started",
      "guardrail_verdict",
      "guardrail_verdict",
      "user_prompt",
      "guardrail_verdict",
      "guardrail_verdict",
      // #112: a refused Turn input is retained as evidence, never as a Turn.
      "turn_refused",
      "session_finished",
    ],
    "the Event log ends with session_finished",
  );
  assert(verifyEventChain(finishEvents).ok, "the finished Session hash chain verifies");
  assert(
    (await countAttempts(organizationId, itQuestion.id)) === attemptsBeforeFirstEngineAttempt + 1,
    "exactly one Attempt was added by finishing the Session",
  );
  await expectEngineError(
    "SESSION_FINISHED",
    () => finishSession(organizationId, started.id, { clock: clock.clock }),
    "finishing a finished Session is rejected",
  );
  await expectEngineError(
    "SESSION_FINISHED",
    () => submitTurn(organizationId, started.id, { selectedOptionIds: correctIds }, { clock: clock.clock }),
    "submitting a Turn to a finished Session is rejected",
  );

  console.log("Multiple Choice parity against the frozen cases");
  const mcCaseFile = JSON.parse(
    readFileSync(repoPath(MULTIPLE_CHOICE_CASES_RELATIVE_PATH), "utf8"),
  ) as MultipleChoiceCaseFile;
  assert(mcCaseFile.cases.length === 10, "the committed Multiple Choice parity bundle has 10 cases");
  for (const [index, mcCase] of mcCaseFile.cases.entries()) {
    const parityQuestion = await createQuestion(organizationId, {
      key: `mc-parity-${mcCase.id}`,
      functionId: itFunctionId,
      title: mcCase.question.title,
      type: "multiple_choice",
      statement: mcCase.question.statement,
      desiredAnswer: "",
      timeLimitSeconds: mcCase.question.timeLimitSeconds,
      nRuns: 1,
      dimensionWeights: mcCase.question.dimensionWeights,
      fields: [],
      options: mcCase.question.options,
    });
    const selectedIds = parityQuestion.options
      .filter((option) => mcCase.selectedOptionLabels.includes(option.label))
      .map((option) => option.id);
    const parityClock = makeClock(`2026-01-06T${String(index + 1).padStart(2, "0")}:00:00.000Z`);
    const session = await startSession(
      organizationId,
      { questionKey: parityQuestion.key, origin: "examinee", employeeId: itEmployee.id },
      { clock: parityClock.clock },
    );
    await submitTurn(
      organizationId,
      session.id,
      { selectedOptionIds: selectedIds, timeSpentMs: mcCase.timeSpentMs },
      { clock: parityClock.clock },
    );
    const result = await finishSession(organizationId, session.id, { clock: parityClock.clock });
    equal(
      result.result?.dimensions.map((dimension) => ({
        dimension: dimension.dimension,
        label: dimension.label,
        score: dimension.score,
        weight: dimension.weight,
        applicable: dimension.applicable,
        basis: dimension.basis,
      })),
      mcCase.expected.dimensions,
      `MC parity case "${mcCase.id}" (${mcCase.covers}) matches the frozen Dimensions`,
    );
    equal(result.result?.weightedTotal, mcCase.expected.weightedTotal, `MC parity case "${mcCase.id}" matches the frozen Weighted Total`);
    equal(result.result?.mc?.correct, mcCase.expected.correct, `MC parity case "${mcCase.id}" matches the frozen correctness`);
    equal(
      result.result?.mc?.selectedOptionIds.map(
        (id) => parityQuestion.options.find((option) => option.id === id)?.label ?? "",
      ),
      mcCase.expected.selectedOptionLabels,
      `MC parity case "${mcCase.id}" records the frozen selection`,
    );
  }

  console.log("Ordering Session lifecycle: ordered answer channel and exact-order scoring (#402)");
  {
    const orderingQuestion = await createQuestion(organizationId, {
      key: "ordering-engine-lifecycle",
      functionId: itFunctionId,
      title: "Ordering engine lifecycle",
      type: "ordering",
      statement: "Arrange the steps in the order they happened.",
      desiredAnswer: "",
      timeLimitSeconds: 300,
      nRuns: 1,
      dimensionWeights: defaultWeights("ordering"),
      fields: [],
      options: [
        { label: "1", text: "Alert raised", isCorrect: false },
        { label: "2", text: "Incident declared", isCorrect: false },
        { label: "3", text: "Rollback completed", isCorrect: false },
      ],
      rationale: "Alert then declaration then rollback.",
      materials: [],
    });
    const orderingKeyIds = orderingQuestion.options.map((option) => option.id);
    equal(orderingKeyIds.length, 3, "the Ordering test Question has three items");
    const orderingClock = makeClock("2026-01-09T09:00:00.000Z");
    const startOrderingPreview = () =>
      startSession(
        organizationId,
        { questionKey: orderingQuestion.key, origin: "preview" },
        { clock: orderingClock.clock },
      );
    const finishOrderingPreview = async (sessionId: number) =>
      finishSession(organizationId, sessionId, { clock: orderingClock.clock });

    // Exact sequence match: 100, the submitted order and key recorded, preview only.
    const exactSession = await startOrderingPreview();
    const exactStartedProjection = await getSessionProjectionSnapshot(organizationId, exactSession.id);
    const pinnedKey = (
      JSON.parse(exactStartedProjection.session.rubricSnapshot) as { answerKey?: number[] }
    ).answerKey;
    equal(pinnedKey, orderingKeyIds, "the Session snapshot pins the authored item order as the answer key");
    await submitTurn(
      organizationId,
      exactSession.id,
      { selectedOptionIds: orderingKeyIds, timeSpentMs: 15_000 },
      { clock: orderingClock.clock },
    );
    const exactFinished = await finishOrderingPreview(exactSession.id);
    equal(exactFinished.result?.weightedTotal, 100, "an exact Ordering arrangement scores 100");
    equal(exactFinished.result?.ordering?.correct, true, "the exact match is recorded as correct");
    equal(exactFinished.result?.ordering?.submittedOrder, orderingKeyIds, "the result freezes the submitted order");
    equal(exactFinished.result?.ordering?.correctOrder, orderingKeyIds, "the result freezes the answer key order");
    equal(
      exactFinished.result?.ordering?.items.map((item) => item.text),
      ["Alert raised", "Incident declared", "Rollback completed"],
      "the result freezes the items",
    );
    equal(
      exactFinished.result?.ordering?.rationale,
      "Alert then declaration then rollback.",
      "the optional Rationale is frozen in the result",
    );
    equal(exactFinished.result?.mc, null, "Ordering carries no Multiple choice detail");
    equal(
      exactFinished.result?.dimensions.map((dimension) => [dimension.dimension, dimension.score]),
      [["output", 100]],
      "Ordering scores Deliverable only",
    );
    assert(exactFinished.result?.preview === true, "an Ordering Preview Session is flagged as a preview");
    assert(exactFinished.attempt === null, "an Ordering Preview Session never creates an Attempt");

    // Any other arrangement scores 0; a partially correct arrangement is still 0.
    const reversedSession = await startOrderingPreview();
    const reversedOrder = [...orderingKeyIds].reverse();
    await submitTurn(
      organizationId,
      reversedSession.id,
      { selectedOptionIds: reversedOrder, timeSpentMs: 9_000 },
      { clock: orderingClock.clock },
    );
    const reversedFinished = await finishOrderingPreview(reversedSession.id);
    equal(reversedFinished.result?.weightedTotal, 0, "a reversed Ordering arrangement scores 0");
    equal(reversedFinished.result?.ordering?.correct, false, "a non-key arrangement is not correct");
    equal(reversedFinished.result?.ordering?.submittedOrder, reversedOrder, "the wrong submitted order is frozen as submitted");
    assert(
      reversedFinished.result?.dimensions[0]?.basis.includes("does not match the answer key") === true,
      "the wrong arrangement carries an explanatory basis",
    );

    const partialSession = await startOrderingPreview();
    await submitTurn(
      organizationId,
      partialSession.id,
      { selectedOptionIds: [orderingKeyIds[0], orderingKeyIds[2], orderingKeyIds[1]], timeSpentMs: 9_000 },
      { clock: orderingClock.clock },
    );
    const partialFinished = await finishOrderingPreview(partialSession.id);
    equal(partialFinished.result?.weightedTotal, 0, "a partially correct Ordering arrangement scores 0 — exact order only");

    // An empty submission is a recorded zero.
    const emptySession = await startOrderingPreview();
    await submitTurn(organizationId, emptySession.id, { selectedOptionIds: [] }, { clock: orderingClock.clock });
    const emptyFinished = await finishOrderingPreview(emptySession.id);
    equal(emptyFinished.result?.weightedTotal, 0, "an empty Ordering submission scores 0");
    equal(emptyFinished.result?.ordering?.submittedOrder, [], "the empty arrangement is stored");
    equal(emptyFinished.result?.ordering?.correct, false, "an empty arrangement is not correct");
    assert(
      emptyFinished.result?.dimensions[0]?.basis.includes("No arrangement submitted") === true,
      "the empty submission carries an explanatory basis",
    );

    // Invalid answers are rejected by the Ordering strategy before anything is recorded.
    const invalidCases: { label: string; ids: number[] }[] = [
      { label: "duplicate item ids", ids: [orderingKeyIds[0], orderingKeyIds[0]] },
      { label: "a missing item id", ids: [orderingKeyIds[0]] },
      { label: "an unknown item id", ids: [orderingKeyIds[0], orderingKeyIds[1], 999_999] },
      { label: "a non-integer item id", ids: [orderingKeyIds[0], 1.5, orderingKeyIds[2]] },
    ];
    for (const invalidCase of invalidCases) {
      const invalidSession = await startOrderingPreview();
      await expectEngineError(
        "INVALID_INPUT",
        () =>
          submitTurn(
            organizationId,
            invalidSession.id,
            { selectedOptionIds: invalidCase.ids },
            { clock: orderingClock.clock },
          ),
        `an Ordering submission with ${invalidCase.label} is rejected`,
      );
      const afterInvalid = await getSession(organizationId, invalidSession.id, { clock: orderingClock.clock });
      assert(afterInvalid.turns.length === 0, `an Ordering submission with ${invalidCase.label} records no Turn`);
      // Close the Preview cleanly with an empty recorded answer.
      await submitTurn(organizationId, invalidSession.id, { selectedOptionIds: [] }, { clock: orderingClock.clock });
      await finishOrderingPreview(invalidSession.id);
    }

    // An examinee Ordering Session stores the arrangement in order, not as a set.
    const examineeOrdering = await startSession(
      organizationId,
      { questionKey: orderingQuestion.key, origin: "examinee", employeeId: lifecycleEmployeeId },
      { clock: orderingClock.clock },
    );
    const submittedOrder = [orderingKeyIds[2] as number, orderingKeyIds[0] as number, orderingKeyIds[1] as number];
    await submitTurn(
      organizationId,
      examineeOrdering.id,
      { selectedOptionIds: submittedOrder, timeSpentMs: 20_000 },
      { clock: orderingClock.clock },
    );
    const afterOrderingTurn = await getSession(organizationId, examineeOrdering.id, { clock: orderingClock.clock });
    equal(
      afterOrderingTurn.turns[0]?.selectedOptionIds,
      submittedOrder,
      "the stored answer channel carries the arrangement order, not a set",
    );
    const examineeOrderingFinished = await finishSession(organizationId, examineeOrdering.id, {
      clock: orderingClock.clock,
    });
    assert(examineeOrderingFinished.attempt !== null, "a finished examinee Ordering Session creates an Attempt");
    equal(examineeOrderingFinished.attempt?.status, "scored", "Ordering is scored synchronously");
    equal(examineeOrderingFinished.result?.weightedTotal, 0, "a non-key arrangement scores 0");
    equal(examineeOrderingFinished.result?.ordering?.submittedOrder, submittedOrder, "the result freezes the ordered answer");
    const orderingProjection = await getSessionProjectionSnapshot(organizationId, examineeOrdering.id);
    equal(
      JSON.parse(orderingProjection.attempt?.selectedOptions ?? "null"),
      submittedOrder,
      "the Session record stores the ordered arrangement",
    );
    equal(
      (
        JSON.parse(orderingProjection.session.resultJson ?? "null") as {
          ordering?: { submittedOrder?: number[] };
        } | null
      )?.ordering?.submittedOrder,
      submittedOrder,
      "the stored result carries the submitted sequence",
    );
  }

  console.log("Preview Sessions are persisted but never Attempts");
  const attemptsBeforePreview = await countAttempts(organizationId, itQuestion.id);
  const dashboardBeforePreview = await buildDashboard(organizationId, null);
  const previewClock = makeClock("2026-01-07T10:00:00.000Z");
  const preview = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "preview" },
    { clock: previewClock.clock },
  );
  assert(preview.origin === "preview" && preview.employeeId === null, "a Preview Session is not linked to an Employee");
  await submitTurn(
    organizationId,
    preview.id,
    { selectedOptionIds: correctIds, timeSpentMs: 30_000 },
    { clock: previewClock.clock },
  );
  const previewFinished = await finishSession(organizationId, preview.id, { clock: previewClock.clock });
  assert(previewFinished.status === "finished", "a Preview Session finishes like a real Session");
  assert(previewFinished.attempt === null, "a Preview Session never creates an Attempt");
  assert(previewFinished.result?.preview === true, "the Preview outcome is flagged as a preview");
  assert(
    (await countAttempts(organizationId, itQuestion.id)) === attemptsBeforePreview,
    "the Preview Session leaves the Attempt count unchanged",
  );
  const dashboardAfterPreview = await buildDashboard(organizationId, null);
  assert(
    dashboardAfterPreview.kpis.attempts === dashboardBeforePreview.kpis.attempts,
    "a Preview Session never appears in analytics",
  );
  assert(
    (await getSession(organizationId, preview.id)).status === "finished",
    "the Preview Session is persisted and readable",
  );

  console.log("Time-limit expiry and abandonment");
  const expiryClock = makeClock("2026-01-08T09:00:00.000Z");
  const idle = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "examinee", employeeId: lifecycleEmployeeId },
    { clock: expiryClock.clock },
  );
  expiryClock.advance(itQuestion.timeLimitSeconds * 1000 + 1);
  const abandoned = await getSession(organizationId, idle.id, { clock: expiryClock.clock });
  assert(abandoned.status === "abandoned", "expiry with zero Turns abandons the Session");
  assert(abandoned.attempt === null, "an abandoned Session creates no Attempt");
  equal(
    (await getSessionEvents(organizationId, idle.id)).map((event) => event.kind),
    ["session_started", "session_expired"],
    "abandonment is recorded as session_expired",
  );

  const turnClock = makeClock("2026-01-09T09:00:00.000Z");
  const withTurn = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "examinee", employeeId: lifecycleEmployeeId },
    { clock: turnClock.clock },
  );
  await submitTurn(organizationId, withTurn.id, { selectedOptionIds: correctIds, timeSpentMs: 20_000 }, { clock: turnClock.clock });
  turnClock.advance(itQuestion.timeLimitSeconds * 1000 + 1);
  const expired = await getSession(organizationId, withTurn.id, { clock: turnClock.clock });
  assert(expired.status === "expired", "expiry with Turns marks the Session expired");
  assert(expired.attempt !== null, "expiry with Turns still produces an Attempt");
  assert(expired.result !== null, "the expired Attempt carries its stored result");

  const restartClock = makeClock("2026-01-10T12:00:00.000Z");
  const stale = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "examinee", employeeId: lifecycleEmployeeId },
    { clock: restartClock.clock },
  );
  restartClock.advance(itQuestion.timeLimitSeconds * 1000 + 1);
  const fresh = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "examinee", employeeId: lifecycleEmployeeId },
    { clock: restartClock.clock },
  );
  assert(fresh.status === "active", "an expired Session does not block a fresh start (no stale SESSION_ACTIVE)");
  assert(
    (await getSession(organizationId, stale.id, { clock: restartClock.clock })).status === "abandoned",
    "starting again abandons the zero-turn Session that timed out",
  );

  const deadlineClock = makeClock("2026-01-10T15:00:00.000Z");
  const deadlineEmployee = itEmployees[1];
  const atDeadline = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "examinee", employeeId: deadlineEmployee.id },
    { clock: deadlineClock.clock },
  );
  await submitTurn(
    organizationId,
    atDeadline.id,
    { selectedOptionIds: correctIds, timeSpentMs: 15_000 },
    { clock: deadlineClock.clock },
  );
  deadlineClock.advance(itQuestion.timeLimitSeconds * 1000 + 1);
  const deadlineOutcome = await finishSession(organizationId, atDeadline.id, { clock: deadlineClock.clock });
  assert(deadlineOutcome.status === "expired", "clicking Finish at the deadline returns the expired outcome, not an error");
  assert(deadlineOutcome.attempt !== null, "the deadline finish still records the Attempt");

  const zeroFinishClock = makeClock("2026-01-10T09:00:00.000Z");
  const zeroTurn = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "examinee", employeeId: itEmployees[2].id },
    { clock: zeroFinishClock.clock },
  );
  await expectEngineError(
    "INVALID_INPUT",
    () => finishSession(organizationId, zeroTurn.id, { clock: zeroFinishClock.clock }),
    "explicit finish with zero Turns is rejected",
  );
  // A rejected finish leaves the Session active; let it expire so later rebuild
  // cases can replay an active-status projection without violating the one-active
  // Session index.
  zeroFinishClock.advance(itQuestion.timeLimitSeconds * 1000 + 1);
  assert(
    (await getSession(organizationId, zeroTurn.id, { clock: zeroFinishClock.clock })).status === "abandoned",
    "the zero-Turn Session is abandoned on expiry after the rejected finish",
  );

  console.log("Readiness, Function scope and tenancy");
  const functions = {
    it: itFunctionId,
  };
  const notReady = await createQuestion(organizationId, {
    key: "engine-not-ready-probe",
    functionId: functions.it,
    title: "Engine not-ready probe",
    type: "multiple_choice",
    statement: "A question with no answer key.",
    desiredAnswer: "",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "No", isCorrect: false },
      { label: "B", text: "Not this one either", isCorrect: false },
    ],
  });
  assert(
    (await getLatestValidation(organizationId, notReady.id)) === null,
    "the not-ready probe has no stored Validation and no answer key",
  );
  await expectEngineError(
    "NOT_READY",
    () => startSession(organizationId, { questionKey: notReady.key, origin: "preview" }),
    "starting a not-ready Question is rejected with the reason",
  );
  const salesEmployees = (await listEmployees(organizationId)).filter((employee) => employee.functionSlug === "business");
  await expectEngineError(
    "FORBIDDEN",
    () =>
      startSession(organizationId, {
        questionKey: itQuestion.key,
        origin: "examinee",
        employeeId: salesEmployees[0].id,
      }),
    "an Employee cannot start a Question outside their Function",
  );
  const [otherOrganization] = await getDb()
    .insert(organizations)
    .values({ slug: "session-engine-other", name: "Other Organization", createdAt: new Date().toISOString() })
    .returning();
  assert(otherOrganization.id !== organizationId, "a second Organization exists for the tenancy check");
  await expectEngineError(
    "SESSION_NOT_FOUND",
    () => getSession(otherOrganization.id, preview.id),
    "a Session id from another Organization is not found",
  );
  const openEnded = await getQuestionByKey(organizationId, "sales-northwind-risk-register");
  if (!openEnded) throw new Error("The seeded Open-Ended Question is missing.");
  const openEndedPreview = await startSession(organizationId, { questionKey: openEnded.key, origin: "preview" });
  assert(openEndedPreview.questionType === "open_ended", "Open-Ended Prompt starts on the engine");
  assert(openEndedPreview.harnessVersion !== null, "the Session snapshots the Harness Profile version");
  assert(openEndedPreview.modelId !== null, "the Session snapshots the provider model id");
  assert(openEndedPreview.materialHash !== null, "the Session snapshots the developer material hash");

  console.log("Question deletion never silently destroys evidence");
  const deleteProbe = await createQuestion(organizationId, {
    key: "engine-delete-probe",
    functionId: functions.it,
    title: "Engine delete probe",
    type: "multiple_choice",
    statement: "A Question used to prove evidence-preserving deletion.",
    desiredAnswer: "",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "Yes", isCorrect: true },
      { label: "B", text: "No", isCorrect: false },
    ],
  });
  const deletePreview = await startSession(organizationId, {
    questionKey: deleteProbe.key,
    origin: "preview",
  });
  const normalDelete = await deleteQuestion(organizationId, deleteProbe.key);
  assert(!normalDelete.deleted && /Session/.test(normalDelete.reason ?? ""), "a Question with a Preview Session can only be archived");
  const forced = await deleteQuestionForce(organizationId, deleteProbe.key);
  assert(forced.deleted && forced.deletedSessions === 1, "force deletion removes the Session projection");
  assert(
    (await db.select().from(events).where(eq(events.sessionId, deletePreview.id))).length === 0,
    "force deletion is the explicit path that also removes the Session's Events",
  );
  assert((await getQuestionByKey(organizationId, deleteProbe.key)) === null, "the force-deleted Question is gone");

  console.log("Event log is append-only and tamper-evident");
  const finishedEvents = await getSessionEvents(organizationId, started.id);
  assert(verifyEventChain(finishedEvents).ok, "the recorded chain verifies");
  const tampered = finishedEvents.map((event) => ({ ...event, payload: { ...event.payload } }));
  tampered[1].payload.reason = "edited after the fact";
  assert(!verifyEventChain(tampered).ok, "editing a recorded Event payload breaks the hash chain");
  const reordered = finishedEvents.map((event) => ({ ...event }));
  [reordered[1], reordered[2]] = [reordered[2], reordered[1]];
  assert(!verifyEventChain(reordered).ok, "reordering Events breaks the sequence check");

  console.log("G3: projections rebuild from the Event log");
  const dropProjections = async (sessionId: number): Promise<void> => {
    // Drop the Session row itself: the Event log has no foreign key to it, so
    // the log survives and the whole projection rebuilds from zero.
    await deleteSessionRow(getDb(), organizationId, sessionId);
  };
  const rebuildCases: { label: string; sessionId: number }[] = [
    { label: "finished examinee Session", sessionId: started.id },
    { label: "finished Preview Session", sessionId: preview.id },
    { label: "expired Session with an Attempt", sessionId: withTurn.id },
    { label: "abandoned zero-Turn Session", sessionId: idle.id },
  ];
  for (const rebuildCase of rebuildCases) {
    const before = await getSessionProjectionSnapshot(organizationId, rebuildCase.sessionId);
    await dropProjections(rebuildCase.sessionId);
    let projectionGone = false;
    try {
      await getSessionProjectionSnapshot(organizationId, rebuildCase.sessionId);
    } catch {
      projectionGone = true;
    }
    assert(projectionGone, `the ${rebuildCase.label} projection row is dropped before rebuild`);
    await rebuildSessionProjections(organizationId, rebuildCase.sessionId);
    const rebuilt = await getSessionProjectionSnapshot(organizationId, rebuildCase.sessionId);
    equal(rebuilt, before, `the ${rebuildCase.label} rebuilds byte-identically from its Event log`);
  }
  const readAfterRebuild = await getSession(organizationId, started.id);
  assert(readAfterRebuild.attempt?.id === finished.attempt?.id, "the rebuilt read model exposes the same Attempt");
  assert(readAfterRebuild.turns.length === 1, "the rebuilt read model exposes the same Turns");
  assert(
    (await getSessionEvents(organizationId, started.id)).length === finishedEvents.length,
    "a rebuild does not append or remove Events",
  );
  const corruptSession = await startSession(
    organizationId,
    { questionKey: itQuestion.key, origin: "preview" },
    { clock: makeClock("2026-01-11T09:00:00.000Z").clock },
  );
  const firstEvent = (
    await db
      .select()
      .from(events)
      .where(and(eq(events.organizationId, organizationId), eq(events.sessionId, corruptSession.id)))
      .limit(1)
  )[0];
  await db.update(events).set({ payloadJson: "{}" }).where(eq(events.id, firstEvent.id));
  await expectEngineError(
    "EVENT_LOG_CORRUPT",
    () => rebuildSessionProjections(organizationId, corruptSession.id),
    "a tampered Event log refuses to rebuild",
  );

  console.log("HTTP boundary: authenticated, Organization-scoped Session endpoints");
  const anonymousStart = await startSessionRoute(jsonRequest(null, { questionKey: itQuestion.key }));
  assert(anonymousStart.status === 401, "POST /api/sessions without a session cookie is 401");
  assert((await body(anonymousStart)).code === "UNAUTHENTICATED", "the 401 carries UNAUTHENTICATED");
  const anonymousRead = await readSessionRoute(new Request(`${BASE}/api/sessions/${started.id}`), {
    params: Promise.resolve({ id: String(started.id) }),
  });
  assert(anonymousRead.status === 401, "GET a Session without a cookie is 401");

  const httpPreview = await startSessionRoute(jsonRequest(adminCookie, { questionKey: itQuestion.key, origin: "preview" }));
  const httpPreviewBody = await body<{ ok: boolean; session: { id: number; origin: string } }>(httpPreview);
  assert(httpPreview.status === 201 && httpPreviewBody.ok, "an admin starts a Preview Session through the API");
  assert(httpPreviewBody.session.origin === "preview", "the API Session is a Preview");
  const httpRead = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${httpPreviewBody.session.id}`, { headers: { cookie: adminCookie } }),
    { params: Promise.resolve({ id: String(httpPreviewBody.session.id) }) },
  );
  assert(httpRead.status === 200, "the admin reads the Preview Session through the API");
  const httpTurn = await submitTurnRoute(
    jsonRequest(adminCookie, { selectedOptionIds: correctIds, timeSpentMs: 30_000 }),
    { params: Promise.resolve({ id: String(httpPreviewBody.session.id) }) },
  );
  assert(httpTurn.status === 200, "the admin submits the answer through the API");
  const httpFinish = await finishSessionRoute(
    new Request(`${BASE}/api/sessions/${httpPreviewBody.session.id}/finish`, {
      method: "POST",
      headers: { cookie: adminCookie, origin: BASE },
    }),
    { params: Promise.resolve({ id: String(httpPreviewBody.session.id) }) },
  );
  const httpFinishBody = await body<{ ok: boolean; session: { attempt: unknown; result: { weightedTotal: number } } }>(
    httpFinish,
  );
  assert(httpFinish.status === 200 && httpFinishBody.ok, "the admin finishes the Preview Session through the API");
  assert(httpFinishBody.session.attempt === null, "the HTTP Preview Session has no Attempt");
  assert(typeof httpFinishBody.session.result.weightedTotal === "number", "the HTTP result carries the score");
  const adminAsExaminee = await startSessionRoute(
    jsonRequest(adminCookie, { questionKey: itQuestion.key, origin: "examinee" }),
  );
  assert(adminAsExaminee.status === 403, "an admin cannot start an examinee Session");
  const callerEmployeeId = await startSessionRoute(jsonRequest(adminCookie, { questionKey: itQuestion.key, employeeId: 1 }));
  assert(callerEmployeeId.status === 422, "a caller-supplied employeeId is rejected");


  console.log("HTTP boundary: employee Sessions and role/ownership rules");
  const employeeIdentity = await createExaminee(
    organizationId,
    adminIdentity.userId,
    itFunctionId,
    "Engine Employee",
    "engine.employee@hk.pwc.com",
  );
  const employeeCookie = (await createSessionCookie(employeeIdentity)).header;
  const employeeStart = await startSessionRoute(jsonRequest(employeeCookie, { questionKey: itQuestion.key }));
  const employeeStartBody = await body<{ ok: boolean; session: { id: number; origin: string; employeeId: number } }>(
    employeeStart,
  );
  assert(employeeStart.status === 201 && employeeStartBody.ok, "an employee starts an examinee Session through the API");
  assert(employeeStartBody.session.origin === "examinee", "the employee Session origin is examinee");
  assert(
    employeeStartBody.session.employeeId === employeeIdentity.employeeId,
    "the employee Session is bound to the signed-in Employee",
  );
  const duplicateStart = await startSessionRoute(jsonRequest(employeeCookie, { questionKey: itQuestion.key }));
  const duplicateBody = await body<{ code: string; sessionId: number }>(duplicateStart);
  assert(duplicateStart.status === 409 && duplicateBody.code === "SESSION_ACTIVE", "a second active Session is a 409 conflict");
  assert(duplicateBody.sessionId === employeeStartBody.session.id, "the conflict names the active Session to resume");

  const employeeTurn = await submitTurnRoute(
    jsonRequest(employeeCookie, { selectedOptionIds: correctIds, timeSpentMs: 45_000 }),
    { params: Promise.resolve({ id: String(employeeStartBody.session.id) }) },
  );
  assert(employeeTurn.status === 200, "the employee submits their Turn through the API");
  const employeeFinish = await finishSessionRoute(
    new Request(`${BASE}/api/sessions/${employeeStartBody.session.id}/finish`, {
      method: "POST",
      headers: { cookie: employeeCookie, origin: BASE },
    }),
    { params: Promise.resolve({ id: String(employeeStartBody.session.id) }) },
  );
  const employeeFinishBody = await body<{ ok: boolean; session: { attempt: { id: number } | null; result: unknown } }>(
    employeeFinish,
  );
  assert(employeeFinish.status === 200 && employeeFinishBody.ok, "the employee finishes their Session through the API");
  assert(employeeFinishBody.session.attempt !== null, "the employee Session produces an Attempt");
  assert(employeeFinishBody.session.result !== null, "the employee result is stored");

  const otherEmployee = await createExaminee(
    organizationId,
    adminIdentity.userId,
    itFunctionId,
    "Other Employee",
    "other.engine.employee@hk.pwc.com",
  );
  const otherCookie = (await createSessionCookie(otherEmployee)).header;
  const foreignRead = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${employeeStartBody.session.id}`, { headers: { cookie: otherCookie } }),
    { params: Promise.resolve({ id: String(employeeStartBody.session.id) }) },
  );
  assert(foreignRead.status === 403, "another employee cannot read a colleague's Session");
  const adminRead = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${employeeStartBody.session.id}`, { headers: { cookie: adminCookie } }),
    { params: Promise.resolve({ id: String(employeeStartBody.session.id) }) },
  );
  assert(adminRead.status === 200, "an admin can read an Organization Session as evidence");
  const foreignTurn = await submitTurnRoute(
    jsonRequest(otherCookie, { selectedOptionIds: correctIds }),
    { params: Promise.resolve({ id: String(employeeStartBody.session.id) }) },
  );
  assert(foreignTurn.status === 403, "another employee cannot act on a colleague's Session");
  const employeePreview = await startSessionRoute(jsonRequest(employeeCookie, { questionKey: itQuestion.key, origin: "preview" }));
  assert(employeePreview.status === 403, "an employee cannot start a Preview Session");

  const notReadyStart = await startSessionRoute(jsonRequest(adminCookie, { questionKey: notReady.key }));
  const notReadyBody = await body<{ code: string; error: string }>(notReadyStart);
  assert(notReadyStart.status === 409 && notReadyBody.code === "NOT_READY", "the API refuses a not-ready Question with 409");
  assert(notReadyBody.error.length > 0, "the not-ready refusal carries the reason");
  const invalidStart = await startSessionRoute(jsonRequest(adminCookie, {}));
  assert(invalidStart.status === 422, "starting without a questionKey is 422");
  const missingSession = await readSessionRoute(new Request(`${BASE}/api/sessions/999999`, { headers: { cookie: adminCookie } }), {
    params: Promise.resolve({ id: "999999" }),
  });
  assert(missingSession.status === 404, "an unknown Session id is 404");
  const invalidTurn = await startSessionRoute(jsonRequest(adminCookie, { questionKey: itQuestion.key, origin: "preview" }));
  const invalidTurnBody = await body<{ session: { id: number } }>(invalidTurn);
  const badTurn = await submitTurnRoute(
    jsonRequest(adminCookie, { selectedOptionIds: [999_999] }),
    { params: Promise.resolve({ id: String(invalidTurnBody.session.id) }) },
  );
  assert(badTurn.status === 422, "an option that is not part of the Question is 422");

  const duePreviewId = invalidTurnBody.session.id;
  const backdated = new Date(Date.now() - (itQuestion.timeLimitSeconds * 1000 + 5_000)).toISOString();
  await db.update(sessions).set({ startedAt: backdated }).where(eq(sessions.id, duePreviewId));
  const unauthorisedDueRead = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${duePreviewId}`, { headers: { cookie: otherCookie } }),
    { params: Promise.resolve({ id: String(duePreviewId) }) },
  );
  assert(unauthorisedDueRead.status === 403, "an unauthorised reader is refused a due Session");
  const untouched = (
    await db
      .select({ status: sessions.status })
      .from(sessions)
      .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, duePreviewId)))
      .limit(1)
  )[0];
  assert(untouched?.status === "active", "an unauthorised read does not expire another caller's Session");
  const ownerDueRead = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${duePreviewId}`, { headers: { cookie: adminCookie } }),
    { params: Promise.resolve({ id: String(duePreviewId) }) },
  );
  const ownerDueBody = await body<{ session: { status: string } }>(ownerDueRead);
  assert(ownerDueRead.status === 200 && ownerDueBody.session.status === "abandoned", "the owner's read expires the due Session");


  const otherTenantQuestion = await createQuestion(otherOrganization.id, {
    key: "engine-other-tenant-question",
    functionId: await createOtherTenantFunction(otherOrganization.id),
    title: "Other tenant probe",
    type: "multiple_choice",
    statement: "Other tenant question.",
    desiredAnswer: "",
    timeLimitSeconds: 60,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "Yes", isCorrect: true },
      { label: "B", text: "No", isCorrect: false },
    ],
  });
  const crossTenantStart = await startSessionRoute(jsonRequest(adminCookie, { questionKey: otherTenantQuestion.key }));
  assert(crossTenantStart.status === 404, "another tenant's Question is 404 through the API");
  const otherTenantPreview = await startSession(otherOrganization.id, {
    questionKey: otherTenantQuestion.key,
    origin: "preview",
  });
  const crossTenantRead = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${otherTenantPreview.id}`, { headers: { cookie: adminCookie } }),
    { params: Promise.resolve({ id: String(otherTenantPreview.id) }) },
  );
  assert(crossTenantRead.status === 404, "another tenant's Session id is 404 through the API");
  assert(
    (await db.select().from(sessions).where(eq(sessions.organizationId, otherOrganization.id))).length === 1,
    "the other Organization owns exactly its own Session",
  );

  console.log("Open-Ended Prompt: Agent Under Test runs, async judging, no request-path Python");
  const salesQuestion = await getQuestionByKey(organizationId, "sales-northwind-risk-register");
  if (!salesQuestion) throw new Error("The seeded Open-Ended Question is missing.");
  const salesMaterials = loadDeveloperMaterial(salesQuestion.key);
  if (!salesMaterials.material) throw new Error("The seeded Open-Ended material is missing.");
  const oeSalesEmployees = (await listEmployees(organizationId)).filter((entry) => entry.functionSlug === "business");
  assert(oeSalesEmployees.length >= 6, "the seeded demo has enough Business Employees for the Open-Ended scenarios");
  const oeClock = makeClock("2026-02-01T09:00:00.000Z");
  const oePrompt = "You are a customer-success risk analyst. Read the CRM notes as the first user message and produce the exact risk-register format.";
  const agentRuns: number[] = [];
  const oeAgentRunner: AgentRunner = async ({ run }) => {
    agentRuns.push(run);
    return {
      agentOutput: `RISK: Renewal blocked | SEVERITY: High | EVIDENCE: "quote ${run}"`,
      tokens: { input: 100, output: 50, total: 150 },
      agentDurationMs: 1_000 + run,
      model: "deepseek-flash",
    };
  };
  const oeJobs: JudgeJobData[] = [];
  const oeDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      oeJobs.push(data);
    },
  };
  const oeSession = await startSession(
    organizationId,
    { questionKey: salesQuestion.key, origin: "examinee", employeeId: oeSalesEmployees[1].id },
    { clock: oeClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: oeDispatcher },
  );
  const salesRuntimeMaterial = salesQuestion.material;
  if (!salesRuntimeMaterial) throw new Error("The seeded Open-Ended configuration is missing.");
  assert(oeSession.harnessVersion === salesRuntimeMaterial.harness.version, "the Session records the harness version");
  assert(oeSession.modelId === salesRuntimeMaterial.harness.model.id, "the Session records the harness model id");
  assert(oeSession.materialHash === salesRuntimeMaterial.materialHash, "the Session records the configuration material hash");
  assert(
    oeSession.configurationVersion === salesQuestion.configurationVersion,
    "the Session records the configuration version it ran",
  );

  oeClock.advance(120_000);
  const oeTurnState = await submitTurn(
    organizationId,
    oeSession.id,
    { examineeInput: oePrompt, timeSpentMs: 120_000 },
    { clock: oeClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: oeDispatcher },
  );
  assert(agentRuns.length === salesQuestion.nRuns, "the engine executes the Question's Repeat Count agent runs");
  assert(oeTurnState.turns[0]?.examineeInput === oePrompt, "the Turn records the examinee prompt");
  const oeEventsAfterTurn = await getSessionEvents(organizationId, oeSession.id);
  const oeKinds = oeEventsAfterTurn.map((event) => event.kind);
  assert(oeKinds.includes("model_request"), "the Event log records model_request");
  assert(oeKinds.includes("model_response"), "the Event log records model_response");
  assert(oeKinds.includes("usage"), "the Event log records token/latency usage");

  const oeFinished = await finishSession(organizationId, oeSession.id, {
    clock: oeClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: oeDispatcher,
  });
  assert(oeFinished.status === "finished", "an Open-Ended Session finishes without a score");
  assert(oeFinished.attempt?.status === "scoring", "finishing creates a `scoring` Attempt");
  assert(oeFinished.judgeStatus === "pending", "the Session is pending judging");
  assert(oeFinished.result === null, "no values are fabricated while scoring");
  assert(oeFinished.scoring === true, "the read model exposes the scoring state");
  assert(oeJobs.length === 1, "exactly one judge job is dispatched");
  const oeJob = oeJobs[0];
  assert(oeJob.metadata.sessionId === oeSession.id, "the judge job is keyed by the Session");
  assert(typeof oeJob.metadata.attemptId === "number", "the judge job is keyed by the Attempt");
  assert((oeJob.request as JudgeWorkerRequest).agentOutputs.length === salesQuestion.nRuns, "the judge receives every recorded run");
  assert((oeJob.request as JudgeWorkerRequest).testCase.id === salesMaterials.material.manifest.testCases[0].id, "the judge receives the Test Case");
  assert(oeJob.request.llm.apiKey === "", "the queued judge payload never stores the provider credential");
  const judgingEventsBefore = oeEventsAfterTurn.length;

  await beginJudging(oeJob.metadata, { clock: oeClock.clock });
  const oeAfterBegin = await getSession(organizationId, oeSession.id, { clock: oeClock.clock });
  assert(oeAfterBegin.judgeStatus === "pending", "judging_started does not complete the Session");
  const oeStartedEvents = await getSessionEvents(organizationId, oeSession.id);
  assert(
    oeStartedEvents.some((event) => event.kind === "judging_started"),
    "judging_started is recorded before the judge result lands",
  );
  const oeJudgeRun = perfectJudgeRun(salesQuestion, (oeJob.request as JudgeWorkerRequest).agentOutputs);
  const oeJudged = await applyJudgeOutcome(oeJob.metadata, oeJudgeRun, { clock: oeClock.clock });
  assert(oeJudged?.judgeStatus === "completed", "applying the judge result completes judging");
  assert(oeJudged?.attempt?.status === "scored", "the Attempt becomes scored");
  assert(oeJudged?.attempt?.weightedTotal === 100, "the moved scoring math yields the expected Weighted Total");
  equal(
    oeJudged?.result?.dimensions.map((dimension) => dimension.dimension),
    ["output", "prompt", "token_efficiency"],
    "an Open-Ended result scores the three dimensions",
  );
  assert(
    (oeJudged?.result?.dimensions ?? []).every(
      (dimension) => !["time_spent", "execution_time"].includes(dimension.dimension as string),
    ),
    "a stored Open-Ended result carries no retired time dimension",
  );
  assert(oeJudged?.scoring === false, "the Session is no longer scoring");
  assert(oeJudged?.result?.preview === false, "an examinee result is not a preview");
  assert(oeJudged?.turns[0]?.tokens?.total === 150, "the Turn records aggregated token usage");
  assert(oeJudged?.turns[0]?.agentDurationMs !== null, "the Turn records the aggregated agent duration");
  const oeAllEvents = await getSessionEvents(organizationId, oeSession.id);
  assert(oeAllEvents.length > judgingEventsBefore, "judging appends Events");
  assert(oeAllEvents.some((event) => event.kind === "judging_started"), "judging_started is recorded");
  assert(oeAllEvents.some((event) => event.kind === "judging_completed"), "judging_completed is recorded");
  assert(verifyEventChain(oeAllEvents).ok, "the judged Event chain verifies");
  const oeAttemptRow = await getSessionProjectionSnapshot(organizationId, oeSession.id);
  assert(oeAttemptRow.attempt?.status === "scored", "the Attempt projection is scored");
  const oeRebuildBefore = await getSessionProjectionSnapshot(organizationId, oeSession.id);
  await rebuildSessionProjections(organizationId, oeSession.id);
  equal(
    await getSessionProjectionSnapshot(organizationId, oeSession.id),
    oeRebuildBefore,
    "the judged Open-Ended Session rebuilds byte-identically from its Event log",
  );
  const oeSeq = oeJudged?.lastEventSeq;
  await applyJudgeOutcome(oeJob.metadata, oeJudgeRun, { clock: oeClock.clock });
  assert(
    (await getSession(organizationId, oeSession.id)).lastEventSeq === oeSeq,
    "replaying the same judge result is idempotent (no duplicate Events)",
  );

  console.log("Open-Ended Preview Session judging");
  const attemptCountBeforePreview = await countAttempts(organizationId, salesQuestion.id);
  const oePreviewJobs: JudgeJobData[] = [];
  const oePreviewDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      oePreviewJobs.push(data);
    },
  };
  const oePreview = await startSession(
    organizationId,
    { questionKey: salesQuestion.key, origin: "preview" },
    { clock: oeClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: oePreviewDispatcher },
  );
  await submitTurn(
    organizationId,
    oePreview.id,
    { examineeInput: oePrompt, timeSpentMs: 90_000 },
    { clock: oeClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: oePreviewDispatcher },
  );
  const oePreviewFinished = await finishSession(organizationId, oePreview.id, {
    clock: oeClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: oePreviewDispatcher,
  });
  assert(oePreviewFinished.attempt === null, "a Preview Session queues judging without an Attempt");
  assert(oePreviewFinished.scoring, "the Preview Session is in the scoring state");
  await applyJudgeOutcome(
    oePreviewJobs[0].metadata,
    perfectJudgeRun(salesQuestion, (oePreviewJobs[0].request as JudgeWorkerRequest).agentOutputs),
    { clock: oeClock.clock },
  );
  const oePreviewState = await getSession(organizationId, oePreview.id);
  assert(oePreviewState.result?.preview === true, "the Preview result is stored and flagged as a preview");
  assert(
    (await countAttempts(organizationId, salesQuestion.id)) === attemptCountBeforePreview,
    "a judged Preview Session never creates an Attempt",
  );

  console.log("Repeat Count executes in the engine (N = 2)");
  const financeQuestion = await getQuestionByKey(organizationId, "finance-vendor-invoice-audit");
  if (!financeQuestion) throw new Error("The seeded finance Question is missing.");
  const financeEmployees = (await listEmployees(organizationId)).filter((entry) => entry.functionSlug === "business");
  const repeatRuns: number[] = [];
  const repeatRunner: AgentRunner = async ({ run }) => {
    repeatRuns.push(run);
    return {
      agentOutput: `DISCREPANCY: total | EXPECTED: $85,500 | FOUND: $84,000 (run ${run})`,
      tokens: { input: 120, output: 30, total: 150 },
      agentDurationMs: run === 0 ? 1_000 : 3_000,
      model: "deepseek-flash",
    };
  };
  const repeatJobs: JudgeJobData[] = [];
  const repeatDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      repeatJobs.push(data);
    },
  };
  const repeatClock = makeClock("2026-02-02T09:00:00.000Z");
  const repeatSession = await startSession(
    organizationId,
    { questionKey: financeQuestion.key, origin: "examinee", employeeId: financeEmployees[0].id },
    { clock: repeatClock.clock, agentRunner: repeatRunner, judgeDispatcher: repeatDispatcher },
  );
  repeatClock.advance(180_000);
  await submitTurn(
    organizationId,
    repeatSession.id,
    { examineeInput: "You are a financial auditor. Compare the summary with the invoice lines and use the exact output format.", timeSpentMs: 180_000 },
    { clock: repeatClock.clock, agentRunner: repeatRunner, judgeDispatcher: repeatDispatcher },
  );
  assert(repeatRuns.length === 2, "the engine makes N agent calls for one Open-Ended Turn");
  await finishSession(organizationId, repeatSession.id, {
    clock: repeatClock.clock,
    agentRunner: repeatRunner,
    judgeDispatcher: repeatDispatcher,
  });
  assert((repeatJobs[0].request as JudgeWorkerRequest).agentOutputs.length === 2, "the judge worker is asked to judge every run");
  const repeatJudged = await applyJudgeOutcome(
    repeatJobs[0].metadata,
    perfectJudgeRun(financeQuestion, (repeatJobs[0].request as JudgeWorkerRequest).agentOutputs),
    { clock: repeatClock.clock },
  );
  assert(repeatJudged?.turns[0]?.tokens?.total === 300, "Repeat Count Token Efficiency sums the run tokens");
  assert(repeatJudged?.turns[0]?.agentDurationMs === 2_000, "Repeat Count Execution Time is the mean run duration");
  assert(repeatJudged?.attempt?.status === "scored", "the Repeat Count Attempt is scored once");

  console.log("Judge failures record a terminal failure instead of stranding the Attempt");
  const failureJobs: JudgeJobData[] = [];
  const failureDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      failureJobs.push(data);
    },
  };
  const failureClock = makeClock("2026-02-03T09:00:00.000Z");
  const failureSession = await startSession(
    organizationId,
    { questionKey: salesQuestion.key, origin: "examinee", employeeId: oeSalesEmployees[2].id },
    { clock: failureClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: failureDispatcher },
  );
  await submitTurn(
    organizationId,
    failureSession.id,
    { examineeInput: oePrompt, timeSpentMs: 60_000 },
    { clock: failureClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: failureDispatcher },
  );
  const failureFinished = await finishSession(organizationId, failureSession.id, {
    clock: failureClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: failureDispatcher,
  });
  assert(failureFinished.attempt?.status === "scoring", "the Attempt waits in scoring while the queue retries");
  const failedState = await applyJudgeFailure(failureJobs[0].metadata, new Error("judge model unavailable"), {
    clock: failureClock.clock,
  });
  assert(failedState?.attempt?.status === "failed", "the terminal failure is recorded on the Attempt");
  assert(failedState?.attempt?.error === "judge model unavailable", "the terminal failure reason is stored");
  assert(failedState?.judgeStatus === "failed", "the Session records the terminal judge failure");
  assert(failedState?.result === null, "a failed Attempt has no fabricated result");
  assert(failedState?.scoring === false, "a failed Attempt is no longer scoring");
  const failedEvents = await getSessionEvents(organizationId, failureSession.id);
  const failedCompletion = failedEvents.filter((event) => event.kind === "judging_completed");
  assert(
    failedCompletion.some((event) => event.payload.status === "failed"),
    "the terminal failure is recorded as a judging_completed Event",
  );
  await applyJudgeOutcome(
    failureJobs[0].metadata,
    perfectJudgeRun(salesQuestion, (failureJobs[0].request as JudgeWorkerRequest).agentOutputs),
    { clock: failureClock.clock },
  );
  assert(
    (await getSession(organizationId, failureSession.id)).lastEventSeq === failedState?.lastEventSeq,
    "a late success cannot overwrite a recorded terminal failure",
  );

  console.log("Judge dispatch is atomic with the Session finish");
  const atomicClock = makeClock("2026-02-04T09:00:00.000Z");
  const atomicSession = await startSession(
    organizationId,
    { questionKey: salesQuestion.key, origin: "examinee", employeeId: oeSalesEmployees[3].id },
    { clock: atomicClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: oeDispatcher },
  );
  await submitTurn(
    organizationId,
    atomicSession.id,
    { examineeInput: oePrompt, timeSpentMs: 30_000 },
    { clock: atomicClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: oeDispatcher },
  );
  const eventsBeforeFailedFinish = (await getSessionEvents(organizationId, atomicSession.id)).length;
  const failingDispatcher: JudgeDispatcher = {
    async enqueue() {
      throw new Error("queue unavailable");
    },
  };
  let finishRejected = false;
  try {
    await finishSession(organizationId, atomicSession.id, {
      clock: atomicClock.clock,
      agentRunner: oeAgentRunner,
      judgeDispatcher: failingDispatcher,
    });
  } catch (error) {
    finishRejected = (error as Error).message.includes("queue unavailable");
  }
  assert(finishRejected, "a failed judge enqueue fails the finish request");
  const afterFailedFinish = await getSession(organizationId, atomicSession.id, { clock: atomicClock.clock });
  assert(afterFailedFinish.status === "active", "the Session stays active when the finish transaction rolls back");
  assert(afterFailedFinish.attempt === null, "no scoring Attempt survives a rolled-back finish");
  assert(
    (await getSessionEvents(organizationId, atomicSession.id)).length === eventsBeforeFailedFinish,
    "no session_finished Event survives a rolled-back finish",
  );
  const retriedFinish = await finishSession(organizationId, atomicSession.id, {
    clock: atomicClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: oeDispatcher,
  });
  assert(retriedFinish.attempt?.status === "scoring", "the finish can be retried once the queue is available");

  console.log("Expiry with an Open-Ended Turn still creates a judged Attempt");
  const expiryOeClock = makeClock("2026-02-05T09:00:00.000Z");
  const expiryOeJobs: JudgeJobData[] = [];
  const expiryOeDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      expiryOeJobs.push(data);
    },
  };
  const expiryOe = await startSession(
    organizationId,
    { questionKey: salesQuestion.key, origin: "examinee", employeeId: oeSalesEmployees[4].id },
    { clock: expiryOeClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: expiryOeDispatcher },
  );
  await submitTurn(
    organizationId,
    expiryOe.id,
    { examineeInput: oePrompt, timeSpentMs: 20_000 },
    { clock: expiryOeClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: expiryOeDispatcher },
  );
  expiryOeClock.advance(salesQuestion.timeLimitSeconds * 1000 + 1);
  const expiredOe = await getSession(organizationId, expiryOe.id, {
    clock: expiryOeClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: expiryOeDispatcher,
  });
  assert(expiredOe.status === "expired", "expiry marks the Open-Ended Session expired");
  assert(expiredOe.attempt?.status === "scoring", "expiry with Turns creates the scoring Attempt");
  assert(expiryOeJobs.length === 1, `expiry enqueues judging for the recorded Turn (got ${expiryOeJobs.length})`);

  console.log("Stale scoring Sessions are failed by the sweep");
  const staleJobs: JudgeJobData[] = [];
  const staleDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      staleJobs.push(data);
    },
  };
  const staleClock = makeClock("2026-02-06T09:00:00.000Z");
  const staleSession = await startSession(
    organizationId,
    { questionKey: salesQuestion.key, origin: "examinee", employeeId: oeSalesEmployees[5].id },
    { clock: staleClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: staleDispatcher },
  );
  await submitTurn(
    organizationId,
    staleSession.id,
    { examineeInput: oePrompt, timeSpentMs: 10_000 },
    { clock: staleClock.clock, agentRunner: oeAgentRunner, judgeDispatcher: staleDispatcher },
  );
  await finishSession(organizationId, staleSession.id, {
    clock: staleClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: staleDispatcher,
  });
  assert((await getSession(organizationId, staleSession.id, { clock: staleClock.clock })).scoring, "the Session is stuck scoring before the sweep");
  staleClock.advance(10 * 60 * 1000);
  const swept = await sweepStaleJudging(60_000, {
    clock: staleClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: staleDispatcher,
  });
  assert(swept >= 1, "the stale judging sweep finds the stuck Session");
  const staleState = await getSession(organizationId, staleSession.id, {
    clock: staleClock.clock,
    agentRunner: oeAgentRunner,
    judgeDispatcher: staleDispatcher,
  });
  assert(staleState.attempt?.status === "failed", "the sweep records a terminal failure on the Attempt");
  assert(staleState.judgeStatus === "failed", "the sweep records the failure on the Session");
  assert(staleState.scoring === false, "the swept Session is no longer scoring");
  assert(staleJobs.length === 1, "the sweep never re-enqueues a judge job");

  console.log("database invariants");
  const oneActive = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.organizationId, organizationId),
        eq(sessions.origin, "examinee"),
        eq(sessions.status, "active"),
        eq(sessions.employeeId, lifecycleEmployeeId),
        eq(sessions.questionId, itQuestion.id),
      ),
    );
  assert(oneActive.length <= 1, "the database never holds two active examinee Sessions for one employee/Question");

}

function perfectJudgeRun(question: QuestionRecord, agentOutputs: { run: number }[]): JudgeWorkerRun {
  const outputValues: Record<string, { value: number | boolean; evidence: string }> = {};
  const promptValues: Record<string, { value: number | boolean; evidence: string }> = {};
  for (const field of question.fields) {
    // Full marks under the current rules, derived from the canonical definition
    // (#206, ADR-0054) rather than re-coding the curve here.
    const value = fullMarksFieldValue(field.kind, field.target);
    const target = { value, evidence: "recorded evidence" };
    if (field.dimension === "output") outputValues[field.key] = target;
    else promptValues[field.key] = target;
  }
  return {
    response: {
      protocolVersion: 2,
      ok: true,
      judged: agentOutputs.map((output) => ({
        run: output.run,
        outputValues,
        promptValues,
        judgeTokens: { input: 5, output: 5, total: 10 },
        judgeDurationMs: 1,
      })),
      warnings: [],
    },
    warnings: [],
    wallMs: 1,
    stderr: "",
  };
}

async function createExaminee(
  organizationId: number,
  createdByUserId: number,
  functionId: number,
  name: string,
  email: string,
): Promise<AuthIdentity> {
  const account = await createEmployeeAccount(
    { organizationId, createdByUserId, name, email, functionId, jobTitle: "Consultant" },
    "http://127.0.0.1:3100",
    72,
  );
  const exchanged = await exchangeInvite(account.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the invite: ${exchanged.code}`);
  return exchanged.identity;
}

async function createOtherTenantFunction(organizationId: number): Promise<number> {
  const [row] = await getDb()
    .insert(functions)
    .values({ organizationId, slug: "sales", name: "Sales", sortOrder: 1 })
    .returning({ id: functions.id });
  return row.id;
}

await main();
});
