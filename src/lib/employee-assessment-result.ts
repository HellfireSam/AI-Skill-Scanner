/**
 * Employee Assessment report — server read wiring (#344; settled decisions
 * 7–15, 21–22).
 *
 * The figures live in the pure `employee-assessment-report.ts` computation.
 * This module supplies the two database-backed pieces around it:
 *
 * - `buildEmployeeAssessmentReport`: loads one Attempt's canonical report input
 *   through `buildAssessmentAttemptResultInput` (#338) and derives the report.
 *   An undelivered Assessment, an unknown Attempt or another employee's Attempt
 *   returns null, which the route turns into `notFound()`.
 * - `findSessionAssessmentReportTarget`: resolves the Assessment report an
 *   employee's Session belongs to, so `/sessions/[sessionId]` no longer renders
 *   a per-Question report for an employee (the admin Session report is
 *   unchanged).
 *
 * Server-only: it reads Postgres through the Attempt read models.
 */

import { and, eq } from "drizzle-orm";
import { buildAssessmentAttemptResultInput } from "./assessment-attempt-reads";
import {
  computeEmployeeAssessmentReport,
  type AssessmentReportModel,
  type ComputeEmployeeAssessmentReportOptions,
} from "./employee-assessment-report";
import { getDb } from "./db/client";
import { assessmentAttempts, sessions } from "./db/schema";
import type { AssessmentAttemptResultInput } from "./types";

export type { AssessmentReportModel } from "./employee-assessment-report";

export interface LoadedEmployeeAssessmentReport {
  input: AssessmentAttemptResultInput;
  report: AssessmentReportModel;
}

/**
 * Loads the Assessment report for one Attempt of the signed-in employee.
 * `attemptNumber` absent means the latest Attempt (the bare report route).
 * Returns null when the Assessment is not delivered to this employee, the
 * Attempt does not exist for them, or there is no Attempt yet.
 */
export async function buildEmployeeAssessmentReport(args: {
  organizationId: number;
  employeeId: number;
  assessmentId: number;
  attemptNumber?: number | null;
  now?: string;
  /** Test/preview seam for the report computation (never used by the route). */
  reportOptions?: ComputeEmployeeAssessmentReportOptions;
}): Promise<LoadedEmployeeAssessmentReport | null> {
  const input = await buildAssessmentAttemptResultInput({
    organizationId: args.organizationId,
    assessmentId: args.assessmentId,
    employeeId: args.employeeId,
    attemptNumber: args.attemptNumber ?? null,
    ...(args.now !== undefined ? { now: args.now } : {}),
  });
  if (!input) return null;
  return { input, report: computeEmployeeAssessmentReport(input, args.reportOptions) };
}

export interface SessionAssessmentReportTarget {
  assessmentId: number;
  /** The Attempt the Session ran inside, or null for a legacy Assessment Session. */
  attemptNumber: number | null;
}

/**
 * The Assessment report target for a Session, or null when the Session did not
 * run under an Assessment (a directly-delivered / legacy Session has no employee
 * report). Employees are redirected to the Assessment report by
 * `/sessions/[sessionId]`; admins keep the per-Question Session report.
 */
export async function findSessionAssessmentReportTarget(
  organizationId: number,
  sessionId: number,
): Promise<SessionAssessmentReportTarget | null> {
  const [row] = await getDb()
    .select({
      assessmentId: sessions.assessmentId,
      attemptNumber: assessmentAttempts.attemptNumber,
    })
    .from(sessions)
    .leftJoin(assessmentAttempts, eq(assessmentAttempts.id, sessions.assessmentAttemptId))
    .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)))
    .limit(1);
  if (!row || row.assessmentId === null) return null;
  return { assessmentId: row.assessmentId, attemptNumber: row.attemptNumber ?? null };
}
