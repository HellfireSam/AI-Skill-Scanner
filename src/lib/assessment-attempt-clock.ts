/**
 * The Attempt clock (#356).
 *
 * One module owns whether an Attempt is due and what must happen when it is:
 *
 * - the due predicate ({@link isAttemptDue}) and the one-clock arithmetic
 *   ({@link hasAttemptDeadlinePassed}, {@link attemptSecondsRemaining});
 * - reconciliation ({@link reconcileDueAttempts}): hand every live examinee
 *   Session in scope to the injected Session-finaliser port, then auto-submit
 *   every due Attempt with `submission_reason = time_limit`, then hand every
 *   submitted Attempt that still has pending Session records to the injected
 *   Attempt-scoring port (#366).
 *
 * The Session-finaliser and Attempt-scoring are injected ports because the
 * Attempt core is Engine-free (the Engine imports it) while finalising a Session
 * with Turns and scoring pending Question Sessions are the Session Engine's job.
 * Production binds the Session Engine in `assessment-attempt-runtime.ts`; tests
 * inject a fake finaliser and a spy/no-op scorer directly. This module never
 * imports the Engine facade and no other module re-implements the Attempt
 * deadline check or runs its own expiry loop.
 */

import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "./db/client";
import { assessmentAttempts, attempts, sessions } from "./db/schema";
import type { EngineOptions } from "./engine/ports";
import type { AssessmentAttemptRecord, AssessmentAttemptStatus } from "./types";

function resolveNow(now?: string): string {
  return now ?? new Date().toISOString();
}

function toIso(value: string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/** The shape the due predicate reads. */
export type AttemptDueState = Pick<AssessmentAttemptRecord, "status" | "deadlineAt">;

/** True only for an in-progress Attempt at or after its stored deadline. */
export function isAttemptDue(attempt: AttemptDueState, now: string): boolean {
  return attempt.status === "in_progress" && Date.parse(now) >= Date.parse(attempt.deadlineAt);
}

/**
 * True when wall clock has reached the stored deadline, whatever the Attempt's
 * status. A submitted Attempt keeps reporting that its deadline passed.
 */
export function hasAttemptDeadlinePassed(deadlineAt: string, now: string): boolean {
  return Date.parse(now) >= Date.parse(deadlineAt);
}

/** Whole seconds remaining on the one Assessment clock, floored at zero. */
export function attemptSecondsRemaining(deadlineAt: string, now: string): number {
  return Math.max(0, Math.floor((Date.parse(deadlineAt) - Date.parse(now)) / 1000));
}

/**
 * The injected Session-finaliser seam. Production calls the Session Engine's
 * lazy expiry on the Session (which checks the Session's own time limit);
 * tests record calls or simulate the finalisation. The clock calls it for
 * every live examinee Session in scope before settling due Attempts, so a
 * zero-Turn Session is abandoned and a Session with Turns becomes a Session
 * record before the Attempt stores `submitted` / `time_limit`.
 */
export interface SessionFinaliserArgs {
  organizationId: number;
  sessionId: number;
  now: string;
  /**
   * When true, settle the Session regardless of its own time limit: a Session
   * with Turns is finished (creating its pending Session record) and a zero-Turn
   * Session is abandoned. Explicit early Submit uses this; deadline
   * reconciliation leaves it unset so only Sessions past their limit expire.
   */
  settle?: boolean;
  engineOptions?: EngineOptions;
}

export type SessionFinaliser = (args: SessionFinaliserArgs) => Promise<void>;

/**
 * The injected Attempt-scoring seam (#366). One call scores every `pending`
 * Session record of a submitted Attempt exactly once: Multiple choice from the
 * stored answer key, weighted Questions by building and enqueuing their existing
 * per-Question judge jobs, an uninstrumented Conversation as `unscored`. It is
 * idempotent — already scored/scoring/unscored records are skipped — so repeat
 * Submit, auto-submit and read reconciliation can call it safely, and a failed
 * dispatch leaves that record `pending` for the next call to retry.
 */
export interface AttemptScoringArgs {
  organizationId: number;
  attemptId: number;
  now: string;
  engineOptions?: EngineOptions;
}

export type AttemptScoring = (args: AttemptScoringArgs) => Promise<void>;

export interface ReconcileDueAttemptsArgs {
  organizationId: number;
  /** Restrict live Sessions and Attempts to one Employee. */
  employeeId?: number;
  /** Restrict live Sessions and Attempts to one Assessment. */
  assessmentId?: number;
  /** Restrict live Sessions and Attempts to specific Attempt ids. */
  attemptIds?: readonly number[];
  now?: string;
  finalizeSession: SessionFinaliser;
  /** The idempotent pending-Session scorer (production binds the Session Engine). */
  scorePendingSessions: AttemptScoring;
  engineOptions?: EngineOptions;
}

/**
 * Settles every live examinee Session belonging to one Attempt before an explicit
 * Submit marks the Attempt submitted: a Session with Turns is finished into its
 * pending Session record, a zero-Turn Session is abandoned. The injected
 * finaliser receives `settle: true` so it acts regardless of the Session's own
 * clock. A finaliser failure propagates so Submit cannot store `submitted` while
 * a live Session's work is unsettled.
 */
export async function settleLiveAttemptSessions(args: {
  organizationId: number;
  attemptId: number;
  now?: string;
  finalizeSession: SessionFinaliser;
  engineOptions?: EngineOptions;
}): Promise<void> {
  const now = resolveNow(args.now);
  const liveSessions = await getDb()
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.organizationId, args.organizationId),
        eq(sessions.origin, "examinee"),
        eq(sessions.status, "active"),
        eq(sessions.assessmentAttemptId, args.attemptId),
      ),
    );
  for (const session of liveSessions) {
    await args.finalizeSession({
      organizationId: args.organizationId,
      sessionId: session.id,
      now,
      settle: true,
      engineOptions: args.engineOptions,
    });
  }
}

