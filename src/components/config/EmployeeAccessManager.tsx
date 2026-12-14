"use client";

import { useState } from "react";
import { CheckIcon } from "@/components/icons";

export interface EmployeeAccessRow {
  id: number;
  name: string;
  email: string;
  /** The employee's authored job title (#234). */
  jobTitle: string;
  functionName: string;
  departmentName: string;
}

export interface FunctionOption {
  id: number;
  name: string;
}

export interface DepartmentOption {
  id: number;
  name: string;
  /** The Function this Department sits under. */
  functionId: number;
}

interface InviteResult {
  employeeId: number;
  email: string;
  name: string;
  url: string;
  expiresAt: string;
}

async function postJson(body: Record<string, unknown>): Promise<
  { ok: true; invite: InviteResult } | { ok: false; error: string }
> {
  const response = await fetch("/api/admin/employees", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    invite?: InviteResult;
    error?: string;
  };
  if (!response.ok || !payload.ok || !payload.invite) {
    return { ok: false, error: payload.error ?? `Request failed (${response.status})` };
  }
  return { ok: true, invite: payload.invite };
}

/**
 * The Manage Accounts surface: one page for creating an employee account and
 * handing over its one-time invite link.
 *
 * An Employee belongs to a Function and to a Department *within* that Function,
 * so the invite form asks for both: choosing a Function narrows the Department
 * list, and the directory shows the two side by side.
 */
export function EmployeeAccessManager({
  employees,
  functions,
  departments,
}: {
  employees: EmployeeAccessRow[];
  functions: FunctionOption[];
  departments: DepartmentOption[];
}) {
  const [rows, setRows] = useState(employees);
  const [invites, setInvites] = useState<InviteResult[]>([]);
  const [copied, setCopied] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const initialFunctionId = functions[0]?.id ?? 0;
  const firstDepartmentIdFor = (targetFunctionId: number): number =>
    departments.find((department) => department.functionId === targetFunctionId)?.id ?? 0;
  const [functionId, setFunctionId] = useState(initialFunctionId);
  const [departmentId, setDepartmentId] = useState(() => firstDepartmentIdFor(initialFunctionId));

  const functionDepartments = departments.filter((department) => department.functionId === functionId);

  function chooseFunction(nextFunctionId: number): void {
    setFunctionId(nextFunctionId);
    setDepartmentId(firstDepartmentIdFor(nextFunctionId));
  }

  function recordInvite(invite: InviteResult): void {
    setInvites((current) => [invite, ...current.filter((entry) => entry.employeeId !== invite.employeeId)]);
  }

  async function copyLink(invite: InviteResult): Promise<void> {
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied(invite.employeeId);
      setTimeout(() => setCopied((current) => (current === invite.employeeId ? null : current)), 1500);
    } catch {
      setCopied(null);
    }
  }

  async function createAndInvite(formData: FormData): Promise<void> {
    setError(null);
    setCreating(true);
    const formFunctionId = Number(formData.get("functionId") ?? 0);
    const formDepartmentId = Number(formData.get("departmentId") ?? 0);
    const jobTitle = String(formData.get("jobTitle") ?? "").trim();
    const result = await postJson({
      name: String(formData.get("name") ?? ""),
      email: String(formData.get("email") ?? ""),
      functionId: formFunctionId,
      departmentId: formDepartmentId,
      jobTitle,
    });
    setCreating(false);
    if (result.ok) {
      recordInvite(result.invite);
      // A successful server action resets the native form, including the two
      // selects. Re-render them from state in their pristine pair so the visible
      // fields always match what the next submit would send (a reset form that
      // showed Business next to an IT Department would otherwise be refused).
      setFunctionId(initialFunctionId);
      setDepartmentId(firstDepartmentIdFor(initialFunctionId));
      setRows((current) => [
        ...current,
        {
          id: result.invite.employeeId,
          name: result.invite.name,
          email: result.invite.email,
          jobTitle,
          functionName: functions.find((entry) => entry.id === formFunctionId)?.name ?? "—",
          departmentName:
            departments.find((entry) => entry.id === formDepartmentId)?.name ?? "—",
        },
      ]);
    } else {
      setError(result.error);
    }
  }

  return (
    <>
      <section className="band access-band bleed scroll-mt-24" id="access" aria-labelledby="access-title">
        <div className="band-inner">
          <h2 id="access-title" className="section-title">
            Employee access
          </h2>
          <p className="section-sub">
            Create the account and the invite link in one step. Every employee belongs to a Function
            and to a Department within it. No email provider is required — copy the link and send it
            to the employee yourself
          </p>
          {error ? (
            <p role="alert" className="note note-danger mt-4 max-w-[72ch]">
              {error}
            </p>
          ) : null}
          <form action={createAndInvite} className="access-form">
            <label className="field">
              <span className="label">Name</span>
              <input className="input" name="name" placeholder="Full name" required />
            </label>
            <label className="field">
              <span className="label">Email</span>
              <input className="input" name="email" type="email" placeholder="name@hk.pwc.com" required />
            </label>
            <label className="field">
              <span className="label">Job title</span>
              <input
                className="input"
                name="jobTitle"
                placeholder="Senior Consultant"
                required
                maxLength={120}
              />
            </label>
            <label className="field">
              <span className="label">Function</span>
              <select
                className="select"
                name="functionId"
                required
                value={functionId}
                onChange={(event) => chooseFunction(Number(event.target.value))}
              >
                {functions.map((fn) => (
                  <option key={fn.id} value={fn.id}>
                    {fn.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Department</span>
              <select
                className="select"
                name="departmentId"
                required
                value={departmentId}
                onChange={(event) => setDepartmentId(Number(event.target.value))}
                disabled={functionDepartments.length === 0}
              >
                {functionDepartments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="btn btn-primary w-full"
              disabled={creating || departmentId === 0}
            >
              {creating ? "Creating…" : "Create account & invite"}
            </button>
          </form>

          {invites.length > 0 ? (
            <div className="mt-6 max-w-[72ch]">
              <h3 className="sub-title">Invite links to pass on out of band</h3>
              <p className="section-sub">
                No email is sent by the platform. Each link can be redeemed once and expires
              </p>
              <ul className="mt-3 space-y-2">
                {invites.map((invite) => (
                  <li key={invite.employeeId} className="note">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="row-title">
                        {invite.name} · {invite.email}
                      </span>
                      <span className="helper faint">
                        expires {new Date(invite.expiresAt).toLocaleString("en-GB")}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <code className="min-w-0 flex-1 break-all helper">{invite.url}</code>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void copyLink(invite)}
                      >
                        {copied === invite.employeeId ? (
                          <>
                            <CheckIcon className="icon" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          "Copy link"
                        )}
                      </button>
                      <span role="status" aria-live="polite" className="sr-only">
                        {copied === invite.employeeId ? "Invite link copied" : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </section>

      <section className="section" aria-labelledby="directory-title">
        <div className="section-head">
          <div>
            <h2 id="directory-title" className="section-title">Directory</h2>
            <p className="section-sub">
              <span className="num">{rows.length}</span> people across{" "}
              <span className="num">{functions.length}</span> functions and{" "}
              <span className="num">{departments.length}</span> departments
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th className="hidden lg:table-cell">Job title</th>
                <th className="hidden md:table-cell">Function</th>
                <th className="hidden sm:table-cell">Department</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><span className="row-title">{row.name}</span></td>
                  <td className="muted">{row.email}</td>
                  <td className="hidden lg:table-cell">{row.jobTitle}</td>
                  <td className="hidden md:table-cell">{row.functionName}</td>
                  <td className="hidden sm:table-cell">{row.departmentName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
