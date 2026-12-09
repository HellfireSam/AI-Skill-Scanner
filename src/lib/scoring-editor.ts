/**
 * Pure logic behind the Scoring-tab authoring surface (#182).
 *
 * The workbench UI is a client component, so the allocation-ruler math and the
 * default-library copy/merge helpers live here, free of React and of the
 * database. They are covered by `test:scoring-editor`; the global 4D library's
 * competency grouping is in `rubric-library.ts`.
 *
 * Vocabulary: a **Dimension** is one of the three scoring envelope slots
 * (ADR-0041); the **applicable dimensions** of a Question Type are the ones it
 * scores. A **Rubric Field** belongs to the Deliverable (`output`) or Conversation
 * (`prompt`) dimension. Each `+` in the default library appends an independent
 * custom copy, never a linked default.
 */

import type { Dimension, DimensionWeights, FieldDimension } from "./types";

/** The sum of the applicable dimension weights. */
export function weightTotal(weights: DimensionWeights, dimensions: readonly Dimension[]): number {
  return dimensions.reduce((sum, dimension) => sum + (Number(weights[dimension]) || 0), 0);
}

/**
 * The allocation ruler's interactivity state (#221). The ruler only adjusts a
 * funded split: exactly 100 enables the drag boundaries and keyboard steps; any
 * other total greys the ruler out and states the current total until the typed
 * weights are corrected. Saving stays refused by the save seam either way.
 */
export interface WeightAllocation {
  /** The applicable dimensions' current total. */
  total: number;
  /** True only at exactly 100, when the ruler may adjust the allocation. */
  balanced: boolean;
}

export function weightAllocation(
  weights: DimensionWeights,
  dimensions: readonly Dimension[],
): WeightAllocation {
  const total = weightTotal(weights, dimensions);
  // Legacy decimal splits can sum to 100 with float noise; a tolerance keeps a
  // correctly funded split interactive without accepting 99.5 or 100.5.
  return { total, balanced: Math.abs(total - 100) < 1e-9 };
}

/**
 * Width percentages for the allocation bar. Stored weights normally total 100;
 * if a hand-edited configuration does not, the bar still renders proportionally
 * instead of overflowing. A zero total falls back to equal shares.
 */
export function displayWidths(weights: DimensionWeights, dimensions: readonly Dimension[]): number[] {
  if (dimensions.length === 0) return [];
  const total = weightTotal(weights, dimensions);
  if (total <= 0) return dimensions.map(() => 100 / dimensions.length);
  return dimensions.map((dimension) => ((Number(weights[dimension]) || 0) / total) * 100);
}

/**
 * Move the boundary between two adjacent applicable dimensions. Only that pair
 * changes, so the applicable total is preserved exactly; the moved value is
 * clamped to the pair's range and stepped in whole percentages. A legacy decimal
 * pair sum survives as the other side's value.
 */
export function moveWeightBoundary(
  weights: DimensionWeights,
  dimensions: readonly Dimension[],
  boundaryIndex: number,
  nextLeft: number,
): DimensionWeights {
  if (boundaryIndex < 0 || boundaryIndex >= dimensions.length - 1) return weights;
  const left = dimensions[boundaryIndex];
  const right = dimensions[boundaryIndex + 1];
  const leftValue = Number(weights[left]) || 0;
  const rightValue = Number(weights[right]) || 0;
  const pairSum = leftValue + rightValue;
  if (pairSum <= 0) return weights;
  // Keep the left side an integer in whole-percentage steps; a legacy decimal
  // pair sum survives on the right so the applicable total is exact.
  const target = Math.max(0, Math.min(Math.floor(pairSum), Math.round(nextLeft)));
  const next = { ...weights, [left]: target, [right]: pairSum - target };
  return next;
}

/** Keyboard adjustment: move a boundary by a relative percentage step. */
export function nudgeWeightBoundary(
  weights: DimensionWeights,
  dimensions: readonly Dimension[],
  boundaryIndex: number,
  delta: number,
): DimensionWeights {
  if (boundaryIndex < 0 || boundaryIndex >= dimensions.length - 1) return weights;
  const left = dimensions[boundaryIndex];
  return moveWeightBoundary(weights, dimensions, boundaryIndex, (Number(weights[left]) || 0) + delta);
}

/**
 * One Dimension definition box's percentage input (#182). The box authors the
 * Dimension's own weight, so a typed value is a whole percentage in 0–100; a
 * blank or malformed value reads as zero instead of NaN. Typing one box does not
 * redistribute the others: an unfunded split stays in the draft and the save
 * seam refuses it with the sum message, which is the one statement of the rule.
 */
export function parseDimensionWeight(raw: string | number): number {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** Write one typed Dimension weight, leaving every other Dimension untouched. */
export function setDimensionWeight(
  weights: DimensionWeights,
  dimension: Dimension,
  raw: string | number,
): DimensionWeights {
  return { ...weights, [dimension]: parseDimensionWeight(raw) };
}

/** Format a weight for display: `35`, `12.5` (never `35.0`). */
export function formatWeight(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(1)));
}

// ---------------------------------------------------------------------------
// Default library (#182)
// ---------------------------------------------------------------------------

/** The two judged dimensions, in the order the rubric groups render. */
export const JUDGED_DIMENSIONS: readonly FieldDimension[] = ["output", "prompt"];

/**
 * One click on a default's `+` (#182): an independent custom copy with **no
 * catalogue key**, so the save seam mints a fresh key for every add. There is no
 * linked default, no checked "already added" state and no duplicate guard: adding
 * the same default twice yields two ordinary fields. The authored defaults
 * (title, instruction, Scoring rule, target, weight, dimension, plain-word
 * provenance) travel with the copy.
 */
export function customFieldFromLibrary<T extends { key?: string }>(field: T): Omit<T, "key"> {
  const copy = { ...field };
  delete copy.key;
  return copy as Omit<T, "key">;
}

/**
 * Append library copies to the draft's Rubric Fields (#182). This is an append,
 * not a merge: every incoming field is kept so a re-added default stays an
 * independent field, and the caller never loses an authored copy.
 */
export function mergeLibraryFields<T>(current: readonly T[], incoming: readonly T[]): { fields: T[] } {
  return { fields: [...current, ...incoming] };
}
