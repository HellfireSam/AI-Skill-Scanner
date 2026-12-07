/**
 * The words behind a stored score (tickets #86, #90).
 *
 * A published score is only useful if its reader can answer two questions:
 * "why did I get this number?" and "what would full marks have needed?". This
 * module turns the stored `EvaluationResult` into that explanation without
 * recalculating or editing it: every figure is read from the frozen result, and
 * the arithmetic exposed here (weight shares, points earned and available) is a
 * read-only re-presentation of the same weighted average the score already uses.
 *
 * Pure and client-safe: the Evidence Plate's Scoring section and the
 * post-attempt result page both read the same explanation, so a field can never
 * be described one way on one surface and another way on the other.
 */

import { formatScore } from "./format";
import { bandOf, currentDimensions, displayWeightedTotal, nextBandFrom, round } from "./scoring";
import {
  type Dimension,
  type DimensionScore,
  type EvaluationResult,
  type FieldKind,
  type FieldResult,
  type ProficiencyBand,
} from "./types";

/**
 * How one rubric field's outcome reads.
 * - `full`: the field's score is 100.
 * - `partial`: the field earned some but not all of its points.
 * - `missed`: the field was judged and scored zero.
 * - `not_elicited`: the task gave no occasion; the field is excluded, never zero.
 * - `not_scored`: no judgement was recorded.
 */
export type FieldJudgementState = "full" | "partial" | "missed" | "not_elicited" | "not_scored";

export interface FieldExplanation {
  state: FieldJudgementState;
  /** The state as an interface word, never a raw token. */
  stateLabel: string;
  /** What was measured, in the field's own units: "3 of 5 required", "Present". */
  measurement: string;
  /** What a full-marks outcome requires of the examinee. */
  fullMarks: string;
  /** The field score as a display string: "33.3%" or "—". */
  scoreLabel: string;
  /** The field score as a number for a bar or colour, or null when not scored. */
  score: number | null;
}

export interface DimensionExplanation {
  dimension: Dimension;
  label: string;
  score: number | null;
  scoreLabel: string;
  /** The configured weight, e.g. 35. */
  weight: number;
  /** The normalised percentage of the total this dimension carries, e.g. 35. */
  weightShare: number;
  /** Points this dimension contributed to the weighted total. */
  pointsEarned: number;
  /** Points still available in this dimension. */
  pointsAvailable: number;
  /** How the dimension was measured, straight from the stored basis. */
  basis: string;
  /** What a full-marks outcome requires of the examinee. */
  fullMarks: string;
}

export interface NextBandGap {
  band: ProficiencyBand;
  pointsNeeded: number;
}

export interface ScoreExplanation {
  total: number | null;
  totalLabel: string;
  band: ProficiencyBand | null;
  /** One sentence explaining how the weighted total is produced. */
  howComputed: string;
  /** One sentence stating what full marks means for this result. */
  fullMarks: string;
  /** The dimensions that carry points, in result order. */
  dimensions: DimensionExplanation[];
  /** The dimensions that carry none (no score), with the reason in their basis. */
  excluded: DimensionExplanation[];
  /** Sum of the earned points across the applicable dimensions. */
  earned: number;
  /** Sum of the points still available across the applicable dimensions. */
  available: number;
  /** The score still needed to reach the next band, or null at the highest band. */
  nextBand: NextBandGap | null;
}

const STATE_LABEL: Record<FieldJudgementState, string> = {
  full: "Full marks",
  partial: "Partial",
  missed: "Missed",
  not_elicited: "Not elicited",
  not_scored: "Not scored",
};

const JUDGED_FULL_MARKS = "Every field meets its target.";
const TOKEN_EFFICIENCY_FULL_MARKS = "Stay inside the Session token limit.";

function resolvedGoalText(tokenGoal: number | null | undefined): string | null {
  return typeof tokenGoal === "number" && Number.isFinite(tokenGoal) && tokenGoal > 0
    ? tokenGoal.toLocaleString()
    : null;
}

function tokenEfficiencyFullMarks(tokenGoal: number | null | undefined): string {
  const goal = resolvedGoalText(tokenGoal);
  return goal === null ? TOKEN_EFFICIENCY_FULL_MARKS : `Use at most ${goal} goal tokens.`;
}

/** The full-marks sentence clause: states the goal when one is known. */
function tokenEfficiencySentence(tokenGoal: number | null | undefined): string {
  const goal = resolvedGoalText(tokenGoal);
  return goal === null
    ? "Token Efficiency stays inside the Session limit."
    : `Token Efficiency uses at most ${goal} goal tokens.`;
}

function fieldFullMarks(kind: FieldKind, target: number): string {
  if (kind === "boolean") return "Full marks: the behaviour is present.";
  if (kind === "count_at_least") {
    // A zero target is scored against an effective target of 1 (scoring.ts), so
    // "any count" would be a lie: zero scores 0 and one scores full marks.
    return target > 0 ? `Full marks: ${target} or more.` : "Full marks: at least one.";
  }
  return target > 0 ? `Full marks: ${target} or fewer.` : "Full marks: none found.";
}

