import { fieldTargetError, isFieldKind, SCORING_RULES } from "./scoring-rules";
import {
  DIMENSION_LABELS,
  DIMENSIONS,
  isAnswerKeyQuestionType,
  type Dimension,
  type DimensionScore,
  type DimensionWeights,
  type EvaluationResult,
  type FieldJudgement,
  type FieldResult,
  type QuestionType,
  type RubricField,
  type TokenUsage,
} from "./types";

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function round(n: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Which scoring dimensions apply to a question type (ADR-0041, answer-key family #400). */
export function applicableDimensions(type: QuestionType): Dimension[] {
  // An answer-key Question scores its answer key in Deliverable only; there is no
  // agent output to judge and no token usage to measure.
  if (isAnswerKeyQuestionType(type)) return ["output"];
  // Open-Ended and Conversation both score the judged dimensions plus Token
  // Efficiency; a Conversation's `output` is the Deliverable and `prompt` the
  // Active-Path Turn behaviour (ADR-0036).
  return ["output", "prompt", "token_efficiency"];
}

/** Score a single rubric field value from 0 to 100. */
export function fieldScore(
  field: Pick<RubricField, "kind" | "target">,
  rawValue: number | boolean | null | undefined,
): number {
  if (rawValue === null || rawValue === undefined) return 0;
  // The curve is part of the canonical rule definition (scoring-rules.ts, #202):
  // adding a rule never needs a second switch here.
  return SCORING_RULES[field.kind].score(rawValue, field.target);
}

/**
 * True when a value earns the field's full marks under the deterministic curve
 * (#176). The judge protocol uses it to check the explicit no-action signal: a
 * field met in full carries `noAction`, a field short of its target carries a
 * tip. One rule, shared by the score and the judgement contract.
 */
export function fieldMeetsTarget(
  field: Pick<RubricField, "kind" | "target">,
  rawValue: number | boolean | null | undefined,
): boolean {
  return fieldScore(field, rawValue) === 100;
}

export function fieldResultsFor(
  fields: RubricField[],
  values: Record<string, FieldJudgement> | undefined,
  warnings: string[],
): FieldResult[] {
  return fields.map((field) => {
    const judgement = values?.[field.key];
    if (!judgement) {
      warnings.push(`No judgement returned for rubric field "${field.label}".`);
    }
    const value = judgement?.value ?? null;
    return {
      key: field.key,
      label: field.label,
      description: field.description,
      dimension: field.dimension,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      value,
      evidence: judgement?.evidence ?? NO_EVIDENCE_TEXT,
      score: judgement ? fieldScore(field, judgement.value) : null,
      ...(field.behaviour ? { behaviour: field.behaviour } : {}),
    };
  });
}

export function aggregateFields(
  fieldResults: FieldResult[],
  dimension: "output" | "prompt",
): { score: number | null; basis: string } {
  const relevant = fieldResults.filter((f) => f.dimension === dimension && f.score !== null);
  if (relevant.length === 0) {
    return { score: null, basis: "No rubric fields configured." };
  }
  const totalWeight = relevant.reduce((sum, f) => sum + f.weight, 0);
  if (totalWeight <= 0) return { score: null, basis: "Rubric field weights sum to zero." };
  const weighted = relevant.reduce((sum, f) => sum + (f.score ?? 0) * f.weight, 0) / totalWeight;
  return {
    score: round(weighted),
    basis: `${relevant.length} field${relevant.length === 1 ? "" : "s"} · weights sum to ${round(totalWeight, 2)}`,
  };
}

function countFields(fieldResults: FieldResult[]) {
  return {
    full: fieldResults.filter((f) => f.score === 100).length,
    partial: fieldResults.filter((f) => f.score !== null && f.score > 0 && f.score < 100).length,
    missed: fieldResults.filter((f) => f.score === 0).length,
  };
}

/**
 * The resolved token target Token Efficiency is scored against (ADR-0044).
 * `goalSessionTokens` is the budget; `goalRecorded` decides whether the stored
 * basis names the authored goal or keeps the historic Session-limit wording, so
 * a Question whose goal resolves to its limit behaves exactly as it did before.
 */
export interface TokenEfficiencyTarget {
  /** The resolved Goal token usage: the Token Efficiency scoring budget. */
  goalSessionTokens: number;
  /** The Session token limit the examinee surface measures against. */
  sessionTokenLimit: number;
  /** True when the Harness Profile records its own goal; false for the legacy fallback. */
  goalRecorded: boolean;
}

/**
 * Builds the Token Efficiency target a scoring path passes to
 * {@link tokenEfficiencyScore}: the resolved goal, the Session limit and whether
 * the goal was authored (which selects the basis wording).
 */
export function tokenEfficiencyTarget(args: {
  goalSessionTokens: number;
  sessionTokenLimit: number;
  goalRecorded: boolean;
}): TokenEfficiencyTarget {
  return {
    goalSessionTokens: args.goalSessionTokens,
    sessionTokenLimit: args.sessionTokenLimit,
    goalRecorded: args.goalRecorded,
  };
}

export function tokenEfficiencyScore(
  tokens: TokenUsage | null,
  budget: number,
  target?: TokenEfficiencyTarget,
): { score: number | null; basis: string } {
  if (!tokens || tokens.total <= 0) {
    return { score: null, basis: "No token usage reported." };
  }
  const ratio = budget > 0 ? tokens.total / budget : 1;
  const score = clamp(budget / Math.max(tokens.total, 1), 0, 1) * 100;
  // The basis names the target the score was measured against. A recorded goal is
  // named as the goal; without one the resolved budget is the Session limit, whose
  // historic wording keeps the committed parity oracle and seeded scores
  // byte-identical (ADR-0044 decision 5).
  const noun = target?.goalRecorded === true ? "goal tokens" : "Session tokens";
  return {
    score: round(score),
    basis: `${tokens.total.toLocaleString()} of ${budget.toLocaleString()} ${noun} (${round(ratio * 100, 0)}% used)`,
  };
}

export function dimensionEntry(
  dimension: Dimension,
  weight: number,
  score: number | null,
  basis: string,
  label: string = DIMENSION_LABELS[dimension],
): DimensionScore {
  return {
    dimension,
    label,
    score,
    weight,
    applicable: score !== null && weight > 0,
    basis,
  };
}

export function weightedTotalFrom(dimensions: DimensionScore[]): number | null {
  const applicable = dimensions.filter((d) => d.applicable && d.score !== null);
  if (applicable.length === 0) return null;
  const totalWeight = applicable.reduce((sum, d) => sum + d.weight, 0);
  if (totalWeight <= 0) return null;
  const total = applicable.reduce((sum, d) => sum + (d.score ?? 0) * d.weight, 0) / totalWeight;
  return round(total);
}

/**
 * The dimensions the current three-dimension model scores. A legacy stored
 * result can still carry `time_spent` / `execution_time`; display surfaces filter
 * those out so a retired axis is never shown or counted (ADR-0041).
 */
export function currentDimensions(dimensions: DimensionScore[]): DimensionScore[] {
  return dimensions.filter((entry) => (DIMENSIONS as readonly string[]).includes(entry.dimension));
}

/**
 * A stored result's total for display. A legacy five-dimension result keeps its
 * three surviving dimensions and the shown total is renormalised over them, so a
 * stored row can never present a total that mixes the two models.
 */
export function displayWeightedTotal(result: EvaluationResult): number | null {
  const dimensions = currentDimensions(result.dimensions);
  if (dimensions.length === result.dimensions.length) return result.weightedTotal;
  return weightedTotalFrom(dimensions);
}

/**
 * The stored placeholder a legacy field result carries when the judge returned
 * no evidence note. It is a data sentinel, not interface copy: the UI maps it to
 * an honest "no evidence recorded" line and fixtures never author it.
 */
export const NO_EVIDENCE_TEXT = "No evidence returned.";

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${round(seconds, 1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return `${minutes}m ${rest.toString().padStart(2, "0")}s`;
}

export function describeFields(fieldResults: FieldResult[]) {
  const counts = countFields(fieldResults);
  return `${counts.full} full · ${counts.partial} partial · ${counts.missed} missed`;
}

export function validateWeights(
  type: QuestionType,
  weights: DimensionWeights,
): { ok: boolean; error?: string } {
  const dims = applicableDimensions(type);
  // Every type has applicable dimensions now (ADR-0041): Multiple Choice one,
  // Open-Ended and Conversation all three.
  if (dims.length === 0) return { ok: true };
  const total = dims.reduce((sum, dim) => sum + (weights[dim] ?? 0), 0);
  if (total <= 0) return { ok: false, error: "Applicable dimension weights must sum to more than zero." };
  if (Math.abs(total - 100) > 0.01) {
    return { ok: false, error: `Applicable dimension weights must sum to 100 (currently ${round(total)}).` };
  }
  for (const dim of dims) {
    if ((weights[dim] ?? 0) < 0) return { ok: false, error: `${DIMENSION_LABELS[dim]} weight cannot be negative.` };
  }
  return { ok: true };
}

/** True when every field scored full marks (the retired Validation pass rule). */
export function allFieldsFullMarks(fields: FieldResult[]): boolean {
  return fields.every((field) => field.score === 100);
}

/**
 * The Reference Answer's score for one Validation replay (ADR-0025).
 *
 * A suggestive baseline, **not** a pass line: it is the weight-averaged score of
 * the rubric fields the judge returned, 0–100, or null when nothing was judged.
 * The execution gate is "replay completed and every field judged"; this number
 * exists so an operator can see the baseline move.
 *
 * When the resolved dimension weights are supplied (#428, ADR-0085), the
 * Reference Score aggregates each judged dimension from its per-field weights and
 * then combines Deliverable and Prompting by their dimension weights — the owning
 * Assessment's split. Token Efficiency stays outside the Reference Score
 * (ADR-0044): it is measured by the dimension roll-up, not the rubric-field
 * baseline. Without resolved weights the historical per-field weighting is kept
 * byte-identically for legacy reads and direct callers. When resolved weights are
 * supplied but no judged dimension carries positive weight, the result is unknown
 * (`null`): a zero-weight dimension never silently borrows the legacy average.
 */
export function referenceScoreOf(
  fields: FieldResult[],
  promptFields: FieldResult[],
  dimensionWeights?: DimensionWeights | null,
): number | null {
  if (dimensionWeights) {
    const judgedDimensions = (
      [
        { dimension: "output", fields },
        { dimension: "prompt", fields: promptFields },
      ] as const
    )
      .map((entry) => ({
        score: aggregateFields(entry.fields, entry.dimension).score,
        weight: dimensionWeights[entry.dimension] ?? 0,
      }))
      .filter((entry) => entry.score !== null && entry.weight > 0);
    const totalWeight = judgedDimensions.reduce((sum, entry) => sum + entry.weight, 0);
    if (judgedDimensions.length === 0 || totalWeight <= 0) return null;
    return round(
      judgedDimensions.reduce((sum, entry) => sum + (entry.score ?? 0) * entry.weight, 0) / totalWeight,
    );
  }
  const judged = [...fields, ...promptFields].filter((field) => field.score !== null);
  if (judged.length === 0) return null;
  const totalWeight = judged.reduce((sum, field) => sum + field.weight, 0);
  if (totalWeight <= 0) {
    return round(judged.reduce((sum, field) => sum + (field.score ?? 0), 0) / judged.length);
  }
  return round(judged.reduce((sum, field) => sum + (field.score ?? 0) * field.weight, 0) / totalWeight);
}

/** The Reference Score across every replayed Test Case, or null when none was scored. */
export function aggregateReferenceScore(scores: Array<number | null | undefined>): number | null {
  const present = scores.filter((score): score is number => typeof score === "number" && Number.isFinite(score));
  if (present.length === 0) return null;
  return round(present.reduce((sum, score) => sum + score, 0) / present.length);
}

/** True when every rubric field returned a judgement (the execution-certificate gate). */
export function allFieldsJudged(fields: FieldResult[]): boolean {
  return fields.every((field) => field.value !== null && field.score !== null);
}

/**
 * The Conversation instrument's authoring contract (ADR-0036, #59; #164). Every
 * configured field is required, so the contract no longer names an Applies-to
 * value: a configuration can reach the database through a rollback or a direct
 * write, so Ready re-checks the things the save-time parser enforces: a stable
 * non-empty key, a supported kind, a dimension the judged rubric can score, and a
 * valid dimension-weight total. Returns the first problem as a Not-Ready reason,
 * or null when the instrument is well formed.
 */
export function conversationInstrumentError(
  fields: RubricField[],
  dimensionWeights: DimensionWeights,
): string | null {
  const keys = new Set<string>();
  for (const field of fields) {
    if (field.key.trim() === "") return "A Conversation instrument field has no key — add a key before saving.";
    if (keys.has(field.key)) return `Two Conversation instrument fields share the key "${field.key}".`;
    keys.add(field.key);
    // The canonical rule definition owns which kinds exist and what a valid Target
    // Value is (#202/#203); Ready re-checks it because a rollback or direct write
    // can bypass the save parser.
    if (!isFieldKind(field.kind)) {
      return `Conversation instrument field "${field.key}" has an unsupported kind.`;
    }
    const targetProblem = fieldTargetError(field.kind, field.target);
    if (targetProblem !== null) {
      return `Conversation instrument field "${field.key}" has an invalid Target Value: ${targetProblem}`;
    }
    if (field.dimension !== "output" && field.dimension !== "prompt") {
      return `Conversation instrument field "${field.key}" is not in an applicable dimension (output or prompt).`;
    }
    if (!(field.weight > 0)) return `Conversation instrument field "${field.key}" must have a positive weight.`;
  }
  return validateWeights("conversation", dimensionWeights).ok
    ? null
    : (validateWeights("conversation", dimensionWeights).error ?? "Conversation dimension weights are invalid.");
}
