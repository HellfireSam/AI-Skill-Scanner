/**
 * Event-order placement for the Session report's Transcript (issue #141).
 *
 * A stored record reads in the order things happened: a guardrail warning, a
 * block or a refused prompt belongs beside the Turns around it, not in a
 * separate table. The frozen Conversation evidence keeps each Turn's ordinal
 * (`turns.seq`) but not the Event sequence of its prompt, so the page derives
 * that anchor from the Event log and this module merges the Turns and the inline
 * guardrail facts by it.
 *
 * It is pure — no database, DOM or network — so the placement is pinned in the
 * Session report suite. It never invents a row: an entry exists only for a recorded
 * Turn, a recorded warn/block verdict, a recorded refused attempt or (when the
 * Single prompt caller passes them, #411) a recorded interrupted attempt. Allow
 * verdicts are never returned, and neither are the verdicts a refusal already
 * groups onto its one notice.
 */

import type {
  ConversationTurnEvidence,
  InterruptedAttemptState,
  RecordedGuardrailVerdict,
  RefusedAttemptState,
  SessionEvent,
} from "./engine/types";

/**
 * Turn id → the Event sequence of the `user_prompt` (or `branch_created`) Event
 * that recorded it. This is the anchor the chat surface uses, applied to the
 * frozen evidence so a stored record reads in record order.
 */
export function turnEventSeqsFromEvents(events: readonly SessionEvent[]): Record<number, number> {
  const anchors: Record<number, number> = {};
  for (const event of events) {
    if (event.kind !== "user_prompt" && event.kind !== "branch_created") continue;
    const turn = event.payload.turn;
    if (typeof turn !== "object" || turn === null) continue;
    const id = (turn as { id?: unknown }).id;
    if (typeof id !== "number" || !Number.isFinite(id)) continue;
    // The first frame that delivered the Turn keeps the anchor: a later
    // snapshot of the same Turn must not move it down the record.
    if (anchors[id] === undefined) anchors[id] = event.seq;
  }
  return anchors;
}

/** The minimum a Turn needs to be anchored in the Transcript. */
export interface ReportTranscriptTurn {
  turnId: number;
}

/**
 * One row of the Transcript: a Turn, an inline guardrail notice, a refusal, or
 * (for a Single prompt Transcript, #411) an interrupted attempt.
 */
export type ReportTranscriptEntry<T extends ReportTranscriptTurn = ConversationTurnEvidence> =
  | { kind: "turn"; key: string; seq: number; turn: T }
  | { kind: "notice"; key: string; seq: number; verdict: RecordedGuardrailVerdict }
  | { kind: "refused"; key: string; seq: number; attempt: RefusedAttemptState }
  | { kind: "interrupted"; key: string; seq: number; attempt: InterruptedAttemptState };

/**
 * The Event-order position of every Turn. An anchored Turn sits at its prompt
 * Event; an unanchored one keeps the Active Path order just after the previous
 * anchored Turn (or just before the next one), so a legible legacy record is
 * never reordered into nonsense.
 */
function turnPositions<T extends ReportTranscriptTurn>(
  turns: readonly T[],
  turnEventSeqs: Readonly<Record<number, number>> | undefined,
): number[] {
  const readAnchor = (turnId: number): number | null => {
    const anchor = turnEventSeqs?.[turnId];
    return typeof anchor === "number" && Number.isFinite(anchor) ? anchor : null;
  };
  const anchors = turns.map((turn) => readAnchor(turn.turnId));
  const firstAnchored = anchors.findIndex((anchor) => anchor !== null);
  // No Event log to anchor against: the Active Path order is the record order.
  if (firstAnchored < 0) return turns.map((_turn, index) => index);

  // Fill each run of unanchored Turns with evenly spaced positions strictly
  // between its two anchored neighbours, so several unanchored Turns in a row
  // never share one slot (notices must be orderable against a stable position).
  const positions: number[] = new Array(turns.length).fill(0);
  let index = 0;
  let left: number | null = null;
  while (index < anchors.length) {
    const anchor = anchors[index];
    if (anchor !== null) {
      positions[index] = anchor;
      left = anchor;
      index += 1;
      continue;
    }
    let end = index;
    while (end < anchors.length && anchors[end] === null) end += 1;
    const count = end - index;
    const right = end < anchors.length ? (anchors[end] as number) : null;
    if (left !== null && right !== null) {
      const step = (right - left) / (count + 1);
      for (let offset = 0; offset < count; offset += 1) positions[index + offset] = left + step * (offset + 1);
    } else if (left !== null) {
      for (let offset = 0; offset < count; offset += 1) positions[index + offset] = left + (offset + 1) * 0.5;
    } else {
      for (let offset = 0; offset < count; offset += 1) positions[index + offset] = (right as number) - (count - offset) * 0.5;
    }
    index = end;
  }
  return positions;
}

/**
 * Merge the Turns, the warn/block guardrail verdicts, the refused prompts and the
 * optional interrupted attempts into the record's Event order. A refused prompt is
 * one row carrying its verbatim input and the verdicts that refused it; those
 * verdict Events are not surfaced again as separate notices.
 */
export function reportTranscriptEntries<T extends ReportTranscriptTurn>(args: {
  turns: readonly T[];
  verdicts: readonly RecordedGuardrailVerdict[];
  refusedAttempts: readonly RefusedAttemptState[];
  /**
   * Interrupted attempts to place in Event order, optional so Conversation
   * callers keep their existing inline output (#108 renders those separately).
   */
  interruptedAttempts?: readonly InterruptedAttemptState[];
  /** The prompt Event sequence per Turn id, from {@link turnEventSeqsFromEvents}. */
  turnEventSeqs?: Readonly<Record<number, number>>;
}): ReportTranscriptEntry<T>[] {
  const { turns, verdicts, refusedAttempts, turnEventSeqs } = args;
  const interruptedAttempts = args.interruptedAttempts ?? [];
  const groupedVerdictSeqs = new Set<number>();
  for (const attempt of refusedAttempts) {
    for (const seq of attempt.verdictSeqs) groupedVerdictSeqs.add(seq);
  }

  const entries: ReportTranscriptEntry<T>[] = [];
  const positions = turnPositions(turns, turnEventSeqs);
  turns.forEach((turn, index) => {
    entries.push({ kind: "turn", key: `turn:${turn.turnId}`, seq: positions[index] ?? index, turn });
  });
  for (const verdict of verdicts) {
    if (verdict.outcome !== "warn" && verdict.outcome !== "block") continue;
    if (groupedVerdictSeqs.has(verdict.seq)) continue;
    entries.push({
      kind: "notice",
      key: `notice:${verdict.seq}:${verdict.rule}`,
      seq: verdict.seq,
      verdict,
    });
  }
  for (const attempt of refusedAttempts) {
    entries.push({ kind: "refused", key: `refused:${attempt.seq}`, seq: attempt.seq, attempt });
  }
  for (const attempt of interruptedAttempts) {
    entries.push({ kind: "interrupted", key: `interrupted:${attempt.seq}`, seq: attempt.seq, attempt });
  }
  // A stable sort: Turns and notices never share a position, and insertion order
  // keeps any legacy record with missing anchors in its Active Path order.
  entries.sort((left, right) => left.seq - right.seq);
  return entries;
}
