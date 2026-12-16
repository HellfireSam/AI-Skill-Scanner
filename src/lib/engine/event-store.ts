/**
 * Append-only, per-Session hash-chained Event store (ADR-0008).
 *
 * Events are the authoritative account of a Session. Every mutation goes through
 * `appendEvents`, which locks the Session row so concurrent writers cannot race
 * the sequence number, links each event to the previous hash, and updates the
 * `last_event_seq` projection in the same transaction. There is deliberately no
 * update or delete path: the only way state changes is by appending an event.
 */

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { events, sessions } from "../db/schema";
import { sha256, stableStringify } from "../hash";
import type { Executor } from "./db";
import { findSession, lockSessionRow } from "./repository";
import { SessionEngineError, type EventActor, type EventKind, type SessionEvent } from "./types";

/** One Event a writer prepares; the store assigns its sequence and hash chain. */
export interface AppendableEvent {
  kind: EventKind;
  payload: Record<string, unknown>;
}

interface AppendInput {
  organizationId: number;
  sessionId: number;
  actor: EventActor;
  createdAt: string;
  events: AppendableEvent[];
}

interface HashInput {
  sessionId: number;
  seq: number;
  kind: EventKind;
  actor: EventActor;
  payloadJson: string;
  prevHash: string;
  createdAt: string;
}

function normaliseTimestamp(value: string): string {
  return new Date(value).toISOString();
}

/** Deterministic tamper-evidence hash over everything an event asserts. */
export function eventHash(input: HashInput): string {
  return sha256(stableStringify(input));
}

function toSessionEvent(row: typeof events.$inferSelect): SessionEvent {
  return {
    id: row.id,
    organizationId: row.organizationId,
    sessionId: row.sessionId,
    seq: row.seq,
    kind: row.kind as EventKind,
    actor: row.actor as EventActor,
    payload: JSON.parse(row.payloadJson) as Record<string, unknown>,
    prevHash: row.prevHash,
    hash: row.hash,
    createdAt: row.createdAt,
  };
}

/**
 * Appends one or more events atomically. The lock on the Session row serialises
 * concurrent appends so `seq` stays monotonic and the hash chain stays linear.
 */
export async function appendSessionEvents(tx: Executor, input: AppendInput): Promise<SessionEvent[]> {
  await lockSessionRow(tx, input.organizationId, input.sessionId);
  const [last] = await tx
    .select({ seq: events.seq, hash: events.hash })
    .from(events)
    .where(and(eq(events.organizationId, input.organizationId), eq(events.sessionId, input.sessionId)))
    .orderBy(desc(events.seq))
    .limit(1);

  let seq = last?.seq ?? 0;
  let prevHash = last?.hash ?? "";
  const rows: (typeof events.$inferInsert)[] = [];
  for (const event of input.events) {
    seq += 1;
    const payloadJson = stableStringify(event.payload);
    const hash = eventHash({
      sessionId: input.sessionId,
      seq,
      kind: event.kind,
      actor: input.actor,
      payloadJson,
      prevHash,
      createdAt: normaliseTimestamp(input.createdAt),
    });
    rows.push({
      organizationId: input.organizationId,
      sessionId: input.sessionId,
      seq,
      kind: event.kind,
      actor: input.actor,
      payloadJson,
      prevHash,
      hash,
      createdAt: input.createdAt,
    });
    prevHash = hash;
  }
  const inserted = await tx.insert(events).values(rows).returning();
  await tx
    .update(sessions)
    .set({ lastEventSeq: seq })
    .where(and(eq(sessions.organizationId, input.organizationId), eq(sessions.id, input.sessionId)));
  return inserted.map(toSessionEvent);
}

