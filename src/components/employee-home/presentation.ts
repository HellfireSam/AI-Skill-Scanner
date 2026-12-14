/**
 * Pure presentation mapping for the Employee home (ticket #345; settled
 * decisions 9 and 16–18).
 *
 * Everything here turns the real `EmployeeHomeData` read model into the copy and
 * targets the home renders: primary-nav targets, the next-work action, each
 * delivery row's state, progress, Attempts, Final Score context, muted due date
 * and Start / Resume / View report link. It never recomputes a score or state —
 * those come straight from `buildEmployeeHomeData` — and it imports no database,
 * JSX or CSS so the mapping stays unit-testable.
 */

import { COURSE_LIBRARY_PATH } from "../../lib/course-catalogue";
import { formatScore } from "../../lib/format";
import {
  ATTEMPT_AGGREGATION_LABELS,
  type EmployeeAssessmentRow,
  type EmployeeAssessmentState,
  type EmployeeHomeData,
} from "../../lib/types";

/** The Assessments list route (the settled nav and "All Assessments" target). */
export const EMPLOYEE_ASSESSMENTS_HREF = "/employee/assessments";

/** The settled employee primary navigation: Insights is removed in v1. */
export const EMPLOYEE_HOME_NAV = [
  { href: "/employee", label: "Dashboard" },
  { href: EMPLOYEE_ASSESSMENTS_HREF, label: "Assessments" },
  { href: COURSE_LIBRARY_PATH, label: "Course Library" },
] as const;

export type HomeNextWork = EmployeeHomeData["nextWork"];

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
  kind: "outstanding" | "completed" | "empty";
  text: string;
}

/** One row's state word and marker tone (the settled four-state vocabulary). */
export function statePresentation(state: EmployeeAssessmentState): HomeRowState {
  switch (state) {
    case "not_started":
      return { label: "Not started", tone: "start" };
    case "in_progress":
      return { label: "In progress", tone: "progress" };
    case "scoring":
      return { label: "Scoring", tone: "scoring" };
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
 * "Attempts 0 of 2 used" — finished Attempts count; an in-progress Attempt never
 * consumes one. The Unlimited policy prints its own words rather than a fake max.
 */
export function attemptsUsedText(row: EmployeeAssessmentRow): string {
  if (row.unlimitedAttempts) return `Attempts ${row.attemptsUsed} used · Unlimited attempts`;
  return `Attempts ${row.attemptsUsed} of ${row.maxAttempts} used`;
}

/** The Final Score context beside the figure: source Attempt and aggregation. */
export function finalScoreContextText(row: EmployeeAssessmentRow): string {
  const aggregation = ATTEMPT_AGGREGATION_LABELS[row.finalScoreContext.aggregation];
  const source = row.finalScoreContext.sourceAttemptNumber;
  if (source !== null) return `Final Score from Attempt ${source} · ${aggregation}`;
  if (row.finalScoreContext.attemptsUsed > 0) {
    return `Final Score across ${plural(row.finalScoreContext.attemptsUsed, "Attempt")} · ${aggregation}`;
  }
  return aggregation;
}

/** The Question number the in-progress Attempt resumes at, when resolvable. */
function resumeQuestionNumber(row: EmployeeAssessmentRow): number | null {
  if (row.state !== "in_progress" || row.currentQuestionKey === null) return null;
  const ordered = [...row.questions].sort((left, right) => left.sortOrder - right.sortOrder);
  const index = ordered.findIndex((question) => question.key === row.currentQuestionKey);
  return index >= 0 ? index + 1 : null;
}

/**
 * The row's metadata line, from the read model only: state, Questions done of N,
 * Attempts used of max, the Final Score with its Attempt context and the
 * display-only due date.
 */
export function homeRowMeta(row: EmployeeAssessmentRow): HomeRowMeta {
  const parts: string[] = ["Assessment"];
  if (row.state === "not_started" || row.state === "in_progress") {
    parts.push(plural(row.questionsTotal, "Question"));
    parts.push(`${row.questionsDone} of ${row.questionsTotal} done`);
    const resumeAt = resumeQuestionNumber(row);
    if (resumeAt !== null) parts.push(`Resume at Question ${resumeAt}`);
    parts.push(attemptsUsedText(row));
    if (row.state === "in_progress" && row.currentAttemptNumber !== null) {
      parts.push(`Attempt ${row.currentAttemptNumber} in progress`);
    }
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
    parts.push(completed !== null ? `Submitted ${completed}` : "Scoring in progress");
    if (completed !== null) parts.push("Scoring in progress");
    parts.push(attemptsUsedText(row));
    return { parts, dueDate: null };
  }

  if (completed !== null) parts.push(`Completed ${completed}`);
  if (row.finalScore !== null) {
    parts.push(`Final Score ${formatScore(row.finalScore)}`);
    parts.push(attemptsUsedText(row));
    parts.push(finalScoreContextText(row));
  } else {
    parts.push("Scoring in progress");
    parts.push(attemptsUsedText(row));
  }
  return { parts, dueDate: null };
}

/**
 * The next-work action for the page head: the read model's one action (a live
 * Session resume, an in-progress Attempt resume or the next not-started
 * Assessment). There is no Retake from the home; with nothing outstanding it
 * offers the Assessments list.
 */
export function homeNextWorkAction(nextWork: HomeNextWork): { label: string; href: string } {
  if (nextWork === null) {
    return { label: "View Assessments", href: EMPLOYEE_ASSESSMENTS_HREF };
  }
  return {
    label: nextWork.kind === "start_attempt" ? "Start assessment" : "Resume assessment",
    href: nextWork.href,
  };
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

/** The live page-head status strip derived from the delivered rows. */
export function homeStatus(
  home: Pick<EmployeeHomeData, "outstanding" | "completed">,
): HomeStatus {
  if (home.outstanding.length > 0) {
    const inProgress = home.outstanding.filter((row) => row.state === "in_progress").length;
    const due = home.outstanding
      .filter((row) => row.dueDate !== null && row.dueDateLabel !== null)
      .sort((left, right) => (left.dueDate! < right.dueDate! ? -1 : left.dueDate! > right.dueDate! ? 1 : 0));
    const nextDue = due[0]?.dueDateLabel ?? null;
    const parts = [`${plural(home.outstanding.length, "Assessment")} outstanding`];
    if (inProgress > 0) parts.push(`${inProgress} in progress`);
    if (nextDue !== null) parts.push(nextDue);
    return { kind: "outstanding", text: parts.join(" · ") };
  }
  if (home.completed.length > 0) {
    const row = home.completed[0]!;
    const date = completedDate(row);
    if (row.finalScore !== null) {
      return {
        kind: "completed",
        text: `${row.name} completed${date !== null ? ` ${date}` : ""} · Final Score ${formatScore(row.finalScore)}`,
      };
    }
    return { kind: "completed", text: `${row.name} scoring in progress` };
  }
  return { kind: "empty", text: "No Assessments outstanding" };
}
