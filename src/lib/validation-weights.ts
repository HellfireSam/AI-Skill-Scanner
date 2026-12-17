/**
 * Effective Validation dimension weights (#428, ADR-0085).
 *
 * Validation computes its Reference Score and dimension roll-up from the owning
 * Assessment's current dimension weights at replay time. The weights and their
 * source are stored on the Validation record so the certificate explains itself;
 * a legacy record stored before this addition reads with the Question's recorded
 * weights (`legacy: true`) or as unknown, never a fabricated Assessment set.
 *
 * This module is pure so the read, stale-marker and display seams are unit
 * testable without a database; `validation-resolve.ts` owns the async lookup.
 */

import { round } from "./scoring";
import {
  DIMENSION_LABELS,
  type DimensionWeights,
  type ValidationEffectiveWeights,
  type ValidationWeightsSource,
} from "./types";

/** The explicit reason a Question without an owning Assessment falls back. */
export const VALIDATION_WEIGHTS_NO_OWNER_REASON =
  "The Question has no owning Assessment; the Question's stored weights are used.";

/** The explicit reason an owning Assessment id could not be resolved. */
export const VALIDATION_WEIGHTS_UNRESOLVED_REASON =
  "The owning Assessment could not be resolved; the Question's stored weights are used.";

/** The explicit reason an owning Assessment's weights are not a valid split. */
export const VALIDATION_WEIGHTS_INVALID_REASON =
  "The owning Assessment's weights are incomplete; the Question's stored weights are used.";

/** The explicit reason a legacy record shows the Question's recorded weights. */
export const VALIDATION_WEIGHTS_LEGACY_REASON =
  "Stored before Validation recorded its effective weights; showing the Question's recorded weights.";

const DIMENSION_KEYS = ["output", "prompt", "token_efficiency"] as const;

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Parse a DimensionWeights envelope from JSON text or an object; null when malformed. */
export function parseDimensionWeights(raw: unknown): DimensionWeights | null {
  let candidate = raw;
  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (candidate === null || typeof candidate !== "object") return null;
  const record = candidate as Record<string, unknown>;
  const output = finiteNumber(record.output);
  const prompt = finiteNumber(record.prompt);
  const tokenEfficiency = finiteNumber(record.token_efficiency);
  if (output === null || prompt === null || tokenEfficiency === null) return null;
  return { output, prompt, token_efficiency: tokenEfficiency };
}

/** Parse a stored `effective_weights_json` column; null when absent or malformed. */
export function parseEffectiveWeightsJson(
  raw: string | null | undefined,
): ValidationEffectiveWeights | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ValidationEffectiveWeights> | null;
    if (parsed === null || typeof parsed !== "object") return null;
    const weights = parseDimensionWeights(parsed.weights);
    if (!weights) return null;
    const source: ValidationWeightsSource = parsed.source === "assessment" ? "assessment" : "question";
    return {
      weights,
      source,
      assessmentId: finiteNumber(parsed.assessmentId),
      reason: typeof parsed.reason === "string" ? parsed.reason : null,
      resolvedAt: typeof parsed.resolvedAt === "string" ? parsed.resolvedAt : null,
      ...(parsed.legacy === true ? { legacy: true } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * The read-time effective weights for a legacy Validation row with no stored
 * effective weights: the Question's recorded weights, marked legacy. Returns
 * null when no recorded weights exist — the surface renders a clear unknown
 * rather than inventing a set.
 */
export function legacyEffectiveWeights(
  questionWeights: string | DimensionWeights | null | undefined,
): ValidationEffectiveWeights | null {
  const weights = parseDimensionWeights(questionWeights);
  if (!weights) return null;
  return {
    weights,
    source: "question",
    assessmentId: null,
    reason: VALIDATION_WEIGHTS_LEGACY_REASON,
    resolvedAt: null,
    legacy: true,
  };
}

/** The effective weights resolved from the owning Assessment at replay time. */
export function assessmentEffectiveWeights(
  assessmentId: number,
  weights: DimensionWeights,
  resolvedAt: string,
): ValidationEffectiveWeights {
  return {
    weights: { ...weights },
    source: "assessment",
    assessmentId,
    reason: null,
    resolvedAt,
  };
}

/** The effective weights resolved from the Question's stored fallback weights. */
export function questionFallbackEffectiveWeights(
  weights: DimensionWeights,
  reason: string,
  resolvedAt: string,
): ValidationEffectiveWeights {
  return {
    weights: { ...weights },
    source: "question",
    assessmentId: null,
    reason,
    resolvedAt,
  };
}

/** Structural equality for two dimension-weight splits. */
export function dimensionWeightsEqual(
  left: DimensionWeights | null | undefined,
  right: DimensionWeights | null | undefined,
): boolean {
  if (!left || !right) return false;
  return DIMENSION_KEYS.every((key) => left[key] === right[key]);
}

/**
 * True when the owning Assessment's current weights differ from the weights the
 * stored Validation used (#428). Returns false when either side is unknown, so a
 * legacy record with no resolvable weights never claims drift it cannot prove.
 */
export function validationWeightsStale(
  effective: ValidationEffectiveWeights | null | undefined,
  currentAssessmentWeights: DimensionWeights | null | undefined,
): boolean {
  if (!effective || !currentAssessmentWeights) return false;
  return !dimensionWeightsEqual(effective.weights, currentAssessmentWeights);
}

function weightPercent(value: number): string {
  return Number.isInteger(value) ? String(value) : String(round(value, 2));
}

/** One-line weight split in the product's dimension labels. */
export function validationWeightsLabel(weights: DimensionWeights): string {
  return DIMENSION_KEYS.map(
    (key) => `${DIMENSION_LABELS[key]} ${weightPercent(weights[key])}%`,
  ).join(" · ");
}

/** The short source label the Validation rail and Replay log print. */
export function validationWeightsSourceLabel(effective: ValidationEffectiveWeights): string {
  if (effective.legacy === true) return "Question weights (recorded)";
  return effective.source === "assessment" ? "Owning Assessment" : "Question weights (fallback)";
}
