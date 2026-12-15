/**
 * Employee home mapping (#345; revised T-20261214-006 home + T-005 sizing).
 *
 * Pure checks over the presentation mapping the Employee home renders: the
 * simplified outstanding/completed row metadata, the Start / Resume / View
 * report hrefs (no Retake, no per-Question report link), the page-head status
 * strip, the All Assessments tab targets and the next-work action. The approved
 * static figures carry no client-facing provenance label and the retired
 * "next steps" column is gone. No database, browser or network.
 *
 * Run with: npm run test:employee-home
 */

import { DEFAULT_ASSESSMENT_REPORT_GRANULARITY } from "../src/lib/assessment-rules";
import { COURSE_LIBRARY_PATH } from "../src/lib/course-catalogue";
import type {
  AssessmentQuestionSummary,
  EmployeeAssessmentRow,
  EmployeeHomeData,
} from "../src/lib/types";
import {
  EMPLOYEE_ASSESSMENTS_HREF,
  allAssessmentsHref,
  completedDate,
  completedReportHref,
  finalScoreAttemptContext,
  formatHomeDate,
  homeNextWorkAction,
  homeRowMeta,
  homeStateKind,
  homeStatus,
  outstandingRowAction,
  statePresentation,
  type HomeNextWork,
} from "../src/components/employee-home/presentation";
import {
  BREAKDOWN,
  FLUENCY,
  LEARNING,
  TAKEAWAYS,
} from "../src/components/employee-home/static-figures";
import { assert, equal, suite } from "../tests/harness/index";

