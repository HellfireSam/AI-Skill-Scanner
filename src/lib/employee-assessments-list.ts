/**
 * Employee **Assessments list** presentation mapping (#342, T-20261214-006).
 *
 * This module is pure: it maps the canonical `EmployeeAssessmentRow[]` from
 * `src/lib/assessment-attempt-reads.ts` (`buildEmployeeAssessmentsList`) onto the
 * labels, hrefs, expansion state and per-Attempt rows the list surface renders.
 *
 * It never recomputes the Final Score, the Attempt state, Questions done or the
 * Attempt Policy — those all come from the read model. It only formats the
 * read-model values and chooses which action the read model's flags allow:
 *
 * - Start   → the entry route with `?action=start` (only when `canStart` and not started)
 * - Resume  → the entry route (only while `resuming`)
 * - Retake  → the entry route with `?action=retake` (only while `canRetake`;
 *             Retake lives on this list, never on the Assessment report)
 * - View report → the per-Attempt report href (`finalReportHref`, else `reportHref`)
 *
 * The due date stays display-only: `dueDateLabel` / `dueDateStatus` are shown
 * muted and never change the actions. Overdue reads "Due 3 days ago" because
 * that text comes straight from `describeAssessmentDueDate`.
 *
 * No client-side score or state derivation lives here or in the component: the
 * page maps on the server and hands the serializable view to the client row.
 */

import type {
  AssessmentDueDateStatus,
  AttemptAggregation,
  EmployeeAssessmentAttemptSummary,
  EmployeeAssessmentRow,
  EmployeeAssessmentState,
} from "./types";

/** The state word shown beside each Assessment (never a raw stored token). */
export const EMPLOYEE_ASSESSMENT_STATE_LABELS: Record<EmployeeAssessmentState, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  scoring: "Scoring",
  completed: "Completed",
};

/** The Final Score context word for each Attempt Policy aggregation. */
export const EMPLOYEE_ASSESSMENT_AGGREGATION_LABELS: Record<AttemptAggregation, string> = {
  first: "first",
  latest: "latest",
  highest: "highest",
  average: "average",
};

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The stable fragment/row id for one Assessment (`#assessment-<id>`). */
export function assessmentRowId(assessmentId: number): string {
  return `assessment-${assessmentId}`;
}

/** The id of the expandable Attempts region controlled by the row's toggle. */
export function assessmentAttemptsRegionId(assessmentId: number): string {
  return `assessment-${assessmentId}-attempts`;
}

/**
 * Parses the `?expanded=<assessmentId>` query value (a single id, a repeated
 * query entry or a comma-separated list), keeping positive whole ids in order
 * and ignoring anything malformed.
 */
