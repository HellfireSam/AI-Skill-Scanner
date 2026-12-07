/**
 * The Conversation finish rule shared by the engine and the examinee surface.
 *
 * A Conversation Submission is composed from the Active Path at finish (#143),
 * so the examinee declares nothing: the only rule is that there must be at least
 * one Turn to submit. The engine enforces it and the Submit conversation card
 * mirrors it, so both read the same pure predicate rather than restating it.
 *
 * This module is client-safe: it imports nothing.
 */

/** Shown when Submit for evaluation is pressed before any Turn has been recorded. */
export const SUBMISSION_TURNS_MESSAGE = "Send at least one Turn before finishing.";

/**
 * The reason Submit must stay blocked, or null when it is allowed. The retired
 * content rule (#143) is gone: no text or file can be missing, because the final
 * Agent reply on the Active Path is the deliverable.
 */
export function finishBlocker(hasTurns: boolean): string | null {
  return hasTurns ? null : SUBMISSION_TURNS_MESSAGE;
}
