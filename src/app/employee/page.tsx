import { EmployeeHome } from "@/components/employee-home/EmployeeHome";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { buildEmployeeHome } from "@/lib/employee-home";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employee home" };

/**
 * The employee's home: the agreed AI-fluency dashboard (ticket T-20261211-001),
 * with the live Outstanding work from ticket #345 (settled T-20261214-006).
 *
 * The auth guard is unchanged — only the signed-in Employee reaches this page.
 * The read model supplies the employee's real identity, the delivered
 * Assessments (outstanding / completed with real state, progress, Attempts,
 * Final Score context and due date) and the one next-work action. The four
 * analytics cards keep their approved static figures, unlabelled.
 */
export default async function EmployeePage() {
  const identity = await requireEmployeeIdentity();
  const model = await buildEmployeeHome(identity);

  return <EmployeeHome identity={identity} model={model} />;
}
