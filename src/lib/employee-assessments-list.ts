/**
 * Employee **Assessments list** presentation mapping (#342, T-20261214-006).
 *
 * This module is pure: it maps the canonical `EmployeeAssessmentRow[]` from
 * `src/lib/assessment-attempt-reads.ts` (`buildEmployeeAssessmentsList`) onto the
 * labels, hrefs, tab membership and actions the list surface renders.
 *
 * It never recomputes the Final Score, the Attempt state or the Attempt Policy —
 * those all come from the read model. It only formats the read-model values and
 * chooses which action the read model's flags allow:
 *
 * - Start        → the entry route with `?action=start` (only when `canStart` and not started)
 * - Resume       → the entry route (only while `resuming`)
 * - New attempt  → the entry route with `?action=retake` (only on a completed row while
 *                  `canRetake`; New attempt lives on this list, never on the report)
 * - View report  → the per-Attempt report href (`finalReportHref`, else `reportHref`)
 *
 * The newest design (T-20261214-006) groups the delivered Assessments into three
 * tabs — Outstanding (not started or in progress), Scoring in Progress and
 * Completed. The due date stays display-only: `dueDateLabel` / `dueDateStatus`
 * are shown muted and never change the actions. Overdue reads "Due 3 days ago"
 * because that text comes straight from `describeAssessmentDueDate`.
 *
 * No client-side score or state derivation lives here or in the component: the
 * page maps on the server and hands the serializable view to the client tabs.
 */

import { ASSESSMENT_TYPES, type AssessmentType } from "./classification-taxonomy";
import type {
  AssessmentDueDateStatus,
  AttemptAggregation,
  EmployeeAssessmentAttemptSummary,
  EmployeeAssessmentRow,
  EmployeeAssessmentState,
} from "./types";

/** The three Assessments-list tabs, in the order the design shows them. */
export const EMPLOYEE_ASSESSMENT_TABS = [
  { id: "outstanding", label: "Outstanding" },
  { id: "scoring", label: "Scoring in Progress" },
  { id: "completed", label: "Completed" },
] as const;

export type EmployeeAssessmentTab = (typeof EMPLOYEE_ASSESSMENT_TABS)[number]["id"];

/** The state word shown beside each Assessment (never a raw stored token). */
export const EMPLOYEE_ASSESSMENT_STATE_LABELS: Record<EmployeeAssessmentState, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  scoring: "Scoring in progress",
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

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** The stable row anchor id for one Assessment (`#assessment-<id>`). */
export function assessmentRowId(assessmentId: number): string {
  return `assessment-${assessmentId}`;
}

function firstQueryValue(raw: string | string[] | undefined): string | undefined {
  if (Array.isArray(raw)) {
    return raw.find((entry) => entry.trim().length > 0);
  }
  return raw;
}

/** Parses `?tab=outstanding|scoring|completed`, returning null for anything else. */
export function parseAssessmentTab(
  raw: string | string[] | undefined,
): EmployeeAssessmentTab | null {
  const value = firstQueryValue(raw)?.trim().toLowerCase();
  if (value === "outstanding" || value === "scoring" || value === "completed") return value;
  return null;
}

/**
 * Parses the legacy `?expanded=<assessmentId>` query value (a single id, a
 * repeated query entry or a comma-separated list). The list no longer expands
 * rows — the report owns the Attempts selector — but old links still resolve to
 * the row's tab instead of failing.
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

/**
 * Resolves the tab a request should open: a valid `?tab=` wins; otherwise a
 * legacy `?expanded=<id>` opens that Assessment's tab when it is in the list,
 * and degrades to Completed (the old View Attempts destination) when it is not.
 */
export function resolveEmployeeAssessmentsTab(input: {
  tab?: string | string[] | undefined;
  expanded?: string | string[] | undefined;
  views?: readonly Pick<EmployeeAssessmentListView, "assessmentId" | "tab">[];
}): EmployeeAssessmentTab {
  const requested = parseAssessmentTab(input.tab);
  if (requested !== null) return requested;

  const expandedIds = parseExpandedAssessmentIds(input.expanded);
  if (expandedIds.length > 0) {
    const matched = input.views?.find((view) => expandedIds.includes(view.assessmentId));
    if (matched) return matched.tab;
    return "completed";
  }
  return "outstanding";
}

/** The tab a row belongs to for its derived Assessment state. */
export function tabForAssessmentState(state: EmployeeAssessmentState): EmployeeAssessmentTab {
  if (state === "scoring") return "scoring";
  if (state === "completed") return "completed";
  return "outstanding";
}

