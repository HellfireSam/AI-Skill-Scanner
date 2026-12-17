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
export function defaultOrderingItemPayloads(): OrderingItemPayload[] {
  return Array.from({ length: DEFAULT_ORDERING_ITEM_COUNT }, (_, index) => ({
    label: String(index + 1),
    text: "",
    isCorrect: false,
  }));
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

/**
 * The snapshot ids for an Ordering Question's items, assigned by a stable rank of
 * each item's text so the ids do not depend on the authored order and an item
 * normally keeps its id across a reorder (#402). When that text rank would itself
 * reproduce the authored key order, the ids are rotated so sorting the snapshot
 * (or a presentation payload) by id never reconstructs the answer key.
 */
export function orderingOptionIds(options: readonly { text: string }[]): number[] {
  const ranked = options
    .map((option, index) => ({
      index,
      text: option.text.trim(),
      hash: orderingSeed(option.text.trim()),
    }))
    .sort((left, right) => {
      if (left.hash !== right.hash) return left.hash - right.hash;
      if (left.text !== right.text) return left.text < right.text ? -1 : 1;
      return left.index - right.index;
    });
  const ids = new Array<number>(options.length);
  ranked.forEach((entry, rank) => {
    ids[entry.index] = rank + 1;
  });
  const sortedIndices = ids
    .map((id, index) => ({ id, index }))
    .sort((left, right) => left.id - right.id)
    .map((entry) => entry.index);
  if (
    ids.length > 1 &&
    sortedIndices.every((index, position) => index === position)
  ) {
    const count = ids.length;
    return ids.map((_id, index) => ((index + count - 1) % count) + 1);
  }
  return ids;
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
 * in a stable scrambled order seeded by the Question key and the **item set**,
 * never by the answer-key order. The order is **never** the answer-key order, the
 * rows carry only id, text and a scrambled position label (no `sortOrder`, no
 * `isCorrect` and no authored position), so the key is not in the browser payload
 * or page source before submission. Because the seed ignores the authored order,
 * the presentation order itself cannot encode the key; snapshot item ids are
 * ranked by item text (`orderingOptionIds`) and the stored rows are inserted in a
 * key-independent order (`insertOptions`), so sorting the payload by id cannot
 * reconstruct the key either. Reloading an unanswered Question or Preview shows
 * the same order.
 */
export function orderingPresentationItems(
  questionKey: string,
  options: readonly Pick<McOption, "id" | "text">[],
): OrderingPresentationItem[] {
  const base = options.map((option) => ({ id: option.id, text: option.text }));
  const keyOrder = base.map((item) => item.id);
  // Shuffle a canonical item order (sorted by text, then storage id) so the
  // result depends on the item set, never on the authored key order.
  const shuffled = [...base].sort((left, right) => {
    const leftText = left.text.trim();
    const rightText = right.text.trim();
    if (leftText !== rightText) return leftText < rightText ? -1 : 1;
    return left.id - right.id;
  });
  if (base.length > 1) {
    // The seed depends on the sorted item texts, not on the key order, so two
    // different keys over the same item set scramble identically.
    const itemSetKey = base
      .map((item) => item.text.trim())
      .sort()
      .join("\u0000");
    const random = orderingRandom(orderingSeed(`${questionKey}:${itemSetKey}`));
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
