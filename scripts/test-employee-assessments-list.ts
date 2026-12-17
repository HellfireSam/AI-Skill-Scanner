/**
 * Unit tests for the employee Assessments list view mapping (#342, #417).
 *
 * The view helper is pure: it formats the canonical `EmployeeAssessmentRow`
 * read model into labels/hrefs, places each row in one of the two design tabs
 * and chooses the row's actions from the read model's own flags. These tests
 * prove, without a database or browser:
 *
 * - two tabs only (Outstanding / Completed); scoring rows live in Completed and
 *   legacy `?tab=scoring` resolves to Completed;
 * - Attempts reads "0 of 2" / "Unlimited", completion date formats or "—",
 *   Status reads the state word, and the row carries no description/state line;
 * - Score (Completed only) is the numeric Final Score with no Attempt context,
 *   and is never fabricated while scoring;
 * - the actions per state — Start (`?action=start`) / Resume (entry route) in
 *   the Outstanding Action column; View report (per-Attempt report href) and
 *   New attempt (`?action=retake`) always present on Completed rows and disabled
 *   when unavailable (New attempt is disabled while scoring and when Attempts
 *   are exhausted);
 * - the shared List controls spec filters by keyword/type/status and sorts by
 *   Due date, Completion date most recent, Score high-to-low and Name A–Z;
 * - no client-facing view text contains "demo", "Assessment result" or a
 *   question-count phrase.
 *
 * Run with: npm run test:employee-assessments-list
 */

