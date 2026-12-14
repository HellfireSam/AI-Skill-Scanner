/**
 * Employee home mapping (#345; settled T-20261214-006, decisions 9 and 16–18).
 *
 * Pure checks over the presentation mapping the Employee home renders: the
 * settled employee primary navigation (Insights removed), the next-work action,
 * each delivered row's state / Questions done of N / Attempts used / Final
 * Score with its Attempt context / muted display-only due date, the Start,
 * Resume and View report hrefs (no Retake, no per-Question report link), the
 * page-head status strip and the empty state. The approved static figures carry
 * no client-facing provenance label. No database, browser or network.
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
  EMPLOYEE_HOME_NAV,
  attemptsUsedText,
  completedReportHref,
  homeNextWorkAction,
  homeRowMeta,
  homeStatus,
  outstandingRowAction,
  statePresentation,
  type HomeNextWork,
} from "../src/components/employee-home/presentation";
import {
  BREAKDOWN,
  FLUENCY,
  LEARNING,
  PROPOSAL,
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

function testNavigation(): void {
  console.log("primary navigation mirrors the settled employee nav");
  equal(
    EMPLOYEE_HOME_NAV.map((link) => ({ href: link.href, label: link.label })),
    [
      { href: "/employee", label: "Dashboard" },
      { href: "/employee/assessments", label: "Assessments" },
      { href: "/employee/course-library", label: "Course Library" },
    ],
    "Dashboard, Assessments and Course Library are the live destinations",
  );
  equal(EMPLOYEE_ASSESSMENTS_HREF, "/employee/assessments", "Assessments targets the list route");
  assert(
    !(EMPLOYEE_HOME_NAV.map((link) => link.label) as readonly string[]).includes("Insights"),
    "Insights is removed from the employee nav in v1",
  );
  equal(EMPLOYEE_HOME_NAV[2]!.href, COURSE_LIBRARY_PATH, "Course Library targets the library page");
}

function testRowStates(): void {
  console.log("row states use the settled vocabulary and marker tones");
  equal(statePresentation("not_started"), { label: "Not started", tone: "start" }, "not started");
  equal(statePresentation("in_progress"), { label: "In progress", tone: "progress" }, "in progress");
  equal(statePresentation("scoring"), { label: "Scoring", tone: "scoring" }, "scoring");
  equal(statePresentation("completed"), { label: "Completed", tone: "done" }, "completed");
}

function testRowMetadata(): void {
  console.log("outstanding rows show real progress, Attempts and the muted due date");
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
  for (const part of [
    "Assessment",
    "2 Questions",
    "1 of 2 done",
    "Resume at Question 2",
    "Attempts 0 of 3 used",
    "Attempt 1 in progress",
  ]) {
    assert(inProgressMeta.parts.includes(part), `the in-progress row carries "${part}"`);
  }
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
  for (const part of [
    "Assessment",
    "1 Question",
    "0 of 1 done",
    "Attempts 0 of 1 used",
  ]) {
    assert(overdueMeta.parts.includes(part), `the not-started row carries "${part}"`);
  }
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
  for (const part of [
    "Assessment",
    "Completed 14 Dec 2026",
    "Final Score 78.2",
    "Attempts 2 of 3 used",
    "Final Score from Attempt 2 · Highest score",
  ]) {
    assert(completedMeta.parts.includes(part), `the completed row carries "${part}"`);
  }
  equal(completedMeta.dueDate, null, "completed rows carry no due date");

  const scoring = row({
    state: "scoring",
    questionsDone: 1,
    attemptsUsed: 1,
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
  const scoringMeta = homeRowMeta(scoring);
  assert(scoringMeta.parts.includes("Submitted 14 Dec 2026"), "the scoring row names its submission date");
  assert(scoringMeta.parts.includes("Scoring in progress"), "the scoring row reads Scoring in progress");
  assert(scoringMeta.parts.includes("Attempts 1 of 3 used"), "the scoring row carries Attempts used");

  console.log("unlimited Attempts keep their explicit wording");
  equal(
    attemptsUsedText(row({ unlimitedAttempts: true, attemptsUsed: 3 })),
    "Attempts 3 used · Unlimited attempts",
    "an unlimited policy prints no fake maximum",
  );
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
    { kind: "outstanding", text: "2 Assessments outstanding · 1 in progress · Due 3 days ago" },
    "outstanding rows summarise the count, in-progress count and earliest due date",
  );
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
    { kind: "completed", text: "Prompt foundations completed 14 Dec 2026 · Final Score 78.2" },
    "a finished Assessment summarises its completion and Final Score",
  );
  equal(
    homeStatus(home()),
    { kind: "empty", text: "No Assessments outstanding" },
    "nothing delivered reads No Assessments outstanding",
  );

  console.log("the head next-work action follows the settled rule");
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
    { label: "View Assessments", href: EMPLOYEE_ASSESSMENTS_HREF },
    "with nothing outstanding the action opens the Assessments list",
  );
}

function testStaticFigures(): void {
  console.log("the approved static figures carry no client-facing provenance label");
  assert(!("demoLabel" in PROPOSAL), "the client-facing provenance label is removed");
  assert(!("nextDeadline" in PROPOSAL), "the static next-deadline strip is replaced by the live status");
  equal(
    Object.keys(PROPOSAL).sort(),
    ["cycleLine", "cycleShort"],
    "PROPOSAL keeps only the cycle labels",
  );
  const rendered = JSON.stringify({ FLUENCY, LEARNING, BREAKDOWN, TAKEAWAYS, PROPOSAL });
  assert(!/\bdemo\b/i.test(rendered), "no approved static figure or copy says demo");
  equal(FLUENCY.score, 78, "the approved AI-fluency score stays 78");
  equal(FLUENCY.level, "Practitioner", "the approved role level stays Practitioner");
  equal(LEARNING.stats.length, 3, "the three learning-progress counters stay");
  equal(BREAKDOWN.weightedScore, 78, "the approved weighted score stays 78");
  equal(TAKEAWAYS.nextSteps.items.length, 3, "the three next steps stay");
}

testNavigation();
testRowStates();
testRowMetadata();
testActions();
testStatusAndNextWork();
testStaticFigures();

});
