/**
 * Pure display helpers for the Rubric Field table.
 *
 * The workbench is a client component, so the words a collapsed row shows live
 * here, free of React and of the database. The raw values stay untouched: the
 * expanded editor still reads and writes the exact stored `kind`, `target` and
 * `sourceRef`; these helpers only decide how they read to an Admin.
 */

import type { FieldKind } from "./types";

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
// Source references in plain words (#166)
// ---------------------------------------------------------------------------

type FourDGroup = "Description" | "Delegation" | "Discernment" | "Diligence";

/**
 * A source reference is stored and displayed in plain words now (#166):
 * "Anthropic's 4D Framework · Delegation #9", "This case's brief",
 * "Self-designed", or those joined with " + " for combined provenance. The
 * machine-tag forms the pilot data used to store are legacy: they are still
 * resolved here so a historical value or an old configuration snapshot always
 * reads in words and is never shown raw.
 */
const FOUR_D_LEGACY_REFERENCE = /^4d-indicators@\d{4}#(.+)$/i;
const FOUR_D_PLAIN_REFERENCE =
  /^Anthropic's 4D Framework\s*·\s*(Description|Delegation|Discernment|Diligence)\s*#(\d+)$/i;

const CASE_SPECIFIC_WORDS = "This case's brief";
const SELF_DESIGNED_WORDS = "Self-designed";

/** The fixed 24-indicator inventory: 1–8 / 9–15 / 16–20 / 21–24. */
function fourDGroupOfIndicator(indicator: number): FourDGroup | null {
  if (indicator >= 1 && indicator <= 8) return "Description";
  if (indicator >= 9 && indicator <= 15) return "Delegation";
  if (indicator >= 16 && indicator <= 20) return "Discernment";
  if (indicator >= 21 && indicator <= 24) return "Diligence";
  return null;
}

/** The canonical plain words for one 4D indicator, e.g. "… · Delegation #9". */
function fourDWords(indicator: number): string | null {
  const group = fourDGroupOfIndicator(indicator);
  return group === null ? null : `Anthropic's 4D Framework · ${group} #${indicator}`;
}

function referenceNumber(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

/**
 * Map one `+`-separated source-reference part to words. A recognised reference
 * becomes "Anthropic's 4D Framework · <Group> #<n>"; a group of indicators maps
 * each indicator (a reference may cite several, and they can straddle groups) and
 * joins them with " + ". The already-plain forms resolve to their canonical
 * wording, so a stored plain-word value round-trips unchanged. An unknown part
 * falls back to its raw text, so provenance is never invented.
 */
function sourceRefPartToText(rawPart: string): string {
  const part = rawPart.trim();
  if (part === "") return "";
  // A few historical stored references are wrapped in backticks (markdown
  // heritage); the words should not be, while the expanded editor keeps the
  // stored text.
  const cleaned = part.replace(/^`+/, "").replace(/`+$/, "").trim();
  const lower = cleaned.toLowerCase();
  if (lower === "case-specific" || lower === CASE_SPECIFIC_WORDS.toLowerCase()) return CASE_SPECIFIC_WORDS;
  if (lower === "self-designed" || lower === SELF_DESIGNED_WORDS.toLowerCase()) return SELF_DESIGNED_WORDS;

  // The current stored form (#166): plain words, optionally already a single
  // joined part. Resolving it makes the helper idempotent.
  const plain = FOUR_D_PLAIN_REFERENCE.exec(cleaned);
  if (plain) {
    const group = plain[1][0].toUpperCase() + plain[1].slice(1).toLowerCase();
    return `Anthropic's 4D Framework · ${group} #${plain[2]}`;
  }

  // The legacy stored form: `4d-indicators@<year>#<n>[,<n>…]`.
  const match = FOUR_D_LEGACY_REFERENCE.exec(cleaned);
  if (!match) return part;
  const numbers = match[1]
    .split(",")
    .map((entry) => entry.trim().replace(/^#/, ""))
    .filter((entry) => entry !== "");
  if (numbers.length === 0) return part;
  const indicators = numbers.map(referenceNumber);
  if (indicators.some((indicator) => indicator === null)) return part;
  const words = indicators.map((indicator) => fourDWords(indicator as number));
  if (words.some((word) => word === null)) return part;
  return words.join(" + ");
}

/**
 * Render a source reference in plain words (#166):
 * `4d-indicators@2025#9` → "Anthropic's 4D Framework · Delegation #9",
 * `case-specific` → "This case's brief", `self-designed` → "Self-designed";
 * combinations join with " + ". The current stored forms (plain words, alone or
 * joined) read as themselves. An unknown reference (or an indicator outside
 * 1–24) is returned raw, because inventing provenance would be worse than a
 * legacy tag. The helper is pure and safe on the client.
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

/**
 * The stored form of a source reference (#166): the same plain words shown to an
 * Admin. Used when loading a legacy stored value into the editable field, so a
 * save migrates it; also used to write the committed instruments.
 */
export function normaliseSourceRef(sourceRef: string | null | undefined): string | null {
  const words = sourceRefText(sourceRef);
  return words === "" ? null : words;
}
