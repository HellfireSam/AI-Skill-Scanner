import Link from "next/link";
import { listEmployeeAccountStatuses } from "@/lib/auth/identity";
import { requireAdminIdentity } from "@/lib/auth/server";
import { listEmployees, listFunctions } from "@/lib/repository";
import { EmployeeAccessManager, type EmployeeAccessRow } from "@/components/config/EmployeeAccessManager";
import { ChevronRightIcon } from "@/components/icons";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "People" };

export default async function PeoplePage() {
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
    <div className="page pb-16">
      <PageHeader
        title="People"
        subtitle="Everyone in your Organization who can be assessed. Accounts are invite-based and Organization-scoped; you create the account, receive a one-time link, and pass it on out of band."
        actions={
          <Link href="#access" className="btn btn-secondary">
            Invite an employee
            <ChevronRightIcon className="icon" aria-hidden="true" />
          </Link>
        }
      />
      <EmployeeAccessManager
        employees={rows}
        functions={functions.map((fn) => ({ id: fn.id, name: fn.name }))}
      />
    </div>
  );
}
