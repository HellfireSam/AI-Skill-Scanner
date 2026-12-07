import {
  DIMENSION_LABELS,
  type Dimension,
  type DimensionScore,
  type DimensionWeights,
  type FieldJudgement,
  type FieldResult,
  type ProficiencyBand,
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

/** Which scoring dimensions apply to a question type. */
export function applicableDimensions(type: QuestionType): Dimension[] {
  if (type === "multiple_choice") return ["output", "time_spent"];
  // Conversation reuses the five-dimension envelope (ADR-0036): the two judged
  // dimensions score the Submission and the Active-Path Turn inputs, and the
  // other three are the engine's computed measurements.
  return ["output", "prompt", "token_efficiency", "time_spent", "execution_time"];
}

/** Score a single rubric field value from 0 to 100. */
export function fieldScore(field: RubricField, rawValue: number | boolean | null | undefined): number {
  if (rawValue === null || rawValue === undefined) return 0;
  switch (field.kind) {
    case "boolean":
      return rawValue === true || rawValue === 1 ? 100 : 0;
    case "count_at_least": {
      const target = field.target > 0 ? field.target : 1;
      const value = Number(rawValue) || 0;
      return clamp(value / target, 0, 1) * 100;
    }
    case "count_at_most": {
      const target = Math.max(field.target, 0);
      const value = Number(rawValue) || 0;
      if (value <= target) return 100;
      // Each occurrence above target costs 25 points, floored at 0.
      return Math.max(0, 100 - 25 * (value - target));
    }
    default:
      return 0;
  }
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

export function tokenEfficiencyScore(
  tokens: TokenUsage | null,
  budget: number,
): { score: number | null; basis: string } {
  if (!tokens || tokens.total <= 0) {
    return { score: null, basis: "No token usage reported." };
  }
  const ratio = budget > 0 ? tokens.total / budget : 1;
  const score = clamp(budget / Math.max(tokens.total, 1), 0, 1) * 100;
  return {
    score: round(score),
    basis: `${tokens.total.toLocaleString()} of ${budget.toLocaleString()} Session tokens (${round(ratio * 100, 0)}% used)`,
  };
}

export function timeSpentScore(
  timeSpentMs: number,
  timeLimitSeconds: number,
): { score: number | null; basis: string } {
  const limitMs = timeLimitSeconds * 1000;
  if (limitMs <= 0) return { score: null, basis: "No time limit configured." };
  const ratio = clamp(timeSpentMs / limitMs, 0, 1);
  // Full marks at or below half the limit, falling linearly to zero at the limit.
  const score = clamp(2 * (1 - ratio), 0, 1) * 100;
  return {
    score: round(score),
    basis: `${formatDuration(timeSpentMs)} spent of a ${formatDuration(limitMs)} limit`,
  };
}

export function executionTimeScore(
  agentDurationMs: number | null,
  executionBudgetMs: number,
): { score: number | null; basis: string } {
  if (agentDurationMs === null || executionBudgetMs <= 0) {
    return { score: null, basis: "No execution timing reported." };
  }
  const ratio = clamp(agentDurationMs / executionBudgetMs, 0, 1);
  const score = clamp(2 * (1 - ratio), 0, 1) * 100;
  return {
    score: round(score),
    basis: `Agent ran in ${formatDuration(agentDurationMs)} against a ${formatDuration(executionBudgetMs)} budget`,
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

/** The band threshold the product's scale starts each band at. */
export const BAND_THRESHOLDS: Record<ProficiencyBand, number> = {
  Developing: 0,
  Proficient: 60,
  Advanced: 80,
};

export function bandOf(total: number | null): ProficiencyBand | null {
  if (total === null) return null;
  if (total >= BAND_THRESHOLDS.Advanced) return "Advanced";
  if (total >= BAND_THRESHOLDS.Proficient) return "Proficient";
  return "Developing";
}

/**
 * The band above the stored total, with the points still needed to reach it, or
 * null when the result is already in the highest band. Sharing the thresholds
 * with `bandOf` keeps the explanation from drifting away from the stored band.
 */
export function nextBandFrom(total: number | null): { band: ProficiencyBand; pointsNeeded: number } | null {
  if (total === null) return null;
  if (total < BAND_THRESHOLDS.Proficient) {
    return { band: "Proficient", pointsNeeded: round(BAND_THRESHOLDS.Proficient - total) };
  }
  if (total < BAND_THRESHOLDS.Advanced) {
    return { band: "Advanced", pointsNeeded: round(BAND_THRESHOLDS.Advanced - total) };
  }
  return null;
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
  // Every type now has applicable dimensions: Multiple Choice two, Conversation
  // and Open-Ended the five-dimension envelope (ADR-0036).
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
 */
export function referenceScoreOf(fields: FieldResult[], promptFields: FieldResult[]): number | null {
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
 * The Conversation instrument's authoring contract (ADR-0036, #59). A
 * configuration can reach the database through a rollback or a direct write, so
 * Ready re-checks the things the save-time parser enforces: a stable non-empty
 * key, a supported kind, a dimension the judged rubric can score, and a valid
 * dimension-weight total. Returns the first problem as a Not-Ready reason, or
 * null when the instrument is well formed.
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
    if (field.kind !== "boolean" && field.kind !== "count_at_least" && field.kind !== "count_at_most") {
      return `Conversation instrument field "${field.key}" has an unsupported kind.`;
    }
    if (field.dimension !== "output" && field.dimension !== "prompt") {
      return `Conversation instrument field "${field.key}" is not in an applicable dimension (output or prompt).`;
    }
    if (field.elicitation !== "required" && field.elicitation !== "conditional") {
      return `Conversation instrument field "${field.key}" must be marked required or conditional.`;
    }
    if (!(field.weight > 0)) return `Conversation instrument field "${field.key}" must have a positive weight.`;
  }
  return validateWeights("conversation", dimensionWeights).ok
    ? null
    : (validateWeights("conversation", dimensionWeights).error ?? "Conversation dimension weights are invalid.");
}
