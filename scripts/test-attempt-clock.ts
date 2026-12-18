/**
 * Attempt clock seam test (#356).
 *
 * Proves against a real Postgres database that:
 * - the Attempt clock owns the due predicate and the remaining-clock arithmetic;
 * - reconciliation expires live Sessions through an injected Session-finaliser
 *   port, then auto-submits due Attempts with `submission_reason = time_limit`,
 *   is idempotent and leaves not-yet-due or submitted Attempts untouched;
 * - every Attempt read surface (Assessments list, home, entry, state and report
 *   input) gets already-expired state without the caller expiring first;
 * - the production Start/Resume path refuses a due Attempt that has a live
 *   Session without the Session Engine re-entering reconciliation;
 * - the direct-Question access gate hands its live Sessions to the same clock
 *   instead of computing a second wall-clock deadline.
 *
 * The suite clones the seeded pilot template through the harness database lease
 * (the target database name still ends in `_test`).
 *
 * Run with: npm run test:attempt-clock
 */
import { and, eq } from "drizzle-orm";
import {
  createAssessment,
  publishAssessment,
  updateAssessmentDraft,
} from "../src/lib/assessment-repository";
import {
  attemptSecondsRemaining,
  hasAttemptDeadlinePassed,
  isAttemptDue,
  reconcileDueAttempts,
  type AttemptScoring,
  type SessionFinaliserArgs,
} from "../src/lib/assessment-attempt-clock";
import {
  buildAssessmentAttemptEntry,
  buildAssessmentAttemptResultInput,
  buildAssessmentAttemptState,
  buildEmployeeAssessmentsList,
  buildEmployeeHomeData,
  getEmployeeQuestionAccess,
} from "../src/lib/assessment-attempt-reads";
import {
  getAssessmentAttemptById,
  startOrResumeAssessmentAttempt,
} from "../src/lib/assessment-attempts";
import { startOrResumeAssessmentAttemptWithSessions } from "../src/lib/assessment-attempt-runtime";
import type { AuthIdentity } from "../src/lib/auth/identity";
import { closeDb, getDb } from "../src/lib/db/client";
import * as schema from "../src/lib/db/schema";
import { startSession } from "../src/lib/engine";
import type { AgentRunner, JudgeDispatcher } from "../src/lib/engine/ports";
import { SessionEngineError } from "../src/lib/engine/types";
import {
  createQuestion,
  getQuestionByKey,
  insertEmployee,
  listDepartments,
  listEmployees,
  listFunctions,
} from "../src/lib/repository";
import { assert, database, equal, suite } from "../tests/harness/index";

const actor = { userId: null, name: "clock-test" };

/** A deterministic agent run; Multiple choice never calls it. */
const fakeAgentRunner: AgentRunner = async () => ({
  agentOutput: "A normal answer with evidence.",
  tokens: { input: 10, output: 10, total: 20 },
  agentDurationMs: 1,
  model: "deepseek-flash",
});

const stubJudgeDispatcher = {
  enqueue: async () => undefined,
} as unknown as JudgeDispatcher;

const BASE_MS = Date.parse("2026-12-14T10:00:00.000Z");

function at(seconds: number): string {
  return new Date(BASE_MS + seconds * 1000).toISOString();
}

function engineOptions(now: string) {
  return {
    clock: () => now,
    agentRunner: fakeAgentRunner,
    judgeDispatcher: stubJudgeDispatcher,
  };
}

/** Attempts started in these scenarios have no live Session yet; no-op finaliser suffices. */
const noopFinaliser = async (): Promise<void> => undefined;
/** Scenarios that do not finish any Question have no pending Session records to score. */
const noopScorer: AttemptScoring = async () => undefined;

