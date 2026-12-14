/**
 * Canonical employee Assessment read models (#338, settled 14 Dec 2026).
 *
 * These wrappers run the Attempt deadline first — expiring any due Attempt with
 * its live Sessions through the Session Engine — and then return the read model
 * derived from the real Assessment-level Attempts. Surfaces (#342–#346) import
 * these; the lower-level assembly lives in `assessment-attempts.ts`.
 */

import {
  getAssessmentAttemptByNumber,
  getAssessmentAttemptById,
  loadAssessmentAttemptEntry,
  loadAssessmentAttemptResultInput,
  loadAssessmentAttemptState,
  loadEmployeeAssessments,
  loadEmployeeHomeData,
} from "./assessment-attempts";
import {
  expireAssessmentAttemptWithSessions,
  expireDueAssessmentAttemptsForEmployee,
} from "./assessment-attempt-runtime";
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

/** Every delivered Assessment row for the employee, at `/employee/assessments`. */
export async function buildEmployeeAssessmentsList(args: {
  organizationId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<EmployeeAssessmentRow[]> {
  const now = resolveNow(args.now);
  await expireDueAssessmentAttemptsForEmployee({
    organizationId: args.organizationId,
    employeeId: args.employeeId,
    now,
    engineOptions: args.engineOptions,
  });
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
  await expireDueAssessmentAttemptsForEmployee({
    organizationId: args.organizationId,
    employeeId: args.employeeId,
    now,
    engineOptions: args.engineOptions,
  });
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
  await expireDueAssessmentAttemptsForEmployee({
    organizationId: args.organizationId,
    employeeId: args.employeeId,
    assessmentId: args.assessmentId,
    now,
    engineOptions: args.engineOptions,
  });
  return loadAssessmentAttemptEntry(args);
}

/**
 * One Attempt's journey state: the named Attempt (historical access, pinned
 * version) or, when omitted, the in-progress Attempt else the latest Attempt.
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
  if (args.attemptNumber !== null && args.attemptNumber !== undefined) {
    const attempt = await getAssessmentAttemptByNumber(
      args.organizationId,
      args.assessmentId,
      args.employeeId,
      args.attemptNumber,
    );
    if (!attempt) return null;
    if (attempt.status === "in_progress" && Date.parse(now) >= Date.parse(attempt.deadlineAt)) {
      await expireAssessmentAttemptWithSessions({
        organizationId: args.organizationId,
        attemptId: attempt.id,
        now,
        engineOptions: args.engineOptions,
      });
    }
  } else {
    await expireDueAssessmentAttemptsForEmployee({
      organizationId: args.organizationId,
      employeeId: args.employeeId,
      assessmentId: args.assessmentId,
      now,
      engineOptions: args.engineOptions,
    });
  }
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
  if (args.attemptNumber !== null && args.attemptNumber !== undefined) {
    const attempt = await getAssessmentAttemptByNumber(
      args.organizationId,
      args.assessmentId,
      args.employeeId,
      args.attemptNumber,
    );
    if (!attempt) return null;
    if (attempt.status === "in_progress" && Date.parse(now) >= Date.parse(attempt.deadlineAt)) {
      await expireAssessmentAttemptWithSessions({
        organizationId: args.organizationId,
        attemptId: attempt.id,
        now,
        engineOptions: args.engineOptions,
      });
    }
  } else {
    // The bare route opens the latest Attempt; expire every due one so the latest
    // Attempt's Sessions and state are truthful before reading it.
    await expireDueAssessmentAttemptsForEmployee({
      organizationId: args.organizationId,
      employeeId: args.employeeId,
      assessmentId: args.assessmentId,
      now,
      engineOptions: args.engineOptions,
    });
  }
  return loadAssessmentAttemptResultInput({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
    now,
  });
}

/** Re-exported for callers that only need the id-based expiry helper. */
export { getAssessmentAttemptById };
