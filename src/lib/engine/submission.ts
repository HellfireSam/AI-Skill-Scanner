/**
 * The single serialisation for a Conversation Submission.
 *
 * A Submission is one row on the Session: text, JSON Artifact ids and the time of
 * the last revision. The same encode/decode is used by the engine write path, the
 * projection rebuild and the Event snapshot so the representations cannot drift.
 *
 * The examinee no longer declares a Submission (#143). At finish the engine
 * **composes** it from the Active Path here, in one place shared by the finish
 * path, the evidence read model and the confirm dialog: the final Turn's Agent
 * reply text plus every Agent-generated Artifact whose producing Turn is on the
 * Active Path, in Event order. Displaced-branch Turns and their Artifacts are
 * excluded, as are Turn-input and legacy Submission attachments. The composed
 * value keeps the existing stored shape (text + Artifact ids) so the frozen
 * evidence, the protocol v3 judge payload and the Session report keep their
 * contracts.
 *
 * This module is client-safe: it imports only types, never the database.
 */

import type { ArtifactKind, SubmissionSnapshot } from "./types";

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

/** The structural Turn the composition needs: id and the Agent's reply text. */
export interface ComposableTurn {
  id: number;
  agentOutput: string | null;
}

/** The structural Artifact the composition needs: identity, kind and producing Turn. */
export interface ComposableArtifact {
  id: number;
  kind: ArtifactKind;
  turnId: number | null;
}

/**
 * The one composition of a Conversation Submission from the Active Path.
 *
 * `activePath` is root-to-leaf ordered; `artifacts` is in Event order (the order
 * the rows were recorded). Returns null when the Session has no Active Path, so a
 * caller can never invent a Submission for an empty conversation.
 */
export function composeConversationSubmission(args: {
  activePath: readonly ComposableTurn[];
  artifacts: readonly ComposableArtifact[];
  /** The finish timestamp stored as the Submission's revision time. */
  updatedAt: string;
}): SubmissionSnapshot | null {
  const { activePath, artifacts, updatedAt } = args;
  if (activePath.length === 0) return null;
  const activeTurnIds = new Set(activePath.map((turn) => turn.id));
  const lastTurn = activePath[activePath.length - 1];
  return {
    text: lastTurn.agentOutput ?? "",
    artifactIds: artifacts
      .filter(
        (artifact) =>
          artifact.kind === "generated" &&
          artifact.turnId !== null &&
          activeTurnIds.has(artifact.turnId),
      )
      .map((artifact) => artifact.id),
    updatedAt,
  };
}
