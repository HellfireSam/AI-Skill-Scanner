/**
 * Employee read-model and direct-Question Session test (ticket #24; canonical
 * read models #360).
 *
 * Proves, against real Postgres with the offline seed and a scripted Agent Under
 * Test (no provider key, network, Python or sleeping):
 *
 * - the canonical employee Assessment read model lists only the delivered
 *   Assessments for the employee's Function, with their Questions;
 * - the still-live direct-Question access gate reports Ready/Not-Ready, the
 *   legacy per-Question Session-record count, remaining attempts under the
 *   Question's stored limit and its derived per-Question score, plus the live
 *   Session to resume; a not-Ready or archived Question is refused, and another
 *   Function's Question returns null;
 * - an employee starts a direct Session through the authenticated API, is refused
 *   a second one with a resumable `SESSION_ACTIVE` pointer, resumes it by reading
 *   the same Session, and finishes it into a stored Session record;
 * - the Session-record count and remaining attempts update from the stored record,
 *   the next start is refused with `ATTEMPT_LIMIT_REACHED`, and the employee's own
 *   read-only evidence list contains the finished Session record;
 * - a reload that lands between the Turn and Finish resumes to a completed
 *   Session record rather than stranding the recorded Turn (the single-turn path);
 * - a live Session on a Question that has since dropped out of Ready is still
 *   offered by the direct gate, so revalidation or a deployment cannot strand
 *   work, while a brand-new start stays gated by Ready;
 * - a Conversation Session survives a reload (resume), an expired Conversation
 *   with Turns and a Submission becomes a scoring Session record with no
 *   fabricated score, and an expired Session with no Turns is abandoned without
 *   consuming a stored Session record.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:workspace
 */
import { closeDb } from "../src/lib/db/client";
import { SEED_QUESTIONS } from "../src/lib/legacy-seed-content";
import { closeQueueClient } from "../src/lib/queue/client";
import {
  finishSession,
  getSession,
  startSession,
  submitTurn,
} from "../src/lib/engine";
import type { ConversationAgentRunner } from "../src/lib/engine";
import { SessionEngineError } from "../src/lib/engine/types";
import { POST as startSessionRoute } from "../src/app/api/sessions/route";
import { GET as readSessionRoute } from "../src/app/api/sessions/[id]/route";
import { POST as submitTurnRoute } from "../src/app/api/sessions/[id]/turns/route";
import { POST as finishSessionRoute } from "../src/app/api/sessions/[id]/finish/route";
import { authenticateUser, createEmployeeAccount, exchangeInvite, type AuthIdentity } from "../src/lib/auth/identity";
import { createSessionCookie } from "../src/lib/auth/session";
import {
  buildEmployeeAssessmentsList,
  getEmployeeQuestionAccess,
  type EmployeeQuestionAccess,
} from "../src/lib/assessment-attempt-reads";
import {
  countAttemptsForEmployee,
  createQuestion,
  getQuestionByKey,
  listTerminalSessions,
  listEmployees,
  listFunctions,
  updateQuestion,
} from "../src/lib/repository";
import { DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD } from "../src/lib/seed";
import { defaultWeights } from "../src/lib/question-config";
import { suite, assert, equal, database, makeClock } from "../tests/harness/index";

suite("workspace", async () => {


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
    { organizationId, createdByUserId, name, email, functionId, jobTitle: "Consultant" },
    BASE,
    72,
  );
  const exchanged = await exchangeInvite(account.inviteToken, "employee-password-1");
  if (!exchanged.ok) throw new Error(`Could not exchange the invite: ${exchanged.code}`);
  return exchanged.identity;
}

async function requireDirectAccess(
  identity: AuthIdentity,
  questionKey: string,
): Promise<EmployeeQuestionAccess> {
  const access = await getEmployeeQuestionAccess(identity, questionKey);
  if (!access) throw new Error(`The direct take gate did not resolve ${questionKey}.`);
  return access;
}

