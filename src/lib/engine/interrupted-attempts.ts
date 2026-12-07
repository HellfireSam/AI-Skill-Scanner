/**
 * Interrupted Turn attempts (#108).
 *
 * The examinee can stop a Turn while the Agent Under Test is still replying. The
 * pending model run is cancelled, and the attempt is retained as evidence rather
 * than silently dropped or stored as a success: one `turn_interrupted` Event with
 * the input verbatim, the idempotency key and how long it ran. It is never a Turn
 * — no `turns` row, no Turn number, no Active Path membership, no Attempt
 * consumption and no score — and the Session stays active and resumable.
 *
 * This module is the one pure seam for that Event's payload: the engine writes it
 * and the Session read model, transcript and Evidence Plate decode it.
 */

import type { InterruptedAttemptState, SessionEvent } from "./types";

export interface InterruptedAttemptPayloadInput {
  /** The examinee's input, verbatim. */
  input: string;
  /** The idempotency key of the interrupted request, or null. */
  clientRequestId: string | null;
  /** How long the attempt ran before it was stopped, in milliseconds. */
  elapsedMs: number;
}

/** The one `turn_interrupted` Event payload shape. */
export function interruptedAttemptPayload(args: InterruptedAttemptPayloadInput): Record<string, unknown> {
  return {
    input: args.input,
    clientRequestId: args.clientRequestId,
    reason: "examinee_stopped",
    elapsedMs: args.elapsedMs,
  };
}

/**
 * Decodes one `turn_interrupted` Event. A malformed payload is ignored rather than
 * failing the read; an unknown future reason degrades to `examinee_stopped` so the
 * attempt still renders.
 */
export function decodeInterruptedAttemptEvent(
  event: Pick<SessionEvent, "kind" | "seq" | "payload">,
): InterruptedAttemptState | null {
  if (event.kind !== "turn_interrupted") return null;
  if (typeof event.payload.input !== "string") return null;
  const elapsed = event.payload.elapsedMs;
  return {
    seq: event.seq,
    input: event.payload.input,
    clientRequestId:
      typeof event.payload.clientRequestId === "string" ? event.payload.clientRequestId : null,
    reason: "examinee_stopped",
    elapsedMs: typeof elapsed === "number" && Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : 0,
  };
}

/** Every interrupted attempt in a Session's Event log, in Event order. */
export function interruptedAttemptsFromEvents(events: readonly SessionEvent[]): InterruptedAttemptState[] {
  return events.flatMap((event) => {
    const interrupted = decodeInterruptedAttemptEvent(event);
    return interrupted === null ? [] : [interrupted];
  });
}
