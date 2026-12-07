/**
 * Attempt Policy and Final Score (ticket #21).
 *
 * Proves, against real Postgres with a scripted clock:
 *
 * - the policy (`maxAttempts` 1–5, aggregation first/latest/highest/average) is
 *   admin-editable through the question API, defaults sensibly, and is excluded
 *   from the config hash so it does not invalidate Ready;
 * - only finished Attempts count against `maxAttempts`, and a start beyond the
 *   limit is rejected; opening or abandoning a Session never consumes one;
 * - every Attempt snapshots the policy in force, and later policy changes never
 *   rewrite stored Attempt scores;
 * - Final Score is derived per employee per Question by the policy (first,
 *   latest, highest, average) while Conversation Attempts stay unscored and have
 *   no Final Score.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:policy
 */

import { closeDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { runMigrations } from "../src/lib/db/migrate";
import {
  finishSession,
  getSession,
  getSessionProjectionSnapshot,
  startSession,
  submitTurn,
  updateSubmission,
} from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import { createSessionCookie } from "../src/lib/auth/session";
import { authenticateUser, type AuthIdentity } from "../src/lib/auth/identity";
import { PATCH as patchQuestionRoute } from "../src/app/api/questions/[key]/route";
import {
  countAttemptsForEmployee,
  createQuestion,
  getLatestValidation,
  getQuestionByKey,
  listAttemptScoreFacts,
  listEmployees,
} from "../src/lib/repository";
import { defaultWeights } from "../src/lib/question-config";
import { checkReadiness } from "../src/lib/readiness";
import { buildDashboard } from "../src/lib/analytics";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { canStartAttempt, resolveFinalScore } from "../src/lib/attempt-policy";
import {
  DEFAULT_ATTEMPT_POLICY,
  clampMaxAttempts,
  type AttemptAggregation,
  type AttemptScoreFact,
} from "../src/lib/types";
import { resetTestDatabase } from "./test-helpers";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function equal(actual: unknown, expected: unknown, message: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

function makeClock(startIso: string) {
  let current = new Date(startIso).getTime();
  return {
    clock: (): string => new Date(current).toISOString(),
    advance(ms: number): void {
      current += ms;
    },
  };
}

const BASE = "http://127.0.0.1:3100";

function patchRequest(cookie: string, key: string, body: unknown): Request {
  return new Request(`${BASE}/api/questions/${key}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie, origin: BASE },
    body: JSON.stringify(body),
  });
}

async function body<T extends Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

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
    assert(false, `${message} (threw ${error instanceof Error ? error.message : String(error)})`);
    return null;
  }
}

/** Records one finished Multiple Choice Attempt through the engine. */
async function recordMcAttempt(args: {
  organizationId: number;
  question: NonNullable<Awaited<ReturnType<typeof getQuestionByKey>>>;
  employeeId: number;
  correct: boolean;
  clock: ReturnType<typeof makeClock>;
}): Promise<{ sessionId: number; weightedTotal: number | null }> {
  const { organizationId, question, employeeId, correct, clock } = args;
  const correctIds = question.options.filter((option) => option.isCorrect).map((option) => option.id);
  const wrongIds = question.options.filter((option) => !option.isCorrect).map((option) => option.id);
  const session = await startSession(
    organizationId,
    { questionKey: question.key, origin: "examinee", employeeId },
    { clock: clock.clock },
  );
  clock.advance(10_000);
  await submitTurn(
    organizationId,
    session.id,
    { selectedOptionIds: correct ? correctIds : wrongIds.slice(0, 1), timeSpentMs: 10_000 },
    { clock: clock.clock },
  );
  clock.advance(2_000);
  const finished = await finishSession(organizationId, session.id, { clock: clock.clock });
  return { sessionId: session.id, weightedTotal: finished.attempt?.weightedTotal ?? null };
}

async function main(): Promise<void> {
  console.log("Attempt Policy and Final Score test");
  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData();
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const adminCookie = (await createSessionCookie(admin)).header;
  const itQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  const conversationQuestion = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  const itEmployees = (await listEmployees(organizationId)).filter((employee) => employee.functionSlug === "it");
  const salesEmployees = (await listEmployees(organizationId)).filter((employee) => employee.functionSlug === "sales");
  if (!itQuestion || !conversationQuestion) throw new Error("The seeded Questions are missing.");
  if (itEmployees.length < 3 || salesEmployees.length < 1) throw new Error("The seeded Employees are missing.");
  // A fresh Multiple Choice probe keeps this suite independent of the seeded demo
  // Attempts (which already consume the seeded employees' attempts).
  const probeQuestion = await createQuestion(organizationId, {
    key: "attempt-policy-probe",
    functionId: itQuestion.functionId,
    title: "Attempt policy probe",
    type: "multiple_choice",
    statement: "Pick the correct option for the attempt policy probe.",
    desiredAnswer: "",
    timeLimitSeconds: 180,
    nRuns: 1,
    dimensionWeights: defaultWeights("multiple_choice"),
    fields: [],
    options: [
      { label: "A", text: "Correct", isCorrect: true },
      { label: "B", text: "Wrong", isCorrect: false },
      { label: "C", text: "Also wrong", isCorrect: false },
    ],
  });

  console.log("Pure Final Score derivation");
  const facts: AttemptScoreFact[] = [
    { id: 1, status: "scored", weightedTotal: 40, createdAt: "2026-01-01T00:00:00.000Z" },
    { id: 2, status: "scored", weightedTotal: 80, createdAt: "2026-01-02T00:00:00.000Z" },
    { id: 3, status: "scored", weightedTotal: 60, createdAt: "2026-01-03T00:00:00.000Z" },
  ];
  equal(resolveFinalScore(facts, "first").finalScore, 40, "first resolves the earliest Attempt");
  equal(resolveFinalScore(facts, "latest").finalScore, 60, "latest resolves the newest Attempt");
  equal(resolveFinalScore(facts, "highest").finalScore, 80, "highest resolves the best Attempt");
  equal(resolveFinalScore(facts, "average").finalScore, 60, "average resolves the mean of stored scores");
  equal(resolveFinalScore(facts, "highest").basedOnAttemptId, 2, "highest names the Attempt it came from");
  equal(
    resolveFinalScore(
      [...facts, { id: 4, status: "unscored", weightedTotal: null, createdAt: "2026-01-04T00:00:00.000Z" }],
      "highest",
    ).scoredAttemptCount,
    3,
    "unscored Attempts are counted but never enter score derivation",
  );
  equal(resolveFinalScore([], "highest").finalScore, null, "no Attempts derives no Final Score");
  equal(
    resolveFinalScore(
      [{ id: 9, status: "unscored", weightedTotal: null, createdAt: "2026-01-01T00:00:00.000Z" }],
      "highest",
    ).finalScore,
    null,
    "Conversation Attempts have no Final Score",
  );
  assert(canStartAttempt(DEFAULT_ATTEMPT_POLICY, 0) === true, "a fresh employee may start");
  assert(canStartAttempt(DEFAULT_ATTEMPT_POLICY, 1) === false, "the default policy allows one Attempt");

  console.log("Admin-editable policy excludes from the config hash");
  const hashBefore = itQuestion.configHash;
  const policyPatch = await patchQuestionRoute(
    patchRequest(adminCookie, itQuestion.key, { maxAttempts: 2, attemptAggregation: "highest" }),
    { params: Promise.resolve({ key: itQuestion.key }) },
  );
  assert(policyPatch.status === 200 && (await body(policyPatch)).ok === true, "the admin can change the Attempt Policy via the API");
  const withPolicy = await getQuestionByKey(organizationId, itQuestion.key);
  equal(withPolicy?.maxAttempts, 2, "maxAttempts is stored");
  equal(withPolicy?.attemptAggregation, "highest", "attemptAggregation is stored");
  equal(withPolicy?.configHash, hashBefore, "a policy-only change leaves the config hash unchanged");
  const stillReady = checkReadiness(withPolicy!, await getLatestValidation(organizationId, itQuestion.id));
  assert(stillReady.status === "ready", "a policy-only change does not invalidate the stored Validation");

  const probeBefore = probeQuestion.configHash;
  const probePolicyPatch = await patchQuestionRoute(
    patchRequest(adminCookie, probeQuestion.key, { maxAttempts: 2, attemptAggregation: "highest" }),
    { params: Promise.resolve({ key: probeQuestion.key }) },
  );
  assert(probePolicyPatch.status === 200, "the probe Question accepts an Attempt Policy");
  const probe = await getQuestionByKey(organizationId, probeQuestion.key);
  if (!probe) throw new Error("The probe Question disappeared.");
  equal(probe.configHash, probeBefore, "the probe config hash is unchanged by a policy-only update");
  equal(probe.options.length, 3, "a partial PATCH preserves the answer options");

  console.log("Finished Attempts enforce maxAttempts; sessions do not");
  const clock = makeClock("2026-04-01T09:00:00.000Z");
  const employeeA = itEmployees[0];
  equal(await countAttemptsForEmployee(organizationId, employeeA.id, probe.id), 0, "a fresh employee has no Attempts");
  const first = await recordMcAttempt({ organizationId, question: probe, employeeId: employeeA.id, correct: true, clock });
  assert(first.weightedTotal !== null && first.weightedTotal > 0, "the first Attempt is scored");
  equal(await countAttemptsForEmployee(organizationId, employeeA.id, probe.id), 1, "a finished Attempt counts against maxAttempts");
  const second = await recordMcAttempt({ organizationId, question: probe, employeeId: employeeA.id, correct: false, clock });
  assert(second.weightedTotal !== null, "the second Attempt is scored");
  await expectEngineError(
    "ATTEMPT_LIMIT_REACHED",
    () =>
      startSession(
        organizationId,
        { questionKey: probe.key, origin: "examinee", employeeId: employeeA.id },
        { clock: clock.clock },
      ),
    "a start beyond maxAttempts is rejected",
  );

  console.log("Policy snapshots and immutable stored scores");
  const firstSnapshot = await getSessionProjectionSnapshot(organizationId, first.sessionId);
  equal(firstSnapshot.attempt?.maxAttempts, 2, "the Attempt snapshots maxAttempts");
  equal(firstSnapshot.attempt?.attemptAggregation, "highest", "the Attempt snapshots the aggregation");
  const latestPatch = await patchQuestionRoute(
    patchRequest(adminCookie, probe.key, { maxAttempts: 2, attemptAggregation: "latest" }),
    { params: Promise.resolve({ key: probe.key }) },
  );
  assert(latestPatch.status === 200, "the policy can be changed after Attempts exist");
  const probeAfterLatest = await getQuestionByKey(organizationId, probe.key);
  equal(probeAfterLatest?.attemptAggregation, "latest", "the policy change lands on the same Question");
  const afterPolicyChange = await getSessionProjectionSnapshot(organizationId, first.sessionId);
  equal(afterPolicyChange.attempt?.weightedTotal, firstSnapshot.attempt?.weightedTotal, "stored Attempt scores are never rewritten");
  equal(afterPolicyChange.attempt?.resultJson, firstSnapshot.attempt?.resultJson, "stored Attempt results are never rewritten");
  equal(afterPolicyChange.attempt?.attemptAggregation, "highest", "the stored Attempt keeps its policy snapshot");

  const scoreFacts = await listAttemptScoreFacts(organizationId, employeeA.id, probe.id);
  equal(scoreFacts.length, 2, "both finished Attempts are score facts");
  const highest = resolveFinalScore(scoreFacts, "highest");
  const latest = resolveFinalScore(scoreFacts, "latest");
  equal(highest.finalScore, Math.max(first.weightedTotal ?? 0, second.weightedTotal ?? 0), "highest policy derives the best stored score");
  equal(latest.finalScore, second.weightedTotal, "latest policy derives the newest stored score");
  assert(
    highest.finalScore !== null && latest.finalScore !== null && highest.finalScore !== latest.finalScore,
    "different policies can resolve different Final Scores over the same stored Attempts",
  );

  console.log("Opening and abandoning Sessions never consume an Attempt");
  const employeeB = itEmployees[1];
  const abandonClock = makeClock("2026-04-02T09:00:00.000Z");
  const opened = await startSession(
    organizationId,
    { questionKey: probe.key, origin: "examinee", employeeId: employeeB.id },
    { clock: abandonClock.clock },
  );
  equal(await countAttemptsForEmployee(organizationId, employeeB.id, probe.id), 0, "opening a Session consumes no Attempt");
  abandonClock.advance(probe.timeLimitSeconds * 1000 + 1);
  assert((await getSession(organizationId, opened.id, { clock: abandonClock.clock })).status === "abandoned", "the idle Session is abandoned");
  equal(await countAttemptsForEmployee(organizationId, employeeB.id, probe.id), 0, "an abandoned Session consumes no Attempt");
  const retry = await startSession(
    organizationId,
    { questionKey: probe.key, origin: "examinee", employeeId: employeeB.id },
    { clock: abandonClock.clock },
  );
  assert(retry.status === "active", "the employee can start again after an abandoned Session");

  console.log("Unlimited Attempts (#128)");
  // Pure gate arithmetic: Unlimited is its own policy value, not a large number.
  assert(
    canStartAttempt({ maxAttempts: 1, unlimitedAttempts: true, attemptAggregation: "highest" }, 100) === true,
    "Unlimited allows a start past any finite maximum",
  );
  equal(clampMaxAttempts(12), 12, "the typed maximum accepts a number beyond the old 1-5 range");
  equal(clampMaxAttempts(-3), 0, "a negative maximum clamps to the non-negative floor");
  equal(clampMaxAttempts(2.6), 3, "the typed maximum rounds to a whole number");

  const unlimitedPatch = await patchQuestionRoute(
    patchRequest(adminCookie, probe.key, { maxAttempts: 12, unlimitedAttempts: true }),
    { params: Promise.resolve({ key: probe.key }) },
  );
  assert(unlimitedPatch.status === 200, "the admin can set Unlimited attempts with a typed maximum");
  const unlimitedProbe = await getQuestionByKey(organizationId, probe.key);
  equal(unlimitedProbe?.unlimitedAttempts, true, "Unlimited is stored as an explicit policy value");
  equal(unlimitedProbe?.maxAttempts, 12, "the typed maximum is stored as given");
  equal(unlimitedProbe?.configHash, probeBefore, "Unlimited Attempts is excluded from the config hash");
  const unlimitedValidation = await getLatestValidation(organizationId, probe.id);
  assert(
    checkReadiness(unlimitedProbe!, unlimitedValidation).status === "ready",
    "an Unlimited Attempts save keeps the Question Ready",
  );

  // employeeA is already at the old finite maximum (2 finished Attempts).
  equal(
    await countAttemptsForEmployee(organizationId, employeeA.id, probe.id),
    2,
    "the employee starts at the previous finite maximum",
  );
  const third = await recordMcAttempt({
    organizationId,
    question: unlimitedProbe!,
    employeeId: employeeA.id,
    correct: true,
    clock,
  });
  equal(
    await countAttemptsForEmployee(organizationId, employeeA.id, probe.id),
    3,
    "an Unlimited Question lets the employee start past the previous finite limit",
  );
  const unlimitedSnapshot = await getSessionProjectionSnapshot(organizationId, third.sessionId);
  equal(unlimitedSnapshot.attempt?.unlimitedAttempts, true, "the Attempt snapshots the Unlimited policy value");
  equal(unlimitedSnapshot.attempt?.maxAttempts, 12, "the Attempt snapshots the typed maximum");
  const unlimitedFacts = await listAttemptScoreFacts(organizationId, employeeA.id, probe.id);
  equal(unlimitedFacts.length, 3, "all three Attempts are score facts under Unlimited");
  equal(
    resolveFinalScore(unlimitedFacts, "highest").attemptCount,
    3,
    "Final Score aggregation is unchanged under Unlimited",
  );
  equal(
    resolveFinalScore(unlimitedFacts, "highest").finalScore,
    Math.max(...unlimitedFacts.map((fact) => fact.weightedTotal ?? 0)),
    "the highest Attempt still resolves the Final Score under Unlimited",
  );
  const latestAfterUnlimited = resolveFinalScore(unlimitedFacts, "latest");

  // Lowering a finite maximum after Attempts exist still blocks new starts.
  const finitePatch = await patchQuestionRoute(
    patchRequest(adminCookie, probe.key, { maxAttempts: 2, unlimitedAttempts: false }),
    { params: Promise.resolve({ key: probe.key }) },
  );
  assert(finitePatch.status === 200, "the admin can switch Unlimited back off");
  const finiteProbe = await getQuestionByKey(organizationId, probe.key);
  equal(finiteProbe?.unlimitedAttempts, false, "the finite policy is stored again");
  await expectEngineError(
    "ATTEMPT_LIMIT_REACHED",
    () =>
      startSession(
        organizationId,
        { questionKey: probe.key, origin: "examinee", employeeId: employeeA.id },
        { clock: clock.clock },
      ),
    "lowering a finite maximum after Attempts exist still blocks a new start",
  );

  console.log("Conversation Attempts are scored asynchronously and have no Final Score before the judge lands");
  const conversationEmployee = salesEmployees[0];
  const conversationClock = makeClock("2026-04-03T09:00:00.000Z");
  const conversationRunner: ConversationAgentRunner = async () => ({
    agentOutput: "A recorded-shape reply.",
    tokens: { input: 40, output: 20, total: 60 },
    agentDurationMs: 100,
    model: "deepseek-flash",
  });
  const conversationSession = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: conversationEmployee.id },
    { clock: conversationClock.clock, conversationAgentRunner: conversationRunner },
  );
  conversationClock.advance(5_000);
  await submitTurn(
    organizationId,
    conversationSession.id,
    { examineeInput: "Draft the brief.", clientRequestId: "policy-conv-1" },
    { clock: conversationClock.clock, conversationAgentRunner: conversationRunner },
  );
  await updateSubmission(
    organizationId,
    conversationSession.id,
    { text: "Final brief." },
    { clock: conversationClock.clock },
  );
  conversationClock.advance(2_000);
  const finishedConversation = await finishSession(organizationId, conversationSession.id, { clock: conversationClock.clock });
  assert(
    finishedConversation.attempt?.status === "scoring",
    "the instrumented Conversation Attempt is created in scoring",
  );
  assert(finishedConversation.judgeStatus === "pending", "the Conversation awaits the queued v3 judge");
  const conversationSnapshot = await getSessionProjectionSnapshot(organizationId, conversationSession.id);
  equal(conversationSnapshot.attempt?.maxAttempts, conversationQuestion.maxAttempts, "the Conversation Attempt snapshots the policy");
  const conversationFacts = await listAttemptScoreFacts(organizationId, conversationEmployee.id, conversationQuestion.id);
  equal(conversationFacts.length, 1, "the Conversation Attempt counts as a finished Attempt");
  equal(resolveFinalScore(conversationFacts, conversationQuestion.attemptAggregation).finalScore, null, "the Conversation Final Score is null");
  await expectEngineError(
    "ATTEMPT_LIMIT_REACHED",
    () =>
      startSession(
        organizationId,
        { questionKey: conversationQuestion.key, origin: "examinee", employeeId: conversationEmployee.id },
        { clock: conversationClock.clock },
      ),
    "a Conversation Attempt counts against its maxAttempts (default 1)",
  );

  console.log("Dashboard derives Final Scores per employee per Question");
  const dashboard = await buildDashboard(organizationId, null);
  const employeeAFinal = dashboard.finalScores.find(
    (row) => row.employeeId === employeeA.id && row.questionKey === probe.key,
  );
  assert(employeeAFinal !== undefined, "the dashboard has a Final Score row for the employee/Question");
  equal(employeeAFinal?.aggregation, "latest", "the Final Score row uses the policy in force");
  equal(employeeAFinal?.finalScore, latestAfterUnlimited.finalScore, "the dashboard Final Score matches the policy derivation");
  equal(employeeAFinal?.attemptCount, 3, "the Final Score row counts every Attempt");
  const conversationFinal = dashboard.finalScores.find(
    (row) => row.employeeId === conversationEmployee.id && row.questionKey === conversationQuestion.key,
  );
  assert(conversationFinal?.finalScore === null, "a Conversation-only Final Score row is unscored");
  equal(conversationFinal?.scoredAttemptCount, 0, "the Conversation row has no scored Attempts");
  assert(
    dashboard.finalScores.every((row) => row.finalScore === null || (row.finalScore >= 0 && row.finalScore <= 100)),
    "every derived Final Score is either absent or within 0–100",
  );

  console.log("Policy validation of the API inputs");
  const invalidPatch = await patchQuestionRoute(
    patchRequest(adminCookie, probe.key, { maxAttempts: 9, attemptAggregation: "bogus" }),
    { params: Promise.resolve({ key: probe.key }) },
  );
  assert(invalidPatch.status === 200, "an unknown aggregation falls back rather than corrupting the record");
  const clamped = await getQuestionByKey(organizationId, probe.key);
  equal(clamped?.maxAttempts, 9, "the typed maximum is stored as given (no 1-5 preset range)");
  assert(
    (["first", "latest", "highest", "average"] as AttemptAggregation[]).includes(clamped!.attemptAggregation),
    "an unknown aggregation falls back to a valid one",
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeQueueClient().catch(() => undefined);
    await closeDb();
  });
