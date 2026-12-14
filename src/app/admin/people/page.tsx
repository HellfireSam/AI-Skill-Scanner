import { requireAdminIdentity } from "@/lib/auth/server";
import { listDepartments, listEmployees, listFunctions } from "@/lib/repository";
import { EmployeeAccessManager, type EmployeeAccessRow } from "@/components/config/EmployeeAccessManager";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage Accounts" };

export default async function PeoplePage() {
  const { organizationId } = await requireAdminIdentity();
  const [functions, departments, employees] = await Promise.all([
    listFunctions(organizationId),
    listDepartments(organizationId),
    listEmployees(organizationId),
  ]);

  const rows: EmployeeAccessRow[] = employees.map((employee) => ({
    id: employee.id,
    name: employee.name,
    email: employee.email,
    jobTitle: employee.jobTitle,
    functionName: employee.functionName,
    departmentName: employee.departmentName,
  }));

  return (
    <div className="page pb-16">
      <PageHeader title="Manage Accounts" subtitle="Everyone in your Organization who can be assessed" />
      <EmployeeAccessManager
        employees={rows}
        functions={functions.map((fn) => ({ id: fn.id, name: fn.name }))}
        departments={departments.map((department) => ({
          id: department.id,
          name: department.name,
          functionId: department.functionId,
        }))}
      />
    </div>
  );
}
