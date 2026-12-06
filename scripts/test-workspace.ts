/**
 * Employee View test (ticket #24).
 *
 * Proves, against real Postgres with the offline seed and a scripted Agent Under
 * Test (no provider key, network, Python or sleeping):
 *
 * - the Employee workspace lists only Ready Questions for the employee's
 *   Function, with finished-attempt counts, remaining attempts under the Attempt
 *   Policy and a derived Final Score;
 * - a not-Ready or archived Question is absent, and another Function's Question
 *   is not takeable (the take gate returns null / an unavailable plate);
 * - an employee starts a Session through the authenticated API, is refused a
 *   second one with a resumable `SESSION_ACTIVE` pointer, resumes it by reading
 *   the same Session, and finishes it into a stored Attempt;
 * - the Attempt count and remaining attempts update from the stored Attempt, the
 *   next start is refused with `ATTEMPT_LIMIT_REACHED`, and the employee's own
 *   read-only evidence list contains the finished Attempt;
 * - a reload that lands between the Turn and Finish resumes to a completed
 *   Attempt rather than stranding the recorded Turn (the single-turn path);
 * - a live Session on a Question that has since dropped out of Ready is still
 *   listed as resume-only, so revalidation or a deployment cannot strand work,
 *   while a brand-new start stays gated by Ready;
 * - a Conversation Session survives a reload (resume), an expired Conversation
 *   with Turns and a Submission becomes a scoring Attempt with no
 *   fabricated score, and an expired Session with no Turns is abandoned without
 *   consuming an attempt.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:workspace
 */

