/**
 * Read helpers for the execution certificate's Reference Score and drift
 * (ADR-0025, ticket #27 Phase 2).
 *
 * The Reference Answer's score is a **suggestive baseline**, never a pass line:
 * Validation passes on execution (the replay completes and every Rubric Field is
 * judged), and the score is recorded per Test Case so the operator can see model
 * or judge drift. Drift compares the current run with the previous settled run at
 * the same fingerprint — the same configuration, harness, material and model — so
 * a score movement is drift rather than a deliberate edit.
 */

import type { QuestionCapabilities, QuestionType, ValidationCaseResult, ValidationRecord } from "./types";
import { aggregateReferenceScore, referenceScoreOf } from "./scoring";

/** One settled Validation's per-Test-Case Reference Scores, in result order. */
export function referenceScoresOf(validation: ValidationRecord | null): Array<number | null> {
  if (!validation) return [];
  return validation.results.map((result) => referenceScoreOf(result.fields, result.promptFields));
}

/** The aggregate Reference Score for a Validation, or null when no case was judged. */
export function referenceScoreOfValidation(validation: ValidationRecord | null): number | null {
  if (!validation) return null;
  return aggregateReferenceScore(referenceScoresOf(validation));
}

/** The Reference Score recorded on one stored case result. */
export function referenceScoreOfCaseResult(result: ValidationCaseResult): number | null {
  return referenceScoreOf(result.fields, result.promptFields);
}

export interface ReferenceDrift {
  /** The previous run's aggregate Reference Score at the same fingerprint. */
  previousScore: number;
  currentScore: number;
  /** currentScore − previousScore, rounded to one decimal. */
  delta: number;
}

/** True when two settled Validations cover the same inputs (the drift comparison set). */
export function sameFingerprint(
  current: Pick<ValidationRecord, "configHash" | "materialHash" | "harnessVersion" | "modelId">,
  previous: Pick<ValidationRecord, "configHash" | "materialHash" | "harnessVersion" | "modelId">,
): boolean {
  return (
    current.configHash === previous.configHash &&
    current.materialHash === previous.materialHash &&
    current.harnessVersion === previous.harnessVersion &&
    current.modelId === previous.modelId
  );
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Compares the current run with the previous run at the same fingerprint. Returns
 * null when there is no comparable previous score or the score did not move.
 */
export function referenceDrift(
  current: ValidationRecord,
  previous: ValidationRecord | null,
): ReferenceDrift | null {
  if (!previous || !sameFingerprint(current, previous)) return null;
  const currentScore = referenceScoreOfValidation(current);
  const previousScore = referenceScoreOfValidation(previous);
  if (currentScore === null || previousScore === null) return null;
  const delta = roundOne(currentScore - previousScore);
  if (delta === 0) return null;
  return { previousScore, currentScore, delta };
}

/**
 * Standing notes the execution certificate must print about what Validation does
 * NOT cover. Files In is the accepted gap (ADR-0031): Validation replays the
 * text-only Reference Conversation, so a file-enabled Question can be Ready
 * without the certificate ever having exercised an examinee file Turn.
 */
export function executionCertificateNotes(
  questionType: QuestionType,
  capabilities: Pick<QuestionCapabilities, "filesIn">,
): string[] {
  if (questionType !== "conversation" || !capabilities.filesIn) return [];
  return [
    "Files In is enabled, but Validation replays the text-only Reference Conversation: the certificate does not cover examinee file Turns. This is the accepted gap recorded in ADR-0031.",
  ];
}

/** Human copy for a drift note; short because it sits inside a certificate row. */
export function driftNote(drift: ReferenceDrift): string {
  const sign = drift.delta > 0 ? "+" : "";
  return `${sign}${drift.delta.toFixed(1)} vs ${drift.previousScore.toFixed(1)} at the same configuration`;
}
