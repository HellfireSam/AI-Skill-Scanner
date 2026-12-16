/**
 * Pure display helpers for the Rubric Field table.
 *
 * The workbench is a client component, so the words a collapsed row shows live
 * here, free of React and of the database. The raw values stay untouched: the
 * expanded editor still reads and writes the exact stored `kind` and `target`;
 * these helpers only decide how they read to an Admin.
 */

import type { FieldKind } from "./types";
import {
  normaliseFieldTarget,
  SCORING_TYPE_LABELS,
  SCORING_TYPES,
  scoringRuleLabel,
} from "./scoring-rules";

// Re-exported for the workbench surfaces that already import them from here; the
// canonical definition and the option list live in `scoring-rules.ts` (#202).
export { normaliseFieldTarget, SCORING_TYPE_LABELS, SCORING_TYPES };

/**
 * The Session report's collapsed-row scoring rule (#180, relabelled by #205): the
 * stored kind in words followed by the authored target, e.g. "Full at target ·
 * target 3". The report prints the rule the assessor followed, so it spells the
 * kind out and keeps the target beside it; a Yes/No field has no target. This is
 * the report's wording, distinct from the workbench's compact "Count ≥ 3".
 */
export function fieldScoringRule(kind: FieldKind, target: number): string {
  if (kind === "boolean") return scoringRuleLabel(kind);
  return `${scoringRuleLabel(kind)} · target ${normaliseFieldTarget(kind, target)}`;
}
