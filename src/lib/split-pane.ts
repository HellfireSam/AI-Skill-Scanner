/**
 * Pure maths behind the resizable split panes (Exam Question UI).
 *
 * The Question take surface (Materials | Response) and the Conversation chat
 * surface (case-file rail | transcript) both let the examinee or admin move the
 * divider. The pointer, keyboard and persistence rules are identical; only the
 * unit differs — the single-turn split stores a fraction of the container width,
 * the chat rail stores a pixel width. Keeping the arithmetic here means both
 * surfaces share one contract and the tests can prove it without a browser.
 */

/** Which unit a split value is measured in. */
export type SplitUnit = "fraction" | "pixels";

/**
 * Which edge of the container the resizable pane is anchored to. The single-turn
 * Materials panel and the Conversation brief rail grow from the left; the
 * Conversation chat column sits on the right and grows leftwards, so its value
 * is measured from the container's right edge.
 */
export type SplitAnchor = "start" | "end";

export interface SplitBounds {
  min: number;
  max: number;
  defaultValue: number;
}

/**
 * Clamps a candidate split value to the bounds. Non-finite input falls back to
 * the minimum: a corrupted stored value must never collapse a pane.
 */
export function clampSplitValue(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Maps a pointer position to a split value. `grabOffset` is the distance between
 * the pointer and the pane edge when the drag began, so the divider does not jump
 * on pointer-down; it defaults to zero for a plain "follow the pointer" call.
 * With `anchor: "end"` the measured pane is on the right edge, so the value is
 * the distance from the pointer to the container's right edge.
 */
export function splitValueFromPointer(args: {
  pointerX: number;
  containerLeft: number;
  containerWidth: number;
  unit: SplitUnit;
  min: number;
  max: number;
  grabOffset?: number;
  anchor?: SplitAnchor;
}): number {
  const edgeX = args.pointerX - (args.grabOffset ?? 0);
  const distance =
    args.unit === "fraction"
      ? (edgeX - args.containerLeft) / Math.max(1, args.containerWidth)
      : edgeX - args.containerLeft;
  const raw =
    args.anchor === "end" ? (args.unit === "fraction" ? 1 - distance : args.containerWidth - distance) : distance;
  return clampSplitValue(raw, args.min, args.max);
}

/** Moves a split value one keyboard step in `direction` (−1 or 1), clamped. */
export function stepSplitValue(
  value: number,
  direction: -1 | 1,
  step: number,
  min: number,
  max: number,
): number {
  return clampSplitValue(value + direction * Math.abs(step), min, max);
}

/**
 * Reads a stored split value: a missing, non-numeric or out-of-range value falls
 * back to the default (clamped) rather than throwing, so private-mode storage,
 * a hand-edited key or a viewport change can never break the page.
 */
export function parseStoredSplitValue(
  raw: string | null | undefined,
  bounds: SplitBounds,
): number {
  const fallback = clampSplitValue(bounds.defaultValue, bounds.min, bounds.max);
  if (raw === null || raw === undefined || raw.trim() === "") return fallback;
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) return fallback;
  return clampSplitValue(numeric, bounds.min, bounds.max);
}

/** The value as a 0–100 percentage of the allowed range, for `aria-valuenow`. */
export function splitAriaPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || max <= min) return 0;
  const clamped = clampSplitValue(value, min, max);
  return Math.round(((clamped - min) / (max - min)) * 100);
}

/** The spoken value for the separator, e.g. "42% wide" or "336 pixels wide". */
export function describeSplitValue(value: number, unit: SplitUnit): string {
  const rounded = unit === "fraction" ? Math.round(value * 100) : Math.round(value);
  return unit === "fraction" ? `${rounded}% wide` : `${rounded} pixels wide`;
}