import { closeDb } from "../src/lib/db/client";
import { SEED_QUESTIONS } from "../src/lib/seed-content";
import { closeQueueClient } from "../src/lib/queue/client";
import { runMigrations } from "../src/lib/db/migrate";
import {
  finishSession,
  getSession,
  startSession,
  submitTurn,
  updateSubmission,
} from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import { POST as startSessionRoute } from "../src/app/api/sessions/route";
import { GET as readSessionRoute } from "../src/app/api/sessions/[id]/route";
import { POST as submitTurnRoute } from "../src/app/api/sessions/[id]/turns/route";
import { POST as finishSessionRoute } from "../src/app/api/sessions/[id]/finish/route";
import { authenticateUser, createEmployeeAccount, exchangeInvite, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import { buildEmployeeWorkspace, getEmployeeQuestionAccess } from "../src/lib/employee-workspace";
import {
  countAttemptsForEmployee,
  createQuestion,
  getQuestionByKey,
  listEvidenceSessions,
  listFunctions,
  updateQuestion,
} from "../src/lib/repository";
import { seedDemoData, DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { defaultWeights } from "../src/lib/question-config";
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
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(same, message);
  if (!same) {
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

function conversationRunner(outputFor: (turnIndex: number) => string): ConversationAgentRunner {
  return async ({ turnIndex }) => ({
    agentOutput: outputFor(turnIndex),
    tokens: { input: 120, output: 60, total: 180 },
    agentDurationMs: 210,
    model: "deepseek-flash",
  });
}

const BASE = "http://127.0.0.1:3100";
/** Same-origin header the CSRF guard expects on mutating routes (ticket #25). */
const ORIGIN = { origin: BASE };

function jsonRequest(cookie: string | null, body: unknown): Request {
  const headers: Record<string, string> = { "content-type": "application/json", ...ORIGIN };
  if (cookie) headers.cookie = cookie;
  return new Request(`${BASE}/`, { method: "POST", headers, body: JSON.stringify(body) });
}

function postRequest(cookie: string, path: string, body?: unknown): Request {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: {
      cookie,
      ...ORIGIN,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function body<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

async function createExaminee(
  organizationId: number,
  createdByUserId: number,
  functionId: number,
  name: string,
  email: string,
): Promise<AuthIdentity> {
  const account = await createEmployeeAccount(
    { organizationId, createdByUserId, name, email, functionId },
    BASE,
    72,
  );
  const exchanged = await exchangeInvite(account.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the invite: ${exchanged.code}`);
  return exchanged.identity;
}

async function main(): Promise<void> {
  console.log("Employee View test (ticket #24)");
  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"\n`);
  await runMigrations();
  const summary = await seedDemoData();
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const functions = await listFunctions(organizationId);
  const functionId = (slug: string): number => {
    const row = functions.find((entry) => entry.slug === slug);
    if (!row) throw new Error(`No ${slug} Function`);
    return row.id;
  };
  const itFunctionId = functionId("it");
  const salesFunctionId = functionId("sales");
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  const conversationQuestion = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!mcQuestion || !conversationQuestion) throw new Error("The seeded Questions are missing.");
  const correctOptionIds = mcQuestion.options.filter((option) => option.isCorrect).map((option) => option.id);

  console.log("A fresh employee sees only the Ready Questions for their Function");
  const itEmployee = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Workspace Employee",
    "workspace.employee@northstar-demo.com",
  );
  const itCookie = (await createSessionCookie(itEmployee)).header;
  const workspace = await buildEmployeeWorkspace(itEmployee);
  equal(workspace.functionSlug, "it", "the workspace is scoped to the employee's Function");
  const itSeedKeys = SEED_QUESTIONS.filter((question) => question.functionSlug === "it").map((question) => question.key);
  equal(
    workspace.readyQuestions.length,
    itSeedKeys.length,
    "the IT employee sees every Ready IT Question",
  );
  const mcRow = workspace.readyQuestions.find((row) => row.questionKey === mcQuestion.key);
  if (!mcRow) throw new Error("The Ready Multiple Choice Question is missing from the workspace.");
  equal(mcRow.questionKey, mcQuestion.key, "the visible Question includes the Ready Multiple Choice Question");
  equal(mcRow.attemptsUsed, 0, "a fresh employee has no finished Attempts");
  equal(mcRow.maxAttempts, 1, "the Attempt Policy default is one attempt");
  equal(mcRow.remainingAttempts, 1, "attempts remaining start at the policy maximum");
  assert(mcRow.canStart, "a fresh employee can start the Ready Question");
  equal(mcRow.activeSessionId, null, "no Session is in flight before starting");
  equal(mcRow.finalScore, null, "no Final Score is derived before an Attempt exists");
  assert(
    !workspace.readyQuestions.some((row) => row.questionKey === conversationQuestion.key),
    "another Function's Conversation never appears in the IT employee's list",
  );

  console.log("Not-Ready and archived Questions are absent from the workspace");
  await createQuestion(organizationId, {
    key: "it-workspace-not-ready-probe",
    functionId: itFunctionId,
    title: "Not-ready workspace probe",
    type: "open_ended",
    statement: "A question with no developer material.",
    desiredAnswer: "Nothing yet.",
    timeLimitSeconds: 300,
    nRuns: 1,
    dimensionWeights: defaultWeights("open_ended"),
    fields: [],
  });
  const withProbe = await buildEmployeeWorkspace(itEmployee);
  equal(
    withProbe.readyQuestions.length,
    itSeedKeys.length,
    "a structurally not-Ready Question is absent from the employee list",
  );
  const probeAccess = await getEmployeeQuestionAccess(itEmployee, "it-workspace-not-ready-probe");
  assert(probeAccess !== null && probeAccess.readiness.status !== "ready", "the take gate still reports Not Ready for a direct link");
  for (const key of itSeedKeys) await updateQuestion(organizationId, key, { archived: true });
  equal((await buildEmployeeWorkspace(itEmployee)).readyQuestions.length, 0, "archived Questions are absent from the workspace");
  for (const key of itSeedKeys) await updateQuestion(organizationId, key, { archived: false });

  console.log("Another Function's Question is not takeable");
  const crossFunction = await getEmployeeQuestionAccess(itEmployee, conversationQuestion.key);
  equal(crossFunction, null, "the take gate returns null for another Function's Question");
  equal(await getEmployeeQuestionAccess(itEmployee, "no-such-question"), null, "the take gate returns null for an unknown key");

  console.log("HTTP journey: start, second-start refusal, resume and finish");
  const start = await startSessionRoute(jsonRequest(itCookie, { questionKey: mcQuestion.key }));
  const started = await body<{ ok: boolean; session: { id: number; origin: string; employeeId: number | null } }>(start);
  assert(start.status === 201 && started.ok, "an employee starts an examinee Session through the API");
  equal(started.session.origin, "examinee", "the employee Session origin is examinee");
  equal(started.session.employeeId, itEmployee.employeeId, "the Session is bound to the signed-in Employee");
  const duplicate = await startSessionRoute(jsonRequest(itCookie, { questionKey: mcQuestion.key }));
  const duplicateBody = await body<{ code: string; sessionId: number }>(duplicate);
  assert(duplicate.status === 409 && duplicateBody.code === "SESSION_ACTIVE", "a second active Session is refused");
  equal(duplicateBody.sessionId, started.session.id, "the refusal names the Session to resume");

  const resumed = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${started.session.id}`, { headers: { cookie: itCookie } }),
    { params: Promise.resolve({ id: String(started.session.id) }) },
  );
  const resumedBody = await body<{ ok: boolean; session: { id: number; status: string; lastEventSeq: number } }>(resumed);
  assert(resumed.status === 200 && resumedBody.ok, "a reload reads the live Session back (resume)");
  equal(resumedBody.session.status, "active", "the resumed Session is still active");
  assert(resumedBody.session.lastEventSeq > 0, "the resumed Session carries its Event watermark");
  const inFlightWorkspace = await buildEmployeeWorkspace(itEmployee);
  const inFlightRow = inFlightWorkspace.readyQuestions.find((row) => row.questionKey === mcQuestion.key);
  assert(
    inFlightRow?.activeSessionId === started.session.id && !inFlightRow?.canStart,
    "the workspace shows Resume instead of Start while a Session is in flight",
  );

  const turn = await submitTurnRoute(
    jsonRequest(itCookie, { selectedOptionIds: correctOptionIds, timeSpentMs: 30_000 }),
    { params: Promise.resolve({ id: String(started.session.id) }) },
  );
  assert(turn.status === 200, "the employee submits the answer through the API");
  const finished = await finishSessionRoute(
    postRequest(itCookie, `/api/sessions/${started.session.id}/finish`),
    { params: Promise.resolve({ id: String(started.session.id) }) },
  );
  const finishedBody = await body<{
    ok: boolean;
    session: { attempt: { id: number } | null; result: { weightedTotal: number } | null };
  }>(finished);
  assert(finished.status === 200 && finishedBody.ok, "the employee finishes the Session through the API");
  assert(finishedBody.session.attempt !== null, "finishing creates the Attempt");
  assert(finishedBody.session.result !== null, "the Attempt is scored synchronously");

  const afterAttempt = await buildEmployeeWorkspace(itEmployee);
  const afterAttemptRow = afterAttempt.readyQuestions.find((row) => row.questionKey === mcQuestion.key);
  if (!afterAttemptRow) throw new Error("The Ready Multiple Choice Question is missing after the Attempt.");
  equal(afterAttemptRow.attemptsUsed, 1, "the workspace counts the finished Attempt");
  equal(afterAttemptRow.remainingAttempts, 0, "no attempts remain under the default policy");
  assert(!afterAttemptRow.canStart, "the workspace refuses another start at the attempt limit");
  assert(afterAttemptRow.finalScore !== null, "the workspace derives the Final Score from the stored Attempt");
  assert(afterAttemptRow.finalScoreBand !== null, "the Final Score carries a Proficiency Band");
  equal(
    afterAttemptRow.attemptsUsed,
    await countAttemptsForEmployee(organizationId, itEmployee.employeeId ?? -1, mcQuestion.id),
    "the workspace attempt count matches the stored Attempts",
  );
  const limitStart = await startSessionRoute(jsonRequest(itCookie, { questionKey: mcQuestion.key }));
  const limitBody = await body<{ code: string; error: string }>(limitStart);
  assert(limitStart.status === 409 && limitBody.code === "ATTEMPT_LIMIT_REACHED", "a start past the limit is refused");
  assert(limitBody.error.length > 0, "the attempt-limit refusal explains what happened");

  const ownEvidence = await listEvidenceSessions(organizationId, { employeeId: itEmployee.employeeId ?? -1 });
  assert(
    ownEvidence.some((row) => row.sessionId === started.session.id && row.attemptStatus === "scored"),
    "the employee's own read-only evidence list contains the finished Attempt",
  );

  console.log("Attempt Policy: a retry is allowed until the configured maximum");
  await updateQuestion(organizationId, mcQuestion.key, { maxAttempts: 2 });
  try {
    const policyEmployee = await createExaminee(
      organizationId,
      admin.userId,
      itFunctionId,
      "Policy Employee",
      "policy.employee@northstar-demo.com",
    );
    const policyCookie = (await createSessionCookie(policyEmployee)).header;
    const runAttempt = async (): Promise<void> => {
      const begin = await startSessionRoute(jsonRequest(policyCookie, { questionKey: mcQuestion.key }));
      const beginBody = await body<{ session: { id: number } }>(begin);
      if (begin.status !== 201) throw new Error(`Could not start attempt: ${begin.status}`);
      await submitTurnRoute(
        jsonRequest(policyCookie, { selectedOptionIds: correctOptionIds, timeSpentMs: 20_000 }),
        { params: Promise.resolve({ id: String(beginBody.session.id) }) },
      );
      const end = await finishSessionRoute(postRequest(policyCookie, `/api/sessions/${beginBody.session.id}/finish`), {
        params: Promise.resolve({ id: String(beginBody.session.id) }),
      });
      if (end.status !== 200) throw new Error(`Could not finish attempt: ${end.status}`);
    };
    await runAttempt();
    const afterFirst = await buildEmployeeWorkspace(policyEmployee);
    equal(afterFirst.readyQuestions[0].attemptsUsed, 1, "one of two attempts is counted");
    equal(afterFirst.readyQuestions[0].remainingAttempts, 1, "one attempt remains under maxAttempts=2");
    assert(afterFirst.readyQuestions[0].canStart, "the employee may retry while attempts remain");
    await runAttempt();
    const afterSecond = await buildEmployeeWorkspace(policyEmployee);
    equal(afterSecond.readyQuestions[0].attemptsUsed, 2, "the second Attempt is counted");
    equal(afterSecond.readyQuestions[0].remainingAttempts, 0, "no attempts remain after the second Attempt");
    const overLimit = await startSessionRoute(jsonRequest(policyCookie, { questionKey: mcQuestion.key }));
    assert(overLimit.status === 409, "a third start is refused at maxAttempts=2");
  } finally {
    await updateQuestion(organizationId, mcQuestion.key, { maxAttempts: 1 });
  }

  console.log("Conversation: resume, expiry with Turns and awaiting assessment");
  const conversationEmployee = await createExaminee(
    organizationId,
    admin.userId,
    salesFunctionId,
    "Conversation Employee",
    "conversation.workspace@northstar-demo.com",
  );
  const conversationClock = makeClock(new Date(Date.now() - 60_000).toISOString());
  const conversation = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: conversationEmployee.employeeId },
    { clock: conversationClock.clock, conversationAgentRunner: conversationRunner((index) => `Agent reply ${index}`) },
  );
  const conversationAccess = await getEmployeeQuestionAccess(conversationEmployee, conversationQuestion.key);
  equal(
    conversationAccess?.activeSession?.sessionId,
    conversation.id,
    "the take gate offers the live Conversation Session to resume",
  );
  await submitTurn(
    organizationId,
    conversation.id,
    { examineeInput: "Summarise the renewal risk.", clientRequestId: "workspace-turn-1" },
    { clock: conversationClock.clock, conversationAgentRunner: conversationRunner((index) => `Agent reply ${index}`) },
  );
  const reloaded = await getSession(organizationId, conversation.id, { clock: conversationClock.clock });
  equal(reloaded.turns.length, 1, "a reload reads the recorded Turn back (resume preserves work)");
  assert(reloaded.status === "active", "the resumed Conversation is still active");
  await updateSubmission(
    organizationId,
    conversation.id,
    { text: "The renewal is at risk; register the contract and rebuild executive coverage." },
    { clock: conversationClock.clock },
  );
  conversationClock.advance(conversationQuestion.timeLimitSeconds * 1000 + 1000);
  const expired = await getSession(organizationId, conversation.id, { clock: conversationClock.clock });
  equal(expired.status, "expired", "a Conversation past its time limit expires on read");
  assert(expired.attempt !== null, "an expired Conversation with Turns and a Submission becomes an Attempt");
  equal(expired.attempt?.status, "scoring", "the expired instrumented Conversation Attempt is created in scoring");
  equal(expired.result, null, "no score is fabricated for a Conversation Attempt");
  const conversationWorkspace = await buildEmployeeWorkspace(conversationEmployee);
  const conversationRow = conversationWorkspace.readyQuestions.find((row) => row.questionKey === conversationQuestion.key);
  assert(conversationRow !== undefined, "the Conversation remains in the employee's workspace after finishing");
  equal(conversationRow?.attemptsUsed, 1, "the expired Conversation consumes one Attempt");
  equal(
    conversationRow?.awaitingAssessment,
    0,
    "an instrumented Conversation Attempt is scoring, not awaiting assessment",
  );
  equal(conversationRow?.finalScore, null, "the workspace derives no Final Score before the judge lands");
  equal(conversationRow?.activeSessionId, null, "the expired Session is no longer offered for resume");

  console.log("A reload between the Turn and Finish resumes to a completed Attempt");
  const resumeEmployee = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Resume Employee",
    "resume.workspace@northstar-demo.com",
  );
  const resumeCookie = (await createSessionCookie(resumeEmployee)).header;
  const resumeBegin = await startSessionRoute(jsonRequest(resumeCookie, { questionKey: mcQuestion.key }));
  const resumeBeginBody = await body<{ session: { id: number } }>(resumeBegin);
  assert(resumeBegin.status === 201, "the employee starts a single-turn Session");
  const recordedTurn = await submitTurnRoute(
    jsonRequest(resumeCookie, { selectedOptionIds: correctOptionIds, timeSpentMs: 15_000 }),
    { params: Promise.resolve({ id: String(resumeBeginBody.session.id) }) },
  );
  assert(recordedTurn.status === 200, "the Turn is recorded before the Finish request");
  const midRead = await readSessionRoute(
    new Request(`${BASE}/api/sessions/${resumeBeginBody.session.id}`, { headers: { cookie: resumeCookie } }),
    { params: Promise.resolve({ id: String(resumeBeginBody.session.id) }) },
  );
  const midReadBody = await body<{
    session: { status: string; turns: unknown[]; attempt: unknown | null; result: unknown | null };
  }>(midRead);
  assert(
    midReadBody.session.status === "active" &&
      midReadBody.session.turns.length === 1 &&
      midReadBody.session.attempt === null &&
      midReadBody.session.result === null,
    "a reload after the Turn sees an active Session holding exactly one Turn and no Attempt yet",
  );
  const resumeWorkspace = await buildEmployeeWorkspace(resumeEmployee);
  equal(
    resumeWorkspace.readyQuestions[0].activeSessionId,
    resumeBeginBody.session.id,
    "the workspace keeps offering Resume for the Session holding the Turn",
  );
  const recoveredFinish = await finishSessionRoute(
    postRequest(resumeCookie, `/api/sessions/${resumeBeginBody.session.id}/finish`),
    { params: Promise.resolve({ id: String(resumeBeginBody.session.id) }) },
  );
  const recoveredFinishBody = await body<{ session: { attempt: { id: number } | null; result: unknown | null } }>(
    recoveredFinish,
  );
  assert(
    recoveredFinish.status === 200 && recoveredFinishBody.session.attempt !== null,
    "finishing the stored Turn completes the Attempt instead of stranding it until expiry",
  );
  const resumedCounts = await buildEmployeeWorkspace(resumeEmployee);
  equal(resumedCounts.readyQuestions[0].attemptsUsed, 1, "the recovered Attempt counts against the Attempt Policy");

  console.log("A revalidating Question keeps its live Session resumable (resume only)");
  const revalidatingEmployee = await createExaminee(
    organizationId,
    admin.userId,
    salesFunctionId,
    "Revalidating Employee",
    "revalidating.workspace@northstar-demo.com",
  );
  const revalidatingClock = makeClock(new Date(Date.now() - 60_000).toISOString());
  const revalidatingSession = await startSession(
    organizationId,
    {
      questionKey: conversationQuestion.key,
      origin: "examinee",
      employeeId: revalidatingEmployee.employeeId,
    },
    {
      clock: revalidatingClock.clock,
      conversationAgentRunner: conversationRunner((index) => `Agent reply ${index}`),
    },
  );
  await submitTurn(
    organizationId,
    revalidatingSession.id,
    { examineeInput: "Draft the renewal brief.", clientRequestId: "revalidating-turn-1" },
    {
      clock: revalidatingClock.clock,
      conversationAgentRunner: conversationRunner((index) => `Agent reply ${index}`),
    },
  );
  await updateSubmission(
    organizationId,
    revalidatingSession.id,
    { text: "The renewal is at risk; register the contract and rebuild executive coverage." },
    { clock: revalidatingClock.clock },
  );
  // An instrument change invalidates Validation and drops the Question out of
  // Ready (display metadata edits deliberately do not).
  await updateQuestion(organizationId, conversationQuestion.key, {
    statement: `${conversationQuestion.statement} (revalidated)`,
  });
  try {
    const revalidatingWorkspace = await buildEmployeeWorkspace(revalidatingEmployee);
    const pausedRow = revalidatingWorkspace.readyQuestions.find(
      (row) => row.questionKey === conversationQuestion.key,
    );
    assert(pausedRow !== undefined, "a live Session on a Question that dropped out of Ready is still listed");
    equal(pausedRow?.resumeOnly, true, "the paused row is flagged resume-only");
    equal(pausedRow?.activeSessionId, revalidatingSession.id, "the paused row still offers the live Session to resume");
    equal(pausedRow?.canStart, false, "the paused row never offers a new start while the Question is not Ready");
    const pausedAccess = await getEmployeeQuestionAccess(revalidatingEmployee, conversationQuestion.key);
    equal(pausedAccess?.activeSession?.sessionId, revalidatingSession.id, "the take gate still offers the paused Session");
    let freshStartRefused = false;
    try {
      await startSession(
        organizationId,
        { questionKey: conversationQuestion.key, origin: "examinee", employeeId: revalidatingEmployee.employeeId },
        { clock: revalidatingClock.clock },
      );
    } catch (error) {
      freshStartRefused = error instanceof SessionEngineError && error.code === "NOT_READY";
    }
    assert(freshStartRefused, "a new Session on the revalidating Question stays gated by Ready");
    const resumedFinish = await finishSession(
      organizationId,
      revalidatingSession.id,
      {
        clock: revalidatingClock.clock,
        conversationAgentRunner: conversationRunner((index) => `Agent reply ${index}`),
      },
    );
    equal(resumedFinish.status, "finished", "the paused Session can still be finished after revalidation started");
    equal(resumedFinish.attempt?.status, "scoring", "finishing the paused Session creates the scoring Attempt");
  } finally {
    await updateQuestion(organizationId, conversationQuestion.key, { title: "Northwind renewal client brief" });
  }

  console.log("Zero-Turn expiry is abandoned and never consumes an attempt");
  const expiryEmployee = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Expiry Employee",
    "expiry.workspace@northstar-demo.com",
  );
  const expiryClock = makeClock(new Date(Date.now() - 60_000).toISOString());
  const abandoned = await startSession(
    organizationId,
    { questionKey: mcQuestion.key, origin: "examinee", employeeId: expiryEmployee.employeeId },
    { clock: expiryClock.clock },
  );
  expiryClock.advance(mcQuestion.timeLimitSeconds * 1000 + 1000);
  const expiredEmpty = await getSession(organizationId, abandoned.id, { clock: expiryClock.clock });
  equal(expiredEmpty.status, "abandoned", "a Zero-Turn Session past its limit is abandoned on read");
  equal(expiredEmpty.attempt, null, "the Zero-Turn Session creates no Attempt");
  const expiryWorkspace = await buildEmployeeWorkspace(expiryEmployee);
  equal(expiryWorkspace.readyQuestions[0].attemptsUsed, 0, "the abandoned Session consumes no attempt");
  equal(expiryWorkspace.readyQuestions[0].remainingAttempts, 1, "the employee keeps every remaining attempt");
  assert(expiryWorkspace.readyQuestions[0].canStart, "the employee can start again after a Zero-Turn expiry");
  equal(expiryWorkspace.readyQuestions[0].activeSessionId, null, "the abandoned Session is not offered for resume");
  const restart = await getEmployeeQuestionAccess(expiryEmployee, mcQuestion.key);
  equal(restart?.activeSession, null, "the take gate no longer offers the expired Session");

  console.log("Engine refusal carries a machine code and a human message");
  try {
    await startSession(
      organizationId,
      { questionKey: conversationQuestion.key, origin: "examinee", employeeId: expiryEmployee.employeeId },
    );
    assert(false, "a wrong-Function start should be refused");
  } catch (error) {
    assert(
      error instanceof SessionEngineError && error.code === "FORBIDDEN" && error.message.length > 0,
      "a wrong-Function start is FORBIDDEN with a human-readable reason",
    );
  }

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
