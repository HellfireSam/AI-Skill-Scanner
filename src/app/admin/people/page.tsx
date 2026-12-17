import { requireAdminIdentity } from "@/lib/auth/server";
import { listEmployeeAccountStatuses } from "@/lib/auth/identity";
import { listDepartments, listEmployees, listFunctions } from "@/lib/repository";
import { EmployeeAccessManager, type EmployeeAccessRow } from "@/components/config/EmployeeAccessManager";
import { parseEmployeeDirectoryControls } from "@/lib/employee-directory";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage Accounts" };

export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { organizationId } = await requireAdminIdentity();
  const [functions, departments, employees, accountStatuses] = await Promise.all([
    listFunctions(organizationId),
    listDepartments(organizationId),
    listEmployees(organizationId),
    listEmployeeAccountStatuses(organizationId),
  ]);

  const directoryFunctions = functions.map((fn) => ({ id: fn.id, name: fn.name }));
  const directoryDepartments = departments.map((department) => ({
    id: department.id,
    name: department.name,
    functionId: department.functionId,
  }));
  const initialControls = parseEmployeeDirectoryControls(
    await searchParams,
    directoryFunctions,
    directoryDepartments,
  );

  const rows: EmployeeAccessRow[] = employees.map((employee) => {
    const account = accountStatuses.get(employee.id);
    return {
      id: employee.id,
      name: employee.name,
      email: employee.email,
      jobTitle: employee.jobTitle,
      functionName: employee.functionName,
      departmentName: employee.departmentName,
      // Absent from the status read means no login exists yet: the Employee can be
      // invited from the directory; a pending account can be reissued; an active
      // account offers no invite action.
      accountState: !account ? "none" : account.invited ? "invited" : "active",
    };
  });

  return (
    <div className="page pb-16">
      <EmployeeAccessManager
        employees={rows}
        functions={directoryFunctions}
        departments={directoryDepartments}
        initialControls={initialControls}
      />
    </div>
  );
}
