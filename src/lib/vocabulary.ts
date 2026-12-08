/**
 * One vocabulary for state shown to people (spec #63, Wave 2b).
 *
 * Database and Event values are frozen snake/lower-case tokens (`scored`,
 * `allow`, `turn_input`); they are contracts, never interface copy. This module
 * is the single mapping from those enums to the words a surface prints and the
 * tone its marker carries, so a raw token cannot leak into one screen after
 * another has been cleaned up.
 *
 * The marker policy (spec #63): a word plus a 9px square marker for state that
 * changes and drives a decision; everything else is plain text. The neutral tone
 * is console-neutral, never an error. `Stamp` renders a neutral tone as plain
 * text; `statusMarkerClass` renders it as the idle marker, which is used only
 * where the word is still state (an abandoned Session) — never for a no-score
 * Attempt.
 */

import type {
  ArtifactKind,
  ArtifactScanStatus,
  AttemptStatus,
  GuardrailOutcome,
  SessionStatus,
} from "./engine/types";
import type { ValidationStatus } from "./types";

/** The four state tones the marker primitive understands. */
export type StateTone = "ready" | "pending" | "danger" | "neutral";

export interface StateCopy {
  label: string;
  tone: StateTone;
}

export const SESSION_STATUS_COPY: Record<SessionStatus, StateCopy> = {
  active: { label: "In progress", tone: "pending" },
  finished: { label: "Finished", tone: "ready" },
  // A Session that reached its time limit is finished. The stored `expired`
  // token stays frozen for historical records and analytics, but people read
  // Finished, with the same ready marker as an explicit finish (#174).
  expired: { label: "Finished", tone: "ready" },
  abandoned: { label: "Abandoned", tone: "neutral" },
};

export const ATTEMPT_STATUS_COPY: Record<AttemptStatus, StateCopy> = {
  // A Conversation Attempt with no instrument has no score and never will: it
  // reads No score as plain text, with no marker — never a fabricated score and
  // never an assessment that is still expected. The stored `unscored` token is
  // frozen for historical records. A scoring Attempt awaits the asynchronous
  // judge and does carry the pending marker (#174).
  unscored: { label: "No score", tone: "neutral" },
  scoring: { label: "Awaiting assessment", tone: "pending" },
  scored: { label: "Scored", tone: "ready" },
  failed: { label: "Assessment failed", tone: "danger" },
};

export const GUARDRAIL_OUTCOME_COPY: Record<GuardrailOutcome, StateCopy> = {
  allow: { label: "Allowed", tone: "neutral" },
  warn: { label: "Warned", tone: "pending" },
  throttle: { label: "Throttled", tone: "pending" },
  block: { label: "Blocked", tone: "danger" },
};

export const VALIDATION_STATUS_COPY: Record<ValidationStatus, StateCopy> = {
  queued: { label: "Queued", tone: "pending" },
  running: { label: "Running", tone: "pending" },
  // The certificate is an execution record, not a pass line: it executed.
  passed: { label: "Executed", tone: "ready" },
  failed: { label: "Execution failed", tone: "danger" },
};

/** Per-Test-Case judgement words on the replay log (a case is judged or it is not). */
export const VALIDATION_CASE_COPY = {
  judged: { label: "Judged", tone: "ready" },
  unjudged: { label: "No judgement", tone: "danger" },
} as const;

export const ARTIFACT_KIND_COPY: Record<ArtifactKind, string> = {
  submission: "Submission attachment",
  generated: "Generated file",
  turn_input: "Turn input",
};

export const ARTIFACT_SCAN_STATUS_COPY: Record<ArtifactScanStatus, StateCopy> = {
  clean: { label: "Scanned clean", tone: "ready" },
  infected: { label: "Malware detected", tone: "danger" },
  error: { label: "Scan failed", tone: "danger" },
};

/** The one Archived state; #63 normalises its tone to pending, never an error. */
export const ARCHIVED_STATE: StateCopy = { label: "Archived", tone: "pending" };

/**
 * The one Preview disclosure (DESIGN §8). Every surface that flags a Preview
 * Session prints exactly this sentence: a comma, not a middot or an em dash, so
 * the disclosure never reads as a separator or a dot leader.
 */
export const PREVIEW_NOT_ATTEMPT_LABEL = "Preview, not an Attempt";

/**
 * The CSS class for a state marker. The tone vocabulary (`ready|pending|danger|
 * neutral`) maps to the four shipped `.status-*` classes here, so no caller has to
 * remember that "danger" renders as `status-blocked` and "neutral" as `status-idle`.
 */
export function statusMarkerClass(tone: StateTone): string {
  switch (tone) {
    case "ready":
      return "status status-ready";
    case "pending":
      return "status status-pending";
    case "danger":
      return "status status-blocked";
    case "neutral":
      return "status status-idle";
  }
}