suite("employee-home", async () => {

function question(index: number, key: string): AssessmentQuestionSummary {
  return {
    questionId: index + 1,
    key,
    title: `Question ${index + 1}`,
    type: "open_ended",
    sortOrder: index,
    functionSlug: "business",
    functionName: "Business",
  };
}

function row(overrides: Partial<EmployeeAssessmentRow> = {}): EmployeeAssessmentRow {
  const assessmentId = overrides.assessmentId ?? 176;
  const base: EmployeeAssessmentRow = {
    assessmentId,
    name: "Prompt foundations",
    description: "",
    versionId: 1,
    version: 1,
    publishedAt: "2026-12-01T00:00:00.000Z",
    dueDate: "2026-12-21",
    dueDateStatus: "upcoming",
    dueDateLabel: "Due 21 Dec 2026",
    timeLimitSeconds: 1800,
    attemptPolicy: { maxAttempts: 3, unlimitedAttempts: false, attemptAggregation: "highest" },
    weights: null,
    reportGranularity: DEFAULT_ASSESSMENT_REPORT_GRANULARITY,
    functionNames: ["Business"],
    state: "not_started",
    questionsTotal: 2,
    questionsDone: 0,
    questions: [question(0, "q1"), question(1, "q2")],
    currentQuestionKey: "q1",
    attemptsUsed: 0,
    maxAttempts: 3,
    unlimitedAttempts: false,
    remainingAttempts: 3,
    canStart: true,
    canRetake: false,
    resuming: false,
    currentAttemptId: null,
    currentAttemptNumber: null,
    liveSessionId: null,
    liveQuestionKey: null,
    finalScore: null,
    finalScoreContext: {
      aggregation: "highest",
      attemptsUsed: 0,
      scoredAttempts: 0,
      sourceAttemptId: null,
      sourceAttemptNumber: null,
    },
    finalReportHref: null,
    reportHref: null,
    attempts: [],
    viewAttemptsHref: `/employee/assessments?expanded=${assessmentId}#assessment-${assessmentId}`,
    entryHref: `/employee/assessments/${assessmentId}`,
    ...overrides,
  };
  return base;
}

function submittedAttempt(attemptNumber: number, submittedAt: string) {
  return {
    attemptId: attemptNumber,
    attemptNumber,
    status: "submitted" as const,
    resultState: "completed" as const,
    score: 78.2,
    startedAt: "2026-12-10T09:00:00.000Z",
    deadlineAt: "2026-12-10T09:30:00.000Z",
    submittedAt,
    submissionReason: "employee" as const,
    reportHref: `/employee/assessments/176/result?attempt=${attemptNumber}`,
  };
}

function home(overrides: Partial<EmployeeHomeData> = {}): EmployeeHomeData {
  return {
    outstanding: [],
    completed: [],
    nextWork: null,
    courseLibraryHref: COURSE_LIBRARY_PATH,
    ...overrides,
  };
}

function testRoutesAndNavigation(): void {
  console.log("the home uses the shared nav routes and the list tab targets");
  equal(EMPLOYEE_ASSESSMENTS_HREF, "/employee/assessments", "Assessments targets the list route");
  equal(COURSE_LIBRARY_PATH, "/employee/course-library", "Course Library targets the library page");
  equal(allAssessmentsHref("outstanding"), "/employee/assessments?tab=outstanding", "outstanding tab");
  equal(allAssessmentsHref("completed"), "/employee/assessments?tab=completed", "completed tab");
  equal(allAssessmentsHref("empty"), "/employee/assessments?tab=outstanding", "empty links to outstanding");
}

function testRowStates(): void {
  console.log("row states use the revised vocabulary and marker tones");
  equal(statePresentation("not_started"), { label: "Not started", tone: "start" }, "not started");
  equal(statePresentation("in_progress"), { label: "In progress", tone: "progress" }, "in progress");
  equal(statePresentation("scoring"), { label: "Scoring in progress", tone: "scoring" }, "scoring");
  equal(statePresentation("completed"), { label: "Completed", tone: "done" }, "completed");
}

function testRowMetadata(): void {
  console.log("outstanding rows show Assessment + the muted display-only due date only");
  const inProgress = row({
    state: "in_progress",
    questionsTotal: 2,
    questionsDone: 1,
    currentQuestionKey: "q2",
    resuming: true,
    currentAttemptId: 11,
    currentAttemptNumber: 1,
    dueDate: "2026-12-21",
    dueDateStatus: "upcoming",
    dueDateLabel: "Due 21 Dec 2026",
  });
  const inProgressMeta = homeRowMeta(inProgress);
  equal(inProgressMeta.parts, ["Assessment"], "no question/Attempt counts remain on the home row");
  equal(
    inProgressMeta.dueDate,
    { label: "Due 21 Dec 2026", overdue: false },
    "the upcoming due date is carried display-only",
  );

  const overdue = row({
    assessmentId: 177,
    name: "Vendor spend audit",
    state: "not_started",
    questionsTotal: 1,
    questionsDone: 0,
    attemptsUsed: 0,
    maxAttempts: 1,
    currentQuestionKey: "q1",
    dueDate: "2026-12-11",
    dueDateStatus: "overdue",
    dueDateLabel: "Due 3 days ago",
  });
  const overdueMeta = homeRowMeta(overdue);
  equal(overdueMeta.parts, ["Assessment"], "a not-started row carries Assessment only");
  equal(
    overdueMeta.dueDate,
    { label: "Due 3 days ago", overdue: true },
    "the overdue due date reads 'Due 3 days ago' and is marked overdue",
  );

  console.log("completed rows show the Final Score with its Attempt context");
  const completed = row({
    state: "completed",
    questionsDone: 2,
    attemptsUsed: 2,
    attempts: [
      submittedAttempt(1, "2026-12-10T10:00:00.000Z"),
      submittedAttempt(2, "2026-12-14T10:00:00.000Z"),
    ],
    finalScore: 78.2,
    finalScoreContext: {
      aggregation: "highest",
      attemptsUsed: 2,
      scoredAttempts: 2,
      sourceAttemptId: 12,
      sourceAttemptNumber: 2,
    },
    finalReportHref: "/employee/assessments/176/result?attempt=2",
    reportHref: "/employee/assessments/176/result?attempt=2",
    canRetake: true,
    canStart: false,
    resuming: false,
  });
  const completedMeta = homeRowMeta(completed);
  equal(
    completedMeta.parts,
    ["Assessment", "Completed 14 Dec 2026", "Final Score 78.2", "from Attempt 2"],
    "the completed row carries date, Final Score and source Attempt — no counts",
  );
  equal(completedMeta.dueDate, null, "completed rows carry no due date");
  equal(completedDate(completed), "14 Dec 2026", "the latest submission date is printed");
  equal(finalScoreAttemptContext(completed), "from Attempt 2", "the source Attempt is named");

  const scoring = row({
    state: "scoring",
    questionsDone: 1,
    attemptsUsed: 1,
    currentAttemptNumber: 1,
    attempts: [submittedAttempt(1, "2026-12-14T10:00:00.000Z")],
    finalScore: null,
    finalScoreContext: {
      aggregation: "highest",
      attemptsUsed: 1,
      scoredAttempts: 0,
      sourceAttemptId: null,
      sourceAttemptNumber: null,
    },
    reportHref: "/employee/assessments/176/result?attempt=1",
  });
  equal(
    homeRowMeta(scoring).parts,
    ["Assessment", "Submitted 14 Dec 2026", "Attempt 1"],
    "a scoring row names submission date and Attempt number",
  );

  console.log("average aggregation names the Attempts the score spans");
  equal(
    finalScoreAttemptContext(
      row({
        finalScoreContext: {
          aggregation: "average",
          attemptsUsed: 2,
          scoredAttempts: 2,
          sourceAttemptId: null,
          sourceAttemptNumber: null,
        },
      }),
    ),
    "across 2 Attempts",
    "an average Final Score names how many Attempts it spans",
  );
  equal(formatHomeDate(null), null, "no date prints nothing");
}

function testActions(): void {
  console.log("Start / Resume hrefs follow the contract");
  const start = row({
    assessmentId: 177,
    state: "not_started",
    entryHref: "/employee/assessments/177",
  });
  const startNext: HomeNextWork = {
    kind: "start_attempt",
    href: "/employee/assessments/177",
    assessmentId: 177,
    assessmentName: "Vendor spend audit",
    questionKey: null,
    attemptNumber: null,
  };
  equal(
    outstandingRowAction(start, startNext),
    { label: "Start", href: "/employee/assessments/177" },
    "a not-started Assessment starts at its Attempt entry route",
  );

  const live = row({
    state: "in_progress",
    resuming: true,
    currentAttemptNumber: 1,
    liveSessionId: 21,
    liveQuestionKey: "q2",
    entryHref: "/employee/assessments/176",
  });
  const resumeSessionNext: HomeNextWork = {
    kind: "resume_session",
    href: "/employee/questions/q2?assessmentId=176&attempt=1",
    assessmentId: 176,
    assessmentName: "Prompt foundations",
    questionKey: "q2",
    attemptNumber: 1,
  };
  equal(
    outstandingRowAction(live, resumeSessionNext),
    { label: "Resume", href: "/employee/questions/q2?assessmentId=176&attempt=1" },
    "a live Session resumes straight at the Attempt-aware Question route",
  );

  const resumeAttemptNext: HomeNextWork = {
    kind: "resume_attempt",
    href: "/employee/assessments/176",
    assessmentId: 176,
    assessmentName: "Prompt foundations",
    questionKey: null,
    attemptNumber: 1,
  };
  equal(
    outstandingRowAction(live, resumeAttemptNext),
    { label: "Resume", href: "/employee/assessments/176" },
    "an in-progress Attempt without a live Session resumes at the entry route",
  );
  equal(
    outstandingRowAction(live, {
      ...resumeSessionNext,
      assessmentId: 999,
      href: "/employee/questions/other?assessmentId=999&attempt=1",
    }),
    { label: "Resume", href: "/employee/assessments/176" },
    "another Assessment's next work never hijacks this row's Resume target",
  );

  console.log("completed rows show View report and never Retake");
  const completed = row({
    state: "completed",
    attemptsUsed: 2,
    canRetake: true,
    finalScore: 78.2,
    finalReportHref: "/employee/assessments/176/result?attempt=2",
    reportHref: "/employee/assessments/176/result?attempt=1",
  });
  equal(outstandingRowAction(completed, null), null, "a completed row has no Start or Resume");
  equal(
    completedReportHref(completed),
    "/employee/assessments/176/result?attempt=2",
    "View report uses the Final Score source Attempt's report",
  );
  equal(
    completedReportHref(row({ state: "scoring", finalReportHref: null, reportHref: "/employee/assessments/176/result?attempt=1" })),
    "/employee/assessments/176/result?attempt=1",
    "View report falls back to the latest finished Attempt's report",
  );
}

function testStatusAndNextWork(): void {
  console.log("the page-head status strip summarises the delivered Assessments");
  const twoOutstanding = home({
    outstanding: [
      row({ state: "in_progress", currentAttemptNumber: 1, dueDate: "2026-12-21", dueDateLabel: "Due 21 Dec 2026" }),
      row({ assessmentId: 177, state: "not_started", dueDate: "2026-12-11", dueDateStatus: "overdue", dueDateLabel: "Due 3 days ago" }),
    ],
  });
  equal(
    homeStatus(twoOutstanding),
    { kind: "outstanding", text: "2 Assessments outstanding", emphasis: null },
    "outstanding rows summarise only the count",
  );
  equal(homeStateKind(twoOutstanding), "outstanding", "outstanding wins the page state");
  const completedOnly = home({
    completed: [
      row({
        state: "completed",
        finalScore: 78.2,
        attempts: [
          submittedAttempt(1, "2026-12-10T10:00:00.000Z"),
          submittedAttempt(2, "2026-12-14T10:00:00.000Z"),
        ],
      }),
    ],
  });
  equal(
    homeStatus(completedOnly),
    {
      kind: "completed",
      text: "Prompt foundations completed 14 Dec 2026",
      emphasis: { lead: "Prompt foundations", strong: "completed 14 Dec 2026" },
    },
    "a finished Assessment summarises its name, with the completion date emphasised",
  );
  equal(
    homeStatus(home({ completed: [row({ state: "scoring", name: "Prompt foundations" })] })),
    {
      kind: "completed",
      text: "Prompt foundations scoring in progress",
      emphasis: { lead: "Prompt foundations", strong: "scoring in progress" },
    },
    "a scoring Assessment names its state",
  );
  equal(
    homeStatus(home()),
    { kind: "empty", text: "No Assessments outstanding", emphasis: null },
    "nothing delivered reads No Assessments outstanding",
  );

  console.log("the head next-work action follows the revised rule");
  equal(
    homeNextWorkAction({
      kind: "resume_session",
      href: "/employee/questions/q2?assessmentId=176&attempt=1",
      assessmentId: 176,
      assessmentName: "Prompt foundations",
      questionKey: "q2",
      attemptNumber: 1,
    }),
    { label: "Resume assessment", href: "/employee/questions/q2?assessmentId=176&attempt=1" },
    "a live Session resume is the Resume assessment action",
  );
  equal(
    homeNextWorkAction({
      kind: "resume_attempt",
      href: "/employee/assessments/176",
      assessmentId: 176,
      assessmentName: "Prompt foundations",
      questionKey: null,
      attemptNumber: 1,
    }),
    { label: "Resume assessment", href: "/employee/assessments/176" },
    "an in-progress Attempt resume is the Resume assessment action",
  );
  equal(
    homeNextWorkAction({
      kind: "start_attempt",
      href: "/employee/assessments/177",
      assessmentId: 177,
      assessmentName: "Vendor spend audit",
      questionKey: null,
      attemptNumber: null,
    }),
    { label: "Start assessment", href: "/employee/assessments/177" },
    "the next not-started Assessment is the Start assessment action",
  );
  equal(
    homeNextWorkAction(null),
    { label: "View Assessments", href: "/employee/assessments?tab=outstanding" },
    "with nothing delivered the action opens the Outstanding Assessments tab",
  );
  equal(
    homeNextWorkAction(
      null,
      [row({ state: "completed", finalReportHref: "/employee/assessments/176/result?attempt=2" })],
    ),
    { label: "View report", href: "/employee/assessments/176/result?attempt=2" },
    "with everything finished the action opens the latest report — never a Retake",
  );
}

function testStaticFigures(): void {
  console.log("the approved static figures carry no provenance label and no retired sections");
  const rendered = JSON.stringify({ FLUENCY, LEARNING, BREAKDOWN, TAKEAWAYS });
  assert(!/\bdemo\b/i.test(rendered), "no approved static figure or copy says demo");
  equal(FLUENCY.score, 78, "the approved AI-fluency score stays 78");
  equal(FLUENCY.level, "Practitioner", "the approved role level stays Practitioner");
  equal(LEARNING.stats.length, 3, "the three learning-progress counters stay");
  equal(BREAKDOWN.peers.yourScore, 78, "the approved score-breakdown peers stay 78 / 74");
  equal(BREAKDOWN.types.length, 3, "the three assessment types stay");
  equal(Object.keys(TAKEAWAYS).sort(), ["improvements", "strengths"], "only the two takeaway columns remain");
  assert(!("nextSteps" in TAKEAWAYS), "the retired Your next steps column is gone");
  equal(TAKEAWAYS.improvements.items.length, 2, "two improvement points");
}

testRoutesAndNavigation();
testRowStates();
testRowMetadata();
testActions();
testStatusAndNextWork();
testStaticFigures();

});
