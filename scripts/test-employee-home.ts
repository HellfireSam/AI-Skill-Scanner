/**
 * Employee home mapping and the four-label pass (#345; revised T-20261214-006
 * home + T-005 sizing; #365 / T-20261214-005 four learner labels and the
 * three-category learning journey).
 *
 * Pure checks over the presentation mapping the Employee home renders: the
 * simplified outstanding/completed row metadata, the Start / Resume / View
 * report hrefs (no Retake, no per-Question report link), the page-head status
 * strip, the All Assessments tab targets and the next-work action. The approved
 * static figures carry no client-facing provenance label and the retired
 * "next steps" column is gone. The four learner labels replace every five-label
 * name in product copy, the learning journey's names and totals derive from the
 * ten-course catalogue, and the Admin Organisation overview uses the same four
 * bands. No database, browser or network.
 *
 * Run with: npm run test:employee-home
 */

import fs from "node:fs";
import path from "node:path";
import { DEFAULT_ASSESSMENT_REPORT_GRANULARITY } from "../src/lib/assessment-rules";
import {
  COURSE_CATEGORIES,
  COURSE_CATALOGUE,
  COURSE_LIBRARY_PATH,
  courseCategoryCount,
} from "../src/lib/course-catalogue";
import {
  LEARNER_LABEL_BANDS,
  LEARNER_LABEL_NAMES,
  learnerLabelForScore,
} from "../src/lib/learner-labels";
import {
  EMPLOYEE_TABS,
  LEVEL_BANDS,
  LEVEL_PILLS,
  RING_STATS,
  SCORE_DOTS,
  levelForScore,
} from "../src/components/admin-dashboard/demo-data";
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
  STANDING_BANDS,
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
  console.log("the approved static figures use four learner labels, no provenance label and no retired sections");
  const rendered = JSON.stringify({ FLUENCY, LEARNING, BREAKDOWN, TAKEAWAYS });
  assert(!/\bdemo\b/i.test(rendered), "no approved static figure or copy says demo");
  equal(FLUENCY.score, 78, "the approved AI-fluency score stays 78");
  equal(FLUENCY.level, "Practicing", "78 sits in the Practicing band (65–84.9)");
  equal(
    learnerLabelForScore(FLUENCY.score).name,
    FLUENCY.level,
    "the approved standing agrees with the shared learner-label thresholds",
  );
  equal(
    STANDING_BANDS.map((band) => band.name),
    ["Foundational", "Emerging", "Practicing", "Fluent"],
    "the standing ladder has the four learner labels in band order",
  );
  equal(STANDING_BANDS, LEARNER_LABEL_BANDS, "the home ladder uses the shared band definitions");
  equal(STANDING_BANDS.length, 4, "the standing ladder has four bands");
  equal(
    STANDING_BANDS.findIndex((band) => band.name === FLUENCY.level),
    2,
    "Practicing is the third of four bands",
  );
  equal(LEARNING.stats.length, 3, "the three learning-progress counters stay");
  equal(BREAKDOWN.peers.yourScore, 78, "the approved score-breakdown peers stay 78 / 74");
  equal(BREAKDOWN.types.length, 3, "the three assessment types stay");
  equal(Object.keys(TAKEAWAYS).sort(), ["improvements", "strengths"], "only the two takeaway columns remain");
  assert(!("nextSteps" in TAKEAWAYS), "the retired Your next steps column is gone");
  equal(TAKEAWAYS.improvements.items.length, 2, "two improvement points");

  console.log("the learning journey is the three catalogue categories with approved static completion counts");
  equal(
    LEARNING.stats[2],
    {
      key: "courses",
      icon: "cap",
      value: 2,
      label: "Courses completed",
      meta: `(of ${COURSE_CATALOGUE.length} in the library)`,
      tone: "orange",
    },
    "Courses completed reads 2 of the ten-course library (total from the catalogue)",
  );
  equal(
    COURSE_CATEGORIES.map((category) => courseCategoryCount(category)),
    [3, 5, 2],
    "the catalogue totals are 3 / 5 / 2",
  );
  equal(
    LEARNING.journey.map((item) => item.title),
    [...COURSE_CATEGORIES],
    "journey category names come from the catalogue in journey order",
  );
  for (const item of LEARNING.journey) {
    equal(
      item.total,
      courseCategoryCount(item.title),
      `${item.title} total derives from the catalogue (${item.total})`,
    );
    equal(
      item.total,
      COURSE_CATALOGUE.filter((course) => course.category === item.title).length,
      `${item.title} total matches the catalogue entries`,
    );
    equal(
      item.percent,
      Math.round((item.done / item.total) * 1000) / 10,
      `${item.title} bar percentage follows its done/total`,
    );
  }
  equal(
    LEARNING.journey.map((item) => ({ title: item.title, done: item.done, total: item.total })),
    [
      { title: "Foundational AI Skills", done: 1, total: 3 },
      { title: "Using AI Skills", done: 1, total: 5 },
      { title: "Building AI Skills", done: 0, total: 2 },
    ],
    "the approved journey counts are 1 of 3, 1 of 5 and 0 of 2",
  );
}