suite("attempt-clock", async () => {
  async function main(): Promise<void> {
    console.log("the Attempt clock owns the due predicate and remaining arithmetic");
    equal(
      isAttemptDue({ status: "in_progress", deadlineAt: at(300) }, at(299)),
      false,
      "an in-progress Attempt before its deadline is not due",
    );
    equal(
      isAttemptDue({ status: "in_progress", deadlineAt: at(300) }, at(300)),
      true,
      "an in-progress Attempt at its deadline is due",
    );
    equal(
      isAttemptDue({ status: "in_progress", deadlineAt: at(300) }, at(301)),
      true,
      "an in-progress Attempt past its deadline is due",
    );
    equal(
      isAttemptDue({ status: "submitted", deadlineAt: at(300) }, at(301)),
      false,
      "a submitted Attempt is never due",
    );
    equal(hasAttemptDeadlinePassed(at(300), at(299)), false, "a deadline in the future has not passed");
    equal(hasAttemptDeadlinePassed(at(300), at(300)), true, "the deadline instant has passed");
    equal(attemptSecondsRemaining(at(300), at(290.5)), 9, "remaining seconds floor at whole seconds");
    equal(attemptSecondsRemaining(at(300), at(301)), 0, "remaining seconds never go negative");

    console.log("reconciliation finalises live Sessions through the injected port, then auto-submits");
    const { summary } = await database("legacy-pilot");
    const organizationId = summary.organization.id;
    const functions = await listFunctions(organizationId);
    const employees = await listEmployees(organizationId);
    if (functions.length === 0 || employees.length === 0) {
      throw new Error("the pilot seed needs a Function and an Employee.");
    }
    const seeded = employees[0]!;
    let employeeCounter = 0;
    const newEmployee = async (label: string): Promise<number> => {
      employeeCounter += 1;
      return insertEmployee(
        organizationId,
        `Clock ${label}`,
        `clock-${label.toLowerCase()}-${employeeCounter}@example.test`,
        seeded.functionId,
        seeded.departmentId,
        "Analyst",
      );
    };
    const makeClockQuestion = (ownerAssessmentId?: number) =>
      createQuestion(organizationId, {
        ...(ownerAssessmentId !== undefined ? { ownerAssessmentId } : {}),
        functionId: null,
        title: "Clock Q1",
        type: "multiple_choice",
        statement: "Pick the right answer.",
        desiredAnswer: "",
        timeLimitSeconds: 600,
        nRuns: 1,
        dimensionWeights: { output: 100, prompt: 0, token_efficiency: 0 },
        fields: [],
        options: [
          { label: "A", text: "One", isCorrect: true },
          { label: "B", text: "Two", isCorrect: false },
        ],
      });
    let question = await makeClockQuestion();
    const employee = await newEmployee("FakeFinaliser");
    const created = await createAssessment(organizationId, { name: "Clock reconciliation" });
    await updateAssessmentDraft(organizationId, created.id, {
      name: "Clock reconciliation",
      questionIds: [question.id],
      examineeIds: [employee],
      attemptPolicy: { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "highest" },
      timeLimitSeconds: 300,
    });
    const published = await publishAssessment(organizationId, created.id, actor);
    if ("error" in published) throw new Error(`publish failed: ${published.error}`);

    const attempt = await startOrResumeAssessmentAttempt({
      finalizeSession: noopFinaliser,
      scorePendingSessions: noopScorer,
      organizationId,
      assessmentId: created.id,
      employeeId: employee,
      now: at(0),
    });
    const liveSession = await startSession(
      organizationId,
      {
        questionKey: question.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: created.id,
      },
      engineOptions(at(5)),
    );
    equal(liveSession.assessmentAttemptId, attempt.attempt.id, "the live Session belongs to the Attempt");

    const finalized: Array<{ sessionId: number; attemptStatusDuringFinalize: string | null }> = [];
    const fakeFinalizer = async (args: SessionFinaliserArgs): Promise<void> => {
      const [row] = await getDb()
        .select({ status: schema.assessmentAttempts.status })
        .from(schema.assessmentAttempts)
        .where(eq(schema.assessmentAttempts.id, attempt.attempt.id));
      finalized.push({ sessionId: args.sessionId, attemptStatusDuringFinalize: row?.status ?? null });
      await getDb()
        .update(schema.sessions)
        .set({ status: "abandoned", endedAt: args.now })
        .where(
          and(
            eq(schema.sessions.organizationId, args.organizationId),
            eq(schema.sessions.id, args.sessionId),
          ),
        );
    };

    const scoredAttemptIds: number[] = [];
    const spyScorer: AttemptScoring = async ({ attemptId }) => {
      scoredAttemptIds.push(attemptId);
    };
    const expiredIds = await reconcileDueAttempts({
      organizationId,
      employeeId: employee,
      now: at(301),
      finalizeSession: fakeFinalizer,
      scorePendingSessions: spyScorer,
    });
    assert(expiredIds.includes(attempt.attempt.id), "reconciliation reports the due Attempt it submitted");
    equal(
      scoredAttemptIds.join(","),
      String(attempt.attempt.id),
      "auto-submit hands the submitted Attempt to the injected scoring port (#366)",
    );
    equal(finalized.length, 1, "reconciliation hands the live Session to the injected finaliser");
    equal(finalized[0]!.sessionId, liveSession.id, "the live Session is the one finalised");
    equal(
      finalized[0]!.attemptStatusDuringFinalize,
      "in_progress",
      "live Sessions are finalised before the Attempt is auto-submitted",
    );
    const expiredAttempt = await getAssessmentAttemptById(organizationId, attempt.attempt.id);
    equal(expiredAttempt?.status, "submitted", "the due Attempt auto-submits");
    equal(expiredAttempt?.submissionReason, "time_limit", "the auto-submit records the time-limit reason");
    equal(expiredAttempt?.submittedAt, at(301), "the auto-submit records the read instant");

    const again = await reconcileDueAttempts({
      organizationId,
      employeeId: employee,
      now: at(400),
      finalizeSession: fakeFinalizer,
      scorePendingSessions: spyScorer,
    });
    equal(again.length, 0, "reconciliation is idempotent for a submitted Attempt");
    equal(finalized.length, 1, "a submitted Attempt's Sessions are not re-finalised");
    equal(scoredAttemptIds.length, 1, "a submitted Attempt with no pending records is not re-scored");

    // A later Attempt that is not yet due stays in progress.
    const secondAttempt = await startOrResumeAssessmentAttempt({
      finalizeSession: noopFinaliser,
      scorePendingSessions: noopScorer,
      organizationId,
      assessmentId: created.id,
      employeeId: employee,
      now: at(500),
    });
    const notDue = await reconcileDueAttempts({
      organizationId,
      employeeId: employee,
      now: at(600),
      finalizeSession: fakeFinalizer,
      scorePendingSessions: noopScorer,
    });
    equal(notDue.length, 0, "a not-yet-due Attempt is not auto-submitted");
    const stillInProgress = await getAssessmentAttemptById(organizationId, secondAttempt.attempt.id);
    equal(stillInProgress?.status, "in_progress", "a not-yet-due Attempt stays in_progress");

    // A Session-finaliser outage leaves the Session for a later read but still
    // settles the due Attempt, exactly like the production lazy-expiry path.
    const secondLive = await startSession(
      organizationId,
      {
        questionKey: question.key,
        origin: "examinee",
        employeeId: employee,
        assessmentId: created.id,
      },
      engineOptions(at(505)),
    );
    const attempted: number[] = [];
    const failingFinalizer = async (args: SessionFinaliserArgs): Promise<void> => {
      attempted.push(args.sessionId);
      throw new Error("queue unavailable");
    };
    const settledDespiteOutage = await reconcileDueAttempts({
      organizationId,
      employeeId: employee,
      now: at(801),
      finalizeSession: failingFinalizer,
      scorePendingSessions: noopScorer,
    });
    assert(
      settledDespiteOutage.includes(secondAttempt.attempt.id),
      "a finaliser outage still auto-submits the due Attempt",
    );
    equal(attempted.includes(secondLive.id), true, "reconciliation attempted the live Session finalisation");
    const secondSubmitted = await getAssessmentAttemptById(organizationId, secondAttempt.attempt.id);
    equal(secondSubmitted?.status, "submitted", "the Attempt stores submitted despite the outage");
    equal(secondSubmitted?.submissionReason, "time_limit", "the outage auto-submit records time_limit");
    const [stillActive] = await getDb()
      .select({ status: schema.sessions.status })
      .from(schema.sessions)
      .where(eq(schema.sessions.id, secondLive.id));
    equal(stillActive?.status, "active", "the failed Session stays active for the next lazy read");

    console.log("every Attempt read surface reconciles first");
    const readEmployee = await newEmployee("ReadSurfaces");
    const readCreated = await createAssessment(organizationId, { name: "Clock read surfaces" });
    // Strict Question ownership (#394): the new Assessment owns its own Question.
    question = await makeClockQuestion(readCreated.id);
    await updateAssessmentDraft(organizationId, readCreated.id, {
      name: "Clock read surfaces",
      questionIds: [question.id],
      examineeIds: [readEmployee],
      attemptPolicy: { maxAttempts: 1, unlimitedAttempts: false, attemptAggregation: "highest" },
      timeLimitSeconds: 300,
    });
    const readPublished = await publishAssessment(organizationId, readCreated.id, actor);
    if ("error" in readPublished) throw new Error(`publish failed: ${readPublished.error}`);
    const readAttempt = await startOrResumeAssessmentAttempt({
      finalizeSession: noopFinaliser,
      scorePendingSessions: noopScorer,
      organizationId,
      assessmentId: readCreated.id,
      employeeId: readEmployee,
      now: at(0),
    });
    const readSession = await startSession(
      organizationId,
      {
        questionKey: question.key,
        origin: "examinee",
        employeeId: readEmployee,
        assessmentId: readCreated.id,
      },
      engineOptions(at(5)),
    );

    const resetDueAttempt = async (): Promise<void> => {
      await getDb()
        .update(schema.assessmentAttempts)
        .set({ status: "in_progress", submittedAt: null, submissionReason: null })
        .where(eq(schema.assessmentAttempts.id, readAttempt.attempt.id));
      await getDb()
        .update(schema.sessions)
        .set({ status: "active", endedAt: null })
        .where(eq(schema.sessions.id, readSession.id));
    };

    await resetDueAttempt();
    const readList = await buildEmployeeAssessmentsList({
      organizationId,
      employeeId: readEmployee,
      now: at(301),
    });
    const readRow = readList.find((row) => row.assessmentId === readCreated.id);
    equal(readRow?.state, "completed", "the Assessments list sees the auto-submitted Attempt");
    equal(readRow?.attemptsUsed, 1, "the list counts the auto-submitted Attempt as finished");
    equal(readRow?.remainingAttempts, 0, "the list applies the Attempt Policy to the auto-submitted Attempt");
    equal(readRow?.liveSessionId, null, "the list no longer offers the expired Session for resume");
    equal(readRow?.finalScore, 0, "the list's Final Score uses the 0-rule for the unanswered Question");

    await resetDueAttempt();
    const readHome = await buildEmployeeHomeData({
      organizationId,
      employeeId: readEmployee,
      now: at(301),
    });
    assert(
      readHome.completed.some((row) => row.assessmentId === readCreated.id),
      "the home read model sees the auto-submitted Attempt as completed",
    );
    assert(
      !readHome.outstanding.some((row) => row.assessmentId === readCreated.id),
      "the home read model no longer lists the expired Attempt as outstanding",
    );

    await resetDueAttempt();
    const readEntry = await buildAssessmentAttemptEntry({
      organizationId,
      assessmentId: readCreated.id,
      employeeId: readEmployee,
      now: at(301),
    });
    equal(readEntry?.state?.status, "submitted", "the Attempt entry resolves the expired Attempt as submitted");
    equal(readEntry?.state?.submissionReason, "time_limit", "the entry reports the time-limit reason");
    equal(readEntry?.nextAction, "view_report", "the entry offers the report, not a resume");

    await resetDueAttempt();
    const readState = await buildAssessmentAttemptState({
      organizationId,
      assessmentId: readCreated.id,
      employeeId: readEmployee,
      attemptNumber: 1,
      now: at(301),
    });
    equal(readState?.status, "submitted", "the Attempt state read sees the Attempt submitted");
    equal(readState?.submissionReason, "time_limit", "the state reports the time-limit reason");
    equal(readState?.deadlinePassed, true, "the state reports the deadline passed");
    equal(readState?.remainingSeconds, 0, "the state's remaining clock is zero");
    equal(readState?.liveSessionId, null, "the state has no live Session to resume");
    equal(readState?.questions[0]?.activeSessionId, null, "the state's Question has no live Session to resume");
    equal(readState?.resultState, "completed", "the state's result is derived on read");
    equal(readState?.score, 0, "the state's score applies the 0-rule");
    equal(readState?.submitEligible, false, "a submitted Attempt cannot submit");

    await resetDueAttempt();
    const readResult = await buildAssessmentAttemptResultInput({
      organizationId,
      assessmentId: readCreated.id,
      employeeId: readEmployee,
      attemptNumber: 1,
      now: at(301),
    });
    assert(readResult !== null, "the report input is readable without expiring first");
    equal(readResult!.result.resultState, "completed", "the report input sees the Attempt completed");
    equal(readResult!.result.score, 0, "the report input scores the unanswered Question as 0");
    assert(readResult!.result.zeroFlag, "the report input sets the zero flag");
    equal(readResult!.result.countedAsZeroQuestionIds.join(","), String(question.id), "the unanswered Question is counted as zero");
    equal(
      readResult!.sessions.filter((session) => session.status === "abandoned").length,
      1,
      "the expired zero-Turn Session is recorded as abandoned, not counted",
    );

    console.log("the direct-Question access gate delegates its live Sessions to the Attempt clock");
    const itFunction = functions.find((fn) => fn.slug === "it");
    if (!itFunction) throw new Error("the pilot seed needs the IT Function.");
    const departments = await listDepartments(organizationId);
    const itDepartment = departments.find((department) => department.functionId === itFunction.id);
    if (!itDepartment) throw new Error("the pilot seed needs an IT Department.");
    const workspaceEmail = "clock.workspace@example.test";
    const workspaceEmployee = await insertEmployee(
      organizationId,
      "Clock Workspace",
      workspaceEmail,
      itFunction.id,
      itDepartment.id,
      "Analyst",
    );
    const workspaceIdentity: AuthIdentity = {
      userId: 0,
      organizationId,
      organizationSlug: summary.organization.slug,
      organizationName: summary.organization.name,
      role: "employee",
      employeeId: workspaceEmployee,
      name: "Clock Workspace",
      email: workspaceEmail,
      functionId: itFunction.id,
      functionSlug: itFunction.slug,
      functionName: itFunction.name,
      departmentId: itDepartment.id,
      departmentSlug: itDepartment.slug,
      departmentName: itDepartment.name,
      jobTitle: "Analyst",
    };
    const directQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
    if (!directQuestion) throw new Error("the pilot seed needs the IT Multiple choice Question.");
    const directStartedAt = new Date(Date.now() - 6 * 60 * 60_000).toISOString();
    const expiredDirect = await startSession(
      organizationId,
      { questionKey: directQuestion.key, origin: "examinee", employeeId: workspaceEmployee },
      { clock: () => directStartedAt },
    );
    const expiredAccess = await getEmployeeQuestionAccess(workspaceIdentity, directQuestion.key);
    assert(expiredAccess !== null, "the direct Question gate resolves for the employee's Function");
    equal(expiredAccess!.activeSession, null, "the workspace no longer offers the expired direct Session for resume");
    const [expiredDirectRow] = await getDb()
      .select({ status: schema.sessions.status })
      .from(schema.sessions)
      .where(eq(schema.sessions.id, expiredDirect.id));
    equal(expiredDirectRow?.status, "abandoned", "the Session Engine finaliser abandons the zero-Turn direct Session");
    const [directRecord] = await getDb()
      .select({ id: schema.attempts.id })
      .from(schema.attempts)
      .where(eq(schema.attempts.sessionId, expiredDirect.id));
    equal(directRecord, undefined, "a zero-Turn direct expiry creates no Session record");

    const liveDirect = await startSession(organizationId, {
      questionKey: directQuestion.key,
      origin: "examinee",
      employeeId: workspaceEmployee,
    });
    const liveAccess = await getEmployeeQuestionAccess(workspaceIdentity, directQuestion.key);
    equal(liveAccess?.activeSession?.sessionId, liveDirect.id, "a live direct Session inside its limit stays resumable");

    console.log("production Start/Resume refuses a due Attempt with a live Session");
    const dueEmployee = await newEmployee("ProductionStart");
    const dueCreated = await createAssessment(organizationId, { name: "Clock production start" });
    question = await makeClockQuestion(dueCreated.id);
    await updateAssessmentDraft(organizationId, dueCreated.id, {
      name: "Clock production start",
      questionIds: [question.id],
      examineeIds: [dueEmployee],
      attemptPolicy: { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "highest" },
      timeLimitSeconds: 300,
    });
    const duePublished = await publishAssessment(organizationId, dueCreated.id, actor);
    if ("error" in duePublished) throw new Error(`publish failed: ${duePublished.error}`);
    await startOrResumeAssessmentAttempt({
      organizationId,
      assessmentId: dueCreated.id,
      employeeId: dueEmployee,
      now: at(0),
      finalizeSession: noopFinaliser,
      scorePendingSessions: noopScorer,
    });
    const dueLive = await startSession(
      organizationId,
      {
        questionKey: question.key,
        origin: "examinee",
        employeeId: dueEmployee,
        assessmentId: dueCreated.id,
      },
      engineOptions(at(5)),
    );
    let productionDeadlineError: SessionEngineError | null = null;
    try {
      await startOrResumeAssessmentAttemptWithSessions({
        organizationId,
        assessmentId: dueCreated.id,
        employeeId: dueEmployee,
        now: at(301),
        engineOptions: engineOptions(at(301)),
      });
    } catch (error) {
      if (error instanceof SessionEngineError) productionDeadlineError = error;
    }
    equal(
      productionDeadlineError?.code,
      "ATTEMPT_DEADLINE_PASSED",
      "production Start/Resume with a live Session refuses past the deadline",
    );
    const [dueLiveRow] = await getDb()
      .select({ status: schema.sessions.status })
      .from(schema.sessions)
      .where(eq(schema.sessions.id, dueLive.id));
    equal(dueLiveRow?.status, "abandoned", "the live Session is finalised before the refusal");
    const [dueAttemptRow] = await getDb()
      .select({ status: schema.assessmentAttempts.status, reason: schema.assessmentAttempts.submissionReason })
      .from(schema.assessmentAttempts)
      .where(eq(schema.assessmentAttempts.assessmentId, dueCreated.id));
    equal(dueAttemptRow?.status, "submitted", "the due Attempt auto-submits before the refusal");
    equal(dueAttemptRow?.reason, "time_limit", "the auto-submit records the time-limit reason");
  }

  await main();
  await closeDb();
});