export async function listSessionEvents(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<SessionEvent[]> {
  const rows = await executor
    .select()
    .from(events)
    .where(and(eq(events.organizationId, organizationId), eq(events.sessionId, sessionId)))
    .orderBy(asc(events.seq));
  return rows.map(toSessionEvent);
}

/**
 * A refused Turn attempt already recorded for this client request id (#112), if
 * any. A retried request with the same key must not append a second
 * `turn_refused` Event; the payload's `clientRequestId` is the idempotency key
 * because a refused attempt has no `turns` row to carry it.
 */
export async function findRefusedAttemptEventByClientRequestId(
  executor: Executor,
  organizationId: number,
  sessionId: number,
  clientRequestId: string,
): Promise<SessionEvent | null> {
  const rows = await executor
    .select()
    .from(events)
    .where(
      and(
        eq(events.organizationId, organizationId),
        eq(events.sessionId, sessionId),
        eq(events.kind, "turn_refused"),
        sql`(${events.payloadJson}::jsonb ->> 'clientRequestId') = ${clientRequestId}`,
      ),
    )
    .orderBy(asc(events.seq))
    .limit(1);
  const row = rows[0];
  return row ? toSessionEvent(row) : null;
}

/**
 * An interrupted Turn attempt already recorded for this client request id (#108).
 * A retried request with the same key must not append a second event and gets the
 * same interrupted outcome back.
 */
export async function findInterruptedAttemptEventByClientRequestId(
  executor: Executor,
  organizationId: number,
  sessionId: number,
  clientRequestId: string,
): Promise<SessionEvent | null> {
  const rows = await executor
    .select()
    .from(events)
    .where(
      and(
        eq(events.organizationId, organizationId),
        eq(events.sessionId, sessionId),
        eq(events.kind, "turn_interrupted"),
        sql`(${events.payloadJson}::jsonb ->> 'clientRequestId') = ${clientRequestId}`,
      ),
    )
    .orderBy(asc(events.seq))
    .limit(1);
  const row = rows[0];
  return row ? toSessionEvent(row) : null;
}

/** Every interrupted Turn attempt of a Session, in Event order (#108). */
export async function listInterruptedAttemptEvents(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<SessionEvent[]> {
  const rows = await executor
    .select()
    .from(events)
    .where(
      and(
        eq(events.organizationId, organizationId),
        eq(events.sessionId, sessionId),
        eq(events.kind, "turn_interrupted"),
      ),
    )
    .orderBy(asc(events.seq));
  return rows.map(toSessionEvent);
}

/** Every refused Turn attempt of a Session, in Event order (#112). */
export async function listRefusedAttemptEvents(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<SessionEvent[]> {
  const rows = await executor
    .select()
    .from(events)
    .where(
      and(
        eq(events.organizationId, organizationId),
        eq(events.sessionId, sessionId),
        eq(events.kind, "turn_refused"),
      ),
    )
    .orderBy(asc(events.seq));
  return rows.map(toSessionEvent);
}

export interface ChainVerification {
  ok: boolean;
  reason?: string;
}

/** Recomputes the whole chain; any edit, reorder or gap is reported. */
export function verifyEventChain(sessionEvents: SessionEvent[]): ChainVerification {
  let prevHash = "";
  let expectedSeq = 1;
  for (const event of sessionEvents) {
    if (event.seq !== expectedSeq) {
      return { ok: false, reason: `expected event seq ${expectedSeq} but found ${event.seq}` };
    }
    if (event.prevHash !== prevHash) {
      return { ok: false, reason: `event ${event.seq} does not link to the previous event hash` };
    }
    const recomputed = eventHash({
      sessionId: event.sessionId,
      seq: event.seq,
      kind: event.kind,
      actor: event.actor,
      payloadJson: stableStringify(event.payload),
      prevHash: event.prevHash,
      createdAt: normaliseTimestamp(event.createdAt),
    });
    if (recomputed !== event.hash) {
      return { ok: false, reason: `event ${event.seq} content does not match its hash` };
    }
    prevHash = event.hash;
    expectedSeq += 1;
  }
  return { ok: true };
}

/**
 * Reads and verifies the complete Event chain for one Session. Every report and
 * trace read uses this one verified read so a corrupt chain fails the same way.
 */
export async function loadVerifiedSessionEvents(
  organizationId: number,
  sessionId: number,
): Promise<SessionEvent[]> {
  const row = await findSession(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const sessionEvents = await listSessionEvents(getDb(), organizationId, sessionId);
  const verification = verifyEventChain(sessionEvents);
  if (!verification.ok) {
    throw new SessionEngineError(
      "EVENT_LOG_CORRUPT",
      `The Event log failed verification: ${verification.reason}.`,
    );
  }
  return sessionEvents;
}
