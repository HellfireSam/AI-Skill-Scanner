/**
 * Unit tests for the employee Assessments list view mapping (#342).
 *
 * The view helper is pure: it formats the canonical `EmployeeAssessmentRow`
 * read model into labels/hrefs, places each row in one of the three design tabs
 * and chooses the row's next action from the read model's own flags. These
 * tests prove, without a database or browser:
 *
 * - the state lines ("Not started" / "In progress" / "Completed 14 Dec 2026" /
 *   "Scoring in progress · Submitted 14 Dec 2026") and tab membership;
 * - Attempts reads "0 of 2 used" and "Unlimited"; Time limit reads "30 min";
 *   the display-only due date keeps the read model's muted label;
 * - Final Score is a Completed-row column with its design context
 *   ("from Attempt 2 · highest score") and is never fabricated while scoring;
 * - the next action per state — Start (`?action=start`), Resume (entry route),
 *   View report (per-Attempt report href) and New attempt (`?action=retake`) on
 *   a completed row only while `canRetake` allows it; scoring offers no New
 *   attempt and Retake never appears;
 * - the tabs split rows without leaking rows between tabs and the legacy
 *   `?expanded=<id>` query resolves to a row's tab or Completed;
 * - no client-facing view text contains "demo", "Assessment result" or a
 *   question-count phrase.
 *
 * Run with: npm run test:employee-assessments-list
 */

import {
  assessmentRowId,
  buildEmployeeAssessmentListViews,
  buildEmployeeAssessmentListView,
  formatAssessmentDate,
  formatAssessmentScore,
  formatAssessmentShortDate,
  formatAssessmentTimeLimit,
  groupEmployeeAssessmentViewsByTab,
  parseAssessmentTab,
  parseExpandedAssessmentIds,
  resolveEmployeeAssessmentsTab,
  tabForAssessmentState,
} from "../src/lib/employee-assessments-list";
import type {
  EmployeeAssessmentAttemptSummary,
  EmployeeAssessmentRow,
} from "../src/lib/types";
import { assert, equal, suite } from "../tests/harness/index";

const ENTRY = "/employee/assessments/176";

function attempt(
  overrides: Partial<EmployeeAssessmentAttemptSummary> & { attemptNumber: number },
): EmployeeAssessmentAttemptSummary {
  const { attemptNumber, ...rest } = overrides;
  return {
    attemptId: 100 + attemptNumber,
    attemptNumber,
    status: "submitted",
    resultState: "completed",
    score: 78,
    startedAt: "2026-12-14T09:00:00.000Z",
    deadlineAt: "2026-12-14T09:30:00.000Z",
    submittedAt: "2026-12-14T10:00:00.000Z",
    submissionReason: "employee",
    reportHref: `/employee/assessments/176/result?attempt=${attemptNumber}`,
    ...rest,
  };
}

function row(overrides: Partial<EmployeeAssessmentRow> = {}): EmployeeAssessmentRow {
  return {
    assessmentId: 176,
    name: "Prompt foundations",
    description: "A short check of prompt foundations.",
    versionId: 139,
    version: 1,
    publishedAt: "2026-12-01T00:00:00.000Z",
    dueDate: null,
    dueDateStatus: "none",
    dueDateLabel: null,
    timeLimitSeconds: 1800,
    attemptPolicy: { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "highest" },
    weights: { output: 45, prompt: 45, token_efficiency: 10 },
    reportGranularity: {
      score: "dimension",
      assessor: "rationale",
      tips: "field",
      courses: "none",
      peer_performance: "overall",
    },
    functionNames: ["Business"],
    state: "not_started",
    questionsTotal: 2,
    questionsDone: 0,
    questions: [],
    currentQuestionKey: null,
    attemptsUsed: 0,
    maxAttempts: 2,
    unlimitedAttempts: false,
    remainingAttempts: 2,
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
    viewAttemptsHref: "/employee/assessments?expanded=176#assessment-176",
    entryHref: ENTRY,
    ...overrides,
  };
}