function testAdminFourLabelBands(): void {
  console.log("the Admin Organisation overview uses the same four learner labels and bands");
  equal(
    LEVEL_BANDS,
    [
      { name: "Foundational", from: 0, to: 40 },
      { name: "Emerging", from: 40, to: 65 },
      { name: "Practicing", from: 65, to: 85 },
      { name: "Fluent", from: 85, to: 101 },
    ],
    "four bands: [0,40), [40,65), [65,85), [85,100] (Fluent to=101)",
  );
  equal(
    LEVEL_PILLS.map((pill) => pill.name),
    [...LEARNER_LABEL_NAMES],
    "the level pills name the four bands",
  );
  const boundaries: [number, string][] = [
    [0, "Foundational"],
    [39.9, "Foundational"],
    [40, "Emerging"],
    [64.9, "Emerging"],
    [65, "Practicing"],
    [84.9, "Practicing"],
    [85, "Fluent"],
    [100, "Fluent"],
  ];
  for (const [score, expected] of boundaries) {
    equal(levelForScore(score), expected, `${score} falls in ${expected}`);
  }
  equal(SCORE_DOTS.length, 64, "the plot still places 64 assessed employees");
  equal(
    LEARNER_LABEL_NAMES.map((name) => SCORE_DOTS.filter((dot) => dot.level === name).length),
    [9, 24, 23, 8],
    "the 64-dot distribution is 9 / 24 / 23 / 8 across the four bands",
  );
  const mostCommon = RING_STATS.find((stat) => stat.label === "most common level");
  equal(mostCommon?.value, "Emerging", "the most common level is Emerging (24 people)");
  equal(mostCommon?.meta, "24 people", "the most common level names 24 people");
  equal(mostCommon?.percent, 37, "the most common level fills 37% of its ring");

  const badgeLevels = EMPLOYEE_TABS.flatMap((tab) =>
    tab.employees.map((employee) => employee.level),
  ).filter((level) => level !== "In progress" && level !== "Not started");
  const fourLabels = new Set<string>(LEARNER_LABEL_NAMES);
  assert(
    badgeLevels.every((level) => fourLabels.has(level)),
    "employee rows carry only the four learner labels (plus the non-scoring states)",
  );
}

const OLD_LABEL_NAMES = /\b(?:Novice|Explorer|Practitioner|Advanced|Expert)\b/;
/** Seed rubric labels keep their wording ("Expert — complete and format-exact"). */
const ALLOWED_SEED_RUBRIC = "Expert — complete and format-exact";
const PRODUCT_SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".css", ".json"]);

function productSourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return productSourceFiles(fullPath);
    return PRODUCT_SOURCE_EXTENSIONS.has(path.extname(entry.name)) ? [fullPath] : [];
  });
}

function testProductCopy(): void {
  console.log("every five-label name is gone from product copy (seed rubric labels excepted)");
  const root = path.join(process.cwd(), "src");
  const hits: string[] = [];
  for (const file of productSourceFiles(root)) {
    const content = fs
      .readFileSync(file, "utf8")
      .split(ALLOWED_SEED_RUBRIC)
      .join("");
    const match = OLD_LABEL_NAMES.exec(content);
    if (match !== null) hits.push(`${path.relative(process.cwd(), file)} (${match[0]})`);
  }
  equal(hits, [], "no product source names an old five-label level");
}

testRoutesAndNavigation();
testRowStates();
testRowMetadata();
testActions();
testStatusAndNextWork();
testStaticFigures();
testAdminFourLabelBands();
testProductCopy();

});
