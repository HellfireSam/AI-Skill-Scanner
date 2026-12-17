/**
 * Client-safe Attempt journey types and presentation helpers (#343; newest
 * T-20261214-006 UI).
 *
 * The server read model (`src/lib/employee-assessment-attempt.ts`) builds the
 * serialisable `AttemptRunnerContext`; the Attempt band, the finish handoff and
 * the Examinee View runners consume it. Nothing here touches the database or the
 * engine, so a client component can import it without pulling server modules into
 * the browser bundle.
 */

import type { AttemptPolicy, QuestionType } from "@/lib/types";

/** The Question metadata the finish handoff names as "Next". */
export interface AttemptNextQuestion {
  number: number;
  title: string;
  type: QuestionType;
}

/**
 * The Attempt context carried by a delivered Question's take surface.
 *
 * It supplies the one Assessment clock (driven from the server `deadlineAt`),
 * the Question/Attempt position, the next Question route and the per-Attempt
 * Assessment report route. The runners pass `attemptNumber` through
 * `POST /api/sessions` and never link a per-Question report.
 */
export interface AttemptRunnerContext {
  assessmentId: number;
  assessmentName: string;
  attemptNumber: number;
  attemptPolicy: AttemptPolicy;
  /** One-based position of the Question in the pinned published order. */
  questionNumber: number;
  questionTotal: number;
  /** The current Question's title and type, for the Attempt band and plate. */
  questionTitle: string;
  questionType: QuestionType;
  /** The next Question in the pinned order, or null on the last Question. */
  nextQuestion: AttemptNextQuestion | null;
  /** ISO instant the Attempt auto-submits (server-authoritative). */
  deadlineAt: string;
  /** The server's "now" when the page rendered, for clock calibration. */
  serverNow: string;
  /** Display-only due date label (e.g. "Due 3 days ago"), already formatted. */
  dueDateLabel: string | null;
  /** The next Question's take route, or null on the last Question. */
  nextQuestionHref: string | null;
  /** The previous Question's take route, or null on the first Question. */
  previousQuestionHref: string | null;
  /** True on every Attempt: the single-Submit quiz journey. */
  quiz: boolean;
  /** The Multiple-choice selection already recorded for this Question. */
  savedSelection: number[];
  /** The Single prompt already recorded for this Question; null when unanswered. */
  savedInput: string | null;
  /**
   * The forwarded Material Item ids recorded with the saved Single prompt answer
   * (#409). Empty when the answer carried no attachments; reopening hydrates
   * these so an attachment-only edit is recognised as a changed answer.
   */
  savedForwardedIds: string[];
  /** The latest Session for this Question, active or finished; null when unanswered. */
  savedSessionId: number | null;
  /** Whether that Session is still live or already holds the recorded answer. */
  savedSessionStatus: "active" | "finished" | null;
  /** How many Questions currently hold a finished Session. */
  questionsDone: number;
  /** The per-Attempt Assessment report route. */
  reportHref: string;
  /** Where Exit leaves the journey (and keeps the Attempt resumable). */
  exitHref: string;
}

/** The Assessment Attempt entry route (resolves straight into the journey). */
export function attemptEntryHref(assessmentId: number): string {
  return `/employee/assessments/${assessmentId}`;
}

/** The per-Attempt Assessment report route. */
export function attemptReportHref(assessmentId: number, attemptNumber: number): string {
  return `/employee/assessments/${assessmentId}/result?attempt=${attemptNumber}`;
}

/** The delivered Question take route inside an Attempt. */
export function attemptQuestionHref(
  assessmentId: number,
  questionKey: string,
  attemptNumber: number,
): string {
  const params = new URLSearchParams({
    assessmentId: String(assessmentId),
    attempt: String(attemptNumber),
  });
  return `/employee/questions/${questionKey}?${params.toString()}`;
}

/** Formats whole seconds as a clock: `MM:SS`, or `H:MM:SS` past an hour. */
export function formatAttemptClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  }
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** "Attempt 2 of 2", or "Attempt 2" under the Unlimited policy. */
export function attemptPositionLabel(
  attemptNumber: number,
  policy: Pick<AttemptPolicy, "maxAttempts" | "unlimitedAttempts">,
): string {
  if (policy.unlimitedAttempts === true) return `Attempt ${attemptNumber}`;
  return `Attempt ${attemptNumber} of ${policy.maxAttempts}`;
}

/** "Question X of N" for a Question position. */
export function questionPositionLabel(questionNumber: number, questionTotal: number): string {
  return `Question ${questionNumber} of ${questionTotal}`;
}

/** Whole seconds remaining on the Attempt clock at the given instant. */
export function remainingAttemptSeconds(
  deadlineAt: string,
  nowMs: number,
): number {
  return Math.max(0, Math.ceil((Date.parse(deadlineAt) - nowMs) / 1000));
}
