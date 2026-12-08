/**
 * Refused Turn attempts (#112).
 *
 * A guardrail can refuse a Turn input before anything is recorded: a pre-flight
 * cap, blocking screening (a detection or a classifier outage), the Tool step
 * limit, or a post-call reply cap. The refusal is not a Turn — no `turns` row, no
 * Turn number, no Active Path, no Attempt, no tokens, no scoring — but it is
 * retained evidence: the examinee's input verbatim and the verdict(s) that refused
 * it, in one `turn_refused` Event written in the same transaction as the
 * `guardrail_verdict` Events.
 *
 * This module is the one pure seam for that Event's payload: the engine writes it,
 * the Session read model and the Session report decode it, so the write and the two
 * reads can never drift.
 */

import { decodeGuardrailVerdict } from "./conversation";
import type { RecordedGuardrailVerdict, RefusedAttemptState, SessionEvent } from "./types";

/** The refusing verdict as it is stored in the `turn_refused` payload. */
export type RefusedVerdictPayload = Record<string, unknown>;

export interface RefusedAttemptPayloadInput {
  /** The examinee's input, verbatim. */
  input: string;
  /** The idempotency key of the refused request, or null. */
  clientRequestId: string | null;
  /** The verdict(s) that refused it, with every screening detail available. */
  verdicts: RefusedVerdictPayload[];
  /** The Event sequences of the verdict Events this attempt groups. */
  verdictSeqs?: number[];
}

/** The one `turn_refused` Event payload shape. */
export function refusedAttemptPayload(args: RefusedAttemptPayloadInput): Record<string, unknown> {
  return {
    input: args.input,
    clientRequestId: args.clientRequestId,
    verdicts: args.verdicts,
    verdictSeqs: args.verdictSeqs ?? [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Decodes one `turn_refused` Event. A malformed payload is ignored rather than
 * failing the read: the Session record must stay readable even if a future writer
 * is incomplete. Each verdict is decoded with the frozen guardrail decoder, so the
 * Session report reads the same rule / outcome / categories / layer / reason /
 * unavailable shape as the `guardrail_verdict` Events.
 */
export function decodeRefusedAttemptEvent(
  event: Pick<SessionEvent, "kind" | "seq" | "payload">,
): RefusedAttemptState | null {
  if (event.kind !== "turn_refused") return null;
  if (typeof event.payload.input !== "string") return null;
  const rawVerdicts = Array.isArray(event.payload.verdicts) ? event.payload.verdicts : [];
  const verdicts: RecordedGuardrailVerdict[] = [];
  for (const raw of rawVerdicts) {
    if (!isRecord(raw)) continue;
    const verdict = decodeGuardrailVerdict(event.seq, raw);
    if (verdict !== null) verdicts.push(verdict);
  }
  return {
    seq: event.seq,
    input: event.payload.input,
    clientRequestId:
      typeof event.payload.clientRequestId === "string" ? event.payload.clientRequestId : null,
    verdicts,
    verdictSeqs: Array.isArray(event.payload.verdictSeqs)
      ? event.payload.verdictSeqs.filter((value): value is number => typeof value === "number")
      : [],
  };
}

/** Every refused attempt in a Session's Event log, in Event order. */
export function refusedAttemptsFromEvents(events: readonly SessionEvent[]): RefusedAttemptState[] {
  return events.flatMap((event) => {
    const refused = decodeRefusedAttemptEvent(event);
    return refused === null ? [] : [refused];
  });
}
