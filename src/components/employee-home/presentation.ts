/**
 * Pure presentation mapping for the Employee home (ticket #345; settled
 * T-20261214-006, revised home treatment).
 *
 * Everything here turns the real `EmployeeHomeData` read model into the copy and
 * targets the home renders: the page-head status strip, the next-work action,
 * each delivered row's state, simplified metadata (Assessment · Due date for
 * outstanding; Completed · Final Score · from Attempt N for completed), muted
 * due date and Start / Resume / View report link. It never recomputes a score or
 * state — those come straight from `buildEmployeeHomeData` — and it imports no
 * database, JSX or CSS so the mapping stays unit-testable.
 */

import { formatScore } from "../../lib/format";
import type {
  EmployeeAssessmentRow,
  EmployeeAssessmentState,
  EmployeeHomeData,
} from "../../lib/types";

/** The Assessments list route (the settled nav and "All Assessments" target). */
export const EMPLOYEE_ASSESSMENTS_HREF = "/employee/assessments";

export type HomeNextWork = EmployeeHomeData["nextWork"];

/** Which home state the delivered Assessments put the page in. */
export type HomeStateKind = "outstanding" | "completed" | "empty";

/** The standing ladder's segment colours: the current band is the solid orange. */
const LADDER_CURRENT = "#fd5108";
const LADDER_PAST_NEAR = "#ffb98c";
const LADDER_PAST_FAR = "#ffe3cf";
const LADDER_FUTURE = "#f6ece4";

/**
 * The standing marker's left position as a whole-percent offset: the centre of
 * the current band's segment on the four-band ladder (Foundational 12.5%,
 * Emerging 37.5%, Practicing 62.5%, Fluent 87.5%). Clamps an unknown level.
 */
export function ladderMarkerLeftPercent(currentLevel: number, bandCount: number): number {
  const count = Math.max(1, bandCount);
  const index = Math.max(0, Math.min(count - 1, currentLevel));
  return ((index + 0.5) / count) * 100;
}

/**
 * One colour per standing band: the current band's segment is solid orange,
 * bands before it carry the warm progress tints and bands after it stay beige.
 * The palette is relative to the current band, so the highlight always matches
 * the learner label rather than always sitting on Practicing.
 */
export function ladderSegmentColours(currentLevel: number, bandCount: number): string[] {
  const count = Math.max(1, bandCount);
  const current = Math.max(0, Math.min(count - 1, currentLevel));
  return Array.from({ length: count }, (_, index) => {
    if (index === current) return LADDER_CURRENT;
    if (index > current) return LADDER_FUTURE;
    return current - index === 1 ? LADDER_PAST_NEAR : LADDER_PAST_FAR;
  });
}

export interface HomeRowMeta {
  /** The main metadata parts, joined with " · " by the component. */
  parts: string[];
  /**
   * The display-only due date, shown muted in its own span. Only outstanding
   * rows carry one; `overdue` drives the "Due 3 days ago" muted-overdue styling.
   */
  dueDate: { label: string; overdue: boolean } | null;
}

export interface HomeRowState {
  label: string;
  /** CSS tone for the row's state marker. */
  tone: "start" | "progress" | "scoring" | "done";
}

export type HomeRowAction = { label: "Start" | "Resume"; href: string } | null;

export interface HomeStatus {
  /** Which page-head dot tone the live status uses. */
  kind: HomeStateKind;
  text: string;
  /**
   * The bold trailing emphasis the proposal gives the status ("<name>
   * **completed 14 Dec 2026**" / "<name> **scoring in progress**"), with the
   * plain name before it. `null` for the plain outstanding/empty wordings.
   */
  emphasis: { lead: string; strong: string } | null;
}

/** One row's state word and marker tone (completed / scoring in progress). */
export function statePresentation(state: EmployeeAssessmentState): HomeRowState {
  switch (state) {
    case "not_started":
      return { label: "Not started", tone: "start" };
    case "in_progress":
      return { label: "In progress", tone: "progress" };
    case "scoring":
      return { label: "Scoring in progress", tone: "scoring" };
    case "completed":
      return { label: "Completed", tone: "done" };
  }
}

