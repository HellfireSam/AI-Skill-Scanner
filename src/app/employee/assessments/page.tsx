import type { Metadata } from "next";
import { AssessmentsList } from "@/components/employee-assessments/AssessmentsList";
import { buildEmployeeAssessmentsList } from "@/lib/assessment-attempt-reads";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { parseExpandedAssessmentIds } from "@/lib/employee-assessments-list";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assessments" };

/**
 * The employee **Assessments list** (#342, T-20261214-006; settled decisions
 * 9–10, 12, 16).
 *
 * Only the signed-in Employee reaches this page; the shared auth guard sends
 * other roles to their own home. Every delivered Assessment row comes from the
 * canonical read model `buildEmployeeAssessmentsList`, which expires due
 * Attempts with their live Sessions before reading — this page computes no
 * Final Score or attempt state itself. `?expanded=<assessmentId>` is the
 * contract's View Attempts target and opens that row's Attempts on load.
 */
export default async function EmployeeAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const identity = await requireEmployeeIdentity();
  const query = await searchParams;
  const expandedIds = parseExpandedAssessmentIds(query.expanded);
  const rows =
    identity.employeeId === null
      ? []
      : await buildEmployeeAssessmentsList({
          organizationId: identity.organizationId,
          employeeId: identity.employeeId,
        });

  return <AssessmentsList identity={identity} rows={rows} expandedIds={expandedIds} />;
}
