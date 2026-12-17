/**
 * The Assessment builder's weighting copy (#404).
 *
 * One client-safe module owns the words that describe how answer-key Questions
 * are scored, so the builder's lede, weighting explainer, publish summary and
 * freeze list cannot drift from each other or from the answer-key-only report
 * wording. Multiple choice and Ordering are both answer-key Question Types: they
 * are scored by their answer keys and take no weight.
 */

import { ASSESSMENT_WEIGHT_LABELS } from "./assessment-rules";
import { QUESTION_TYPE_LABELS, type DimensionWeights, type QuestionType } from "./types";

/** The Scoring section's lede. */
export const BUILDER_WEIGHTING_LEDE =
  "One weighting for the whole Assessment. Every Single prompt and Conversation Question is scored with the same Deliverable, Prompting and Token Efficiency split; Multiple choice and Ordering Questions are scored by their answer keys and take no weight.";

/** The Question Type picker's options, in reading order (all four Types). */
export const BUILDER_QUESTION_TYPE_OPTIONS: ReadonlyArray<{ value: QuestionType; label: string }> = [
  { value: "open_ended", label: QUESTION_TYPE_LABELS.open_ended },
  { value: "multiple_choice", label: QUESTION_TYPE_LABELS.multiple_choice },
  { value: "conversation", label: QUESTION_TYPE_LABELS.conversation },
  { value: "ordering", label: QUESTION_TYPE_LABELS.ordering },
];

/** The weighting explainer above the three weight inputs. */
export function builderWeightingAppliesText(weightedCount: number): string {
  return `Applies to ${weightedCount} weighted ${weightedCount === 1 ? "Question" : "Questions"}. Multiple choice and Ordering Questions are scored by their answer keys and take no weight.`;
}

/** The Publish summary's Scoring row: the weights, or the answer-key-only wording. */
export function builderScoringSummaryText(
  weightedCount: number,
  weights: DimensionWeights,
): string {
  if (weightedCount === 0) return "No weighted Questions — answer-key-only";
  return `${ASSESSMENT_WEIGHT_LABELS.output} ${weights.output}% · ${ASSESSMENT_WEIGHT_LABELS.prompt} ${weights.prompt}% · ${ASSESSMENT_WEIGHT_LABELS.token_efficiency} ${weights.token_efficiency}%`;
}

/** The "What publishing freezes" scoring-weights sentence. */
export function builderFrozenWeightsText(weightedCount: number): string {
  return weightedCount === 0
    ? "none: answer-key-only, scored by the answer keys"
    : "Deliverable / Prompting / Token Efficiency";
}
