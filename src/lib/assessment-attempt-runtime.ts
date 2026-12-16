/**
 * Attempt runtime adapter (#338, #356): binds the Attempt clock to the Session
 * Engine.
 *
 * The Attempt clock module owns the due predicate and reconciliation; the
 * Session Engine owns finalising a live Session (abandoning a zero-Turn Session
 * and turning a Session with Turns into a judged Session record). This module is
 * the production adapter at that seam: it re-exports the Session Engine's
 * Session-only finaliser (`engineSessionFinaliser`), exposes the production-bound
 * `reconcileAttemptClock` helper, and binds the production finaliser to the
 * start/resume and Submit operations. Tests can call the clock directly with a
 * fake finaliser instead.
 *
 * `assessment-attempts.ts` stays Engine-free so the Engine can import it without
 * a cycle; this module imports both and is used by API routes, pages and the
 * employee read models, never by the Engine.
 */

import { reconcileDueAttempts } from "./assessment-attempt-clock";
import { startOrResumeAssessmentAttempt, submitAssessmentAttempt } from "./assessment-attempts";
import { engineAttemptScorer, engineSessionFinaliser } from "./engine";
import type { EngineOptions } from "./engine/ports";
import type { AssessmentAttemptRecord } from "./types";

export { engineAttemptScorer, engineSessionFinaliser };

export interface ReconcileAttemptClockArgs {
  organizationId: number;
  employeeId?: number;
  assessmentId?: number;
  attemptIds?: readonly number[];
  now?: string;
  engineOptions?: EngineOptions;
}

/**
 * Reconcile the Attempt clock with the Session Engine as its Session-finaliser
 * and deferred-scoring port.
 */
export async function reconcileAttemptClock(args: ReconcileAttemptClockArgs): Promise<number[]> {
  return reconcileDueAttempts({
    ...args,
    finalizeSession: engineSessionFinaliser,
    scorePendingSessions: engineAttemptScorer,
  });
}

export async function startOrResumeAssessmentAttemptWithSessions(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<{ attempt: AssessmentAttemptRecord; created: boolean }> {
  return startOrResumeAssessmentAttempt({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    now: args.now,
    finalizeSession: engineSessionFinaliser,
    scorePendingSessions: engineAttemptScorer,
    engineOptions: args.engineOptions,
  });
}

export async function submitAssessmentAttemptWithSessions(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptRecord> {
  return submitAssessmentAttempt({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
    now: args.now,
    finalizeSession: engineSessionFinaliser,
    scorePendingSessions: engineAttemptScorer,
    engineOptions: args.engineOptions,
  });
}
