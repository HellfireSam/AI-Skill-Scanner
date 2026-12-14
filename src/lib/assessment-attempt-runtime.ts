/**
 * Attempt runtime orchestration (#338): ties the Assessment-level Attempt to the
 * Session Engine for the one operation the domain core cannot do itself —
 * finalizing an Attempt's live Sessions when its deadline arrives.
 *
 * `assessment-attempts.ts` stays Engine-free so the Engine can import it without
 * a cycle; this module imports both and is used by API routes and employee read
 * models, never by the Engine.
 */

import { and, eq } from "drizzle-orm";
import {
  expireAssessmentAttemptRowIfDue,
  getAssessmentAttemptByNumber,
  getAssessmentAttemptById,
  listAssessmentAttemptsForEmployee,
  startOrResumeAssessmentAttempt,
  submitAssessmentAttempt,
  buildAttemptReportHref,
} from "./assessment-attempts";
import { getDb } from "./db/client";
import { assessmentAttempts, sessions } from "./db/schema";
import { expireIfDue } from "./engine";
import type { EngineOptions } from "./engine/ports";
import { SessionEngineError } from "./engine/types";
import type { AssessmentAttemptRecord } from "./types";

function resolveNow(now?: string): string {
  return now ?? new Date().toISOString();
}

/**
 * Expires one Attempt with the Session Engine when its deadline has passed:
 * every still-active Session linked to the Attempt is finalized first (a Session
 * with a Turn becomes a Session record; a zero-Turn Session is abandoned), then
 * the Attempt auto-submits with `submission_reason = time_limit`.
 *
 * Safe to call on any Attempt at any time: a submitted or not-yet-due Attempt is
 * returned unchanged, and an expired Session whose queue is unavailable leaves the
 * Session for the next lazy read while the Attempt still auto-submits.
 */
export async function expireAssessmentAttemptWithSessions(args: {
  organizationId: number;
  attemptId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptRecord | null> {
  const now = resolveNow(args.now);
  const attempt = await getAssessmentAttemptById(args.organizationId, args.attemptId);
  if (!attempt) return null;
  if (attempt.status !== "in_progress") return attempt;
  if (Date.parse(now) < Date.parse(attempt.deadlineAt)) return attempt;

  const activeSessions = await getDb()
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.organizationId, args.organizationId),
        eq(sessions.assessmentAttemptId, args.attemptId),
        eq(sessions.status, "active"),
      ),
    );
  for (const active of activeSessions) {
    try {
      await expireIfDue(args.organizationId, active.id, {
        ...(args.engineOptions ?? {}),
        clock: () => now,
      });
    } catch {
      // A queue outage during lazy expiry leaves that Session active; the Attempt
      // still auto-submits and the next Session read retries the expiry.
    }
  }
  const { attempt: expired } = await expireAssessmentAttemptRowIfDue({
    organizationId: args.organizationId,
    attemptId: args.attemptId,
    now,
  });
  return expired;
}

/** Expires every due in-progress Attempt of one employee (with its live Sessions). */
export async function expireDueAssessmentAttemptsForEmployee(args: {
  organizationId: number;
  employeeId: number;
  assessmentId?: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<void> {
  const now = resolveNow(args.now);
  const rows = await getDb()
    .select({ id: assessmentAttempts.id, deadlineAt: assessmentAttempts.deadlineAt })
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.organizationId, args.organizationId),
        eq(assessmentAttempts.employeeId, args.employeeId),
        eq(assessmentAttempts.status, "in_progress"),
        ...(args.assessmentId !== undefined ? [eq(assessmentAttempts.assessmentId, args.assessmentId)] : []),
      ),
    );
  for (const row of rows) {
    if (Date.parse(now) < Date.parse(row.deadlineAt)) continue;
    await expireAssessmentAttemptWithSessions({
      organizationId: args.organizationId,
      attemptId: row.id,
      now,
      engineOptions: args.engineOptions,
    });
  }
}

/**
 * Starts or resumes the in-progress Attempt, finalizing any expired live
 * Sessions first. An Attempt that expires on this call auto-submits and refuses
 * with `ATTEMPT_DEADLINE_PASSED` so the caller sends the employee to the report
 * instead of silently starting another Attempt.
 */
export async function startOrResumeAssessmentAttemptWithSessions(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<{ attempt: AssessmentAttemptRecord; created: boolean }> {
  const now = resolveNow(args.now);
  const attempts = await listAssessmentAttemptsForEmployee(
    args.organizationId,
    args.employeeId,
    args.assessmentId,
  );
  const inProgress = attempts.find((attempt) => attempt.status === "in_progress") ?? null;
  if (inProgress && Date.parse(now) >= Date.parse(inProgress.deadlineAt)) {
    const expired = await expireAssessmentAttemptWithSessions({
      organizationId: args.organizationId,
      attemptId: inProgress.id,
      now,
      engineOptions: args.engineOptions,
    });
    throw new SessionEngineError(
      "ATTEMPT_DEADLINE_PASSED",
      "The Attempt reached its time limit and was submitted. Open its report to review it.",
      {
        attemptNumber: expired?.attemptNumber ?? inProgress.attemptNumber,
        status: "submitted",
        reportHref: buildAttemptReportHref(args.assessmentId, inProgress.attemptNumber),
      },
    );
  }
  return startOrResumeAssessmentAttempt({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    now,
  });
}

/**
 * Submits an Attempt, expiring its live Sessions first when the deadline passed.
 * A repeat Submit is a no-op; an incomplete Attempt before the deadline is
 * refused with `ATTEMPT_INCOMPLETE`.
 */
export async function submitAssessmentAttemptWithSessions(args: {
  organizationId: number;
  assessmentId: number;
  employeeId: number;
  attemptNumber?: number | null;
  now?: string;
  engineOptions?: EngineOptions;
}): Promise<AssessmentAttemptRecord> {
  const now = resolveNow(args.now);
  const attempt =
    args.attemptNumber !== null && args.attemptNumber !== undefined
      ? await getAssessmentAttemptByNumber(
          args.organizationId,
          args.assessmentId,
          args.employeeId,
          args.attemptNumber,
        )
      : null;
  if (attempt && attempt.status === "in_progress" && Date.parse(now) >= Date.parse(attempt.deadlineAt)) {
    return (
      (await expireAssessmentAttemptWithSessions({
        organizationId: args.organizationId,
        attemptId: attempt.id,
        now,
        engineOptions: args.engineOptions,
      })) ?? attempt
    );
  }
  return submitAssessmentAttempt({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
    now,
  });
}
