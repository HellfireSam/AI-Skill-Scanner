/**
 * Unit tests for the employee Assessments list view mapping (#342).
 *
 * The view helper is pure: it formats the canonical `EmployeeAssessmentRow`
 * read model into labels/hrefs and chooses the row's next action from the
 * read model's own flags. These tests prove, without a database or browser:
 *
 * - the state labels, "Questions done X of N" and "Attempts used X of max"
 *   ("· Unlimited") wording;
 * - Final Score is always labelled Final Score with its Attempt context, and is
 *   never fabricated while an Attempt is still scoring;
 * - the next action per state — Start (`?action=start`), Resume (entry route),
 *   View report (the per-Attempt report href) and Retake (`?action=retake`) only
 *   while `canRetake` allows it (attempts exhausted hides Retake);
 * - completed rows expand into their Attempts with each Attempt's own report
 *   href, and a scoring Attempt reads "Scoring in progress" with no score;
 * - the display-only due date keeps the read model's muted label ("Due 3 days
 *   ago" when overdue) and never removes Start or Retake;
 * - `?expanded=<assessmentId>` parses to the row id / Attempts region id;
 * - no client-facing view text contains "demo" or "Assessment result".
 *
 * Run with: npm run test:employee-assessments-list
 */

import {
  assessmentAttemptsRegionId,
  assessmentRowId,
  buildEmployeeAssessmentListViews,
  buildEmployeeAssessmentListView,
  formatAssessmentDate,
  formatAssessmentScore,
  parseExpandedAssessmentIds,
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
  console.log("Row helpers and the expanded-query parser");
  equal(assessmentRowId(176), "assessment-176", "the row anchor id is assessment-<id>");
  equal(assessmentAttemptsRegionId(176), "assessment-176-attempts", "the Attempts region id is stable");
  equal(
    parseExpandedAssessmentIds(undefined),
    [],
    "no expanded query expands nothing",
  );
  equal(parseExpandedAssessmentIds("176"), [176], "a single expanded id is parsed");
  equal(parseExpandedAssessmentIds("176,177,176"), [176, 177], "comma-separated ids are deduped");
  equal(
    parseExpandedAssessmentIds(["176", "bad", "0", "-2", "177,178"]),
    [176, 177, 178],
    "arrays and malformed values keep only positive whole ids",
  );
  equal(parseExpandedAssessmentIds(" 176 , bad "), [176], "whitespace is trimmed");

  console.log("Score and date formatting");
  equal(formatAssessmentScore(78), "78", "a whole score prints without a decimal");
  equal(formatAssessmentScore(78.2), "78.2", "a one-decimal score keeps one decimal");
  equal(formatAssessmentScore(100), "100", "100 prints as 100");
  equal(formatAssessmentScore(0), "0", "zero prints as 0");
  equal(formatAssessmentDate("2026-12-14T23:30:00.000Z"), "14 December 2026", "dates format in UTC");
  equal(formatAssessmentDate(null), null, "no timestamp means no date");

  console.log("Not started row: Start, progress, Attempts and the muted due date");
  const notStarted = buildEmployeeAssessmentListView(row());
  equal(notStarted.stateLabel, "Not started", "the state reads Not started");
  equal(notStarted.stateTone, "neutral", "not started has no state marker");
  equal(notStarted.progressValue, "0 of 2", "Questions done prints 0 of 2");
  equal(notStarted.progressLabel, "Questions done 0 of 2", "the full progress phrase names Questions done");
  equal(notStarted.attemptsValue, "0 of 2", "Attempts used prints 0 of 2");
  equal(notStarted.attemptsLabel, "Attempts used 0 of 2", "the full phrase names Attempts used");
  equal(notStarted.finalScore, null, "a not-started row shows no Final Score");
  equal(notStarted.dueDateStatus, "none", "no due date keeps the none status");
  equal(notStarted.dueDateLabel, "No due date", "no due date has explicit copy");
  equal(notStarted.rowId, "assessment-176", "the view carries the row anchor id");
  equal(notStarted.expandedId, "assessment-176-attempts", "the view carries the Attempts region id");
  equal(
    notStarted.viewAttemptsHref,
    "/employee/assessments?expanded=176#assessment-176",
    "the View Attempts href comes from the read model",
  );
  equal(actionKinds(notStarted), ["start"], "a not-started row offers only Start");
  equal(notStarted.actions[0]?.href, `${ENTRY}?action=start`, "Start targets the entry route with action=start");
  equal(notStarted.actions[0]?.primary, true, "Start is the primary action");
  equal(notStarted.actions[0]?.ariaLabel, "Start Prompt foundations", "Start names the Assessment for screen readers");
  equal(notStarted.canExpand, false, "a row with no Attempts does not expand");
  equal(notStarted.actionNotice, null, "an allowed action needs no notice");

  console.log("Unlimited Attempts wording");
  const unlimited = buildEmployeeAssessmentListView(
    row({ attemptsUsed: 1, maxAttempts: 0, unlimitedAttempts: true, remainingAttempts: null }),
  );
  equal(unlimited.attemptsValue, "1 · Unlimited", "Unlimited Attempts prints 1 · Unlimited");
  equal(unlimited.attemptsLabel, "Attempts used 1 · Unlimited", "the full Unlimited phrase is clear");

  console.log("In-progress row: Resume and the in-progress Attempt");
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
  equal(actionKinds(inProgress), ["resume"], "an in-progress row offers only Resume");
  equal(inProgress.actions[0]?.href, ENTRY, "Resume targets the Attempt entry route without a query");
  equal(inProgress.finalScore, null, "an in-progress row with no finished Attempt shows no Final Score");
  equal(inProgress.canExpand, true, "an in-progress row with an Attempt expands into it");
  equal(inProgress.attemptsToggleLabel, "View 1 Attempt", "the toggle reads View 1 Attempt");
  equal(
    inProgress.attemptsToggleAriaLabel,
    "View 1 Attempt of Prompt foundations",
    "the toggle names the Assessment for screen readers",
  );
  equal(inProgress.attemptsToggleLabelExpanded, "Hide Attempts", "the expanded toggle reads Hide Attempts");
  equal(inProgress.attemptsRegionLabel, "Attempts of Prompt foundations", "the region is named for the Assessment");
  const liveAttempt = inProgress.attempts[0];
  assert(liveAttempt !== undefined, "the in-progress Attempt is present");
  equal(liveAttempt.kind, "in_progress", "the Attempt kind is in_progress");
  equal(liveAttempt.statusLabel, "In progress", "the Attempt reads In progress");
  equal(liveAttempt.scoreLabel, null, "an in-progress Attempt has no fabricated score");
  equal(liveAttempt.dateLabel, null, "an in-progress Attempt has no completion date");
  equal(liveAttempt.progressLabel, "Questions done 1 of 2", "an in-progress Attempt shows progress");
  equal(liveAttempt.reportHref, null, "an in-progress Attempt offers no report link");
  equal(liveAttempt.resumeHref, ENTRY, "an in-progress Attempt resumes at the entry route");
  equal(
    liveAttempt.resumeAriaLabel,
    "Resume Attempt 1 of Prompt foundations",
    "Resume names the Attempt and Assessment",
  );
  equal(liveAttempt.isFinalScoreSource, false, "an in-progress Attempt is never the Final Score source");

  console.log("Scoring row: Scoring in progress instead of a fabricated score");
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
  equal(actionKinds(scoring), ["view_report", "retake"], "a scoring row offers View report and Retake");
  equal(
    scoring.actions[0]?.href,
    "/employee/assessments/176/result?attempt=1",
    "View report opens the per-Attempt report route",
  );
  equal(scoring.actions[1]?.href, `${ENTRY}?action=retake`, "Retake targets the entry route with action=retake");
  equal(scoring.actions[1]?.primary, false, "Retake is the secondary action");
  assert(scoring.finalScore !== null, "a scoring row labels the Final Score area");
  equal(scoring.finalScore?.label, "Final Score", "the label is always Final Score");
  equal(scoring.finalScore?.numeric, false, "no numeric Final Score is fabricated while scoring");
  equal(scoring.finalScore?.value, "Scoring in progress", "the pending value reads Scoring in progress");
  equal(
    scoring.finalScore?.context,
    "1 Attempt used · highest",
    "the Attempt context names the Attempt and aggregation",
  );
  equal(
    scoring.finalScore?.text,
    "Final Score · Scoring in progress · 1 Attempt used · highest",
    "the complete pending Final Score wording is clear",
  );
  const scoringAttempt = scoring.attempts[0];
  assert(scoringAttempt !== undefined, "the scoring Attempt is present");
  equal(scoringAttempt.kind, "scoring", "the Attempt kind is scoring");
  equal(scoringAttempt.statusLabel, "Scoring in progress", "a scoring Attempt reads Scoring in progress");
  equal(scoringAttempt.scoreLabel, null, "a scoring Attempt shows no score");
  equal(scoringAttempt.dateLabel, "Submitted 14 December 2026", "a scoring Attempt shows its submission date");
  equal(
    scoringAttempt.reportHref,
    "/employee/assessments/176/result?attempt=1",
    "a scoring Attempt still opens its own report route",
  );
  equal(scoringAttempt.resumeHref, null, "a submitted Attempt offers no Resume");
  equal(scoring.remainingLabel, "1 Attempt remains", "the expansion states the remaining Attempts");

  console.log("Attempts exhausted hides Retake and shows the Final Score source Attempt");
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
  equal(exhausted.stateLabel, "Completed", "the state reads Completed");
  equal(actionKinds(exhausted), ["view_report"], "attempts exhausted hides Retake");
  equal(
    exhausted.actions[0]?.href,
    "/employee/assessments/176/result?attempt=2",
    "View report opens the Final Score source Attempt",
  );
  assert(exhausted.finalScore !== null, "a completed row carries the Final Score");
  equal(exhausted.finalScore?.label, "Final Score", "the label is always Final Score");
  equal(
    exhausted.finalScore?.text,
    "Final Score 78.2 · Attempt 2 of 2 · highest",
    "the Final Score carries its Attempt context and aggregation",
  );
  equal(exhausted.remainingLabel, "No Attempts remain", "the expansion states attempts are exhausted");
  equal(exhausted.attemptsToggleLabel, "View 2 Attempts", "the toggle counts the Attempts");
  equal(exhausted.attempts.length, 2, "both Attempts are listed in order");
  equal(exhausted.attempts[0]?.label, "Attempt 1", "the first Attempt is labelled Attempt 1");
  equal(exhausted.attempts[0]?.scoreLabel, "Score 62.4", "the first Attempt shows its own score");
  equal(
    exhausted.attempts[0]?.dateLabel,
    "Completed 14 December 2026",
    "the first Attempt shows its completion date",
  );
  equal(
    exhausted.attempts[0]?.reportHref,
    "/employee/assessments/176/result?attempt=1",
    "each Attempt links to its own report route",
  );
  equal(exhausted.attempts[0]?.isFinalScoreSource, false, "the non-source Attempt is not marked as the source");
  equal(exhausted.attempts[1]?.label, "Attempt 2", "the second Attempt is labelled Attempt 2");
  equal(exhausted.attempts[1]?.scoreLabel, "Score 78.2", "the second Attempt shows its own score");
  equal(exhausted.attempts[1]?.isFinalScoreSource, true, "the Final Score source Attempt is marked");
  equal(
    exhausted.attempts[1]?.viewReportAriaLabel,
    "View report for Attempt 2 of Prompt foundations",
    "per-Attempt View report names the Attempt and Assessment",
  );

  console.log("Retake is offered only while Attempts remain, even after the due date");
  const overdueRetake = buildEmployeeAssessmentListView(
    row({
      state: "completed",
      questionsDone: 2,
      attemptsUsed: 1,
      maxAttempts: 2,
      remainingAttempts: 1,
      canStart: true,
      canRetake: true,
      dueDate: "2026-12-11",
      dueDateStatus: "overdue",
      dueDateLabel: "Due 3 days ago",
      finalScore: 78.2,
      finalScoreContext: {
        aggregation: "highest",
        attemptsUsed: 1,
        scoredAttempts: 1,
        sourceAttemptId: 101,
        sourceAttemptNumber: 1,
      },
      finalReportHref: "/employee/assessments/176/result?attempt=1",
      reportHref: "/employee/assessments/176/result?attempt=1",
      attempts: [attempt({ attemptNumber: 1, score: 78.2 })],
    }),
  );
  equal(actionKinds(overdueRetake), ["view_report", "retake"], "an overdue row with Attempts left still offers Retake");
  equal(overdueRetake.dueDateStatus, "overdue", "the overdue status comes from the read model");
  equal(overdueRetake.dueDateLabel, "Due 3 days ago", "overdue reads Due 3 days ago");
  equal(
    overdueRetake.actions[1]?.href,
    `${ENTRY}?action=retake`,
    "Retake targets ?action=retake after the due date",
  );
  equal(overdueRetake.actions[0]?.href, "/employee/assessments/176/result?attempt=1", "View report opens the per-Attempt report");
  equal(
    overdueRetake.finalScore?.text,
    "Final Score 78.2 · Attempt 1 of 1 · highest",
    "the overdue row still labels Final Score with its Attempt context",
  );
  equal(overdueRetake.attempts[0]?.isFinalScoreSource, true, "a single finished Attempt is the Final Score source");

  const overdueStart = buildEmployeeAssessmentListView(
    row({
      dueDate: "2026-12-11",
      dueDateStatus: "overdue",
      dueDateLabel: "Due 3 days ago",
    }),
  );
  equal(actionKinds(overdueStart), ["start"], "the due date never blocks Start");
  equal(overdueStart.dueDateLabel, "Due 3 days ago", "Start is offered beside the muted overdue label");

  console.log("Scoring with a prior scored Attempt keeps the numeric Final Score context");
  const scoringWithPrior = buildEmployeeAssessmentListView(
    row({
      state: "scoring",
      attemptsUsed: 2,
      maxAttempts: 3,
      remainingAttempts: 1,
      canStart: true,
      canRetake: true,
      finalScore: 78.2,
      finalScoreContext: {
        aggregation: "highest",
        attemptsUsed: 2,
        scoredAttempts: 1,
        sourceAttemptId: 101,
        sourceAttemptNumber: 1,
      },
      finalReportHref: "/employee/assessments/176/result?attempt=1",
      reportHref: "/employee/assessments/176/result?attempt=2",
      attempts: [
        attempt({ attemptId: 101, attemptNumber: 1, score: 78.2 }),
        attempt({
          attemptId: 102,
          attemptNumber: 2,
          resultState: "scoring",
          score: null,
          submittedAt: null,
          submissionReason: null,
        }),
      ],
    }),
  );
  equal(
    scoringWithPrior.finalScore?.text,
    "Final Score 78.2 · Attempt 1 of 2 · highest",
    "a pending scoring Attempt is not used as the Final Score",
  );
  equal(scoringWithPrior.attempts[0]?.isFinalScoreSource, true, "the scored source Attempt stays marked");
  equal(scoringWithPrior.attempts[1]?.kind, "scoring", "the pending Attempt is a scoring Attempt");
  equal(scoringWithPrior.attempts[1]?.scoreLabel, null, "the pending Attempt has no fabricated score");
  equal(actionKinds(scoringWithPrior), ["view_report", "retake"], "the row still offers View report and Retake");
  equal(
    scoringWithPrior.actions[0]?.href,
    "/employee/assessments/176/result?attempt=1",
    "View report targets the Final Score source Attempt",
  );

  console.log("Average aggregation has no single source Attempt");
  const average = buildEmployeeAssessmentListView(
    row({
      state: "completed",
      questionsDone: 2,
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
      attempts: [
        attempt({ attemptId: 101, attemptNumber: 1, score: 60 }),
        attempt({ attemptId: 102, attemptNumber: 2, score: 80 }),
      ],
    }),
  );
  equal(
    average.finalScore?.text,
    "Final Score 70 · 2 Attempts used · average",
    "an average Final Score names the Attempts used and the aggregation",
  );
  equal(average.attempts[0]?.isFinalScoreSource, false, "an average has no source Attempt");
  equal(average.attempts[1]?.isFinalScoreSource, false, "an average marks no Attempt as the source");
  equal(actionKinds(average), ["view_report", "retake"], "an average row with Attempts left offers Retake");

  console.log("Client-facing copy carries no demo wording or retired naming");
  const allViews = [
    notStarted,
    inProgress,
    scoring,
    exhausted,
    overdueRetake,
    overdueStart,
    scoringWithPrior,
    average,
  ];
  const serialized = JSON.stringify(allViews);
  assert(!/\bdemo\b/i.test(serialized), "no view text mentions demo");
  assert(!/assessment result/i.test(serialized), "the report is never called an Assessment result");
  assert(!/per-question/i.test(serialized), "the list carries no per-Question score wording");
  const mapped = buildEmployeeAssessmentListViews([
    row(),
    row({
      assessmentId: 177,
      name: "Vendor spend audit",
      entryHref: "/employee/assessments/177",
    }),
  ]);
  equal(mapped.map((view) => view.assessmentId), [176, 177], "the list mapping preserves the read model order");
});
