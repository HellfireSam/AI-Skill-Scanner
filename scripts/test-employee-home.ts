/**
 * Employee home mapping and the four-label pass (#345; revised T-20261214-006
 * home + T-005 sizing; #365 / T-20261214-005 four learner labels and the
 * three-category Assessment journey).
 *
 * Pure checks over the revised Employee home (T-20261217-001): the learner-label
 * descriptions, the short coaching and Next Steps titles, the Start / Resume
 * hrefs (no Retake, no per-Question report link), the page-head status strip,
 * the state-following All Assessments targets, the Foundational Next Steps model and
 * the removal of the static course counters and retired row metadata. The four
 * learner labels replace every five-label name in product copy, the Assessment
 * journey's names and totals derive from the ten-course catalogue, and the
 * Admin Organisation overview uses the same four bands. Key takeaways render
 * the shared general prompting advice (#412). No database, browser or network.
 *
 * Run with: npm run test:employee-home
 */

import fs from "node:fs";
import path from "node:path";
import { ASSESSMENT_TYPES, COURSE_LIBRARY_PATH } from "../src/lib/classification-taxonomy";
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
  assessmentJourneyHref,
  homeNextStepTitle,
  homeStateKind,
  homeStatus,
  ladderMarkerLeftPercent,
  ladderSegmentColours,
  learnerLabelDescription,
  outstandingRowAction,
  statePresentation,
  withoutTerminalStop,
  type HomeNextWork,
} from "../src/components/employee-home/presentation";
import { STANDING_BANDS } from "../src/components/employee-home/static-figures";
import {
  EMPLOYEE_SCORE_TARGET,
  computeEmployeeDashboard,
  type DashboardCompletedAssessment,
  type DashboardDeliveredAssessment,
  type DashboardEmployee,
  type DashboardFeedbackAttempt,
} from "../src/lib/employee-dashboard";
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
    type: "Using AI Skills",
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

  // Ticket #431: each journey row links to the Outstanding tab filtered to its
  // Assessment type, with the type URL-encoded.
  equal(ASSESSMENT_TYPES, ["Foundational AI Skills", "Using AI Skills", "Building AI Skills"], "the three Assessment types in taxonomy order");
  for (const type of ASSESSMENT_TYPES) {
    const href = assessmentJourneyHref(type);
    equal(
      href,
      `/employee/assessments?tab=outstanding&type=${encodeURIComponent(type)}`,
      `${type} journey href carries the Outstanding tab and the encoded type`,
    );
    const params = new URLSearchParams(href.split("?")[1]);
    equal(params.get("tab"), "outstanding", `${type} href sets the Outstanding tab`);
    equal(params.get("type"), type, `${type} href decodes back to the Assessment type`);
    equal(params.get("status"), null, `${type} href sets no Status facet (Outstanding already covers not started and in progress)`);
  }
  equal(
    assessmentJourneyHref("Foundational AI Skills"),
    "/employee/assessments?tab=outstanding&type=Foundational%20AI%20Skills",
    "spaces in the Assessment type are URL-encoded",
  );
}

function testRowStates(): void {
  console.log("row states use the revised vocabulary and marker tones");
  equal(statePresentation("not_started"), { label: "Not started", tone: "start" }, "not started");
  equal(statePresentation("in_progress"), { label: "In progress", tone: "progress" }, "in progress");
  equal(statePresentation("scoring"), { label: "Scoring in progress", tone: "scoring" }, "scoring");
  equal(statePresentation("completed"), { label: "Completed", tone: "done" }, "completed");
}

