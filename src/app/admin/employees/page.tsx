import Link from "next/link";
import { listEmployeeAccountStatuses } from "@/lib/auth/identity";
import { requireAdminIdentity } from "@/lib/auth/server";
import { listEmployees, listFunctions } from "@/lib/repository";
import { EmployeeAccessManager, type EmployeeAccessRow } from "@/components/config/EmployeeAccessManager";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const { organizationId } = await requireAdminIdentity();
  const [functions, employees, accounts] = await Promise.all([
    listFunctions(organizationId),
    listEmployees(organizationId),
    listEmployeeAccountStatuses(organizationId),
  ]);

  const rows: EmployeeAccessRow[] = employees.map((employee) => {
    const account = accounts.get(employee.id);
    return {
      id: employee.id,
      name: employee.name,
      email: employee.email,
      seniority: employee.seniority,
      functionName: employee.functionName,
      account: account ? (account.invited ? "invited" : "active") : "none",
    };
  });

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/dashboard">Dashboard</Link>
        <span>/</span>
        <span>Employees</span>
      </nav>
      <PageHeader
        title="Employee access"
        subtitle="Accounts are invite-based and Organization-scoped. The admin creates the account, receives a one-time link, and passes it to the employee out of band — no email provider is required."
      />
      <EmployeeAccessManager
        employees={rows}
        functions={functions.map((fn) => ({ id: fn.id, name: fn.name }))}
      />
    </div>
  );
}
