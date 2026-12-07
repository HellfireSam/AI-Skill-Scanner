/**
 * Pure display helpers for the Rubric Field table.
 *
 * The workbench is a client component, so the words a collapsed row shows live
 * here, free of React and of the database. The raw values stay untouched: the
 * expanded editor still reads and writes the exact stored `kind`, `target` and
 * `sourceRef`; these helpers only decide how they read to an Admin.
 */

import type { FieldKind, RubricElicitation } from "./types";

/** Reader-facing names for the stored `kind` values (#121). */
export const SCORING_TYPE_LABELS: Record<FieldKind, string> = {
  boolean: "Yes / No",
  count_at_least: "Count at least",
  count_at_most: "Count at most",
};

/** The Scoring type select, in the order the table offers it. */
export const SCORING_TYPES: readonly { value: FieldKind; label: string }[] = [
  { value: "boolean", label: SCORING_TYPE_LABELS.boolean },
  { value: "count_at_least", label: SCORING_TYPE_LABELS.count_at_least },
  { value: "count_at_most", label: SCORING_TYPE_LABELS.count_at_most },
];

/**
 * Reader-facing names for the stored `elicitation` values (#126). The stored
 * values do not change: only the words the Admin reads.
 */
export const RUBRIC_APPLIES_TO_LABELS: Record<RubricElicitation, string> = {
  required: "Every task",
  conditional: "When the task calls for it",
};

/** One field's **Applies to** wording; absent legacy values resolve to required. */
export function appliesToText(elicitation: RubricElicitation | null | undefined): string {
  return RUBRIC_APPLIES_TO_LABELS[elicitation ?? "required"];
}

/**
 * A Yes/No field has no meaningful numeric target: it is always stored as 1 so
 * the judge and every consumer keep the same shape. Count fields keep theirs.
 */
export function normaliseFieldTarget(kind: FieldKind, target: number): number {
  return kind === "boolean" ? 1 : target;
}

/** One row's Scoring type, e.g. "Yes / No", "Count ≥ 3", "Count ≤ 1". */
export function scoringTypeSummary(kind: FieldKind, target: number): string {
  if (kind === "boolean") return SCORING_TYPE_LABELS.boolean;
  const normalised = normaliseFieldTarget(kind, target);
  return kind === "count_at_least" ? `Count ≥ ${normalised}` : `Count ≤ ${normalised}`;
}

// ---------------------------------------------------------------------------
// Source references in plain words
// ---------------------------------------------------------------------------

type FourDGroup = "Description" | "Delegation" | "Discernment" | "Diligence";

const FOUR_D_REFERENCE = /^4d-indicators@\d{4}#(.+)$/i;

/** The fixed 24-indicator inventory: 1–8 / 9–15 / 16–20 / 21–24. */
function fourDGroupOfIndicator(indicator: number): FourDGroup | null {
  if (indicator >= 1 && indicator <= 8) return "Description";
  if (indicator >= 9 && indicator <= 15) return "Delegation";
  if (indicator >= 16 && indicator <= 20) return "Discernment";
  if (indicator >= 21 && indicator <= 24) return "Diligence";
  return null;
}

function referenceNumber(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

/**
 * Map one `+`-separated source-reference part to words. A recognised reference
 * becomes "Anthropic's 4D Framework · <Group> #<n>"; a group of indicators maps
 * each indicator (a reference may cite several, and they can straddle groups) and
 * joins them with " + ". An unknown part falls back to its raw text, so
 * provenance is never invented.
 */
function sourceRefPartToText(rawPart: string): string {
  const part = rawPart.trim();
  if (part === "") return "";
  // A few stored references are wrapped in backticks (markdown heritage); the
  // words should not be, while the expanded editor keeps the stored text.
  const cleaned = part.replace(/^`+/, "").replace(/`+$/, "").trim();
  const lower = cleaned.toLowerCase();
  if (lower === "case-specific") return "This case's brief";
  if (lower === "self-designed") return "Self-designed";

  const match = FOUR_D_REFERENCE.exec(cleaned);
  if (!match) return part;
  const numbers = match[1]
    .split(",")
    .map((entry) => entry.trim().replace(/^#/, ""))
    .filter((entry) => entry !== "");
  if (numbers.length === 0) return part;
  const indicators = numbers.map(referenceNumber);
  if (indicators.some((indicator) => indicator === null)) return part;
  const words = indicators.map((indicator) => {
    const group = fourDGroupOfIndicator(indicator as number);
    return group === null ? null : `Anthropic's 4D Framework · ${group} #${indicator}`;
  });
  if (words.some((word) => word === null)) return part;
  return words.join(" + ");
}

/**
 * Render a stored source reference in plain words:
 * `4d-indicators@2025#9` → "Anthropic's 4D Framework · Delegation #9",
 * `case-specific` → "This case's brief", `self-designed` → "Self-designed";
 * combinations join with " + ". An unknown reference (or an indicator outside
 * 1–24) is returned raw.
 */
export function sourceRefText(sourceRef: string | null | undefined): string {
  const raw = (sourceRef ?? "").trim();
  if (raw === "") return "";
  return raw
    .split("+")
    .map(sourceRefPartToText)
    .filter((part) => part !== "")
    .join(" + ");
}