function testRevisedPresentation(): void {
  console.log("learner label descriptions start with the verb for the home row");
  const descriptions = STANDING_BANDS.map((band) => learnerLabelDescription(band));
  equal(
    descriptions,
    [
      "Knows basic AI concepts, experiments with AI tools and understands AI outputs need checking.",
      "Crafts clear, context-based prompts, knows AI's limits, and reviews AI outputs critically.",
      "Plans and evaluates AI outputs carefully, designs safe and reusable AI prompts, and builds simple workflows incorporating human oversight.",
      "Leads responsible AI projects with strong governance, data and access controls, and continually monitors AI performance.",
    ],
    "the four home descriptions drop the repeated label prefix yet keep the issuer definitions",
  );
  for (const [index, band] of STANDING_BANDS.entries()) {
    assert(
      !descriptions[index]!.startsWith(band.name) && !/^A[n]? .* AI user /.test(descriptions[index]!),
      `${band.name} description starts with the verb and repeats neither the label nor 'A ... AI user'`,
    );
  }
  equal(
    learnerLabelDescription({ name: bandName("Fluent").name, copy: "A bespoke definition." }),
    "A bespoke definition.",
    "a definition without the standard prefix is left unchanged",
  );

  console.log("the home coaching items drop their terminal full stop");
  equal(
    withoutTerminalStop("State the task clearly in your prompts."),
    "State the task clearly in your prompts",
    "a terminal period is removed",
  );
  equal(
    withoutTerminalStop("You told the AI to avoid false positives"),
    "You told the AI to avoid false positives",
    "text without a terminal period is unchanged",
  );
  equal(
    withoutTerminalStop("Keep the audience in mind..."),
    "Keep the audience in mind..",
    "only the final full stop is removed",
  );

  console.log("the home Next Steps course title shortens only the first course");
  equal(
    homeNextStepTitle({ slug: "prompting-foundations", name: "Prompting Foundations: Role, Task and Context" }),
    "Prompting Foundations",
    "the first foundation course reads Prompting Foundations on the home",
  );
  equal(
    homeNextStepTitle({ slug: "structuring-ai-output", name: "Structuring AI Output: Formats and Sections" }),
    "Structuring AI Output: Formats and Sections",
    "the other catalogue names are unchanged",
  );

  console.log("the home cards drop the retired row metadata and source meta");
  const outstandingCard = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-home/OutstandingWorkCard.tsx"),
    "utf8",
  );
  assert(!outstandingCard.includes("homeRowMeta"), "Upcoming Assessments renders no row metadata");
  assert(!outstandingCard.includes("completed.map"), "completed rows are not rendered on the home");
  assert(!outstandingCard.includes("completedReportHref"), "the home has no completed-row View report action");
  assert(outstandingCard.includes("Upcoming Assessments"), "the card is titled Upcoming Assessments");
  const takeawaysCard = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-home/TakeawaysCard.tsx"),
    "utf8",
  );
  assert(!takeawaysCard.includes("cardMeta"), "Key takeaways carries no source Assessment meta");
  assert(!takeawaysCard.includes("From "), "Key takeaways prints no 'From <Assessment>' line");
  assert(takeawaysCard.includes("Next Steps"), "Key takeaways includes the Next Steps column");
  assert(takeawaysCard.includes("homeNextStepTitle"), "Next Steps uses the home course title treatment");
  const breakdownCard = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-home/ScoreBreakdownCard.tsx"),
    "utf8",
  );
  assert(breakdownCard.includes("Your Performance"), "the performance card is titled Your Performance");
  assert(breakdownCard.includes(">Score<"), "the chart is titled Score");
  assert(!breakdownCard.includes(">Your performance vs peers<"), "the peer heading is removed");
  assert(!breakdownCard.includes("styles.peersH"), "the peer heading is gone from the markup");
  assert(!breakdownCard.includes("above target") && !breakdownCard.includes("below target"), "x-axis meta lines are removed");
}

