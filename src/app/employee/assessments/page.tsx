import type { Metadata } from "next";
import { AssessmentsList } from "@/components/employee-assessments/AssessmentsList";
import { buildEmployeeAssessmentsList } from "@/lib/assessment-attempt-reads";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import {
  EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC,
  buildEmployeeAssessmentListViews,
  resolveEmployeeAssessmentsTab,
} from "@/lib/employee-assessments-list";
import { parseListControls } from "@/lib/list-controls";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assessments" };

/**
 * The employee **Assessments list** (#342, T-20261214-006; #417 two tabs and
 * shared toolbar).
 *
 * Only the signed-in Employee reaches this page; the shared auth guard sends
 * other roles to their own home. Every delivered Assessment row comes from the
 * canonical read model `buildEmployeeAssessmentsList`, which expires due
 * Attempts with their live Sessions before reading — this page computes no
 * Final Score or Attempt state itself.
 *
 * The list opens one of two tabs (`?tab=outstanding|completed`, default
 * Outstanding; legacy `?tab=scoring` resolves to Completed). Legacy
 * `?expanded=<assessmentId>` links from the old View Attempts target resolve to
 * that row's tab, or Completed when the row is no longer present; there is no
 * inline Attempts expansion any more. The shared List controls query
 * (`q`, `type`, `status`, `sort`) is parsed here so the first client render
 * already matches the URL.
 */
export default async function EmployeeAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const identity = await requireEmployeeIdentity();
  const query = await searchParams;
  const rows =
    identity.employeeId === null
      ? []
      : await buildEmployeeAssessmentsList({
          organizationId: identity.organizationId,
          employeeId: identity.employeeId,
        });
  const views = buildEmployeeAssessmentListViews(rows);
  const initialTab = resolveEmployeeAssessmentsTab({
    tab: query.tab,
    expanded: query.expanded,
    views,
  });
  const initialControls = parseListControls(query, EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC);

  return (
    <AssessmentsList
      identity={identity}
      views={views}
      initialTab={initialTab}
      initialControls={initialControls}
    />
  );
}