export function parseExpandedAssessmentIds(raw: string | string[] | undefined): number[] {
  const entries = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const entry of entries) {
    for (const part of entry.split(",")) {
      const trimmed = part.trim();
      if (!/^\d+$/.test(trimmed)) continue;
      const id = Number(trimmed);
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

/** A 0–100 score formatted to at most one decimal (78 stays "78"; 78.2 stays "78.2"). */
export function formatAssessmentScore(score: number): string {
  if (!Number.isFinite(score)) return "";
  const rounded = Math.round(score * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Formats an ISO timestamp as a UTC calendar date ("14 December 2026"), so the
 * server-rendered Attempt date cannot drift between server and browser timezones.
 */
export function formatAssessmentDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export type AssessmentActionKind = "start" | "resume" | "retake" | "view_report";

export interface AssessmentActionView {
  kind: AssessmentActionKind;
  /** The visible action word (Start / Resume / Retake / View report). */
  label: string;
  href: string;
  /** The row's one primary action; secondary actions (Retake) are outlined. */
  primary: boolean;
  /** The screen-reader name names the Assessment so repeated rows stay distinct. */
  ariaLabel: string;
}

export interface EmployeeAssessmentFinalScoreView {
  /** Always the literal product label "Final Score". */
  label: "Final Score";
  /** True when a numeric score is shown; false while the Final Score is pending. */
  numeric: boolean;
  /** The formatted score, or "Scoring in progress" while nothing is scored yet. */
  value: string;
  /** The Attempt context beside the label, e.g. "Attempt 2 of 2 · highest". */
  context: string;
  /** The complete accessible wording, e.g. "Final Score 78 · Attempt 2 of 2 · highest". */
  text: string;
}

export interface AssessmentAttemptView {
  attemptId: number;
  attemptNumber: number;
  /** "Attempt 1", "Attempt 2", … */
  label: string;
  kind: "in_progress" | "scoring" | "completed";
  statusLabel: string;
  /** "Score 78" on a completed Attempt; null while scoring or in progress. */
  scoreLabel: string | null;
  /** "Completed 14 December 2026" / "Submitted 14 December 2026"; null in progress. */
  dateLabel: string | null;
  /** "Questions done 1 of 2" for the in-progress Attempt; null otherwise. */
  progressLabel: string | null;
  /** True for the Attempt the Final Score is taken from. */
  isFinalScoreSource: boolean;
  /** View report target for a finished Attempt; null for an in-progress Attempt. */
  reportHref: string | null;
  /** Resume target for an in-progress Attempt; null for a finished Attempt. */
  resumeHref: string | null;
  viewReportAriaLabel: string;
  resumeAriaLabel: string;
}

export interface EmployeeAssessmentListView {
  assessmentId: number;
  /** The row anchor id (`assessment-<id>`), matching `?expanded=` + the hash. */
  rowId: string;
  name: string;
  description: string;
  state: EmployeeAssessmentState;
  stateLabel: string;
  stateTone: "neutral" | "pending" | "ready";
  questionsDone: number;
  questionsTotal: number;
  /** "1 of 2" — rendered beside the "Questions done" label. */
  progressValue: string;
  /** The complete phrase "Questions done 1 of 2". */
  progressLabel: string;
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  remainingAttempts: number | null;
  /** "0 of 2" or "1 · Unlimited" — rendered beside the "Attempts used" label. */
  attemptsValue: string;
  /** The complete phrase "Attempts used 0 of 2" / "Attempts used 1 · Unlimited". */
  attemptsLabel: string;
  dueDateStatus: AssessmentDueDateStatus;
  /** The muted due-date text from the read model, or "No due date". */
  dueDateLabel: string;
  finalScore: EmployeeAssessmentFinalScoreView | null;
  actions: AssessmentActionView[];
  /** Shown only when the read model allows no action for the row. */
  actionNotice: string | null;
  canExpand: boolean;
  /** The Attempts region id (`assessment-<id>-attempts`). */
  expandedId: string;
  attemptsToggleLabel: string;
  attemptsToggleLabelExpanded: string;
  attemptsToggleAriaLabel: string;
  attemptsToggleAriaLabelExpanded: string;
  attemptsRegionLabel: string;
  /** "1 Attempt remains" / "No Attempts remain" / "Unlimited attempts" on finished rows. */
  remainingLabel: string | null;
  attempts: AssessmentAttemptView[];
  entryHref: string;
  viewAttemptsHref: string;
}

function progressPhrase(done: number, total: number): string {
  return `Questions done ${done} of ${total}`;
}

function questionProgressValue(row: EmployeeAssessmentRow): string {
  return `${row.questionsDone} of ${row.questionsTotal}`;
}

function attemptsUsedValue(row: EmployeeAssessmentRow): string {
  return row.unlimitedAttempts
    ? `${row.attemptsUsed} · Unlimited`
    : `${row.attemptsUsed} of ${row.maxAttempts}`;
}

function stateTone(state: EmployeeAssessmentState): "neutral" | "pending" | "ready" {
  if (state === "completed") return "ready";
  if (state === "in_progress" || state === "scoring") return "pending";
  return "neutral";
}

function buildFinalScoreView(row: EmployeeAssessmentRow): EmployeeAssessmentFinalScoreView | null {
  const context = row.finalScoreContext;
  const aggregation = EMPLOYEE_ASSESSMENT_AGGREGATION_LABELS[context.aggregation];
  if (row.finalScore !== null) {
    const value = formatAssessmentScore(row.finalScore);
    const source =
      context.sourceAttemptNumber !== null
        ? `Attempt ${context.sourceAttemptNumber} of ${context.attemptsUsed}`
        : `${context.attemptsUsed} Attempt${context.attemptsUsed === 1 ? "" : "s"} used`;
    const contextText = `${source} · ${aggregation}`;
    return {
      label: "Final Score",
      numeric: true,
      value,
      context: contextText,
      text: `Final Score ${value} · ${contextText}`,
    };
  }
  if (row.state === "scoring") {
    const value = "Scoring in progress";
    const contextText = `${context.attemptsUsed} Attempt${context.attemptsUsed === 1 ? "" : "s"} used · ${aggregation}`;
    return {
      label: "Final Score",
      numeric: false,
      value,
      context: contextText,
      text: `Final Score · ${value} · ${contextText}`,
    };
  }
  return null;
}

function buildActions(row: EmployeeAssessmentRow): AssessmentActionView[] {
  const actions: AssessmentActionView[] = [];
  if (row.resuming) {
    actions.push({
      kind: "resume",
      label: "Resume",
      href: row.entryHref,
      primary: true,
      ariaLabel: `Resume ${row.name}`,
    });
  } else if (row.state === "not_started" && row.canStart) {
    actions.push({
      kind: "start",
      label: "Start",
      href: `${row.entryHref}?action=start`,
      primary: true,
      ariaLabel: `Start ${row.name}`,
    });
  }

  const reportHref = row.finalReportHref ?? row.reportHref;
  if ((row.state === "completed" || row.state === "scoring") && reportHref !== null) {
    actions.push({
      kind: "view_report",
      label: "View report",
      href: reportHref,
      primary: true,
      ariaLabel: `View report for ${row.name}`,
    });
  }

  if (row.canRetake) {
    actions.push({
      kind: "retake",
      label: "Retake",
      href: `${row.entryHref}?action=retake`,
      primary: false,
      ariaLabel: `Retake ${row.name}`,
    });
  }
  return actions;
}

function actionNoticeFor(row: EmployeeAssessmentRow, actions: readonly AssessmentActionView[]): string | null {
  if (actions.length > 0) return null;
  if (row.state === "not_started") return "No Attempts are available for this Assessment.";
  if (row.state === "completed" || row.state === "scoring") return "No action is available right now.";
  return "No action is available right now.";
}

function remainingLabelFor(row: EmployeeAssessmentRow): string | null {
  if (row.state !== "completed" && row.state !== "scoring") return null;
  if (row.unlimitedAttempts) return "Unlimited attempts";
  if (row.remainingAttempts === null) return null;
  if (row.remainingAttempts === 0) return "No Attempts remain";
  return `${row.remainingAttempts} Attempt${row.remainingAttempts === 1 ? "" : "s"} ${
    row.remainingAttempts === 1 ? "remains" : "remain"
  }`;
}

function buildAttemptView(row: EmployeeAssessmentRow, attempt: EmployeeAssessmentAttemptSummary): AssessmentAttemptView {
  const label = `Attempt ${attempt.attemptNumber}`;
  const viewReportAriaLabel = `View report for Attempt ${attempt.attemptNumber} of ${row.name}`;
  const resumeAriaLabel = `Resume Attempt ${attempt.attemptNumber} of ${row.name}`;
  const isFinalScoreSource =
    row.finalScore !== null && row.finalScoreContext.sourceAttemptNumber === attempt.attemptNumber;

  if (attempt.status === "in_progress") {
    const progressLabel =
      row.currentAttemptId === attempt.attemptId
        ? progressPhrase(row.questionsDone, row.questionsTotal)
        : null;
    return {
      attemptId: attempt.attemptId,
      attemptNumber: attempt.attemptNumber,
      label,
      kind: "in_progress",
      statusLabel: "In progress",
      scoreLabel: null,
      dateLabel: null,
      progressLabel,
      isFinalScoreSource: false,
      reportHref: null,
      resumeHref: row.entryHref,
      viewReportAriaLabel,
      resumeAriaLabel,
    };
  }

  const submittedDate = formatAssessmentDate(attempt.submittedAt);
  if (attempt.resultState === "completed") {
    return {
      attemptId: attempt.attemptId,
      attemptNumber: attempt.attemptNumber,
      label,
      kind: "completed",
      statusLabel: "Completed",
      scoreLabel: attempt.score !== null ? `Score ${formatAssessmentScore(attempt.score)}` : null,
      dateLabel: submittedDate ? `Completed ${submittedDate}` : "Completed",
      progressLabel: null,
      isFinalScoreSource,
      reportHref: attempt.reportHref,
      resumeHref: null,
      viewReportAriaLabel,
      resumeAriaLabel,
    };
  }

  return {
    attemptId: attempt.attemptId,
    attemptNumber: attempt.attemptNumber,
    label,
    kind: "scoring",
    statusLabel: "Scoring in progress",
    scoreLabel: null,
    dateLabel: submittedDate ? `Submitted ${submittedDate}` : "Submitted",
    progressLabel: null,
    isFinalScoreSource: false,
    reportHref: attempt.reportHref,
    resumeHref: null,
    viewReportAriaLabel,
    resumeAriaLabel,
  };
}

/** Maps one read-model row to its display view. Pure; no score or state recomputation. */
export function buildEmployeeAssessmentListView(row: EmployeeAssessmentRow): EmployeeAssessmentListView {
  const actions = buildActions(row);
  const attempts = row.attempts.map((attempt) => buildAttemptView(row, attempt));
  const attemptCount = attempts.length;
  const attemptWord = `Attempt${attemptCount === 1 ? "" : "s"}`;
  const progressValue = questionProgressValue(row);
  const attemptsValue = attemptsUsedValue(row);

  return {
    assessmentId: row.assessmentId,
    rowId: assessmentRowId(row.assessmentId),
    name: row.name,
    description: row.description,
    state: row.state,
    stateLabel: EMPLOYEE_ASSESSMENT_STATE_LABELS[row.state],
    stateTone: stateTone(row.state),
    questionsDone: row.questionsDone,
    questionsTotal: row.questionsTotal,
    progressValue,
    progressLabel: `Questions done ${progressValue}`,
    attemptsUsed: row.attemptsUsed,
    maxAttempts: row.maxAttempts,
    unlimitedAttempts: row.unlimitedAttempts,
    remainingAttempts: row.remainingAttempts,
    attemptsValue,
    attemptsLabel: `Attempts used ${attemptsValue}`,
    dueDateStatus: row.dueDateStatus,
    dueDateLabel: row.dueDateLabel ?? "No due date",
    finalScore: buildFinalScoreView(row),
    actions,
    actionNotice: actionNoticeFor(row, actions),
    canExpand: attemptCount > 0,
    expandedId: assessmentAttemptsRegionId(row.assessmentId),
    attemptsToggleLabel: `View ${attemptCount} ${attemptWord}`,
    attemptsToggleLabelExpanded: "Hide Attempts",
    attemptsToggleAriaLabel: `View ${attemptCount} ${attemptWord} of ${row.name}`,
    attemptsToggleAriaLabelExpanded: `Hide Attempts of ${row.name}`,
    attemptsRegionLabel: `Attempts of ${row.name}`,
    remainingLabel: remainingLabelFor(row),
    attempts,
    entryHref: row.entryHref,
    viewAttemptsHref: row.viewAttemptsHref,
  };
}

/** Maps the whole delivered-Assessment list, preserving the read model's order. */
export function buildEmployeeAssessmentListViews(
  rows: readonly EmployeeAssessmentRow[],
): EmployeeAssessmentListView[] {
  return rows.map((row) => buildEmployeeAssessmentListView(row));
}
