import { EmployeeHome } from "@/components/employee-home/EmployeeHome";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import { buildEmployeeHome } from "@/lib/employee-home";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employee home" };

/**
 * The employee's home: the agreed AI-fluency dashboard (ticket T-20261211-001).
 *
 * The auth guard is unchanged — only the signed-in Employee reaches this page.
 * The dashboard figures are the confirmed static demo data; the read model adds
 * the employee's real identity and the one real link back to the shipped
 * assessment-taking surface, so a live Session is never stranded by the new
 * home. The Ready-Questions table, delivered-Assessment list and Attempt
 * history that this page used to render are not shown on it.
 */
export default async function EmployeePage() {
  const identity = await requireEmployeeIdentity();
  const model = await buildEmployeeHome(identity);

  return <EmployeeHome identity={identity} model={model} />;
}