function actionKinds(view: ReturnType<typeof buildEmployeeAssessmentListView>): string[] {
  return view.actions.map((action) => action.kind);
}

suite("employee-assessments-list", async () => {
  console.log("Row helpers, tab parsing and legacy expanded fallback");
  equal(assessmentRowId(176), "assessment-176", "the row anchor id is assessment-<id>");
  equal(parseAssessmentTab(undefined), null, "no tab query has no parsed tab");
  equal(parseAssessmentTab("outstanding"), "outstanding", "outstanding parses");
  equal(parseAssessmentTab("scoring"), "scoring", "scoring parses");
  equal(parseAssessmentTab("completed"), "completed", "completed parses");
  equal(parseAssessmentTab(" Completed "), "completed", "tab matching trims and ignores case");
  equal(parseAssessmentTab(["", "scoring"]), "scoring", "an array keeps its first non-empty entry");
  equal(parseAssessmentTab("bogus"), null, "an unknown tab parses to null");
  equal(tabForAssessmentState("not_started"), "outstanding", "not started is in Outstanding");
  equal(tabForAssessmentState("in_progress"), "outstanding", "in progress is in Outstanding");
  equal(tabForAssessmentState("scoring"), "scoring", "scoring is in Scoring in Progress");
  equal(tabForAssessmentState("completed"), "completed", "completed is in Completed");
  equal(
    parseExpandedAssessmentIds(["176", "bad", "0", "-2", "177,178"]),
    [176, 177, 178],
    "legacy expanded ids keep only positive whole ids",
  );
  const viewsForFallback = [
    { assessmentId: 176, tab: "outstanding" as const },
    { assessmentId: 177, tab: "completed" as const },
  ];
  equal(
    resolveEmployeeAssessmentsTab({ tab: "scoring", expanded: "176", views: viewsForFallback }),
    "scoring",
    "a valid tab wins over a legacy expanded id",
  );
  equal(
    resolveEmployeeAssessmentsTab({ expanded: "176", views: viewsForFallback }),
    "outstanding",
    "a legacy expanded id resolves to that row's tab",
  );
  equal(
    resolveEmployeeAssessmentsTab({ expanded: "177", views: viewsForFallback }),
    "completed",
    "a legacy completed row opens Completed",
  );
  equal(
    resolveEmployeeAssessmentsTab({ expanded: "999", views: viewsForFallback }),
    "completed",
    "an unknown legacy expanded id degrades to Completed",
  );
  equal(
    resolveEmployeeAssessmentsTab({ expanded: "999" }),
    "completed",
    "a legacy expanded id degrades to Completed without a row list",
  );
  equal(resolveEmployeeAssessmentsTab({}), "outstanding", "no query opens Outstanding by default");
  equal(
    resolveEmployeeAssessmentsTab({ tab: "bogus", expanded: "176", views: viewsForFallback }),
    "outstanding",
    "an invalid tab still honours the legacy expanded fallback",
  );

  console.log("Score, date and time-limit formatting");
  equal(formatAssessmentScore(78), "78", "a whole score prints without a decimal");
  equal(formatAssessmentScore(78.2), "78.2", "a one-decimal score keeps one decimal");
  equal(formatAssessmentScore(100), "100", "100 prints as 100");
  equal(formatAssessmentScore(0), "0", "zero prints as 0");
  equal(formatAssessmentDate("2026-12-14T23:30:00.000Z"), "14 December 2026", "full dates format in UTC");
  equal(formatAssessmentShortDate("2026-12-14T23:30:00.000Z"), "14 Dec 2026", "short dates format in UTC");
  equal(formatAssessmentShortDate(null), null, "no timestamp means no short date");
  equal(formatAssessmentTimeLimit(1800), "30 min", "1800 seconds prints 30 min");
  equal(formatAssessmentTimeLimit(300), "5 min", "300 seconds prints 5 min");
  equal(formatAssessmentTimeLimit(3661), "61 min 1 s", "a partial minute keeps its seconds");
  equal(formatAssessmentTimeLimit(0), "—", "a missing time limit prints an em dash");

  console.log("Not started row: Start, Attempts used, Time limit and the muted due date");
  const notStarted = buildEmployeeAssessmentListView(row());
  equal(notStarted.stateLabel, "Not started", "the state reads Not started");
  equal(notStarted.stateLine, "Not started", "the state line reads Not started");
  equal(notStarted.tab, "outstanding", "not started belongs to Outstanding");
  equal(notStarted.attemptsValue, "0 of 2 used", "Attempts prints 0 of 2 used");
  equal(notStarted.timeLimitLabel, "30 min", "Time limit prints 30 min");
  equal(notStarted.dueDateStatus, "none", "no due date keeps the none status");
  equal(notStarted.dueDateLabel, "No due date", "no due date has explicit copy");
  equal(notStarted.dueDateIsOverdue, false, "no due date is not overdue");
  equal(notStarted.finalScore, null, "a not-started row shows no Final Score");
  equal(notStarted.rowId, "assessment-176", "the view carries the row anchor id");
  equal(actionKinds(notStarted), ["start"], "a not-started row offers only Start");
  equal(notStarted.actions[0]?.href, `${ENTRY}?action=start`, "Start targets the entry route with action=start");
  equal(notStarted.actions[0]?.primary, true, "Start is the primary action");
  equal(notStarted.actions[0]?.ariaLabel, "Start Prompt foundations", "Start names the Assessment for screen readers");
  equal(notStarted.titleHref, `${ENTRY}?action=start`, "the title opens the Start target");
  equal(notStarted.actionNotice, null, "an allowed action needs no notice");

  console.log("Unlimited Attempts wording");
  const unlimited = buildEmployeeAssessmentListView(
    row({ attemptsUsed: 1, maxAttempts: 0, unlimitedAttempts: true, remainingAttempts: null }),
  );
  equal(unlimited.attemptsValue, "Unlimited", "Unlimited Attempts prints Unlimited");

  console.log("In-progress row: Resume in the Outstanding tab");
  const inProgress = buildEmployeeAssessmentListView(
    row({
      state: "in_progress",
      resuming: true,
      canStart: false,
      questionsDone: 1,
      currentAttemptId: 101,
      currentAttemptNumber: 1,
      attemptsUsed: 0,
      remainingAttempts: 2,
      attempts: [
        attempt({
          attemptId: 101,
          attemptNumber: 1,
          status: "in_progress",
          resultState: null,
          score: null,
          submittedAt: null,
          submissionReason: null,
        }),
      ],
    }),
  );
  equal(inProgress.stateLabel, "In progress", "the state reads In progress");
  equal(inProgress.stateLine, "In progress", "the state line reads In progress");
  equal(inProgress.tab, "outstanding", "an in-progress row stays in Outstanding");
  equal(actionKinds(inProgress), ["resume"], "an in-progress row offers only Resume");
  equal(inProgress.actions[0]?.href, ENTRY, "Resume targets the Attempt entry route without a query");
  equal(inProgress.actions[0]?.ariaLabel, "Resume Prompt foundations", "Resume names the Assessment");
  equal(inProgress.finalScore, null, "an in-progress row shows no Final Score");
  equal(inProgress.attemptsValue, "0 of 2 used", "an in-progress Attempt never consumes an Attempt");

  console.log("Scoring row: Scoring in progress, View report only, no fabricated score");
  const scoring = buildEmployeeAssessmentListView(
    row({
      state: "scoring",
      attemptsUsed: 1,
      maxAttempts: 2,
      remainingAttempts: 1,
      canStart: true,
      canRetake: true,
      finalScore: null,
      finalScoreContext: {
        aggregation: "highest",
        attemptsUsed: 1,
        scoredAttempts: 0,
        sourceAttemptId: null,
        sourceAttemptNumber: null,
      },
      finalReportHref: "/employee/assessments/176/result?attempt=1",
      reportHref: "/employee/assessments/176/result?attempt=1",
      attempts: [
        attempt({
          attemptNumber: 1,
          resultState: "scoring",
          score: null,
          submittedAt: "2026-12-14T10:00:00.000Z",
        }),
      ],
    }),
  );
  equal(scoring.stateLabel, "Scoring in progress", "the state reads Scoring in progress");
  equal(
    scoring.stateLine,
    "Scoring in progress · Submitted 14 Dec 2026",
    "the scoring state line names the pending result and submission date",
  );
  equal(scoring.tab, "scoring", "scoring belongs to Scoring in Progress");
  equal(
    actionKinds(scoring),
    ["view_report"],
    "a scoring row offers only View report even when another Attempt is allowed",
  );
  equal(
    scoring.actions[0]?.href,
    "/employee/assessments/176/result?attempt=1",
    "View report opens the per-Attempt report route",
  );
  equal(scoring.finalScore, null, "the scoring tab has no Final Score column and no pending value");
  equal(scoring.titleHref, "/employee/assessments/176/result?attempt=1", "the title opens the report");
  equal(scoring.attemptsValue, "1 of 2 used", "the scoring row's Attempts use finished Attempts only");

  console.log("Completed row: Final Score, View report and New attempt while Attempts remain");
  const completed = buildEmployeeAssessmentListView(
    row({
      state: "completed",
      questionsDone: 2,
      attemptsUsed: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canStart: true,
      canRetake: true,
      dueDate: "2026-12-21",
      dueDateStatus: "upcoming",
      dueDateLabel: "Due 21 Dec 2026",
      finalScore: 78.2,
      finalScoreContext: {
        aggregation: "highest",
        attemptsUsed: 2,
        scoredAttempts: 2,
        sourceAttemptId: 102,
        sourceAttemptNumber: 2,
      },
      finalReportHref: "/employee/assessments/176/result?attempt=2",
      reportHref: "/employee/assessments/176/result?attempt=2",
      attempts: [
        attempt({ attemptId: 101, attemptNumber: 1, score: 62.4 }),
        attempt({ attemptId: 102, attemptNumber: 2, score: 78.2 }),
      ],
    }),
  );
  equal(completed.stateLabel, "Completed", "the state reads Completed");
  equal(completed.stateLine, "Completed 14 Dec 2026", "the completed state line carries the completion date");
  equal(completed.tab, "completed", "completed belongs to Completed");
  equal(completed.attemptsValue, "2 of 3 used", "Attempts prints 2 of 3 used");
  equal(completed.timeLimitLabel, "30 min", "Time limit prints 30 min");
  equal(completed.dueDateStatus, "upcoming", "the due status comes from the read model");
  equal(completed.dueDateLabel, "Due 21 Dec 2026", "the due label comes from the read model");
  equal(completed.dueDateIsOverdue, false, "an upcoming due date is not overdue");
  equal(actionKinds(completed), ["view_report", "new_attempt"], "a completed row offers View report and New attempt");
  equal(
    completed.actions[0]?.href,
    "/employee/assessments/176/result?attempt=2",
    "View report opens the Final Score source Attempt",
  );
  equal(completed.actions[0]?.primary, true, "View report is the primary action");
  equal(
    completed.actions[1]?.href,
    `${ENTRY}?action=retake`,
    "New attempt targets the entry route with action=retake",
  );
  equal(completed.actions[1]?.primary, false, "New attempt is the secondary action");
  equal(completed.actions[1]?.label, "New attempt", "the action is called New attempt, never Retake");
  equal(
    completed.actions[1]?.ariaLabel,
    "New attempt Prompt foundations",
    "New attempt names the Assessment for screen readers",
  );
  equal(completed.titleHref, "/employee/assessments/176/result?attempt=2", "the title opens the report");
  assert(completed.finalScore !== null, "a completed row carries the Final Score");
  equal(completed.finalScore?.label, "Final Score", "the label is always Final Score");
  equal(completed.finalScore?.numeric, true, "the completed Final Score is numeric");
  equal(completed.finalScore?.value, "78.2", "the formatted score is shown");
  equal(
    completed.finalScore?.context,
    "from Attempt 2 · highest score",
    "the Final Score context follows the design wording",
  );
  equal(
    completed.finalScore?.text,
    "Final Score 78.2 · from Attempt 2 · highest score",
    "the complete Final Score wording is clear",
  );

  console.log("Attempts exhausted hides New attempt");
  const exhausted = buildEmployeeAssessmentListView(
    row({
      state: "completed",
      questionsDone: 2,
      attemptsUsed: 2,
      maxAttempts: 2,
      remainingAttempts: 0,
      canStart: false,
      canRetake: false,
      finalScore: 78.2,
      finalScoreContext: {
        aggregation: "highest",
        attemptsUsed: 2,
        scoredAttempts: 2,
        sourceAttemptId: 102,
        sourceAttemptNumber: 2,
      },
      finalReportHref: "/employee/assessments/176/result?attempt=2",
      reportHref: "/employee/assessments/176/result?attempt=2",
      attempts: [
        attempt({ attemptId: 101, attemptNumber: 1, score: 62.4 }),
        attempt({ attemptId: 102, attemptNumber: 2, score: 78.2 }),
      ],
    }),
  );
  equal(actionKinds(exhausted), ["view_report"], "attempts exhausted hides New attempt");
  equal(exhausted.actions[0]?.href, "/employee/assessments/176/result?attempt=2", "View report still opens the report");
  equal(exhausted.attemptsValue, "2 of 2 used", "exhausted Attempts still print 2 of 2 used");

  console.log("Average and first aggregations keep truthful Final Score context");
  const average = buildEmployeeAssessmentListView(
    row({
      state: "completed",
      attemptsUsed: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canStart: true,
      canRetake: true,
      finalScore: 70,
      finalScoreContext: {
        aggregation: "average",
        attemptsUsed: 2,
        scoredAttempts: 2,
        sourceAttemptId: null,
        sourceAttemptNumber: null,
      },
      finalReportHref: "/employee/assessments/176/result?attempt=2",
      reportHref: "/employee/assessments/176/result?attempt=2",
      attempts: [attempt({ attemptId: 101, attemptNumber: 1, score: 60 }), attempt({ attemptId: 102, attemptNumber: 2, score: 80 })],
    }),
  );
  equal(
    average.finalScore?.context,
    "average of 2 scored Attempts",
    "an average Final Score names the scored Attempts",
  );
  equal(actionKinds(average), ["view_report", "new_attempt"], "an average row with Attempts left still offers New attempt");
  const first = buildEmployeeAssessmentListView(
    row({
      state: "completed",
      attemptsUsed: 1,
      maxAttempts: 2,
      remainingAttempts: 1,
      canRetake: true,
      finalScore: 62.4,
      finalScoreContext: {
        aggregation: "first",
        attemptsUsed: 2,
        scoredAttempts: 1,
        sourceAttemptId: 101,
        sourceAttemptNumber: 1,
      },
      finalReportHref: "/employee/assessments/176/result?attempt=1",
      reportHref: "/employee/assessments/176/result?attempt=1",
      attempts: [attempt({ attemptId: 101, attemptNumber: 1, score: 62.4 })],
    }),
  );
  equal(first.finalScore?.context, "from Attempt 1 · first score", "a first-score aggregation is named");

  console.log("Completed row without a numeric Final Score and the overdue due date");
  const completedNoScore = buildEmployeeAssessmentListView(
    row({
      state: "completed",
      attemptsUsed: 1,
      maxAttempts: 2,
      remainingAttempts: 1,
      canRetake: true,
      dueDate: "2026-12-11",
      dueDateStatus: "overdue",
      dueDateLabel: "Due 3 days ago",
      finalScore: null,
      finalReportHref: "/employee/assessments/176/result?attempt=1",
      reportHref: "/employee/assessments/176/result?attempt=1",
      attempts: [attempt({ attemptNumber: 1, resultState: "scoring", score: null })],
    }),
  );
  equal(completedNoScore.finalScore, null, "no numeric Final Score is fabricated");
  equal(completedNoScore.dueDateStatus, "overdue", "the overdue status comes from the read model");
  equal(completedNoScore.dueDateLabel, "Due 3 days ago", "overdue reads Due 3 days ago");
  equal(completedNoScore.dueDateIsOverdue, true, "the view marks the overdue due date");
  equal(actionKinds(completedNoScore), ["view_report", "new_attempt"], "an overdue row still offers New attempt while allowed");

  const overdueStart = buildEmployeeAssessmentListView(
    row({
      dueDate: "2026-12-11",
      dueDateStatus: "overdue",
      dueDateLabel: "Due 3 days ago",
    }),
  );
  equal(actionKinds(overdueStart), ["start"], "the due date never blocks Start");
  equal(overdueStart.dueDateLabel, "Due 3 days ago", "Start is offered beside the muted overdue label");

  console.log("Tabs split rows without leaking between tabs, in read-model order");
  const rows = [
    row({ assessmentId: 176, name: "Prompt foundations" }),
    row({ assessmentId: 177, name: "Vendor spend audit", state: "in_progress", resuming: true, canStart: false }),
    row({ assessmentId: 178, name: "Responsible AI", state: "scoring" }),
    row({ assessmentId: 179, name: "Data handling", state: "completed" }),
  ];
  const views = buildEmployeeAssessmentListViews(rows);
  const groups = groupEmployeeAssessmentViewsByTab(views);
  equal(groups.outstanding.map((view) => view.assessmentId), [176, 177], "Outstanding has not-started and in-progress rows");
  equal(groups.scoring.map((view) => view.assessmentId), [178], "Scoring in Progress has only scoring rows");
  equal(groups.completed.map((view) => view.assessmentId), [179], "Completed has only completed rows");
  equal(views.map((view) => view.assessmentId), [176, 177, 178, 179], "the mapping preserves the read model order");

  console.log("Client-facing copy carries no demo wording or retired naming");
  const allViews = [
    notStarted,
    unlimited,
    inProgress,
    scoring,
    completed,
    exhausted,
    average,
    first,
    completedNoScore,
    overdueStart,
    ...views,
  ];
  const serialized = JSON.stringify(allViews);
  assert(!/\bdemo\b/i.test(serialized), "no view text mentions demo");
  assert(!/assessment result/i.test(serialized), "the report is never called an Assessment result");
  assert(!/per-question/i.test(serialized), "the list carries no per-Question score wording");
  assert(!/questions done/i.test(serialized), "the list carries no question-count wording");
  const visibleText = JSON.stringify(
    allViews.map((view) => ({
      name: view.name,
      description: view.description,
      stateLabel: view.stateLabel,
      stateLine: view.stateLine,
      attemptsValue: view.attemptsValue,
      timeLimitLabel: view.timeLimitLabel,
      dueDateLabel: view.dueDateLabel,
      finalScore: view.finalScore?.text ?? null,
      actionLabels: view.actions.map((action) => ({ label: action.label, ariaLabel: action.ariaLabel })),
    })),
  );
  assert(!/\bretake\b/i.test(visibleText), "the client-facing action is New attempt, never Retake");
});