/**
 * Reconciles the Attempt clock once for a scope:
 *
 * 1. every live examinee Session in scope is handed to `finalizeSession`;
 * 2. every in-progress Attempt in scope that is due auto-submits with
 *    `submission_reason = time_limit`;
 * 3. every auto-submitted Attempt and every already-submitted Attempt in scope
 *    that still has `pending` Session records is handed to
 *    `scorePendingSessions` (idempotent pending scoring, #366).
 *
 * Idempotent: a submitted or not-yet-due Attempt is returned untouched, a
 * Session-finaliser failure leaves that Session for the next lazy read while
 * the Attempt still auto-submits, and a scoring failure leaves the pending
 * Session records for the next Submit or read reconciliation.
 * Returns the ids of the Attempts this call auto-submitted.
 */
export async function reconcileDueAttempts(args: ReconcileDueAttemptsArgs): Promise<number[]> {
  const now = resolveNow(args.now);
  if (args.attemptIds !== undefined && args.attemptIds.length === 0) return [];

  const sessionConditions = [
    eq(sessions.organizationId, args.organizationId),
    eq(sessions.origin, "examinee"),
    eq(sessions.status, "active"),
  ];
  if (args.employeeId !== undefined) sessionConditions.push(eq(sessions.employeeId, args.employeeId));
  if (args.assessmentId !== undefined) sessionConditions.push(eq(sessions.assessmentId, args.assessmentId));
  if (args.attemptIds !== undefined) {
    sessionConditions.push(inArray(sessions.assessmentAttemptId, [...args.attemptIds]));
  }
  const liveSessions = await getDb()
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(...sessionConditions));
  for (const session of liveSessions) {
    try {
      await args.finalizeSession({
        organizationId: args.organizationId,
        sessionId: session.id,
        now,
        engineOptions: args.engineOptions,
      });
    } catch {
      // A queue outage during lazy expiry leaves that Session active for the
      // next read; the Attempt still auto-submits.
    }
  }

  const attemptConditions = [
    eq(assessmentAttempts.organizationId, args.organizationId),
    eq(assessmentAttempts.status, "in_progress"),
  ];
  if (args.employeeId !== undefined) attemptConditions.push(eq(assessmentAttempts.employeeId, args.employeeId));
  if (args.assessmentId !== undefined) attemptConditions.push(eq(assessmentAttempts.assessmentId, args.assessmentId));
  if (args.attemptIds !== undefined) {
    attemptConditions.push(inArray(assessmentAttempts.id, [...args.attemptIds]));
  }
  const candidates = await getDb()
    .select({
      id: assessmentAttempts.id,
      status: assessmentAttempts.status,
      deadlineAt: assessmentAttempts.deadlineAt,
    })
    .from(assessmentAttempts)
    .where(and(...attemptConditions));

  const expired: number[] = [];
  for (const row of candidates) {
    const due: AttemptDueState = {
      status: row.status as AssessmentAttemptStatus,
      deadlineAt: toIso(row.deadlineAt) as string,
    };
    if (!isAttemptDue(due, now)) continue;
    const updated = await getDb()
      .update(assessmentAttempts)
      .set({ status: "submitted", submittedAt: now, submissionReason: "time_limit" })
      .where(
        and(
          eq(assessmentAttempts.organizationId, args.organizationId),
          eq(assessmentAttempts.id, row.id),
          eq(assessmentAttempts.status, "in_progress"),
        ),
      )
      .returning({ id: assessmentAttempts.id });
    if (updated[0]) expired.push(row.id);
  }

  // Deferred Attempt scoring (#366): score every pending Question Session in
  // each auto-submitted Attempt, and retry any submitted Attempt in scope that
  // still carries pending Session records (for example after a failed dispatch).
  const pendingConditions = [
    eq(assessmentAttempts.organizationId, args.organizationId),
    eq(assessmentAttempts.status, "submitted"),
    eq(attempts.status, "pending"),
    eq(sessions.organizationId, args.organizationId),
    eq(sessions.origin, "examinee"),
  ];
  if (args.employeeId !== undefined) pendingConditions.push(eq(assessmentAttempts.employeeId, args.employeeId));
  if (args.assessmentId !== undefined) pendingConditions.push(eq(assessmentAttempts.assessmentId, args.assessmentId));
  if (args.attemptIds !== undefined) {
    pendingConditions.push(inArray(assessmentAttempts.id, [...args.attemptIds]));
  }
  const pendingRows = await getDb()
    .select({ attemptId: sessions.assessmentAttemptId })
    .from(sessions)
    .innerJoin(attempts, eq(attempts.sessionId, sessions.id))
    .innerJoin(assessmentAttempts, eq(assessmentAttempts.id, sessions.assessmentAttemptId))
    .where(and(...pendingConditions))
    .groupBy(sessions.assessmentAttemptId);
  const attemptIdsToScore = new Set<number>(expired);
  for (const row of pendingRows) {
    if (row.attemptId !== null) attemptIdsToScore.add(row.attemptId);
  }
  for (const attemptId of attemptIdsToScore) {
    try {
      await args.scorePendingSessions({
        organizationId: args.organizationId,
        attemptId,
        now,
        engineOptions: args.engineOptions,
      });
    } catch {
      // A failed dispatch leaves that Question's Session record `pending` for the
      // next Submit or read reconciliation; other Attempts still score.
    }
  }
  return expired;
}
