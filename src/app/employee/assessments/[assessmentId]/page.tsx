import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { buildAssessmentAttemptState } from "@/lib/assessment-attempt-reads";
import { startOrResumeAssessmentAttemptWithSessions } from "@/lib/assessment-attempt-runtime";
import { buildAttemptReportHref } from "@/lib/assessment-attempts";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import {
  attemptJourneyHref,
  buildEmployeeAttemptEntryView,
  parsePositiveInteger,
} from "@/lib/employee-assessment-attempt";
import { SessionEngineError } from "@/lib/engine/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assessment" };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The Attempt entry resolver (`/employee/assessments/[assessmentId]`; contract
 * route #343, newest T-20261214-006 UI).
 *
 * There is no overview page: the route resolves straight into the journey.
 * A resuming Attempt opens its current Question (or the last Question when only
 * the explicit Submit remains) at once; a not-started Assessment starts its
 * Attempt and opens Question 1; a finished/scoring Assessment opens its
 * per-Attempt Assessment report. `?action=start` and `?action=retake` (the
 * Assessments list links) run the same Attempt start lifecycle; Retake/New
 * attempt is never offered from the journey itself. The read model owns the
 * snapshot, policy and one-clock rules; this page only redirects.
 */
export default async function EmployeeAssessmentEntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { assessmentId: rawAssessmentId } = await params;
  const query = await searchParams;
  const assessmentId = parsePositiveInteger(rawAssessmentId);
  if (assessmentId === null) notFound();

  const identity = await requireEmployeeIdentity();
  if (identity.employeeId === null) notFound();
  const employeeId = identity.employeeId;

  const view = await buildEmployeeAttemptEntryView(identity, assessmentId);
  if (view === null) notFound();

  const action = firstParam(query.action);

  // An in-progress Attempt always resumes; nothing is started or replaced and
  // the one clock keeps running. The read model already expired due Attempts.
  if (view.resuming) {
    if (view.journeyHref !== null) redirect(view.journeyHref);
    redirect("/employee/assessments");
  }

  const wantsRetake = action === "retake";
  const wantsStart = !wantsRetake && view.state === "not_started" && view.canStart;
  const shouldStart = (wantsRetake && view.canRetake) || wantsStart;

  if (shouldStart) {
    try {
      const started = await startOrResumeAssessmentAttemptWithSessions({
        organizationId: identity.organizationId,
        assessmentId,
        employeeId,
      });
      const state = await buildAssessmentAttemptState({
        organizationId: identity.organizationId,
        assessmentId,
        employeeId,
        attemptNumber: started.attempt.attemptNumber,
      });
      if (state !== null) redirect(attemptJourneyHref(state));
      if (view.reportHref !== null) redirect(view.reportHref);
      redirect("/employee/assessments");
    } catch (error) {
      if (error instanceof SessionEngineError) {
        if (error.code === "ATTEMPT_DEADLINE_PASSED") {
          const report =
            typeof error.details.reportHref === "string"
              ? error.details.reportHref
              : (view.reportHref ?? buildAttemptReportHref(assessmentId, 1));
          redirect(report);
        }
        if (error.code === "ATTEMPT_LIMIT_REACHED") {
          if (view.reportHref !== null) redirect(view.reportHref);
          redirect("/employee/assessments");
        }
        if (
          error.code === "NOT_READY" ||
          error.code === "FORBIDDEN" ||
          error.code === "ASSESSMENT_NOT_FOUND"
        ) {
          notFound();
        }
      }
      throw error;
    }
  }

  // Completed/scoring lands on its per-Attempt Assessment report; an exhausted
  // or otherwise action-less row goes back to the Assessments list.
  if (view.journeyHref !== null) redirect(view.journeyHref);
  if (view.reportHref !== null) redirect(view.reportHref);
  redirect("/employee/assessments");
}
