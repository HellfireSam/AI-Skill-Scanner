/**
 * Ordering Question Type helpers (#401, #402).
 *
 * Ordering is an answer-key Question: no Agent Under Test, deterministic exact
 * order scoring and examinee-only Materials. The admin authors items top-to-bottom
 * and that authored order **is the answer key** — there is no correct/incorrect
 * flag on an item. Items are stored in the shared ordered option rows
 * (`mc_options`), so the migration only extends the Question type check and the
 * configuration version / export / import shape keeps carrying the list.
 *
 * Pure and client-safe: the authoring draft, the shared parser and the readiness
 * gate all use these helpers, so the save path and Ready reason can never drift.
 */

import type { McOption } from "./types";

/** Ready needs at least two distinct non-empty items. */
export const ORDERING_ITEM_MIN_COUNT = 2;

/** A newly created Ordering Question starts with this many empty item rows. */
export const DEFAULT_ORDERING_ITEM_COUNT = 4;

/** The shell payload shape an Ordering item list stores in `mc_options`. */
export interface OrderingItemPayload {
  label: string;
  text: string;
  isCorrect: boolean;
}

/** The one authoring/readiness shape a caller must supply. */
export interface OrderingItemLike {
  text: string;
}

/** A new Ordering Question's default set of empty items, in authored order. */
export function defaultOrderingItemPayloads(
  count: number = DEFAULT_ORDERING_ITEM_COUNT,
): OrderingItemPayload[] {
  return Array.from({ length: count }, (_, index) => ({
    label: String(index + 1),
    text: "",
    isCorrect: false,
  }));
}

/** The authored top-to-bottom item text of an Ordering Question. */
export function orderingItemTexts(options: readonly OrderingItemLike[]): string[] {
  return options.map((option) => option.text);
}

/** The authored item ids in top-to-bottom order — the answer key (#402). */
export function orderingAnswerKeyIds(options: readonly Pick<McOption, "id">[]): number[] {
  return options.map((option) => option.id);
}

/**
 * The honest Not-ready reason for an Ordering answer key, or `null` when the
 * authored order is usable: at least two items, every item non-empty and no two
 * items carrying the same text. The order of checks names the first problem, so a
 * one-item list is "fewer than two" rather than "empty".
 */
export function orderingItemsReadinessError(items: readonly OrderingItemLike[]): string | null {
  if (items.length < ORDERING_ITEM_MIN_COUNT) {
    return `At least two ordering items are required (currently ${items.length}).`;
  }
  const seen = new Map<string, number>();
  for (const [index, item] of items.entries()) {
    const text = item.text.trim();
    if (text === "") {
      return `Ordering item ${index + 1} is empty — add its text or remove the item.`;
    }
    const first = seen.get(text);
    if (first !== undefined) {
      return `Ordering items ${first + 1} and ${index + 1} repeat the same text — every item must be distinct.`;
    }
    seen.set(text, index);
  }
  return null;
}

/**
 * True when the authored items form a usable answer key. Shared by Ready and by
 * the Session start / Preview gates so no surface can treat an incomplete key as
 * takeable.
 */
export function orderingAnswerKeyComplete(items: readonly OrderingItemLike[]): boolean {
  return orderingItemsReadinessError(items) === null;
}

/** One item as the examinee-facing payload presents it: positions, never key labels. */
export interface OrderingPresentationItem {
  id: number;
  label: string;
  text: string;
}

/** A stable 32-bit hash of the seed text (FNV-1a). */
function orderingSeed(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** A deterministic PRNG so the scramble is stable across reloads and mounts. */
function orderingRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** True when two id sequences are the same order (Ordering's answer channel is ordered). */
export function sameOrderingOrder(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/**
 * The examinee-facing presentation of an Ordering Question (#402): the same items
 * in a stable scrambled order seeded by the Question key and the authored item
 * ids. The order is **never** the answer-key order, the rows carry only id, text
 * and a scrambled position label (no `sortOrder`, no `isCorrect` and no authored
 * position), so the key is not in the browser payload or page source before
 * submission. Reloading an unanswered Question or Preview shows the same order.
 */
export function orderingPresentationItems(
  questionKey: string,
  options: readonly Pick<McOption, "id" | "text">[],
): OrderingPresentationItem[] {
  const base = options.map((option) => ({ id: option.id, text: option.text }));
  const keyOrder = base.map((item) => item.id);
  const shuffled = [...base];
  if (base.length > 1) {
    const random = orderingRandom(orderingSeed(`${questionKey}:${keyOrder.join(",")}`));
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(random() * (index + 1));
      [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
    }
    if (keyOrder.every((id, index) => id === shuffled[index]?.id)) {
      // A deterministic rotation is never the identity for two or more distinct
      // items, so the scramble can never present the answer-key order.
      shuffled.push(shuffled.shift() as { id: number; text: string });
    }
  }
  return shuffled.map((item, index) => ({
    id: item.id,
    label: String(index + 1),
    text: item.text,
  }));
}
