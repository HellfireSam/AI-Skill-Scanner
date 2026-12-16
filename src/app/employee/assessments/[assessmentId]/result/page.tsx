import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AssessmentResult } from "@/components/employee-result/AssessmentResult";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { employeeAssessmentReportView, parseAttemptParameter } from "@/lib/employee-assessment-report";
import { buildEmployeeAssessmentReport } from "@/lib/employee-assessment-result";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assessment report" };

/**
 * The employee's **Assessment report** for one Attempt of a delivered
 * Assessment (#344; settled decisions 7–15, 21–22, spec §4–§5).
 *
 * `/employee/assessments/[assessmentId]/result` opens the latest Attempt;
 * `?attempt=<attemptNumber>` opens that Attempt. Every figure derives on read
 * from the Attempt's Sessions and pinned version through
 * `buildAssessmentAttemptResultInput` (#338) and the pure computation in
 * `employee-assessment-report.ts`.
 *
 * Only an Assessment delivered to the signed-in employee and that employee's own
 * Attempt resolve; an unknown Assessment, undelivered Assessment, unknown
 * Attempt, another employee's Attempt or invalid `attempt` parameter is
 * `notFound()`, so the route never leaks another employee's data.
 */
export default async function EmployeeAssessmentReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ assessmentId: rawAssessmentId }, query] = await Promise.all([params, searchParams]);
  const identity = await requireEmployeeIdentity();
  if (identity.employeeId === null) notFound();

  const assessmentId = Number(rawAssessmentId);
  if (!Number.isSafeInteger(assessmentId) || assessmentId <= 0) notFound();

  const attempt = parseAttemptParameter(query.attempt);
  if (!attempt.valid) notFound();

  const loaded = await buildEmployeeAssessmentReport({
    organizationId: identity.organizationId,
    employeeId: identity.employeeId,
    assessmentId,
    attemptNumber: attempt.attemptNumber,
  });
  if (loaded === null) notFound();

  return <AssessmentResult identity={identity} report={employeeAssessmentReportView(loaded.report)} />;
}
