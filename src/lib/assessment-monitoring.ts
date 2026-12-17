/**
 * Real Assessment monitoring counts (#338, settled 14 Dec 2026).
 *
 * "Started" is the number of distinct employees who have begun the Assessment:
 * an Assessment-level Attempt or an examinee Session under it (a legacy
 * per-Question Session still counts as started work). "Submission" (#415) is the
 * number of distinct employees with at least one submitted Assessment-level
 * Attempt; `submittedAttempts` still counts Attempts (a second Attempt by the
 * same employee is another Attempt, not another employee). Preview Runs never
 * count — they are neither Attempts nor examinee Sessions and have no employee —
 * and are reported separately.
 *
 * Kept dependency-free of the Assessment repository and Attempt lifecycle so both
 * can read the same numbers without an import cycle.
 */

import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "./db/client";
import { assessmentAttempts, assessmentExaminees, assessments, sessions } from "./db/schema";
import type { AssessmentMonitoringCounts } from "./types";

/** Monitoring counts for every Assessment in the Organization (or the named ones). */
export async function loadAssessmentMonitoringCounts(
  organizationId: number,
  assessmentIds?: number[],
): Promise<Map<number, AssessmentMonitoringCounts>> {
  const db = getDb();
  const ids =
    assessmentIds ??
    (
      await db
        .select({ id: assessments.id })
        .from(assessments)
        .where(eq(assessments.organizationId, organizationId))
    ).map((row) => row.id);
  const result = new Map<number, AssessmentMonitoringCounts>();
  for (const id of ids) {
    result.set(id, {
      assessmentId: id,
      startedCount: 0,
      inProgressAttempts: 0,
      submittedAttempts: 0,
      submittedEmployeeCount: 0,
      previewRunCount: 0,
    });
  }
  if (ids.length === 0) return result;

  const [attemptRows, examineeSessionRows, previewRows, namedExamineeRows] = await Promise.all([
    db
      .select({
        assessmentId: assessmentAttempts.assessmentId,
        employeeId: assessmentAttempts.employeeId,
        status: assessmentAttempts.status,
      })
      .from(assessmentAttempts)
      .where(
        and(eq(assessmentAttempts.organizationId, organizationId), inArray(assessmentAttempts.assessmentId, ids)),
      ),
    db
      .select({ assessmentId: sessions.assessmentId, employeeId: sessions.employeeId })
      .from(sessions)
      .where(
        and(
          eq(sessions.organizationId, organizationId),
          eq(sessions.origin, "examinee"),
          inArray(sessions.assessmentId, ids),
        ),
      ),
    db
      .select({ assessmentId: sessions.assessmentId })
      .from(sessions)
      .where(
        and(
          eq(sessions.organizationId, organizationId),
          eq(sessions.origin, "preview"),
          inArray(sessions.assessmentId, ids),
        ),
      ),
    // Submission counts the named Examinees who have submitted (#415): an
    // employee removed from the audience after submitting no longer makes the
    // column read `N of M` with N > M.
    db
      .select({
        assessmentId: assessmentExaminees.assessmentId,
        employeeId: assessmentExaminees.employeeId,
      })
      .from(assessmentExaminees)
      .where(inArray(assessmentExaminees.assessmentId, ids)),
  ]);

  const starters = new Map<number, Set<number>>();
  const submitters = new Map<number, Set<number>>();
  const addStarter = (assessmentId: number, employeeId: number | null): void => {
    if (employeeId === null) return;
    const set = starters.get(assessmentId) ?? new Set<number>();
    set.add(employeeId);
    starters.set(assessmentId, set);
  };
  const addSubmitter = (assessmentId: number, employeeId: number | null): void => {
    if (employeeId === null) return;
    const set = submitters.get(assessmentId) ?? new Set<number>();
    set.add(employeeId);
    submitters.set(assessmentId, set);
  };
  for (const row of attemptRows) {
    addStarter(row.assessmentId, row.employeeId);
    const counts = result.get(row.assessmentId);
    if (!counts) continue;
    if (row.status === "in_progress") {
      counts.inProgressAttempts += 1;
    } else {
      counts.submittedAttempts += 1;
      addSubmitter(row.assessmentId, row.employeeId);
    }
  }
  for (const row of examineeSessionRows) {
    if (row.assessmentId === null) continue;
    addStarter(row.assessmentId, row.employeeId);
  }
  for (const row of previewRows) {
    if (row.assessmentId === null) continue;
    const counts = result.get(row.assessmentId);
    if (counts) counts.previewRunCount += 1;
  }
  for (const [assessmentId, set] of starters) {
    const counts = result.get(assessmentId);
    if (counts) counts.startedCount = set.size;
  }
  const namedExaminees = new Map<number, Set<number>>();
  for (const row of namedExamineeRows) {
    const set = namedExaminees.get(row.assessmentId) ?? new Set<number>();
    set.add(row.employeeId);
    namedExaminees.set(row.assessmentId, set);
  }
  for (const [assessmentId, set] of submitters) {
    const counts = result.get(assessmentId);
    if (!counts) continue;
    const named = namedExaminees.get(assessmentId);
    counts.submittedEmployeeCount = named
      ? [...set].filter((employeeId) => named.has(employeeId)).length
      : 0;
  }
  return result;
}