function bandName(name: "Foundational" | "Emerging" | "Practicing" | "Fluent") {
  return STANDING_BANDS.find((band) => band.name === name)!;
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

  console.log("completed rows have no home action; their reports live on the Assessments list");
  const completed = row({
    state: "completed",
    attemptsUsed: 2,
    canRetake: true,
    finalScore: 78.2,
    finalReportHref: "/employee/assessments/176/result?attempt=2",
    reportHref: "/employee/assessments/176/result?attempt=1",
  });
  equal(outstandingRowAction(completed, null), null, "a completed row has no Start or Resume");
  equal(outstandingRowAction(row({ state: "scoring" }), null), null, "a scoring row has no Start or Resume");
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

}

/** One balanced CSS rule/media block starting at the selector marker, or "". */
function cssRule(source: string, marker: string): string {
  const start = source.indexOf(marker);
  if (start < 0) return "";
  const open = source.indexOf("{", start);
  if (open < 0) return "";
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return "";
}

function testStaticFigures(): void {
  console.log("the home keeps no static course counters and the standing bands use shared definitions");
  equal(STANDING_BANDS.length, 4, "the standing ladder has four bands");
  equal(STANDING_BANDS, LEARNER_LABEL_BANDS, "the home ladder uses the shared band definitions");
  const learningCard = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-home/LearningProgressCard.tsx"),
    "utf8",
  );
  assert(!learningCard.includes("LEARNING"), "Learning progress reads no approved static course figures");
  assert(!learningCard.includes("Courses completed"), "the Courses completed stat is removed");
  assert(!learningCard.includes("Outstanding\""), "the old Outstanding stat label is gone");
  assert(learningCard.includes("Upcoming Assessments"), "Learning progress counts Upcoming Assessments");
  assert(learningCard.includes("Assessments completed"), "Learning progress keeps Assessments completed");
  assert(learningCard.includes("Your assessment journey"), "Learning progress keeps Your assessment journey");
  assert(!learningCard.includes(">Your course journey<"), "Learning progress no longer renders Your course journey");
  assert(
    learningCard.includes("assessmentJourneyHref") && learningCard.includes("<Link"),
    "each assessment-journey row is a link to its filtered Outstanding Assessments (#431)",
  );
  assert(
    learningCard.includes(
      "aria-label={`${module.title}: ${module.done} of ${module.total} completed — view outstanding Assessments`}",
    ),
    "the journey row's accessible name names the Assessment type, its progress and the destination (#431)",
  );
  const outstandingCard = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-home/OutstandingWorkCard.tsx"),
    "utf8",
  );
  assert(
    outstandingCard.includes("data-home-due-list") &&
      outstandingCard.includes('aria-label="Upcoming Assessments list"') &&
      outstandingCard.includes("tabIndex={outstanding.length > 0 ? 0 : undefined}"),
    "the non-empty Upcoming list is a labelled, keyboard-focusable internal scroll region (#431)",
  );

  console.log("the standing ladder marker and highlight follow the learner label");
  const ladderLevels = [
    { name: "Foundational", left: 12.5 },
    { name: "Emerging", left: 37.5 },
    { name: "Practicing", left: 62.5 },
    { name: "Fluent", left: 87.5 },
  ] as const;
  for (const [index, level] of ladderLevels.entries()) {
    equal(
      ladderMarkerLeftPercent(index, STANDING_BANDS.length),
      level.left,
      `${level.name} places the marker at the centre of its own segment`,
    );
    const colours = ladderSegmentColours(index, STANDING_BANDS.length);
    equal(colours[index], "#fd5108", `${level.name} highlights its own segment in solid orange`);
    equal(
      colours.filter((colour) => colour === "#fd5108").length,
      1,
      `${level.name} has exactly one solid-orange segment`,
    );
    equal(
      colours.filter((colour) => colour === "#f6ece4").length,
      STANDING_BANDS.length - index - 1,
      `${level.name} leaves the later bands beige`,
    );
  }
  const fluencyCard = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-home/FluencyCard.tsx"),
    "utf8",
  );
  assert(fluencyCard.includes("ladderMarkerLeftPercent"), "FluencyCard positions the marker from the current level");
  assert(fluencyCard.includes("ladderSegmentColours"), "FluencyCard highlights the current band's segment");
  assert(!fluencyCard.includes("SEGMENT_COLOURS"), "no fixed segment palette remains");
  const dashboardCss = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-home/Dashboard.module.css"),
    "utf8",
  );
  assert(
    !dashboardCss.includes("62.5% - 5px"),
    "the ladder marker is no longer hardcoded to the Practicing segment",
  );
  assert(
    !dashboardCss.includes("@media (max-height: 860px)"),
    "the short-viewport fallback that let the two-column page grow is retired (#431)",
  );
  const dueRule = cssRule(dashboardCss, ".due {");
  assert(
    dueRule.includes("overflow-y: auto") && dueRule.includes("scrollbar-width: thin"),
    "the Upcoming list is the internal scroll region with a visible scrollbar (#431)",
  );
  assert(
    !dashboardCss.includes(".due:focus-visible"),
    "the scroll region inherits the dashboard's one focus ring instead of duplicating it (#431)",
  );
  const dueListRule = cssRule(dashboardCss, ".dueList {");
  assert(
    dueListRule.includes("min-height: 100%") && dueListRule.includes("justify-content: center"),
    "the inner list owns vertical centring so a long list can start at the top (#431)",
  );
  const narrowBlock = cssRule(dashboardCss, "@media (max-width: 1100px)");
  const narrowDueRule = cssRule(narrowBlock, ".due {");
  const narrowListRule = cssRule(narrowBlock, ".dueList {");
  assert(
    narrowDueRule.includes("overflow: visible") && narrowDueRule.includes("flex: none"),
    "the stacked narrow layout keeps normal page scrolling and no inner list scroll (#431)",
  );
  assert(
    narrowListRule.includes("min-height: 0") && narrowListRule.includes("justify-content: flex-start"),
    "the stacked narrow layout does not centre the Upcoming list as a scroll region (#431)",
  );
}

