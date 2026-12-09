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
 * Pure and client-safe: the Session report's Scoring section and the
 * post-attempt result page both read the same explanation, so a field can never
 * be described one way on one surface and another way on the other.
 */

import { formatScore } from "./format";
import { currentDimensions, displayWeightedTotal, round } from "./scoring";
import {
  type Dimension,
  type DimensionScore,
  type EvaluationResult,
  type FieldKind,
  type FieldResult,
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

export interface ScoreExplanation {
  total: number | null;
  totalLabel: string;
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
  return goal === null ? TOKEN_EFFICIENCY_FULL_MARKS : `Use at most ${goal} target tokens.`;
}

/** The full-marks sentence clause: states the goal when one is known. */
function tokenEfficiencySentence(tokenGoal: number | null | undefined): string {
  const goal = resolvedGoalText(tokenGoal);
  return goal === null
    ? "Token Efficiency stays inside the Session limit."
    : `Token Efficiency uses at most ${goal} target tokens.`;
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
 * The options the Session report passes so its Scoring explanation states the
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
 * Explains a stored result: how the weighted total was produced, and what each
 * dimension contributed and still offers.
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
    howComputed:
      "The weighted total is the average of the scored dimensions in proportion to their weights; each dimension is out of 100.",
    fullMarks: judged
      ? `Full marks is 100: every judged field meets its target and ${tokenEfficiencySentence(options.tokenGoal)}`
      : "Full marks is 100: select exactly the correct options.",
    dimensions,
    excluded,
    earned,
    available,
  };
}

/**
 * The Session report's score table (ticket #178).
 *
 * The report explains a score as a measured result rather than a lecture: a hero
 * total out of 100 and one three-column row per dimension — Dimension, Weight,
 * Weighted Score. The report needs a narrower presentation than the examinee's
 * result view (which keeps the fuller `ScoreSummary`), so the split lives here:
 * both audiences read the same stored scores and weights, and neither can invent
 * a figure the frozen result did not record.
 */
export interface ReportScoreRow {
  dimension: Dimension;
  label: string;
  /** The faint sub-line under the label: "8 fields" / "360 of 20,000 goal tokens". */
  detail: string | null;
  /** The applied weight share as printed, e.g. "45%". */
  weightLabel: string;
  /** The weighted contribution as printed, e.g. "14.1". */
  weightedLabel: string;
  /** The dimension weight the contribution is out of, e.g. "45". */
  weightedOutOfLabel: string;
  /** The applied weight share, unrounded, for exact totals. */
  share: number;
  /** The weighted contribution, unrounded, for exact totals. */
  points: number;
}

export interface ReportScorePresentation {
  totalLabel: string;
  /** The totals row's Weight cell: "100%". */
  totalWeightLabel: string;
  /** The totals row's Weighted Score denominator: "100". */
  totalOutOfLabel: string;
  rows: ReportScoreRow[];
}

/**
 * How many recorded fields the task did not occasion. A not-elicited field is
 * excluded from its dimension, never scored as zero; every score surface states
 * the same count.
 */
export function countNotElicited(result: EvaluationResult): number {
  return [...result.fieldResults, ...result.promptFieldResults].filter((field) => field.elicited === false).length;
}

function fieldCountDetail(count: number): string {
  return `${count.toLocaleString()} field${count === 1 ? "" : "s"}`;
}

/**
 * The dimension cell's faint sub-line. A judged dimension prints its field count;
 * Token Efficiency prints the measured tokens against the goal it was scored with
 * (ADR-0044). When neither is known the stored basis is the honest fallback — a
 * fieldless Multiple Choice dimension, for example, names its answer-key rule.
 */
function reportDetail(
  result: EvaluationResult,
  explanation: DimensionExplanation,
  options: ScoreExplanationOptions,
): string | null {
  // Count only the fields that produced the dimension score: a field the task did
  // not occasion (or the judge did not score) is excluded from the aggregate, so
  // the sub-line must not claim it contributed.
  if (explanation.dimension === "output") {
    const scored = result.fieldResults.filter((field) => field.score !== null).length;
    if (scored > 0) return fieldCountDetail(scored);
  }
  if (explanation.dimension === "prompt") {
    const scored = result.promptFieldResults.filter((field) => field.score !== null).length;
    if (scored > 0) return fieldCountDetail(scored);
  }
  if (explanation.dimension === "token_efficiency") {
    const goal = resolvedGoalText(options.tokenGoal);
    const used = result.tokens?.total;
    if (goal !== null && typeof used === "number" && Number.isFinite(used)) {
      return `${used.toLocaleString()} of ${goal} target tokens`;
    }
  }
  const basis = explanation.basis.trim();
  return basis === "" ? null : basis;
}

/**
 * The report presentation of a stored score: the hero total, its three-column
 * dimension table and totals row. Every figure comes from the same stored
 * dimension scores and weights the total was computed from, so the weighted
 * contributions always add back to the printed total.
 */
export function explainReportScore(
  result: EvaluationResult,
  options: ScoreExplanationOptions = {},
): ReportScorePresentation {
  const explanation = explainScore(result, options);
  const rows: ReportScoreRow[] = explanation.dimensions.map((dimension) => ({
    dimension: dimension.dimension,
    label: dimension.label,
    detail: reportDetail(result, dimension, options),
    weightLabel: `${formatScore(dimension.weightShare)}%`,
    weightedLabel: formatScore(dimension.pointsEarned),
    weightedOutOfLabel: formatScore(dimension.weightShare),
    share: dimension.weightShare,
    points: dimension.pointsEarned,
  }));
  const totalShare = round(rows.reduce((sum, row) => sum + row.share, 0));
  return {
    totalLabel: explanation.totalLabel,
    totalWeightLabel: `${formatScore(totalShare)}%`,
    totalOutOfLabel: formatScore(totalShare),
    rows,
  };
}
