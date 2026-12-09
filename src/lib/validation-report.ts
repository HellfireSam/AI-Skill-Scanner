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

import type {
  DimensionScore,
  DimensionWeights,
  FieldResult,
  QuestionCapabilities,
  QuestionType,
  TokenUsage,
  ValidationCaseResult,
  ValidationDimensionRollup,
  ValidationRecord,
} from "./types";
import { CONVERSATION_DIMENSION_LABELS, DIMENSION_LABELS } from "./types";
import {
  aggregateFields,
  aggregateReferenceScore,
  applicableDimensions,
  referenceScoreOf,
  tokenEfficiencyScore,
  weightedTotalFrom,
} from "./scoring";
import type { TokenEfficiencyTarget } from "./scoring";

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

/** One replayed Turn's stored failure, as the Replay log prints it. */
export interface ConversationTurnFailure {
  /** The replay-local Turn number (1..N) the stored case belongs to. */
  turn: number;
  message: string;
}

/**
 * The replay-local Turn number encoded in a `turn-N` case id, or null when the
 * id is not a replayed Turn. Shared by every reader of the stored replay so the
 * id format lives in one place.
 */
export function conversationTurnNumberOf(testCaseId: string): number | null {
  if (!testCaseId.startsWith("turn-")) return null;
  const turn = Number(testCaseId.slice("turn-".length));
  return Number.isInteger(turn) && turn >= 1 ? turn : null;
}

/**
 * The per-Turn failure reasons a Conversation certificate stored (#146).
 *
 * A replay that halts during a Turn — the Session token limit, a missing Tool
 * result, a provider error — settles as a failed certificate whose judged
 * assessment case never exists. The halting reason lives on the failed Turn
 * case, so the Replay log names the Turn that failed instead of leaving the
 * operator with an unexplained "Execution failed". A passed Turn is never
 * reported, and the Reference Conversation assessment case is deliberately
 * excluded: it is the judging pass, not a replayed Turn.
 */
export function conversationTurnFailures(
  results: readonly ValidationCaseResult[],
): ConversationTurnFailure[] {
  const failures: ConversationTurnFailure[] = [];
  for (const result of results) {
    if (result.passed) continue;
    const turn = conversationTurnNumberOf(result.testCaseId);
    const message = result.error?.trim();
    if (turn === null || !message) continue;
    failures.push({ turn, message });
  }
  return failures.sort((left, right) => left.turn - right.turn);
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

/** A registered Skill as the certificate note prints it (no handler code). */
export interface CertificateSkill {
  name: string;
  version: string;
  contentHash: string;
}

/**
 * Standing notes the execution certificate must print about what Validation does
 * NOT cover. Files In is the accepted gap (ADR-0031) and Skills are the second
 * (ADR-0035): Validation replays the text-only Reference Conversation, so a
 * file- or Skill-enabled Question can be Ready without the certificate ever
 * having exercised an examinee file Turn or a Skill invocation. The Skills note
 * also prints the packages (and content hashes) in force so the certificate
 * covers *which* Skills the Question was certified with.
 */
export function executionCertificateNotes(
  questionType: QuestionType,
  capabilities: Pick<QuestionCapabilities, "filesIn" | "skills">,
  availableSkills: readonly CertificateSkill[] = [],
): string[] {
  if (questionType !== "conversation") return [];
  const notes: string[] = [];
  if (capabilities.filesIn) {
    notes.push(
      "Files In is enabled, but Validation replays the text-only Reference Conversation: the certificate does not cover examinee file Turns. This is the accepted gap recorded in ADR-0031.",
    );
  }
  if (capabilities.skills.length > 0) {
    const known = new Map(availableSkills.map((skill) => [skill.name, skill]));
    const inForce = capabilities.skills.map((name) => {
      const skill = known.get(name);
      return skill ? `${name} v${skill.version} (hash ${skill.contentHash.slice(0, 8)})` : `${name} (not registered)`;
    });
    notes.push(
      `Skills in force: ${inForce.join(", ")}. Validation replays the Reference Conversation without executing Skill Tools, so the certificate does not cover Skill invocations. This is the accepted gap recorded in ADR-0035.`,
    );
  }
  return notes;
}

/** Human copy for a drift note; short because it sits inside a certificate row. */
export function driftNote(drift: ReferenceDrift): string {
  const sign = drift.delta > 0 ? "+" : "";
  return `${sign}${drift.delta.toFixed(1)} vs ${drift.previousScore.toFixed(1)} at the same configuration`;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * The stored dimension roll-up for one replayed Validation case (#129).
 *
 * Computed at Validation time and stored on the case result, so the replay-log
 * dialog explains what actually ran instead of re-deriving it from the current
 * configuration. The output/prompt dimensions aggregate the stored field
 * judgements; Token Efficiency is the replay's token spend against the resolved
 * Goal token usage (ADR-0044), the same target and formula a live Attempt uses.
 */
export function buildValidationDimensionRollup(args: {
  type: QuestionType;
  weights: DimensionWeights;
  fields: FieldResult[];
  promptFields: FieldResult[];
  tokens: TokenUsage | null;
  /** The resolved Goal token usage: the Token Efficiency advisory target. */
  tokenBudget: number;
  /** The two-number target, so the roll-up names the goal when one was authored. */
  tokenTarget?: TokenEfficiencyTarget;
}): { dimensions: ValidationDimensionRollup[]; weightedTotal: number | null } {
  const labels = args.type === "conversation" ? CONVERSATION_DIMENSION_LABELS : DIMENSION_LABELS;
  const dimensions: ValidationDimensionRollup[] = [];
  const scored: DimensionScore[] = [];
  for (const dimension of applicableDimensions(args.type)) {
    const label = labels[dimension];
    const weight = args.weights[dimension] ?? 0;
    let score: number | null = null;
    let measurement = "";
    let fullMarksRequires = "";
    if (dimension === "output" || dimension === "prompt") {
      const fields = dimension === "output" ? args.fields : args.promptFields;
      const aggregate = aggregateFields(fields, dimension);
      score = aggregate.score;
      measurement = aggregate.basis;
      fullMarksRequires =
        fields.length === 0
          ? "No fields configured for this dimension."
          : `All ${fields.length} field${fields.length === 1 ? "" : "s"} at full marks.`;
    } else {
      const token = tokenEfficiencyScore(args.tokens, args.tokenBudget, args.tokenTarget);
      score = token.score;
      measurement = token.basis;
      // The Validation baseline reads against the same target live Attempts are
      // scored against: full marks means at most the goal number of tokens.
      fullMarksRequires = `Use at most ${args.tokenBudget.toLocaleString()} target tokens across the replay.`;
    }
    dimensions.push({
      dimension,
      label,
      measurement,
      score,
      weight,
      earned: score === null ? null : roundOneDecimal((score * weight) / 100),
      available: weight,
      fullMarksRequires,
    });
    scored.push({ dimension, label, score, weight, applicable: true, basis: measurement });
  }
  return { dimensions, weightedTotal: weightedTotalFrom(scored) };
}
