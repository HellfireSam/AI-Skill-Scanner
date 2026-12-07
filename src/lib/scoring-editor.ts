/**
 * Pure logic behind the Scoring-tab authoring surface.
 *
 * The workbench UI is a client component, so the allocation-ruler math and the
 * documented instrument-library grouping/merge live here, free of React and of
 * the database. They are covered by `test:scoring-editor`.
 *
 * Vocabulary: a **Dimension** is one of the three scoring envelope slots
 * (ADR-0041); the **applicable dimensions** of a Question Type are the ones it
 * scores. A **Rubric Field** belongs to the Output or Prompt dimension. The
 * **4D group** of a Conversation field is derived from the pinned Anthropic
 * indicator number in its source reference; the ranges are fixed by the
 * 24-indicator inventory (`docs/research/conversation-assessment.md` §2.4).
 */

import type { Dimension, DimensionWeights, FieldDimension, QuestionType } from "./types";

/** The sum of the applicable dimension weights. */
export function weightTotal(weights: DimensionWeights, dimensions: readonly Dimension[]): number {
  return dimensions.reduce((sum, dimension) => sum + (Number(weights[dimension]) || 0), 0);
}

/**
 * Width percentages for the allocation bar. Stored weights normally total 100;
 * if a legacy or hand-edited configuration does not, the bar still renders
 * proportionally instead of overflowing. A zero total falls back to equal shares.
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
 * Rescale the applicable Dimensions back to exactly 100, preserving their
 * proportions. A stored total that is not 100 (a legacy/hand-edited value) would
 * otherwise be unsaveable now that typed weight inputs are retired; the Scoring
 * tab offers this as "Balance to 100". The all-zero envelope falls back to equal
 * shares.
 */
export function normaliseWeightTotal(
  weights: DimensionWeights,
  dimensions: readonly Dimension[],
): DimensionWeights {
  if (dimensions.length === 0) return weights;
  const total = weightTotal(weights, dimensions);
  const next: DimensionWeights = { ...weights };
  if (total <= 0) {
    const base = Math.floor(100 / dimensions.length);
    dimensions.forEach((dimension, index) => {
      next[dimension] = index === dimensions.length - 1 ? 100 - base * (dimensions.length - 1) : base;
    });
    return next;
  }
  let assigned = 0;
  dimensions.forEach((dimension, index) => {
    if (index === dimensions.length - 1) {
      next[dimension] = Math.max(0, Number((100 - assigned).toFixed(2)));
      return;
    }
    const value = Math.round(((Number(weights[dimension]) || 0) / total) * 100);
    next[dimension] = value;
    assigned += value;
  });
  return next;
}

/** Format a weight for display: `35`, `12.5` (never `35.0`). */
export function formatWeight(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(1)));
}

// ---------------------------------------------------------------------------
// Documented instrument library
// ---------------------------------------------------------------------------

export type FourDGroup = "Description" | "Delegation" | "Discernment" | "Diligence";

export type InstrumentGroup = FourDGroup | "Case-specific" | "Prompt elements";

export interface GroupableField {
  key?: string;
  dimension: FieldDimension;
  sourceRef?: string | null;
}

export interface InstrumentGroupSpec<T extends GroupableField> {
  key: InstrumentGroup;
  blurb: string;
  fields: T[];
}

export const FOUR_D_GROUPS: { key: FourDGroup; blurb: string }[] = [
  { key: "Description", blurb: "How the prompt describes the work" },
  { key: "Delegation", blurb: "How the examinee scopes, splits and directs the work" },
  { key: "Discernment", blurb: "How the examinee evaluates what the agent produces" },
  { key: "Diligence", blurb: "How the examinee accounts for what is submitted" },
];

const CASE_SPECIFIC_GROUP = { key: "Case-specific" as const, blurb: "Deliverable checks authored for this task" };
const PROMPT_GROUP = { key: "Prompt elements" as const, blurb: "The default prompt elements the pipeline judges" };

/**
 * Derive the 4D group from a pinned source reference. The 24-indicator inventory
 * numbers Description 1–8, Delegation 9–15, Discernment 16–20, Diligence 21–24; a
 * field citing several indicators groups by its first, and a field with no
 * indicator number is a case-specific Deliverable check.
 */
export function fourDGroupOf(sourceRef: string | null | undefined): InstrumentGroup {
  if (!sourceRef) return "Case-specific";
  const match = /#(\d+)/.exec(sourceRef);
  if (!match) return "Case-specific";
  const indicator = Number(match[1]);
  if (indicator >= 1 && indicator <= 8) return "Description";
  if (indicator >= 9 && indicator <= 15) return "Delegation";
  if (indicator >= 16 && indicator <= 20) return "Discernment";
  if (indicator >= 21 && indicator <= 24) return "Diligence";
  return "Case-specific";
}

/** Group a documented catalogue for the library dialog, in display order. */
export function groupInstrumentFields<T extends GroupableField>(
  fields: readonly T[],
  type: QuestionType,
): InstrumentGroupSpec<T>[] {
  if (type === "open_ended") {
    return [{ ...PROMPT_GROUP, fields: [...fields] }];
  }
  const groups: InstrumentGroupSpec<T>[] = FOUR_D_GROUPS.map((group) => ({
    ...group,
    fields: fields.filter((field) => fourDGroupOf(field.sourceRef) === group.key),
  }));
  const caseSpecific = fields.filter((field) => !FOUR_D_GROUPS.some((group) => group.key === fourDGroupOf(field.sourceRef)));
  if (caseSpecific.length > 0) groups.push({ ...CASE_SPECIFIC_GROUP, fields: caseSpecific });
  return groups.filter((group) => group.fields.length > 0);
}

/**
 * Append catalogue fields to the current Rubric Fields without duplicating a
 * key. Removal + re-add therefore restores the same key (the server treats the
 * key as the immutable evidence link). Fields without a key are skipped: the
 * library only carries authored catalogue entries, which always have one.
 */
export function mergeLibraryFields<T extends { key?: string }>(
  current: readonly T[],
  incoming: readonly T[],
): { fields: T[]; added: string[]; skipped: string[] } {
  const present = new Set(current.map((field) => field.key).filter((key): key is string => Boolean(key)));
  const added: string[] = [];
  const skipped: string[] = [];
  const next = [...current];
  for (const field of incoming) {
    const key = field.key;
    if (!key || present.has(key)) {
      if (key) skipped.push(key);
      continue;
    }
    present.add(key);
    added.push(key);
    next.push(field);
  }
  return { fields: next, added, skipped };
}
