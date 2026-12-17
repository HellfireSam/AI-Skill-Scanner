import { EmployeeHome } from "@/components/employee-home/EmployeeHome";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { buildEmployeeHome } from "@/lib/employee-home";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employee home" };

/**
 * The employee's home: the agreed AI-fluency dashboard (ticket T-20261211-001;
 * revised by T-20261217-001).
 *
 * The auth guard is unchanged — only the signed-in Employee reaches this page.
 * The read model supplies the employee's real identity, the delivered
 * Assessments (the outstanding rows the Upcoming Assessments card renders, and
 * the completed ones behind the status strip, fluency, performance and
 * takeaways) and the one next-work action. All five cards are real; the static
 * course counters and completed-row meta are gone.
 */
export default async function EmployeePage() {
  const identity = await requireEmployeeIdentity();
  const model = await buildEmployeeHome(identity);

  return <EmployeeHome identity={identity} model={model} />;
}
