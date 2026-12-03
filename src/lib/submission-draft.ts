/**
 * Conversation Submission rules shared by the engine and the examinee surface.
 *
 * A Submission is the examinee's declared deliverable: text, attached Artifacts,
 * or both. The engine enforces the finish rule and the Submission plate mirrors
 * it, so both read the same pure predicates rather than restating the rule. Every
 * revision is an Event; the last revision at finish wins.
 *
 * This module is client-safe: it imports only a type, never the database.
 */

import type { SubmissionSnapshot } from "./engine/types";

/** The editable shape of a Submission; the stored snapshot adds `updatedAt`. */
export interface SubmissionDraftContent {
  text: string;
  artifactIds: number[];
}

/** Shown when Finish is pressed with no text and no attached file. */
export const SUBMISSION_EMPTY_MESSAGE = "Add text or attach at least one file before finishing.";

/** Shown when Finish is pressed before any Turn has been recorded. */
export const SUBMISSION_TURNS_MESSAGE = "Send at least one Turn before finishing.";

/** False for a missing, empty-text and file-less Submission. */
export function submissionHasContent(
  submission: Pick<SubmissionSnapshot, "text" | "artifactIds"> | null | undefined,
): boolean {
  if (!submission) return false;
  return submission.text.trim().length > 0 || submission.artifactIds.length > 0;
}

/**
 * The first reason Finish must stay blocked, in the order the engine enforces it:
 * a Session needs at least one Turn, and a Conversation needs a declared answer.
 * Null means finish is allowed.
 */
export function finishBlocker(
  submission: Pick<SubmissionSnapshot, "text" | "artifactIds"> | null | undefined,
  hasTurns: boolean,
): string | null {
  if (!hasTurns) return SUBMISSION_TURNS_MESSAGE;
  if (!submissionHasContent(submission)) return SUBMISSION_EMPTY_MESSAGE;
  return null;
}

/** True when two drafts carry the same text and the same attachment ids in order. */
export function submissionDraftsEqual(a: SubmissionDraftContent, b: SubmissionDraftContent): boolean {
  return a.text === b.text && a.artifactIds.length === b.artifactIds.length && a.artifactIds.every((id, index) => id === b.artifactIds[index]);
}

/** Copies the stored Submission into an editable draft. */
export function submissionDraftFrom(
  submission: Pick<SubmissionSnapshot, "text" | "artifactIds"> | null | undefined,
): SubmissionDraftContent {
  return {
    text: submission?.text ?? "",
    artifactIds: [...(submission?.artifactIds ?? [])],
  };
}

/** Attaches an Artifact id, de-duplicating a retried or repeated selection. */
export function attachSubmissionArtifact(
  draft: SubmissionDraftContent,
  artifactId: number,
): SubmissionDraftContent {
  if (draft.artifactIds.includes(artifactId)) return draft;
  return { ...draft, artifactIds: [...draft.artifactIds, artifactId] };
}

/** Detaches an Artifact id from the Submission; the Artifact stays in Session evidence. */
export function detachSubmissionArtifact(
  draft: SubmissionDraftContent,
  artifactId: number,
): SubmissionDraftContent {
  if (!draft.artifactIds.includes(artifactId)) return draft;
  return { ...draft, artifactIds: draft.artifactIds.filter((id) => id !== artifactId) };
}

/** Replaces one attached Artifact id in place, without duplicating an existing one. */
export function replaceSubmissionArtifact(
  draft: SubmissionDraftContent,
  oldArtifactId: number,
  newArtifactId: number,
): SubmissionDraftContent {
  if (!draft.artifactIds.includes(oldArtifactId)) {
    return attachSubmissionArtifact(draft, newArtifactId);
  }
  const seen = new Set<number>();
  const artifactIds: number[] = [];
  for (const id of draft.artifactIds) {
    const next = id === oldArtifactId ? newArtifactId : id;
    if (seen.has(next)) continue;
    seen.add(next);
    artifactIds.push(next);
  }
  return { ...draft, artifactIds };
}
