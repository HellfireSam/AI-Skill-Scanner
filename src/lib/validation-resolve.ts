/**
 * Resolve the effective dimension weights a Validation replays under (#428).
 *
 * The owning Assessment's **current** dimension weights are used at replay time
 * (Deliverable / Prompting / Token Efficiency). A Question with no owning
 * Assessment, or an owning Assessment that cannot be resolved or whose weights
 * are not a valid split, falls back to the Question's stored weights with an
 * explicit reason. Answer-key Questions have no Validation and never reach here.
 */

import { getAssessmentWeights } from "./assessment-repository";
import { validateAssessmentWeights } from "./assessment-rules";
import {
  assessmentEffectiveWeights,
  parseDimensionWeights,
  questionFallbackEffectiveWeights,
  VALIDATION_WEIGHTS_INVALID_REASON,
  VALIDATION_WEIGHTS_NO_OWNER_REASON,
  VALIDATION_WEIGHTS_UNRESOLVED_REASON,
} from "./validation-weights";
import type { DimensionWeights, QuestionRecord, ValidationEffectiveWeights } from "./types";

export interface ResolveValidationEffectiveWeightsArgs {
  question: Pick<QuestionRecord, "ownerAssessmentId" | "dimensionWeights">;
  organizationId?: number | null;
  resolvedAt?: string;
  /** Test seam; defaults to the Organization-aware Assessment weight read. */
  lookupAssessment?: (
    assessmentId: number,
    organizationId?: number | null,
  ) => Promise<{ id: number; weights: DimensionWeights } | null>;
}

export async function resolveValidationEffectiveWeights(
  args: ResolveValidationEffectiveWeightsArgs,
): Promise<ValidationEffectiveWeights | null> {
  const resolvedAt = args.resolvedAt ?? new Date().toISOString();
  const questionWeights = parseDimensionWeights(args.question.dimensionWeights);
  const fallback = (reason: string): ValidationEffectiveWeights | null =>
    questionWeights ? questionFallbackEffectiveWeights(questionWeights, reason, resolvedAt) : null;

  const ownerAssessmentId = args.question.ownerAssessmentId ?? null;
  if (ownerAssessmentId === null) {
    return fallback(VALIDATION_WEIGHTS_NO_OWNER_REASON);
  }
  const lookup = args.lookupAssessment ?? getAssessmentWeights;
  const assessment = await lookup(ownerAssessmentId, args.organizationId);
  if (!assessment) {
    return fallback(VALIDATION_WEIGHTS_UNRESOLVED_REASON);
  }
  const assessmentWeights = parseDimensionWeights(assessment.weights);
  if (!assessmentWeights || !validateAssessmentWeights(assessmentWeights).ok) {
    return fallback(VALIDATION_WEIGHTS_INVALID_REASON);
  }
  return assessmentEffectiveWeights(assessment.id, assessmentWeights, resolvedAt);
}