function testDashboardModel(): void {
  console.log("the dashboard derives AI fluency from the unweighted mean across completed Assessments including MCQ-only");
  const employees: DashboardEmployee[] = [
    { id: 1, name: "Amara Okafor", departmentId: 10, departmentName: "Finance", functionId: 100, functionName: "Business" },
    { id: 2, name: "Bola Adeyemi", departmentId: 10, departmentName: "Finance", functionId: 100, functionName: "Business" },
    { id: 3, name: "Chen Wei", departmentId: 11, departmentName: "Sales", functionId: 100, functionName: "Business" },
    { id: 4, name: "Dara Ito", departmentId: 20, departmentName: "IT Service Desk", functionId: 200, functionName: "IT" },
    { id: 5, name: "Eli Novak", departmentId: 10, departmentName: "Finance", functionId: 100, functionName: "Business" },
  ];
  const delivered: DashboardDeliveredAssessment[] = [
    { assessmentId: 1, name: "Prompt foundations", type: "Foundational AI Skills", examineeIds: [1, 2, 3, 4] },
    { assessmentId: 2, name: "Vendor spend audit", type: "Using AI Skills", examineeIds: [1, 2] },
    { assessmentId: 3, name: "Incident response essentials", type: "Foundational AI Skills", examineeIds: [1, 4] },
    { assessmentId: 4, name: "Q3 customer insight", type: "Building AI Skills", examineeIds: [1, 2] },
  ];
  const completed: DashboardCompletedAssessment[] = [
    // Amara: 60, 80 and an MCQ-only 40 -> unweighted mean 60 (Emerging), all three contribute.
    { assessmentId: 1, assessmentName: "Prompt foundations", type: "Foundational AI Skills", employeeId: 1, finalScore: 60, completedAt: "2026-11-01T10:00:00.000Z" },
    { assessmentId: 2, assessmentName: "Vendor spend audit", type: "Using AI Skills", employeeId: 1, finalScore: 80, completedAt: "2026-11-10T10:00:00.000Z" },
    { assessmentId: 3, assessmentName: "Incident response essentials", type: "Foundational AI Skills", employeeId: 1, finalScore: 40, completedAt: "2026-11-20T10:00:00.000Z" },
    // Peers with at least one completed Assessment.
    { assessmentId: 1, assessmentName: "Prompt foundations", type: "Foundational AI Skills", employeeId: 2, finalScore: 70, completedAt: "2026-11-05T10:00:00.000Z" },
    { assessmentId: 2, assessmentName: "Vendor spend audit", type: "Using AI Skills", employeeId: 2, finalScore: 90, completedAt: "2026-11-06T10:00:00.000Z" },
    { assessmentId: 1, assessmentName: "Prompt foundations", type: "Foundational AI Skills", employeeId: 3, finalScore: 50, completedAt: "2026-11-07T10:00:00.000Z" },
    { assessmentId: 3, assessmentName: "Incident response essentials", type: "Foundational AI Skills", employeeId: 4, finalScore: 30, completedAt: "2026-11-08T10:00:00.000Z" },
    // Employee 5 delivered but no completed Assessment: excluded from peer cohorts.
    { assessmentId: 4, assessmentName: "Q3 customer insight", type: "Building AI Skills", employeeId: 2, finalScore: 95, completedAt: "2026-11-09T10:00:00.000Z" },
  ];
  const feedbackAttempts: DashboardFeedbackAttempt[] = [
    {
      assessmentId: 2,
      assessmentName: "Vendor spend audit",
      attemptNumber: 1,
      completedAt: "2026-11-10T10:00:00.000Z",
      fields: [
        { key: "prompt_context", label: "Context", dimension: "prompt", score: 100, overview: "The reply cites the source.", tip: null },
        { key: "conv_context_sufficiency", label: "Context Sufficiency", dimension: "prompt", score: 100, overview: "Duplicate advice.", tip: null },
        { key: "custom_checks_output", label: "Checks output", dimension: "output", score: 100, overview: null, tip: null, behaviour: "AI output validation" },
        { key: "prompt_role", label: "Role", dimension: "prompt", score: 100, overview: null, tip: null },
        { key: "prompt_output_format", label: "Output Format", dimension: "prompt", score: 0, overview: null, tip: "State the format up front." },
        { key: "del_no_pii", label: "Contains no personal data", dimension: "output", score: 0, overview: "Personal details appeared.", tip: "Keep personal data out." },
        { key: "custom_unknown", label: "Unknown", dimension: "output", score: 0, overview: null, tip: null },
      ],
    },
    {
      assessmentId: 1,
      assessmentName: "Prompt foundations",
      attemptNumber: 1,
      completedAt: "2026-11-01T10:00:00.000Z",
      fields: [
        { key: "prompt_task", label: "Older field", dimension: "output", score: 100, overview: "Older wording.", tip: null },
        { key: "prompt_role", label: "Older gap", dimension: "output", score: 0, overview: "Older gap wording.", tip: null },
      ],
    },
  ];
  const model = computeEmployeeDashboard({ employee: employees[0]!, employees, delivered, completed, feedbackAttempts });
  equal(model.fluency.score, 60, "unweighted mean of 60, 80 and 40 is 60 (all completed Assessments count equally)");
  equal(model.fluency.label?.name, "Emerging", "aggregate 60 sits in the Emerging band");
  equal(model.fluency.movement?.points, -40, "movement is the latest completed Assessment (40) minus the previous (80) = -40");
  assert(
    model.fluency.movement !== null && model.fluency.movement.previousAssessmentName === "Vendor spend audit",
    "movement compares the latest completed Assessment with the previous one",
  );
  equal(model.fluency.percentiles.department.peerCount, 1, "Department peers are the other Finance employees with a completed Assessment (employee 5 has none)");
  equal(model.fluency.percentiles.department.percentile, 0, "the one Finance peer (85) scored above 60, so 0% scored strictly lower");
  equal(model.fluency.percentiles.function.peerCount, 2, "Function peers are the other Business employees with a completed Assessment");
  equal(model.fluency.percentiles.function.percentile, 50, "one of two Business peers (50) scored strictly lower than 60");
  equal(model.fluency.percentiles.organization.peerCount, 3, "Organization peers are every other employee with a completed Assessment");
  equal(model.fluency.percentiles.organization.percentile, 67, "2 of 3 peers scored strictly lower than 60");
  equal(model.learning.assessmentsDelivered, 4, "four Assessments are delivered to Amara");
  equal(model.learning.assessmentsCompleted, 3, "three delivered Assessments are completed");
  equal(
    model.learning.byType.map((entry) => ({ type: entry.type, completed: entry.completed, delivered: entry.delivered })),
    [
      { type: "Foundational AI Skills", completed: 2, delivered: 2 },
      { type: "Using AI Skills", completed: 1, delivered: 1 },
      { type: "Building AI Skills", completed: 0, delivered: 1 },
    ],
    "the journey by Assessment type is real completed of delivered",
  );
  equal(model.breakdown.target, EMPLOYEE_SCORE_TARGET, "the breakdown target is 80");
  equal(
    model.breakdown.types.map((entry) => ({ type: entry.type, you: entry.yourAverage, peer: entry.peerAverage, n: entry.assessments })),
    [
      { type: "Foundational AI Skills", you: 50, peer: 50, n: 2 },
      { type: "Using AI Skills", you: 80, peer: 90, n: 1 },
    ],
    "only completed Assessment types appear, with real peer averages",
  );
  equal(
    model.nextSteps.map((course) => course.slug),
    ["prompting-foundations", "structuring-ai-output", "defining-your-audience"],
    "Next Steps lists the three Foundational AI Skills courses once a result exists",
  );
  equal(
    model.nextSteps.map((course) => course.href).join(","),
    [
      "/employee/course-library#prompting-foundations",
      "/employee/course-library#structuring-ai-output",
      "/employee/course-library#defining-your-audience",
    ].join(","),
    "Next Steps links each course to its Course Library row",
  );
  equal(model.takeaways.strengths.length, 2, "Key takeaways caps strengths at two");
  equal(model.takeaways.improvements.length, 2, "Key takeaways caps improvements at two");
  equal(
    model.takeaways.strengths.map((item) => item.text),
    [
      "You included the context in your prompts.",
      "You checked the AI output before relying on it.",
    ],
    "strengths use the shared catalogue strength wording, de-duplicated by advice, with the behaviour fallback for a custom field",
  );
  equal(
    model.takeaways.improvements.map((item) => item.text),
    [
      "Specify the output format in your prompts.",
      "Tell the AI what to keep confidential.",
    ],
    "improvements use the shared catalogue improvement wording and cap at two",
  );
  for (const item of [...model.takeaways.strengths, ...model.takeaways.improvements]) {
    equal(Object.keys(item).join(","), "text", "a takeaway payload item carries only rendered wording");
    assert(!item.text.includes("—"), "takeaway advice has no em-dash");
  }
  const takeawayText = JSON.stringify(model.takeaways);
  for (const leaked of [
    "The reply cites the source.",
    "State the format up front.",
    "Personal details appeared.",
    "Keep personal data out.",
    "Checks output",
    "Context",
    "prompt_context",
    "conv_context_sufficiency",
  ]) {
    assert(!takeawayText.includes(leaked), `Key takeaways does not leak ${leaked}`);
  }
  equal(model.takeaways.sourceAssessmentName, "Vendor spend audit", "the latest feedback-bearing Attempt supplies the takeaways");

  console.log("Key takeaways fall back safely and skip Attempts with no scored field outcomes");
  const fallback = computeEmployeeDashboard({
    employee: employees[0]!,
    employees,
    delivered,
    completed,
    feedbackAttempts: [
      {
        assessmentId: 3,
        assessmentName: "Historical no-commentary Attempt",
        attemptNumber: 1,
        completedAt: "2026-11-20T10:00:00.000Z",
        fields: [
          { key: "custom_positive", label: "Custom positive", dimension: "output", score: 100, overview: null, tip: null },
          { key: "custom_gap", label: "Custom gap", dimension: "output", score: 0, overview: null, tip: null },
        ],
      },
    ],
  });
  equal(fallback.takeaways.strengths[0]?.text, "You applied clear prompting practice.", "an unclassified custom field uses the safe general strength fallback");
  equal(fallback.takeaways.improvements[0]?.text, "Apply clear prompting practice.", "an unclassified custom field uses the safe general improvement fallback");
  equal(fallback.takeaways.sourceAssessmentName, "Historical no-commentary Attempt", "scored field outcomes with no stored commentary still produce takeaways");

  const emptyOutcomes = computeEmployeeDashboard({
    employee: employees[0]!,
    employees,
    delivered,
    completed,
    feedbackAttempts: [
      {
        assessmentId: 4,
        assessmentName: "Newest unscored Attempt",
        attemptNumber: 1,
        completedAt: "2026-12-01T10:00:00.000Z",
        fields: [{ key: "prompt_context", label: "Context", dimension: "prompt", score: null, overview: null, tip: null }],
      },
      {
        assessmentId: 1,
        assessmentName: "Older scored Attempt",
        attemptNumber: 1,
        completedAt: "2026-11-01T10:00:00.000Z",
        fields: [{ key: "prompt_context", label: "Context", dimension: "prompt", score: 100, overview: null, tip: null }],
      },
    ],
  });
  equal(emptyOutcomes.takeaways.sourceAssessmentName, "Older scored Attempt", "an Attempt with no scored field outcomes is skipped for the latest feedback-bearing Attempt");
  equal(emptyOutcomes.takeaways.strengths[0]?.text, "You included the context in your prompts.", "the older scored Attempt still yields general advice");

  const noScored = computeEmployeeDashboard({
    employee: employees[0]!,
    employees,
    delivered,
    completed,
    feedbackAttempts: [
      {
        assessmentId: 4,
        assessmentName: "Unscored Attempt",
        attemptNumber: 1,
        completedAt: "2026-12-01T10:00:00.000Z",
        fields: [{ key: "prompt_context", label: "Context", dimension: "prompt", score: null, overview: null, tip: null }],
      },
    ],
  });
  equal(noScored.takeaways.strengths.length + noScored.takeaways.improvements.length, 0, "an Attempt with no scored field outcomes keeps the honest empty state");
  equal(noScored.takeaways.sourceAssessmentName, null, "no summary source is claimed without feedback");

  console.log("a completed Assessment remains in the aggregate even after a later audience change");
  const historical = computeEmployeeDashboard({
    employee: employees[0]!,
    employees,
    delivered,
    completed: [
      ...completed,
      { assessmentId: 99, assessmentName: "Retired audience assessment", type: "Building AI Skills", employeeId: 1, finalScore: 40, completedAt: "2026-10-01T10:00:00.000Z" },
    ],
    feedbackAttempts: [],
  });
  equal(historical.fluency.score, 55, "the unweighted mean includes the completed Assessment no longer in the latest audience (60+80+40+40)/4 = 55");
  equal(historical.learning.assessmentsCompleted, 4, "the completed count includes the historical completed Assessment");
  equal(historical.learning.assessmentsDelivered, 4, "the delivered count still reflects the latest audience");

  console.log("the dashboard shows honest empty states with no qualifying Attempt or peer");
  const empty = computeEmployeeDashboard({
    employee: employees[4]!,
    employees,
    delivered,
    completed,
    feedbackAttempts: [],
  });
  equal(empty.fluency.score, null, "no completed Assessment means no fluency score");
  equal(empty.fluency.label, null, "no completed Assessment means no learner label");
  equal(empty.fluency.movement, null, "no completed Assessment means no movement");
  equal(empty.nextSteps.length, 0, "no completed Assessment means no Next Steps recommendation");
  equal(empty.fluency.percentiles.department.percentile, null, "no peer comparison without a completed Assessment");
  equal(empty.breakdown.types.length, 0, "no completed type appears in the breakdown");
  equal(empty.takeaways.strengths.length, 0, "no takeaways without feedback");
  assert(
    !JSON.stringify(model).includes("78") && !JSON.stringify(empty).includes("78"),
    "no static 78 leaks into the derived dashboard",
  );

  console.log("a single completed Assessment has no movement and a single peer yields a percentile");
  const salesPeer: DashboardEmployee = {
    id: 6,
    name: "Femi Adebayo",
    departmentId: 11,
    departmentName: "Sales",
    functionId: 100,
    functionName: "Business",
  };
  const one = computeEmployeeDashboard({
    employee: employees[2]!,
    employees: [...employees, salesPeer],
    delivered: [...delivered, { assessmentId: 1, name: "Prompt foundations", type: "Foundational AI Skills", examineeIds: [1, 2, 3, 4, 6] }],
    completed: [
      ...completed,
      { assessmentId: 1, assessmentName: "Prompt foundations", type: "Foundational AI Skills", employeeId: 6, finalScore: 20, completedAt: "2026-12-01T10:00:00.000Z" },
    ],
    feedbackAttempts: [],
  });
  equal(one.fluency.score, 50, "the one completed Assessment is the aggregate");
  equal(one.fluency.movement, null, "with one completed Assessment there is no previous Assessment to move from");
  equal(one.fluency.percentiles.department.peerCount, 1, "Sales has one peer with a completed Assessment");
  equal(one.fluency.percentiles.department.percentile, 100, "one peer lower gives 100th percentile, not a thin-sample empty state");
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

function testSharedChromeContract(): void {
  console.log("the employee header, in-page tabs and orange/black rules follow the shared chrome (#398)");
  const topbar = fs.readFileSync(path.join(process.cwd(), "src/components/EmployeeTopbar.tsx"), "utf8");
  assert(topbar.includes("AppTopbar"), "the employee header renders the shared admin chrome");
  assert(
    !topbar.includes("SettingsMenu") && !/\bsettings=/i.test(topbar),
    "the employee header never renders the operator Settings menu",
  );
  assert(
    topbar.includes("Dashboard") && topbar.includes("Assessments") && topbar.includes("Course Library"),
    "the employee navigation keeps Dashboard / Assessments / Course Library",
  );
  const listCss = fs.readFileSync(
    path.join(process.cwd(), "src/components/employee-assessments/AssessmentsList.module.css"),
    "utf8",
  );
  const activeTab = listCss.slice(listCss.indexOf('.tab[aria-selected="true"]::after'));
  assert(
    activeTab.slice(0, 260).includes("background: var(--ink)") &&
      !activeTab.slice(0, 260).includes("background: var(--orange)"),
    "the employee Assessments active tab uses the black in-page underline",
  );
  const baseCss = fs.readFileSync(path.join(process.cwd(), "src/app/styles/base.css"), "utf8");
  const band = baseCss.slice(baseCss.indexOf("  .band {"), baseCss.indexOf("  .band {") + 260);
  assert(
    band.includes("border-top: 0") && band.includes("border-bottom: 1px solid var(--line)"),
    "the summary band sits under the orange rule without an opening black rule",
  );
}

testRoutesAndNavigation();
testRowStates();
testRevisedPresentation();
testActions();
testStatusAndNextWork();
testStaticFigures();
testDashboardModel();
testSharedChromeContract();
testAdminFourLabelBands();
testProductCopy();

});
