/**
 * Canonical employee Assessment read surfaces (#338, #356).
 *
 * Every surface reconciles the Attempt clock once with the production
 * Session-finaliser, then returns the pure read model derived from the real
 * Assessment-level Attempts. Callers never remember to expire anything first:
 * a due Attempt and its live Sessions are already settled when the model is
 * assembled. The lower-level pure loaders live in `assessment-attempts.ts`.
 */

import { reconcileAttemptClock } from "./assessment-attempt-runtime";
import {
  getAssessmentAttemptById,
  loadAssessmentAttemptEntry,
  loadAssessmentAttemptResultInput,
  loadAssessmentAttemptState,
  loadEmployeeAssessments,
  loadEmployeeHomeData,
} from "./assessment-attempts";
import type { EngineOptions } from "./engine/ports";
import type {
  AssessmentAttemptEntry,
  AssessmentAttemptResultInput,
  AssessmentAttemptState,
  EmployeeAssessmentRow,
  EmployeeHomeData,
} from "./types";

function resolveNow(now?: string): string {
  return now ?? new Date().toISOString();
}

interface EmployeeScope {
  organizationId: number;
  employeeId: number;
  assessmentId?: number;
  engineOptions?: EngineOptions;
}

/** Reconcile the Attempt clock once for the scope this read needs. */
async function reconcileAttemptsFor(scope: EmployeeScope, now: string): Promise<void> {
  await reconcileAttemptClock({
    organizationId: scope.organizationId,
    employeeId: scope.employeeId,
    ...(scope.assessmentId !== undefined ? { assessmentId: scope.assessmentId } : {}),
    now,
    engineOptions: scope.engineOptions,
  });
}

/** Every delivered Assessment row for the employee, at `/employee/assessments`. */
export async function buildEmployeeAssessmentsList(args: {
  organizationId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<EmployeeAssessmentRow[]> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadEmployeeAssessments(args.organizationId, args.employeeId, now);
}

/** The home read model: outstanding/completed rows and the one next-work action. */
export async function buildEmployeeHomeData(args: {
  organizationId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<EmployeeHomeData> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadEmployeeHomeData(args.organizationId, args.employeeId, now);
}

/** The Attempt entry/journey page state and its one next action. */
export async function buildAssessmentAttemptEntry(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptEntry | null> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadAssessmentAttemptEntry({ ...args, now });
}

/**
 * One Attempt's journey state: the named Attempt (historical access, pinned
 * version) or, when omitted, the in-progress Attempt else the latest Attempt.
 * Every due Attempt for the employee/Assessment is reconciled first, so a named
 * historical Attempt read can never see a stale in-progress Attempt either.
 */
export async function buildAssessmentAttemptState(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptState | null> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadAssessmentAttemptState({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
    now,
  });
}

/**
 * The Assessment report inputs for one Attempt (bare opens the latest Attempt),
 * with the Final Score context and the same-version peer cohort.
 */
export async function buildAssessmentAttemptResultInput(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptResultInput | null> {
  const now = resolveNow(args.now);
  await reconcileAttemptsFor(args, now);
  return loadAssessmentAttemptResultInput({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
  });
}

/** Re-exported for callers that only need the id-based read. */
export { getAssessmentAttemptById };
