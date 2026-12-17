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
 * The list has two tabs — Outstanding (not started or in progress) and Completed
 * (completed and scoring-in-progress rows; legacy `?tab=scoring` resolves to
 * Completed). The due date stays display-only: `dueDateLabel` / `dueDateStatus`
 * are shown muted and never change the actions. Overdue reads "Due 3 days ago"
 * because that text comes straight from `describeAssessmentDueDate`.
 *
 * The shared List controls (#414) filter and sort the loaded views client-side;
 * the pure spec and `applyEmployeeAssessmentListControls` live here so the URL
 * query and the rendered list share one contract.
 *
 * No client-side score or state derivation lives here or in the component: the
 * page maps on the server and hands the serializable view to the client tabs.
 */

import { ASSESSMENT_TYPES, type AssessmentType } from "./classification-taxonomy";
import {
  filterListRows,
  sortListItems,
  type ListControlsSpec,
  type ListControlsState,
} from "./list-controls";
import type {
  AssessmentDueDateStatus,
  AttemptAggregation,
  EmployeeAssessmentAttemptSummary,
  EmployeeAssessmentRow,
  EmployeeAssessmentState,
} from "./types";

/** The two Assessments-list tabs, in the order the design shows them (#417). */
export const EMPLOYEE_ASSESSMENT_TABS = [
  { id: "outstanding", label: "Outstanding" },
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

/**
 * Parses `?tab=outstanding|completed`, returning null for anything else. Legacy
 * `?tab=scoring` resolves to Completed, where scoring-in-progress rows now live.
 */
export function parseAssessmentTab(
  raw: string | string[] | undefined,
): EmployeeAssessmentTab | null {
  const value = firstQueryValue(raw)?.trim().toLowerCase();
  if (value === "outstanding" || value === "completed") return value;
  if (value === "scoring") return "completed";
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
  if (state === "completed" || state === "scoring") return "completed";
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
  /** The target; null when the action is shown disabled (greyed out). */
  href: string | null;
  /** Whether the action can be taken right now. */
  available: boolean;
  /** The row's one primary action; New attempt is the outlined secondary action. */
  primary: boolean;
  /** The screen-reader name names the Assessment so repeated rows stay distinct. */
  ariaLabel: string;
}

export interface EmployeeAssessmentFinalScoreView {
  /** Always the literal product label "Final Score"; the list column reads Score. */
  label: "Final Score";
  numeric: boolean;
  /** The formatted score. */
  value: string;
  /** The numeric score for sorting; null when there is no numeric score. */
  number: number | null;
  /** The accessible wording without any Attempt context, e.g. "Final Score 78.2". */
  text: string;
}

export interface EmployeeAssessmentListView {
  assessmentId: number;
  /** The row anchor id (`assessment-<id>`). */
  rowId: string;
  name: string;
  /** The frozen Assessment type shown in its own column (#417). */
  type: AssessmentType;
  state: EmployeeAssessmentState;
  stateLabel: string;
  tab: EmployeeAssessmentTab;
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  /** "0 of 2" or "Unlimited". */
  attemptsValue: string;
  /** "30 min". */
  timeLimitLabel: string;
  /** The raw due date (ISO day) for sorting; null when none. */
  dueDate: string | null;
  dueDateStatus: AssessmentDueDateStatus;
  /** The read model's due-date text, or "No due date". */
  dueDateLabel: string;
  dueDateIsOverdue: boolean;
  /** The latest submitted Attempt's completion timestamp; null when none. */
  completionDate: string | null;
  /** The formatted completion date, or "—" when there is none. */
  completionDateLabel: string;
  finalScore: EmployeeAssessmentFinalScoreView | null;
  actions: AssessmentActionView[];
  /** The Assessment title's link target (the row's primary destination). */
  titleHref: string;
}

function latestSubmittedAttempt(row: EmployeeAssessmentRow): EmployeeAssessmentAttemptSummary | null {
  for (let index = row.attempts.length - 1; index >= 0; index -= 1) {
    const attempt = row.attempts[index];
    if (attempt && attempt.status === "submitted" && attempt.submittedAt) return attempt;
  }
  return null;
}

function attemptsValueFor(row: EmployeeAssessmentRow): string {
  if (row.unlimitedAttempts) return "Unlimited";
  return `${row.attemptsUsed} of ${row.maxAttempts}`;
}

function buildFinalScoreView(row: EmployeeAssessmentRow): EmployeeAssessmentFinalScoreView | null {
  if (row.state !== "completed" || row.finalScore === null) return null;
  const value = formatAssessmentScore(row.finalScore);
  return {
    label: "Final Score",
    numeric: true,
    value,
    number: row.finalScore,
    text: `Final Score ${value}`,
  };
}

function buildActions(row: EmployeeAssessmentRow): AssessmentActionView[] {
  const actions: AssessmentActionView[] = [];
  // Outstanding rows keep their Start / Resume action in the Action column.
  if (row.state === "not_started" || row.state === "in_progress") {
    if (row.resuming) {
      actions.push({
        kind: "resume",
        label: "Resume",
        href: row.entryHref,
        available: true,
        primary: true,
        ariaLabel: `Resume ${row.name}`,
      });
    } else if (row.state === "not_started" && row.canStart) {
      actions.push({
        kind: "start",
        label: "Start",
        href: `${row.entryHref}?action=start`,
        available: true,
        primary: true,
        ariaLabel: `Start ${row.name}`,
      });
    }
  }

  const reportHref = row.finalReportHref ?? row.reportHref;
  const completedResult = row.state === "completed" || row.state === "scoring";
  // View report and New attempt are always present on every row; a button
  // greys out when the read model allows no action. New attempt is never
  // enabled while the result is still scoring.
  actions.push({
    kind: "view_report",
    label: "View report",
    href: reportHref,
    available: reportHref !== null,
    primary: completedResult,
    ariaLabel: `View report for ${row.name}`,
  });
  actions.push({
    kind: "new_attempt",
    label: "New attempt",
    href: row.state === "completed" && row.canRetake ? `${row.entryHref}?action=retake` : null,
    available: row.state === "completed" && row.canRetake,
    primary: false,
    ariaLabel: `New attempt ${row.name}`,
  });
  return actions;
}

/** Maps one read-model row to its display view. Pure; no score or state recomputation. */
export function buildEmployeeAssessmentListView(row: EmployeeAssessmentRow): EmployeeAssessmentListView {
  const actions = buildActions(row);
  const primaryAction = actions.find((action) => action.primary && action.available) ?? null;
  const tab = tabForAssessmentState(row.state);
  const completionDate = latestSubmittedAttempt(row)?.submittedAt ?? null;
  return {
    assessmentId: row.assessmentId,
    rowId: assessmentRowId(row.assessmentId),
    name: row.name,
    type: row.type,
    state: row.state,
    stateLabel: EMPLOYEE_ASSESSMENT_STATE_LABELS[row.state],
    tab,
    attemptsUsed: row.attemptsUsed,
    maxAttempts: row.maxAttempts,
    unlimitedAttempts: row.unlimitedAttempts,
    attemptsValue: attemptsValueFor(row),
    timeLimitLabel: formatAssessmentTimeLimit(row.timeLimitSeconds),
    dueDate: row.dueDate,
    dueDateStatus: row.dueDateStatus,
    dueDateLabel: row.dueDateLabel ?? "No due date",
    dueDateIsOverdue: row.dueDateStatus === "overdue",
    completionDate,
    completionDateLabel: formatAssessmentDate(completionDate) ?? "—",
    finalScore: buildFinalScoreView(row),
    actions,
    titleHref: primaryAction?.href ?? row.entryHref,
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

/** Splits mapped rows into the two design tabs, preserving order within each. */
export function groupEmployeeAssessmentViewsByTab(
  views: readonly EmployeeAssessmentListView[],
): Record<EmployeeAssessmentTab, EmployeeAssessmentListView[]> {
  const groups: Record<EmployeeAssessmentTab, EmployeeAssessmentListView[]> = {
    outstanding: [],
    completed: [],
  };
  for (const view of views) groups[view.tab].push(view);
  return groups;
}

// ---------------------------------------------------------------------------
// Shared List controls (#414) — keyword, Assessment type, Status, Sort by
// ---------------------------------------------------------------------------

export const EMPLOYEE_ASSESSMENT_STATUS_OPTIONS = [
  { value: "not_started", label: EMPLOYEE_ASSESSMENT_STATE_LABELS.not_started },
  { value: "in_progress", label: EMPLOYEE_ASSESSMENT_STATE_LABELS.in_progress },
  { value: "completed", label: EMPLOYEE_ASSESSMENT_STATE_LABELS.completed },
  { value: "scoring", label: EMPLOYEE_ASSESSMENT_STATE_LABELS.scoring },
] as const;

export const EMPLOYEE_ASSESSMENT_LIST_SORT_OPTIONS = [
  { value: "due", label: "Due date" },
  { value: "completed", label: "Completion date most recent" },
  { value: "score", label: "Score high-to-low" },
  { value: "name", label: "Name A–Z" },
] as const;

export type EmployeeAssessmentListSort =
  (typeof EMPLOYEE_ASSESSMENT_LIST_SORT_OPTIONS)[number]["value"];

/** The one ListControls spec for the employee Assessments list (#417). */
export const EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC: ListControlsSpec<EmployeeAssessmentListSort> = {
  facets: [
    {
      name: "type",
      label: "Assessment type",
      allLabel: "All types",
      options: ASSESSMENT_TYPES.map((type) => ({ value: type, label: type })),
    },
    {
      name: "status",
      label: "Status",
      allLabel: "All statuses",
      options: EMPLOYEE_ASSESSMENT_STATUS_OPTIONS.map((option) => ({
        value: option.value,
        label: option.label,
      })),
    },
  ],
  sortOptions: EMPLOYEE_ASSESSMENT_LIST_SORT_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
  })),
  defaultSort: "due",
  keywordPlaceholder: "Search assessments",
  controlLabel: "Assessments list controls",
};

/** Filters and sorts the loaded views client-side with the shared toolbar state. */
export function applyEmployeeAssessmentListControls(
  views: readonly EmployeeAssessmentListView[],
  state: ListControlsState<EmployeeAssessmentListSort>,
): EmployeeAssessmentListView[] {
  const filtered = filterListRows(views, state, {
    keyword: (view) => [view.name, view.type, view.stateLabel],
    facets: (view) => ({ type: view.type, status: view.state }),
  });
  switch (state.sort) {
    case "completed":
      return sortListItems(filtered, (view) => view.completionDate, "desc");
    case "score":
      return sortListItems(filtered, (view) => view.finalScore?.number ?? null, "desc");
    case "name":
      return sortListItems(filtered, (view) => view.name, "asc");
    case "due":
    default:
      return sortListItems(filtered, (view) => view.dueDate, "asc");
  }
}