import {
  EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC,
  EMPLOYEE_ASSESSMENT_TABS,
  applyEmployeeAssessmentListControls,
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
import { parseListControls, type ListControlsState } from "../src/lib/list-controls";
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
    type: "Foundational AI Skills",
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

function action(
  view: ReturnType<typeof buildEmployeeAssessmentListView>,
  kind: string,
) {
  return view.actions.find((entry) => entry.kind === kind);
}

function controls(
  overrides: Partial<ListControlsState<"due" | "completed" | "score" | "name">> = {},
): ListControlsState<"due" | "completed" | "score" | "name"> {
  return {
    keyword: "",
    filters: { type: "", status: "" },
    sort: "due",
    ...overrides,
  };
}

suite("employee-assessments-list", async () => {
  console.log("Two tabs only, tab parsing and legacy fallbacks");
  equal(EMPLOYEE_ASSESSMENT_TABS.map((tab) => tab.id), ["outstanding", "completed"], "the list has two tabs only");
  equal(
    EMPLOYEE_ASSESSMENT_TABS.map((tab) => tab.label),
    ["Outstanding", "Completed"],
    "the tabs read Outstanding and Completed",
  );
  equal(assessmentRowId(176), "assessment-176", "the row anchor id is assessment-<id>");
  equal(parseAssessmentTab(undefined), null, "no tab query has no parsed tab");
  equal(parseAssessmentTab("outstanding"), "outstanding", "outstanding parses");
  equal(parseAssessmentTab("completed"), "completed", "completed parses");
  equal(parseAssessmentTab("scoring"), "completed", "legacy scoring resolves to Completed");
  equal(parseAssessmentTab(" Completed "), "completed", "tab matching trims and ignores case");
  equal(parseAssessmentTab(["", "completed"]), "completed", "an array keeps its first non-empty entry");
  equal(parseAssessmentTab("bogus"), null, "an unknown tab parses to null");
  equal(tabForAssessmentState("not_started"), "outstanding", "not started is in Outstanding");
  equal(tabForAssessmentState("in_progress"), "outstanding", "in progress is in Outstanding");
  equal(tabForAssessmentState("scoring"), "completed", "scoring is in Completed");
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
    "completed",
    "legacy tab=scoring lands on Completed even beside a legacy expanded id",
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

  console.log("Not started row: Start, Attempts, Status and the — completion date");
  const notStarted = buildEmployeeAssessmentListView(row());
  equal(notStarted.stateLabel, "Not started", "the state reads Not started");
  equal(notStarted.tab, "outstanding", "not started belongs to Outstanding");
  equal(notStarted.attemptsValue, "0 of 2", "Attempts prints 0 of 2");
  equal(notStarted.timeLimitLabel, "30 min", "Time limit prints 30 min");
  equal(notStarted.dueDateStatus, "none", "no due date keeps the none status");
  equal(notStarted.dueDateLabel, "No due date", "no due date has explicit copy");
  equal(notStarted.dueDateIsOverdue, false, "no due date is not overdue");
  equal(notStarted.completionDate, null, "no completion timestamp");
  equal(notStarted.completionDateLabel, "—", "no completion date prints —");
  equal(notStarted.finalScore, null, "a not-started row shows no Score");
  equal(notStarted.rowId, "assessment-176", "the view carries the row anchor id");
  equal(
    actionKinds(notStarted),
    ["start", "view_report", "new_attempt"],
    "a not-started row keeps Start plus the two disabled result actions",
  );
  equal(notStarted.actions[0]?.href, `${ENTRY}?action=start`, "Start targets the entry route with action=start");
  equal(notStarted.actions[0]?.available, true, "Start is available");
  equal(notStarted.actions[0]?.primary, true, "Start is the primary action");
  equal(notStarted.actions[0]?.ariaLabel, "Start Prompt foundations", "Start names the Assessment for screen readers");
  equal(action(notStarted, "view_report")?.available, false, "View report greys out without a report");
  equal(action(notStarted, "view_report")?.href, null, "a disabled View report has no href");
  equal(action(notStarted, "new_attempt")?.available, false, "New attempt greys out while not completed");
  equal(notStarted.titleHref, `${ENTRY}?action=start`, "the title opens the Start target");
  assert(!("description" in notStarted), "the view no longer carries the description");
  assert(!("stateLine" in notStarted), "the view no longer carries an under-title state line");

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
  equal(inProgress.tab, "outstanding", "an in-progress row stays in Outstanding");
  equal(
    actionKinds(inProgress),
    ["resume", "view_report", "new_attempt"],
    "an in-progress row offers Resume plus the two disabled result actions",
  );
  equal(inProgress.actions[0]?.href, ENTRY, "Resume targets the Attempt entry route without a query");
  equal(inProgress.actions[0]?.ariaLabel, "Resume Prompt foundations", "Resume names the Assessment");
  equal(inProgress.finalScore, null, "an in-progress row shows no Score");
  equal(inProgress.attemptsValue, "0 of 2", "an in-progress Attempt never consumes an Attempt");

  console.log("Scoring row: Completed tab, View report enabled and New attempt disabled");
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
  equal(scoring.tab, "completed", "scoring belongs to Completed");
  equal(scoring.completionDateLabel, "14 December 2026", "a scoring row keeps its submission date");
  equal(actionKinds(scoring), ["view_report", "new_attempt"], "a scoring row keeps both action buttons");
  equal(action(scoring, "view_report")?.available, true, "View report stays available while scoring");
  equal(
    action(scoring, "view_report")?.href,
    "/employee/assessments/176/result?attempt=1",
    "View report opens the per-Attempt report route",
  );
  equal(action(scoring, "new_attempt")?.available, false, "New attempt is disabled while scoring");
  equal(action(scoring, "new_attempt")?.href, null, "a disabled New attempt has no href");
  equal(scoring.finalScore, null, "the scoring row fabricates no Score");
  equal(scoring.titleHref, "/employee/assessments/176/result?attempt=1", "the title opens the report");
  equal(scoring.attemptsValue, "1 of 2", "the scoring row's Attempts use finished Attempts only");

  console.log("Completed row: Score, completion date, View report and New attempt");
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
  equal(completed.tab, "completed", "completed belongs to Completed");
  equal(completed.attemptsValue, "2 of 3", "Attempts prints 2 of 3");
  equal(completed.timeLimitLabel, "30 min", "Time limit prints 30 min");
  equal(completed.dueDateStatus, "upcoming", "the due status comes from the read model");
  equal(completed.dueDateLabel, "Due 21 Dec 2026", "the due label comes from the read model");
  equal(completed.dueDateIsOverdue, false, "an upcoming due date is not overdue");
  equal(completed.completionDate, "2026-12-14T10:00:00.000Z", "the completion timestamp is the latest submitted Attempt");
  equal(completed.completionDateLabel, "14 December 2026", "the completion date renders in UTC");
  equal(actionKinds(completed), ["view_report", "new_attempt"], "a completed row offers View report and New attempt");
  equal(action(completed, "view_report")?.available, true, "View report is enabled");
  equal(
    action(completed, "view_report")?.href,
    "/employee/assessments/176/result?attempt=2",
    "View report opens the Final Score source Attempt",
  );
  equal(action(completed, "view_report")?.primary, true, "View report is the primary action");
  equal(action(completed, "new_attempt")?.available, true, "New attempt is enabled while Attempts remain");
  equal(
    action(completed, "new_attempt")?.href,
    `${ENTRY}?action=retake`,
    "New attempt targets the entry route with action=retake",
  );
  equal(action(completed, "new_attempt")?.primary, false, "New attempt is the secondary action");
  equal(action(completed, "new_attempt")?.label, "New attempt", "the action is called New attempt, never Retake");
  equal(
    action(completed, "new_attempt")?.ariaLabel,
    "New attempt Prompt foundations",
    "New attempt names the Assessment for screen readers",
  );
  equal(completed.titleHref, "/employee/assessments/176/result?attempt=2", "the title opens the report");
  assert(completed.finalScore !== null, "a completed row carries the Final Score");
  equal(completed.finalScore?.label, "Final Score", "the domain label stays Final Score");
  equal(completed.finalScore?.numeric, true, "the completed Score is numeric");
  equal(completed.finalScore?.value, "78.2", "the formatted score is shown");
  equal(completed.finalScore?.number, 78.2, "the numeric score is kept for sorting");
  equal(completed.finalScore?.text, "Final Score 78.2", "the accessible wording carries no Attempt context");
  assert(!("context" in (completed.finalScore ?? {})), "the Score view carries no aggregation context");

  console.log("Attempts exhausted: New attempt stays present but disabled");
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
  equal(actionKinds(exhausted), ["view_report", "new_attempt"], "the exhausted row keeps both action columns");
  equal(action(exhausted, "view_report")?.available, true, "View report still opens the report");
  equal(action(exhausted, "new_attempt")?.available, false, "exhausted Attempts disable New attempt");
  equal(action(exhausted, "new_attempt")?.href, null, "a disabled New attempt has no href");
  equal(exhausted.attemptsValue, "2 of 2", "exhausted Attempts print 2 of 2");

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
  equal(completedNoScore.finalScore, null, "no numeric Score is fabricated");
  equal(completedNoScore.completionDateLabel, "14 December 2026", "the completion date still renders");
  equal(completedNoScore.dueDateStatus, "overdue", "the overdue status comes from the read model");
  equal(completedNoScore.dueDateLabel, "Due 3 days ago", "overdue reads Due 3 days ago");
  equal(completedNoScore.dueDateIsOverdue, true, "the view marks the overdue due date");
  equal(action(completedNoScore, "new_attempt")?.available, true, "an overdue row still offers New attempt while allowed");

  const overdueStart = buildEmployeeAssessmentListView(
    row({
      dueDate: "2026-12-11",
      dueDateStatus: "overdue",
      dueDateLabel: "Due 3 days ago",
    }),
  );
  equal(
    actionKinds(overdueStart),
    ["start", "view_report", "new_attempt"],
    "the due date never blocks Start",
  );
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
  equal(groups.completed.map((view) => view.assessmentId), [178, 179], "Completed has scoring and completed rows");
  equal(views.map((view) => view.assessmentId), [176, 177, 178, 179], "the mapping preserves the read model order");

  console.log("Shared List controls: spec, filtering and sorting");
  equal(
    EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC.facets.map((facet) => facet.label),
    ["Assessment type", "Status"],
    "the toolbar has Assessment type and Status facets",
  );
  equal(
    EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC.facets[1]?.options.map((option) => option.label),
    ["Not started", "In progress", "Completed", "Scoring in progress"],
    "the Status facet offers the four state words",
  );
  equal(
    EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC.sortOptions.map((option) => option.label),
    ["Due date", "Completion date most recent", "Score high-to-low", "Name A–Z"],
    "Sort by offers the four design sorts",
  );
  const sortable = buildEmployeeAssessmentListViews([
    row({
      assessmentId: 201,
      name: "Beta audit",
      type: "Using AI Skills",
      state: "completed",
      dueDate: "2026-12-20",
      dueDateStatus: "upcoming",
      dueDateLabel: "Due 20 Dec 2026",
      attemptsUsed: 1,
      maxAttempts: 2,
      canRetake: true,
      finalScore: 64,
      finalReportHref: "/employee/assessments/201/result?attempt=1",
      reportHref: "/employee/assessments/201/result?attempt=1",
      entryHref: "/employee/assessments/201",
      attempts: [attempt({ attemptNumber: 1, submittedAt: "2026-12-12T10:00:00.000Z" })],
    }),
    row({
      assessmentId: 202,
      name: "Alpha audit",
      type: "Foundational AI Skills",
      state: "completed",
      dueDate: "2026-12-10",
      dueDateStatus: "upcoming",
      dueDateLabel: "Due 10 Dec 2026",
      attemptsUsed: 2,
      maxAttempts: 2,
      canRetake: false,
      finalScore: 91.5,
      finalReportHref: "/employee/assessments/202/result?attempt=2",
      reportHref: "/employee/assessments/202/result?attempt=2",
      entryHref: "/employee/assessments/202",
      attempts: [attempt({ attemptNumber: 2, submittedAt: "2026-12-16T10:00:00.000Z" })],
    }),
    row({
      assessmentId: 203,
      name: "Gamma audit",
      type: "Building AI Skills",
      state: "scoring",
      dueDate: null,
      dueDateStatus: "none",
      dueDateLabel: null,
      attemptsUsed: 1,
      maxAttempts: 2,
      canRetake: true,
      finalReportHref: "/employee/assessments/203/result?attempt=1",
      reportHref: "/employee/assessments/203/result?attempt=1",
      entryHref: "/employee/assessments/203",
      attempts: [
        attempt({
          attemptNumber: 1,
          resultState: "scoring",
          score: null,
          submittedAt: "2026-12-18T10:00:00.000Z",
        }),
      ],
    }),
  ]);
  equal(
    applyEmployeeAssessmentListControls(sortable, controls()).map((view) => view.assessmentId),
    [202, 201, 203],
    "default sort orders by Due date with no due date last",
  );
  equal(
    applyEmployeeAssessmentListControls(sortable, controls({ sort: "completed" })).map(
      (view) => view.assessmentId,
    ),
    [203, 202, 201],
    "Completion date most recent sorts newest first",
  );
  equal(
    applyEmployeeAssessmentListControls(sortable, controls({ sort: "score" })).map(
      (view) => view.assessmentId,
    ),
    [202, 201, 203],
    "Score high-to-low sorts highest first with no score last",
  );
  equal(
    applyEmployeeAssessmentListControls(sortable, controls({ sort: "name" })).map(
      (view) => view.assessmentId,
    ),
    [202, 201, 203],
    "Name A–Z sorts alphabetically",
  );
  equal(
    applyEmployeeAssessmentListControls(
      sortable,
      controls({ filters: { type: "Using AI Skills", status: "" } }),
    ).map((view) => view.assessmentId),
    [201],
    "the Assessment type facet narrows to that type",
  );
  equal(
    applyEmployeeAssessmentListControls(
      sortable,
      controls({ filters: { type: "", status: "scoring" } }),
    ).map((view) => view.assessmentId),
    [203],
    "the Status facet narrows to that state",
  );
  equal(
    applyEmployeeAssessmentListControls(sortable, controls({ keyword: "ALPHA" })).map(
      (view) => view.assessmentId,
    ),
    [202],
    "keyword search matches names case-insensitively",
  );
  equal(
    applyEmployeeAssessmentListControls(sortable, controls({ keyword: "building" })).map(
      (view) => view.assessmentId,
    ),
    [203],
    "keyword search also matches the Assessment type",
  );
  equal(
    applyEmployeeAssessmentListControls(
      sortable,
      controls({ keyword: "missing", filters: { type: "", status: "" } }),
    ).length,
    0,
    "a non-matching keyword yields an empty filtered view",
  );
  const parsedControls = parseListControls(
    {
      tab: "scoring",
      q: "  audit ",
      type: "Using AI Skills",
      status: "completed",
      sort: "score",
    },
    EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC,
  );
  equal(parsedControls.keyword, "audit", "the URL keyword trims");
  equal(parsedControls.filters.type, "Using AI Skills", "the URL holds the Assessment type facet");
  equal(parsedControls.filters.status, "completed", "the URL holds the Status facet");
  equal(parsedControls.sort, "score", "the URL holds the sort");
  equal(
    parseListControls(
      { type: "Unknown type", status: "bogus", sort: "sideways" },
      EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC,
    ),
    controls(),
    "malformed URL values degrade to the unfiltered default",
  );

  console.log("Client-facing copy carries no demo wording or retired naming");
  const allViews = [
    notStarted,
    unlimited,
    inProgress,
    scoring,
    completed,
    exhausted,
    completedNoScore,
    overdueStart,
    ...views,
    ...sortable,
  ];
  const serialized = JSON.stringify(allViews);
  assert(!/\bdemo\b/i.test(serialized), "no view text mentions demo");
  assert(!/assessment result/i.test(serialized), "the report is never called an Assessment result");
  assert(!/per-question/i.test(serialized), "the list carries no per-Question score wording");
  assert(!/questions done/i.test(serialized), "the list carries no question-count wording");
  assert(!/from Attempt/i.test(serialized), "the list carries no Attempt aggregation context");
  const visibleText = JSON.stringify(
    allViews.map((view) => ({
      name: view.name,
      stateLabel: view.stateLabel,
      attemptsValue: view.attemptsValue,
      timeLimitLabel: view.timeLimitLabel,
      dueDateLabel: view.dueDateLabel,
      completionDateLabel: view.completionDateLabel,
      finalScore: view.finalScore?.text ?? null,
      actionLabels: view.actions.map((entry) => ({ label: entry.label, ariaLabel: entry.ariaLabel })),
    })),
  );
  assert(!/\bretake\b/i.test(visibleText), "the client-facing action is New attempt, never Retake");
});
