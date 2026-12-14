import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AssessmentResult } from "@/components/employee-result/AssessmentResult";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { buildEmployeeAssessmentResult } from "@/lib/employee-assessment-result";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assessment results" };

/**
 * The employee's result for one delivered Assessment — ticket T-20261214-002
 * (confirmed). The issuer chose the proposal's `dashboard` design and approved
 * shipping it as an approved demo-data result surface (the T-20261211-001/002
 * precedent): the Assessment's identity, name and Question composition and the
 * employee's own identity are real; the result figures are the approved demo
 * data selected by `buildEmployeeAssessmentResult`.
 *
 * Only an Assessment delivered to the signed-in employee resolves — anything
 * else is `notFound()`, so the route never reveals another employee's result.
 */
export default async function EmployeeAssessmentResultPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const { assessmentId: rawAssessmentId } = await params;
  const identity = await requireEmployeeIdentity();

  const assessmentId = Number(rawAssessmentId);
  if (!Number.isSafeInteger(assessmentId) || assessmentId <= 0) notFound();

  const model = await buildEmployeeAssessmentResult(identity, assessmentId);
  if (model === null) notFound();

  return <AssessmentResult identity={identity} model={model} />;
}