function plural(value: number, singular: string, pluralForm: string = `${singular}s`): string {
  return `${value} ${value === 1 ? singular : pluralForm}`;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A stored UTC instant printed as a calendar date (`14 Dec 2026`). */
export function formatHomeDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.getUTCDate()} ${MONTH_NAMES[parsed.getUTCMonth()] ?? ""} ${parsed.getUTCFullYear()}`.trim();
}

/** The latest finished Attempt's submission date, if any. */
export function completedDate(row: EmployeeAssessmentRow): string | null {
  const submitted = row.attempts
    .filter((attempt) => attempt.status === "submitted" && attempt.submittedAt !== null)
    .sort((left, right) => left.attemptNumber - right.attemptNumber);
  const latest = submitted[submitted.length - 1];
  return latest ? formatHomeDate(latest.submittedAt) : null;
}

/**
 * The Final Score's Attempt context from the read model: the source Attempt
 * ("from Attempt 2") when the aggregation names one, otherwise the number of
 * Attempts the score spans ("across 2 Attempts"). Never fabricated.
 */
export function finalScoreAttemptContext(row: EmployeeAssessmentRow): string | null {
  const source = row.finalScoreContext.sourceAttemptNumber;
  if (source !== null) return `from Attempt ${source}`;
  if (row.finalScoreContext.attemptsUsed > 0) {
    return `across ${plural(row.finalScoreContext.attemptsUsed, "Attempt")}`;
  }
  return null;
}

/**
 * The row's metadata line, from the read model only:
 *
 * - outstanding rows: `Assessment` plus the muted display-only due date;
 * - scoring rows: `Assessment · Submitted <date> · Attempt N` (status tag says
 *   "Scoring in progress");
 * - completed rows: `Assessment · Completed <date> · Final Score 78.2 · from
 *   Attempt 2` — each part only when the read model provides it.
 */
export function homeRowMeta(row: EmployeeAssessmentRow): HomeRowMeta {
  const parts: string[] = ["Assessment"];
  if (row.state === "not_started" || row.state === "in_progress") {
    return {
      parts,
      dueDate:
        row.dueDateLabel === null
          ? null
          : { label: row.dueDateLabel, overdue: row.dueDateStatus === "overdue" },
    };
  }

  const completed = completedDate(row);
  if (row.state === "scoring") {
    if (completed !== null) parts.push(`Submitted ${completed}`);
    if (row.currentAttemptNumber !== null) parts.push(`Attempt ${row.currentAttemptNumber}`);
    return { parts, dueDate: null };
  }

  if (completed !== null) parts.push(`Completed ${completed}`);
  if (row.finalScore !== null) {
    parts.push(`Final Score ${formatScore(row.finalScore)}`);
    const context = finalScoreAttemptContext(row);
    if (context !== null) parts.push(context);
  }
  return { parts, dueDate: null };
}

/** The most recently submitted completed/scoring row, if any. */
export function latestCompletedRow(rows: EmployeeAssessmentRow[]): EmployeeAssessmentRow | null {
  let latest: EmployeeAssessmentRow | null = null;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    let rowMs = Number.NEGATIVE_INFINITY;
    for (const attempt of row.attempts) {
      if (attempt.status !== "submitted" || attempt.submittedAt === null) continue;
      const ms = Date.parse(attempt.submittedAt);
      if (!Number.isNaN(ms) && ms > rowMs) rowMs = ms;
    }
    if (latest === null || rowMs > latestMs) {
      latest = row;
      latestMs = rowMs;
    }
  }
  return latest;
}

/** The home state derived from the delivered rows (outstanding wins). */
export function homeStateKind(
  home: Pick<EmployeeHomeData, "outstanding" | "completed">,
): HomeStateKind {
  if (home.outstanding.length > 0) return "outstanding";
  if (home.completed.length > 0) return "completed";
  return "empty";
}

/**
 * The page-head status strip derived from the delivered rows: the outstanding
 * count, the latest completion, or the empty wording (never a static deadline).
 */
export function homeStatus(
  home: Pick<EmployeeHomeData, "outstanding" | "completed">,
): HomeStatus {
  const kind = homeStateKind(home);
  if (kind === "outstanding") {
    return {
      kind,
      text: `${plural(home.outstanding.length, "Assessment")} outstanding`,
      emphasis: null,
    };
  }
  if (kind === "completed") {
    const row = latestCompletedRow(home.completed);
    if (row !== null) {
      if (row.state === "scoring") {
        const strong = "scoring in progress";
        return { kind, text: `${row.name} ${strong}`, emphasis: { lead: row.name, strong } };
      }
      const date = completedDate(row);
      const strong = date === null ? "completed" : `completed ${date}`;
      return { kind, text: `${row.name} ${strong}`, emphasis: { lead: row.name, strong } };
    }
  }
  return { kind: "empty", text: "No Assessments outstanding", emphasis: null };
}

/**
 * The "All Assessments →" target for the home state, as in the proposal:
 * outstanding → the outstanding tab, completed → the completed tab, and the
 * empty state → the outstanding tab.
 */
export function allAssessmentsHref(kind: HomeStateKind): string {
  return `${EMPLOYEE_ASSESSMENTS_HREF}?tab=${kind === "completed" ? "completed" : "outstanding"}`;
}

/**
 * The next-work action for the page head: the read model's one action (a live
 * Session resume, an in-progress Attempt resume or the next not-started
 * Assessment). With nothing outstanding it offers the latest completed report,
 * or the Assessments list when nothing has been delivered; there is no Retake
 * from the home.
 */
export function homeNextWorkAction(
  nextWork: HomeNextWork,
  completed: EmployeeAssessmentRow[] = [],
): { label: "Start assessment" | "Resume assessment" | "View report" | "View Assessments"; href: string } {
  if (nextWork !== null) {
    return {
      label: nextWork.kind === "start_attempt" ? "Start assessment" : "Resume assessment",
      href: nextWork.href,
    };
  }
  const reportRow = latestCompletedRow(completed);
  if (reportRow !== null) {
    const href = completedReportHref(reportRow);
    if (href !== null) return { label: "View report", href };
  }
  return { label: "View Assessments", href: allAssessmentsHref("empty") };
}

/**
 * The per-row Start / Resume link. A live Session resumes straight at the
 * Attempt-aware Question route (the read model's `resume_session` href); an
 * in-progress Attempt without a live Session and a not-started Assessment open
 * the Attempt entry route (`entryHref`).
 */
export function outstandingRowAction(
  row: EmployeeAssessmentRow,
  nextWork: HomeNextWork,
): HomeRowAction {
  if (row.state === "in_progress") {
    const liveHref =
      nextWork !== null && nextWork.assessmentId === row.assessmentId && nextWork.kind === "resume_session"
        ? nextWork.href
        : row.entryHref;
    return { label: "Resume", href: liveHref };
  }
  if (row.state === "not_started") {
    return { label: "Start", href: row.entryHref };
  }
  return null;
}

/** A completed row's View report target: the Final Score source, else the latest. */
export function completedReportHref(row: EmployeeAssessmentRow): string | null {
  return row.finalReportHref ?? row.reportHref;
}
