/**
 * Reader-facing copy for an employee's delivered Assessments (#336).
 *
 * The employee take surface shows the published Attempt policy and scoring
 * weights an instrument runs under, in the same words the admin builder uses, so
 * the Examinee knows what is measured before starting. Server components use
 * these strings; no state or database access lives here.
 */

import {
  ATTEMPT_AGGREGATION_LABELS,
  DIMENSION_LABELS,
  attemptLimitText,
  type AttemptPolicy,
  type DimensionWeights,
} from "./types";

/** "2 attempts per Question · Average score" — the published Attempt policy. */
export function deliveredAttemptPolicyLine(policy: AttemptPolicy): string {
  const attempts =
    attemptLimitText(policy) === "Unlimited"
      ? "Unlimited attempts per Question"
      : `${policy.maxAttempts} attempt${policy.maxAttempts === 1 ? "" : "s"} per Question`;
  return `${attempts} · ${ATTEMPT_AGGREGATION_LABELS[policy.attemptAggregation]}`;
}

/**
 * "Deliverable 50% · Prompting 40% · Token Efficiency 10%", or the answer-key note
 * for an Assessment whose published version carries no weights (Multiple choice
 * only).
 */
export function deliveredWeightsLine(weights: DimensionWeights | null): string {
  if (weights === null) return "Answer-key scored — this Assessment has no weighted Questions";
  return (["output", "prompt", "token_efficiency"] as const)
    .map((dimension) => `${DIMENSION_LABELS[dimension]} ${weights[dimension]}%`)
    .join(" · ");
}