function fieldMeasurement(field: FieldResult): string {
  const target = field.target;
  if (field.kind === "boolean") return field.value === true ? "Present" : "Absent";
  const value = typeof field.value === "number" ? field.value : 0;
  if (field.kind === "count_at_least") {
    return target > 0 ? `${value} of ${target} required` : `${value} counted`;
  }
  return target > 0 ? `${value} found, limit ${target}` : `${value} found (limit 0)`;
}

/** Explains one stored field result in the examinee's own terms. */
export function explainField(field: FieldResult): FieldExplanation {
  const base = {
    measurement: fieldMeasurement(field),
    fullMarks: fieldFullMarks(field.kind, field.target),
  };
  if (field.elicited === false) {
    return {
      ...base,
      state: "not_elicited",
      stateLabel: STATE_LABEL.not_elicited,
      measurement: "Not elicited",
      fullMarks: "Excluded from the score; the task gave no occasion.",
      scoreLabel: "—",
      score: null,
    };
  }
  if (field.score === null || field.score === undefined) {
    return {
      ...base,
      state: "not_scored",
      stateLabel: STATE_LABEL.not_scored,
      measurement: "No judgement recorded",
      scoreLabel: "—",
      score: null,
    };
  }
  const score = round(field.score);
  const state: FieldJudgementState = score >= 100 ? "full" : score > 0 ? "partial" : "missed";
  return {
    ...base,
    state,
    stateLabel: STATE_LABEL[state],
    scoreLabel: `${formatScore(score)}%`,
    score,
  };
}

/**
 * The options the Evidence Plate passes so its Scoring explanation states the
 * **Goal token usage** (ADR-0044). The examinee's live result page omits it: the
 * examinee surface never reads or reveals the scoring target.
 */
export interface ScoreExplanationOptions {
  /** The Goal token usage the Attempt was scored against, when known. */
  tokenGoal?: number | null;
}

function dimensionFullMarks(
  result: EvaluationResult,
  dimension: Dimension,
  options: ScoreExplanationOptions,
): string {
  if (dimension === "output") {
    return result.type === "multiple_choice" ? "Select exactly the correct options." : JUDGED_FULL_MARKS;
  }
  if (dimension === "prompt") return JUDGED_FULL_MARKS;
  return tokenEfficiencyFullMarks(options.tokenGoal);
}

function explainDimension(
  result: EvaluationResult,
  dimension: DimensionScore,
  appliedWeight: number,
  options: ScoreExplanationOptions,
): DimensionExplanation {
  // Keep the share and the points unrounded: the display rounds them once, and
  // the earned total must still reproduce the stored weighted total exactly.
  const weightShare = appliedWeight > 0 ? (dimension.weight / appliedWeight) * 100 : 0;
  const scored = dimension.score !== null;
  const points = scored ? ((dimension.score ?? 0) * weightShare) / 100 : 0;
  return {
    dimension: dimension.dimension,
    label: dimension.label,
    score: dimension.score,
    scoreLabel: formatScore(dimension.score),
    weight: dimension.weight,
    weightShare,
    pointsEarned: points,
    pointsAvailable: scored ? Math.max(0, weightShare - points) : 0,
    basis: dimension.basis,
    fullMarks: dimensionFullMarks(result, dimension.dimension, options),
  };
}

/**
 * Explains a stored result: how the weighted total was produced, what each
 * dimension contributed and still offers, and how far the next band is.
 *
 * `options.tokenGoal` states what Token Efficiency was measured against
 * (ADR-0044); omitting it keeps the legacy Session-limit wording.
 */
export function explainScore(
  result: EvaluationResult,
  options: ScoreExplanationOptions = {},
): ScoreExplanation {
  // Same applicability rule as weightedTotalFrom (scoring.ts): a dimension
  // contributes only when it is applicable and scored. Using a different rule
  // here could explain a total the score did not use. A legacy five-dimension
  // result is filtered to the three current dimensions first (ADR-0041).
  const dimensionsInModel = currentDimensions(result.dimensions);
  const applicable = dimensionsInModel.filter((dimension) => dimension.applicable && dimension.score !== null);
  const appliedWeight = applicable.reduce((sum, dimension) => sum + dimension.weight, 0);
  const dimensions = applicable.map((dimension) => explainDimension(result, dimension, appliedWeight, options));
  const excluded = dimensionsInModel
    .filter((dimension) => !dimension.applicable || dimension.score === null)
    .map((dimension) => explainDimension(result, dimension, appliedWeight, options));
  const total = displayWeightedTotal(result);
  const earned = round(dimensions.reduce((sum, dimension) => sum + dimension.pointsEarned, 0));
  const available = round(100 - earned);
  const judged = result.type !== "multiple_choice";
  return {
    total,
    totalLabel: formatScore(total),
    band: bandOf(total) ?? result.band,
    howComputed:
      "The weighted total is the average of the scored dimensions in proportion to their weights; each dimension is out of 100.",
    fullMarks: judged
      ? `Full marks is 100: every judged field meets its target and ${tokenEfficiencySentence(options.tokenGoal)}`
      : "Full marks is 100: select exactly the correct options.",
    dimensions,
    excluded,
    earned,
    available,
    nextBand: nextBandFrom(total),
  };
}
