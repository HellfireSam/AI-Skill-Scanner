/**
 * The single serialisation for a Conversation Submission.
 *
 * A Submission is one row on the Session: text, JSON Artifact ids and the time of
 * the last revision. The same encode/decode is used by the engine write path, the
 * projection rebuild and the Event snapshot so the representations cannot drift.
 */

import type { SubmissionSnapshot } from "./types";

export interface SubmissionColumns {
  submissionText: string;
  submissionArtifactIds: string;
  submissionUpdatedAt: string;
}

export function submissionColumns(submission: SubmissionSnapshot): SubmissionColumns {
  return {
    submissionText: submission.text,
    submissionArtifactIds: JSON.stringify(submission.artifactIds),
    submissionUpdatedAt: submission.updatedAt,
  };
}

export function submissionFromColumns(row: {
  submissionText: string | null;
  submissionArtifactIds: string;
  submissionUpdatedAt: string | null;
}): SubmissionSnapshot | null {
  if (row.submissionUpdatedAt === null) return null;
  let artifactIds: number[] = [];
  try {
    const parsed = JSON.parse(row.submissionArtifactIds) as unknown;
    if (Array.isArray(parsed)) artifactIds = parsed.filter((value): value is number => typeof value === "number");
  } catch {
    artifactIds = [];
  }
  return {
    text: row.submissionText ?? "",
    artifactIds,
    updatedAt: new Date(row.submissionUpdatedAt).toISOString(),
  };
}
