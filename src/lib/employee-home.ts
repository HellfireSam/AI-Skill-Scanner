/**
 * Employee home read model — ticket #345 (approved dashboard T-20261211-001,
 * settled T-20261214-006; decisions 9 and 16–18).
 *
 * The home's live half comes from the canonical Assessment read model
 * (`buildEmployeeHomeData` in `src/lib/assessment-attempt-reads.ts`): the
 * delivered Assessments split into outstanding and completed rows, their real
 * state, Questions done of N, Attempts used, Final Score with Attempt context,
 * display-only due date and the one next-work action (a live Session resume, an
 * in-progress Attempt resume or the next not-started Assessment). Nothing here
 * recomputes a score, state or route: the read model owns them.
 *
 * The four analytics cards keep their approved static figures in
 * `src/components/employee-home/static-figures.ts`; the employee's own identity
 * in the page head is real. Nothing here writes.
 *
 * Server-only: it reads Postgres through the Assessment Attempt read models.
 */

import { buildEmployeeHomeData } from "./assessment-attempt-reads";
import type { AuthIdentity } from "./auth/identity";
import { COURSE_LIBRARY_PATH } from "./course-catalogue";
import type { EmployeeAssessmentRow, EmployeeHomeData } from "./types";

export interface EmployeeHomeModel {
  /** First name for the page greeting ("Welcome back, Amara"). */
  greetingName: string;
  organizationName: string;
  /** The employee's Department (the primary percentile cohort). */
  departmentName: string | null;
  /** The employee's Function (the second percentile cohort). */
  functionName: string | null;
  /** The employee's authored job title, when their record has one. */
  jobTitle: string | null;
  /** Delivered Assessments with work still to do (not started / in progress). */
  outstanding: EmployeeAssessmentRow[];
  /** Delivered Assessments with a finished Attempt (scoring / completed). */
  completed: EmployeeAssessmentRow[];
  /** The read model's one next-work action; null when nothing is outstanding. */
  nextWork: EmployeeHomeData["nextWork"];
  /** The canonical Course Library route for the nav and the course actions. */
  courseLibraryHref: string;
}

/** A first name for the greeting; the full name is the fallback. */
function firstNameOf(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first && first.length > 0 ? first : name.trim();
}

/**
 * Builds the Employee home model: the real identity strings for the page head
 * plus the canonical Assessment Attempt home data. An identity with no linked
 * Employee record has no delivered Assessments, so it renders the empty state.
 */
export async function buildEmployeeHome(identity: AuthIdentity): Promise<EmployeeHomeModel> {
  const base: EmployeeHomeModel = {
    greetingName: firstNameOf(identity.name),
    organizationName: identity.organizationName,
    departmentName: identity.departmentName,
    functionName: identity.functionName,
    jobTitle: identity.jobTitle,
    outstanding: [],
    completed: [],
    nextWork: null,
    courseLibraryHref: COURSE_LIBRARY_PATH,
  };
  if (identity.employeeId === null) return base;

  const home = await buildEmployeeHomeData({
    organizationId: identity.organizationId,
    employeeId: identity.employeeId,
  });
  return {
    ...base,
    outstanding: home.outstanding,
    completed: home.completed,
    nextWork: home.nextWork,
    courseLibraryHref: home.courseLibraryHref,
  };
}