async function main(): Promise<void> {
  console.log("Employee View test (ticket #24)");
  const { databaseName, summary } = await database("legacy");
  console.log(`Test database "${databaseName}"\n`);
  const organizationId = summary.organization.id;
  const admin = (await authenticateUser(DEFAULT_SEED_ADMIN_EMAIL, DEFAULT_SEED_ADMIN_PASSWORD)) as AuthIdentity;
  const functions = await listFunctions(organizationId);
  const functionId = (slug: string): number => {
    const row = functions.find((entry) => entry.slug === slug);
    if (!row) throw new Error(`No ${slug} Function`);
    return row.id;
  };
  const itFunctionId = functionId("it");
  const businessFunctionId = functionId("business");
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  const conversationQuestion = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!mcQuestion || !conversationQuestion) throw new Error("The seeded Questions are missing.");
  const correctOptionIds = mcQuestion.options.filter((option) => option.isCorrect).map((option) => option.id);

  console.log("A fresh employee sees only their Function's delivered Assessments and Ready direct Question");
  const itEmployee = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Workspace Employee",
    "workspace.employee@hk.pwc.com",
  );
  const itCookie = (await createSessionCookie(itEmployee)).header;
  const itSeedKeys = SEED_QUESTIONS.filter((question) => question.functionSlug === "it").map((question) => question.key);
  const freshAssessments = await buildEmployeeAssessmentsList({
    organizationId,
    employeeId: itEmployee.employeeId ?? -1,
  });
  equal(freshAssessments.length, 0, "a newly invited employee is delivered no pre-existing Assessment");
  const employees = await listEmployees(organizationId);
  const seededItEmployee = employees.find((entry) => entry.functionId === itFunctionId);
  if (!seededItEmployee) throw new Error("The pilot seed needs an IT Employee.");
  const itAssessments = await buildEmployeeAssessmentsList({
    organizationId,
    employeeId: seededItEmployee.id,
  });
  assert(
    itAssessments.some((row) => row.questions.some((question) => question.key === mcQuestion.key)),
    "the IT employee's delivered Assessments include the Ready Multiple Choice Question",
  );
  assert(
    !itAssessments.some((row) => row.questions.some((question) => question.key === conversationQuestion.key)),
    "another Function's Conversation never appears in the IT employee's Assessments",
  );
  const freshAccess = await requireDirectAccess(itEmployee, mcQuestion.key);
  equal(freshAccess.question.key, mcQuestion.key, "the visible Question includes the Ready Multiple Choice Question");
  equal(freshAccess.readiness.status, "ready", "the fresh direct gate reports the Ready Question");
  equal(freshAccess.attemptsUsed, 0, "a fresh employee has no finished Session records");
  equal(freshAccess.maxAttempts, 1, "the stored legacy limit defaults to one");
  equal(freshAccess.remainingAttempts, 1, "remaining attempts start at the stored limit");
  equal(freshAccess.finalScore.finalScore, null, "no per-Question score is derived before a Session record exists");
  equal(freshAccess.activeSession, null, "no Session is in flight before starting");

  console.log("Not-Ready and archived Questions are refused by the direct take gate");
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
  const probeAccess = await requireDirectAccess(itEmployee, "it-workspace-not-ready-probe");
  assert(probeAccess.readiness.status !== "ready", "the take gate reports Not Ready for a structurally not-Ready Question");
  for (const key of itSeedKeys) await updateQuestion(organizationId, key, { archived: true });
  const archivedAccess = await requireDirectAccess(itEmployee, mcQuestion.key);
  assert(archivedAccess.readiness.status !== "ready", "an archived Question is not Ready at the take gate");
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
  const inFlightAccess = await requireDirectAccess(itEmployee, mcQuestion.key);
  assert(
    inFlightAccess.activeSession?.sessionId === started.session.id,
    "the direct gate shows Resume instead of Start while a Session is in flight",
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
  assert(finishedBody.session.attempt !== null, "finishing creates the Session record");
  assert(finishedBody.session.result !== null, "the Session record is scored synchronously");

  const afterAttemptAccess = await requireDirectAccess(itEmployee, mcQuestion.key);
  equal(afterAttemptAccess.attemptsUsed, 1, "the direct gate counts the finished Session record");
  equal(afterAttemptAccess.remainingAttempts, 0, "no attempts remain under the stored legacy limit");
  assert(afterAttemptAccess.finalScore.finalScore !== null, "the direct gate derives the per-Question score from the stored Session record");
  equal(
    afterAttemptAccess.attemptsUsed,
    await countAttemptsForEmployee(organizationId, itEmployee.employeeId ?? -1, mcQuestion.id),
    "the direct gate's Session-record count matches the stored Session records",
  );
  const limitStart = await startSessionRoute(jsonRequest(itCookie, { questionKey: mcQuestion.key }));
  const limitBody = await body<{ code: string; error: string }>(limitStart);
  assert(limitStart.status === 409 && limitBody.code === "ATTEMPT_LIMIT_REACHED", "a start past the limit is refused");
  assert(limitBody.error.length > 0, "the attempt-limit refusal explains what happened");

  const ownReports = await listTerminalSessions(organizationId, { employeeId: itEmployee.employeeId ?? -1 });
  assert(
    ownReports.some((row) => row.sessionId === started.session.id && row.attemptStatus === "scored"),
    "the employee's own read-only evidence list contains the finished Session record",
  );

  console.log("Legacy policy: a retry is allowed until the configured maximum");
  await updateQuestion(organizationId, mcQuestion.key, { maxAttempts: 2 });
  try {
    const policyEmployee = await createExaminee(
      organizationId,
      admin.userId,
      itFunctionId,
      "Policy Employee",
      "policy.employee@hk.pwc.com",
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
    const afterFirst = await requireDirectAccess(policyEmployee, mcQuestion.key);
    equal(afterFirst.attemptsUsed, 1, "one of two Session records is counted");
    equal(afterFirst.remainingAttempts, 1, "one attempt remains under maxAttempts=2");
    await runAttempt();
    const afterSecond = await requireDirectAccess(policyEmployee, mcQuestion.key);
    equal(afterSecond.attemptsUsed, 2, "the second Session record is counted");
    equal(afterSecond.remainingAttempts, 0, "no attempts remain after the second Session record");
    const overLimit = await startSessionRoute(jsonRequest(policyCookie, { questionKey: mcQuestion.key }));
    assert(overLimit.status === 409, "a third start is refused at maxAttempts=2");
  } finally {
    await updateQuestion(organizationId, mcQuestion.key, { maxAttempts: 1 });
  }

  console.log("Conversation: resume, expiry with Turns and awaiting assessment");
  const conversationEmployee = await createExaminee(
    organizationId,
    admin.userId,
    businessFunctionId,
    "Conversation Employee",
    "conversation.workspace@hk.pwc.com",
  );
  const conversationClock = makeClock(new Date(Date.now() - 60_000).toISOString());
  const conversation = await startSession(
    organizationId,
    { questionKey: conversationQuestion.key, origin: "examinee", employeeId: conversationEmployee.employeeId },
    { clock: conversationClock.clock, conversationAgentRunner: conversationRunner((index) => `Agent reply ${index}`) },
  );
  const conversationAccess = await requireDirectAccess(conversationEmployee, conversationQuestion.key);
  equal(
    conversationAccess.activeSession?.sessionId,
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
  conversationClock.advance(conversationQuestion.timeLimitSeconds * 1000 + 1000);
  const expired = await getSession(organizationId, conversation.id, { clock: conversationClock.clock });
  equal(expired.status, "expired", "a Conversation past its time limit expires on read");
  assert(expired.attempt !== null, "an expired Conversation with Turns and a Submission becomes a Session record");
  equal(expired.attempt?.status, "scoring", "the expired instrumented Conversation Session record is created in scoring");
  equal(expired.result, null, "no score is fabricated for a Conversation Session record");
  const conversationAfter = await requireDirectAccess(conversationEmployee, conversationQuestion.key);
  equal(conversationAfter.attemptsUsed, 1, "the expired Conversation consumes one Session record");
  equal(
    conversationAfter.finalScore.scoredAttemptCount,
    0,
    "an instrumented Conversation Session record is scoring, not scored or awaiting assessment",
  );
  equal(conversationAfter.finalScore.finalScore, null, "the direct gate derives no per-Question score before the judge lands");
  equal(conversationAfter.activeSession, null, "the expired Session is no longer offered for resume");

  console.log("A reload between the Turn and Finish resumes to a completed Session record");
  const resumeEmployee = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Resume Employee",
    "resume.workspace@hk.pwc.com",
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
    "a reload after the Turn sees an active Session holding exactly one Turn and no Session record yet",
  );
  const resumeAccess = await requireDirectAccess(resumeEmployee, mcQuestion.key);
  equal(
    resumeAccess.activeSession?.sessionId,
    resumeBeginBody.session.id,
    "the direct gate keeps offering Resume for the Session holding the Turn",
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
    "finishing the stored Turn completes the Session record instead of stranding it until expiry",
  );
  const resumedCounts = await requireDirectAccess(resumeEmployee, mcQuestion.key);
  equal(resumedCounts.attemptsUsed, 1, "the recovered Session record counts against the stored legacy limit");

  console.log("A revalidating Question keeps its live Session resumable (resume only)");
  const revalidatingEmployee = await createExaminee(
    organizationId,
    admin.userId,
    businessFunctionId,
    "Revalidating Employee",
    "revalidating.workspace@hk.pwc.com",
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
  // An instrument change invalidates Validation and drops the Question out of
  // Ready (display metadata edits deliberately do not).
  await updateQuestion(organizationId, conversationQuestion.key, {
    statement: `${conversationQuestion.statement} (revalidated)`,
  });
  try {
    const pausedAccess = await requireDirectAccess(revalidatingEmployee, conversationQuestion.key);
    assert(pausedAccess.readiness.status !== "ready", "the paused Question no longer reports Ready");
    equal(pausedAccess.activeSession?.sessionId, revalidatingSession.id, "the take gate still offers the paused Session");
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
    equal(resumedFinish.attempt?.status, "scoring", "finishing the paused Session creates the scoring Session record");
  } finally {
    await updateQuestion(organizationId, conversationQuestion.key, { title: "Northwind renewal client brief" });
  }

  console.log("Zero-Turn expiry is abandoned and never consumes an attempt");
  const expiryEmployee = await createExaminee(
    organizationId,
    admin.userId,
    itFunctionId,
    "Expiry Employee",
    "expiry.workspace@hk.pwc.com",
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
  equal(expiredEmpty.attempt, null, "the Zero-Turn Session creates no Session record");
  const expiryAccess = await requireDirectAccess(expiryEmployee, mcQuestion.key);
  equal(expiryAccess.attemptsUsed, 0, "the abandoned Session consumes no Session record");
  equal(expiryAccess.remainingAttempts, 1, "the employee keeps every remaining attempt");
  equal(expiryAccess.activeSession, null, "the abandoned Session is not offered for resume");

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

}

await main();
});
