/**
 * Employee home read model — ticket T-20261211-001 (confirmed).
 *
 * The confirmed design is a single-screen dashboard; its numbers are the agreed
 * static demo data in `src/components/employee-home/demo-data.ts` (the issuer
 * approved shipping the mock AS-IS). This module supplies the parts that are
 * **not** demo data: the employee's own identity in the page head and one real
 * link so the shipped assessment-taking surface stays reachable from the home —
 * a live Session to resume first, otherwise the next takeable piece of work.
 *
 * Nothing here writes. The link targets are the shipped routes
 * (`/employee/questions/<key>` and its Assessment-scoped form); no course or
 * learning-library route exists yet, so the remaining affordances stay static.
 *
 * Server-only: it reads Postgres through the employee workspace and the
 * Assessment delivery read model.
 */

import { listDeliveredAssessmentsForEmployee } from "./assessment-delivery";
import type { AuthIdentity } from "./auth/identity";
import { buildEmployeeWorkspace } from "./employee-workspace";

export interface EmployeeHomeModel {
  /** First name for the page greeting ("Welcome back, Amara"). */
  greetingName: string;
  organizationName: string;
  /** The employee's Department (the primary percentile cohort). */
  departmentName: string | null;
  /** The employee's Function (the second percentile cohort). */
  functionName: string | null;
  /**
   * The employee's real next piece of work on the shipped take surface: a live
   * Session to resume if there is one, otherwise the next takeable Assessment
   * Question, otherwise the next takeable direct-delivery Question. Null when
   * the employee has nothing takeable right now — the dashboard then keeps the
   * proposal's static affordance.
   */
  nextWorkHref: string | null;
  /** True when `nextWorkHref` is a live Session to resume rather than a fresh start. */
  resuming: boolean;
}

/** Delivered-Assessment Question route; carries the Assessment whose policy it runs under. */
function deliveredQuestionHref(questionKey: string, assessmentId: number): string {
  return `/employee/questions/${questionKey}?assessmentId=${assessmentId}`;
}

/** A first name for the greeting; the full name is the fallback. */
function firstNameOf(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first && first.length > 0 ? first : name.trim();
}

/**
 * Builds the real half of the Employee home: identity strings for the page head
 * and the one real action target. The static dashboard figures are read by the
 * components straight from the demo-data module.
 */
export async function buildEmployeeHome(identity: AuthIdentity): Promise<EmployeeHomeModel> {
  const base: EmployeeHomeModel = {
    greetingName: firstNameOf(identity.name),
    organizationName: identity.organizationName,
    departmentName: identity.departmentName,
    functionName: identity.functionName,
    nextWorkHref: null,
    resuming: false,
  };
  if (identity.employeeId === null) return base;

  const employeeId = identity.employeeId;
  // The two delivery read models are independent: a Question may be delivered
  // through an Assessment or directly to the Function, and a live Session may
  // sit on either kind of Question.
  const [deliveredAssessments, workspace] = await Promise.all([
    listDeliveredAssessmentsForEmployee(identity.organizationId, employeeId),
    buildEmployeeWorkspace(identity),
  ]);

  // 1. Resume first: a live Session must never be stranded behind a Start link.
  for (const assessment of deliveredAssessments) {
    for (const question of assessment.questions) {
      if (question.activeSession !== null) {
        return {
          ...base,
          nextWorkHref: deliveredQuestionHref(
            question.questionKey,
            question.activeSession.assessmentId ?? assessment.assessmentId,
          ),
          resuming: true,
        };
      }
    }
  }
  for (const row of workspace.readyQuestions) {
    if (row.activeSessionId !== null) {
      return { ...base, nextWorkHref: `/employee/questions/${row.questionKey}`, resuming: true };
    }
  }

  // 2. Otherwise the next takeable work, Assessment-delivered Questions first.
  for (const assessment of deliveredAssessments) {
    for (const question of assessment.questions) {
      if (question.canStart) {
        return {
          ...base,
          nextWorkHref: deliveredQuestionHref(question.questionKey, assessment.assessmentId),
          resuming: false,
        };
      }
    }
  }
  for (const row of workspace.readyQuestions) {
    if (row.canStart) {
      return { ...base, nextWorkHref: `/employee/questions/${row.questionKey}`, resuming: false };
    }
  }

  return base;
}