/** A 0–100 score formatted to at most one decimal (78 stays "78"; 78.2 stays "78.2"). */
export function formatAssessmentScore(score: number): string {
  if (!Number.isFinite(score)) return "";
  const rounded = Math.round(score * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Formats an ISO timestamp as a UTC calendar date ("14 December 2026"), so the
 * server-rendered date cannot drift between server and browser timezones.
 */
export function formatAssessmentDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** The compact date the list state line uses, e.g. "14 Dec 2026". */
export function formatAssessmentShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCDate()} ${SHORT_MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** "30 min" for the frozen Assessment time limit (display only). */
export function formatAssessmentTimeLimit(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const safe = Math.round(seconds);
  if (safe % 60 === 0) return `${safe / 60} min`;
  return `${Math.floor(safe / 60)} min ${safe % 60} s`;
}

export type AssessmentActionKind = "start" | "resume" | "new_attempt" | "view_report";

export interface AssessmentActionView {
  kind: AssessmentActionKind;
  /** The visible action word (Start / Resume / New attempt / View report). */
  label: string;
  href: string;
  /** The row's one primary action; New attempt is the outlined secondary action. */
  primary: boolean;
  /** The screen-reader name names the Assessment so repeated rows stay distinct. */
  ariaLabel: string;
}

export interface EmployeeAssessmentFinalScoreView {
  /** Always the literal product label "Final Score". */
  label: "Final Score";
  numeric: boolean;
  /** The formatted score. */
  value: string;
  /** The design context, e.g. "from Attempt 2 · highest score". */
  context: string;
  /** The complete accessible wording, e.g. "Final Score 78.2 · from Attempt 2 · highest score". */
  text: string;
}

export interface EmployeeAssessmentListView {
  assessmentId: number;
  /** The row anchor id (`assessment-<id>`). */
  rowId: string;
  name: string;
  description: string;
  /** The frozen Assessment type used to group rows (#393). */
  type: AssessmentType;
  state: EmployeeAssessmentState;
  stateLabel: string;
  /** The row's status line, e.g. "Completed 14 Dec 2026". */
  stateLine: string;
  tab: EmployeeAssessmentTab;
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  /** "0 of 2 used" or "Unlimited". */
  attemptsValue: string;
  /** "30 min". */
  timeLimitLabel: string;
  dueDateStatus: AssessmentDueDateStatus;
  /** The read model's due-date text, or "No due date". */
  dueDateLabel: string;
  dueDateIsOverdue: boolean;
  finalScore: EmployeeAssessmentFinalScoreView | null;
  actions: AssessmentActionView[];
  /** The Assessment title's link target (the row's primary destination). */
  titleHref: string;
  /** Shown only when the read model allows no action for the row. */
  actionNotice: string | null;
}

function latestSubmittedAttempt(row: EmployeeAssessmentRow): EmployeeAssessmentAttemptSummary | null {
  for (let index = row.attempts.length - 1; index >= 0; index -= 1) {
    const attempt = row.attempts[index];
    if (attempt && attempt.status === "submitted" && attempt.submittedAt) return attempt;
  }
  return null;
}

function stateLineFor(row: EmployeeAssessmentRow): string {
  const base = EMPLOYEE_ASSESSMENT_STATE_LABELS[row.state];
  if (row.state === "scoring") {
    const date = formatAssessmentShortDate(latestSubmittedAttempt(row)?.submittedAt);
    return date ? `${base} · Submitted ${date}` : base;
  }
  if (row.state === "completed") {
    const date = formatAssessmentShortDate(latestSubmittedAttempt(row)?.submittedAt);
    return date ? `${base} ${date}` : base;
  }
  return base;
}

function attemptsValueFor(row: EmployeeAssessmentRow): string {
  if (row.unlimitedAttempts) return "Unlimited";
  return `${row.attemptsUsed} of ${row.maxAttempts} used`;
}

function finalScoreContextText(row: EmployeeAssessmentRow): string {
  const context = row.finalScoreContext;
  const aggregation = EMPLOYEE_ASSESSMENT_AGGREGATION_LABELS[context.aggregation];
  if (context.sourceAttemptNumber !== null) {
    return `from Attempt ${context.sourceAttemptNumber} · ${aggregation} score`;
  }
  if (context.aggregation === "average") {
    const count = context.scoredAttempts;
    return `average of ${count} scored Attempt${count === 1 ? "" : "s"}`;
  }
  const count = context.attemptsUsed;
  return `${count} Attempt${count === 1 ? "" : "s"} used · ${aggregation} score`;
}

function buildFinalScoreView(row: EmployeeAssessmentRow): EmployeeAssessmentFinalScoreView | null {
  if (row.state !== "completed" || row.finalScore === null) return null;
  const value = formatAssessmentScore(row.finalScore);
  const context = finalScoreContextText(row);
  return {
    label: "Final Score",
    numeric: true,
    value,
    context,
    text: `Final Score ${value} · ${context}`,
  };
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

  // New attempt replaces Retake and stays completion-only: a scoring row offers
  // View report, never a second Attempt while its result is pending.
  if (row.state === "completed" && row.canRetake) {
    actions.push({
      kind: "new_attempt",
      label: "New attempt",
      href: `${row.entryHref}?action=retake`,
      primary: false,
      ariaLabel: `New attempt ${row.name}`,
    });
  }
  return actions;
}

function actionNoticeFor(
  row: EmployeeAssessmentRow,
  actions: readonly AssessmentActionView[],
): string | null {
  if (actions.length > 0) return null;
  if (row.state === "not_started") return "No Attempts are available for this Assessment.";
  if (row.state === "scoring") return "The Assessment report is not available right now.";
  return "No action is available right now.";
}

/** Maps one read-model row to its display view. Pure; no score or state recomputation. */
export function buildEmployeeAssessmentListView(row: EmployeeAssessmentRow): EmployeeAssessmentListView {
  const actions = buildActions(row);
  const primaryAction = actions.find((action) => action.primary) ?? actions[0] ?? null;
  const tab = tabForAssessmentState(row.state);
  return {
    assessmentId: row.assessmentId,
    rowId: assessmentRowId(row.assessmentId),
    name: row.name,
    description: row.description,
    type: row.type,
    state: row.state,
    stateLabel: EMPLOYEE_ASSESSMENT_STATE_LABELS[row.state],
    stateLine: stateLineFor(row),
    tab,
    attemptsUsed: row.attemptsUsed,
    maxAttempts: row.maxAttempts,
    unlimitedAttempts: row.unlimitedAttempts,
    attemptsValue: attemptsValueFor(row),
    timeLimitLabel: formatAssessmentTimeLimit(row.timeLimitSeconds),
    dueDateStatus: row.dueDateStatus,
    dueDateLabel: row.dueDateLabel ?? "No due date",
    dueDateIsOverdue: row.dueDateStatus === "overdue",
    finalScore: buildFinalScoreView(row),
    actions,
    titleHref: primaryAction?.href ?? row.entryHref,
    actionNotice: actionNoticeFor(row, actions),
  };
}

/** Maps the whole delivered-Assessment list, preserving the read model's order. */
export function buildEmployeeAssessmentListViews(
  rows: readonly EmployeeAssessmentRow[],
): EmployeeAssessmentListView[] {
  return rows.map((row) => buildEmployeeAssessmentListView(row));
}

/** One Assessment-type group inside a tab (#393). */
export interface EmployeeAssessmentTypeGroup {
  type: AssessmentType;
  rows: EmployeeAssessmentListView[];
}

/**
 * Groups one tab's rows by Assessment type, in the taxonomy's Learning-category
 * order; rows keep their relative order within a type. Working from the taxonomy
 * list means a future category appears without touching this helper.
 */
export function groupEmployeeAssessmentViewsByType(
  views: readonly EmployeeAssessmentListView[],
  typeOrder: readonly AssessmentType[] = ASSESSMENT_TYPES,
): EmployeeAssessmentTypeGroup[] {
  const known = [...typeOrder];
  for (const view of views) if (!known.includes(view.type)) known.push(view.type);
  return known
    .map((type) => ({ type, rows: views.filter((view) => view.type === type) }))
    .filter((group) => group.rows.length > 0);
}

/** Splits mapped rows into the three design tabs, preserving order within each. */
export function groupEmployeeAssessmentViewsByTab(
  views: readonly EmployeeAssessmentListView[],
): Record<EmployeeAssessmentTab, EmployeeAssessmentListView[]> {
  const groups: Record<EmployeeAssessmentTab, EmployeeAssessmentListView[]> = {
    outstanding: [],
    scoring: [],
    completed: [],
  };
  for (const view of views) groups[view.tab].push(view);
  return groups;
}
