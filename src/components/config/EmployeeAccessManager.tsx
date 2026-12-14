"use client";

import { useState, type FormEvent } from "react";
import { CheckIcon } from "@/components/icons";
import { Stamp } from "@/components/ui";

/** Whether an Employee can be invited, already has a pending invite, or is active. */
export type EmployeeAccountState = "none" | "invited" | "active";

export interface EmployeeAccountAction {
  /** Client-facing state label shown in the Account column. */
  label: string;
  /** Dot/tone of the state marker. */
  tone: "neutral" | "pending" | "ready";
  /** The only invite action the state allows; null once the account is active. */
  action: "invite" | "reissue" | null;
  actionLabel: string | null;
}

/** The one mapping from account state to its label, marker tone and allowed action. */
export const EMPLOYEE_ACCOUNT_ACTIONS: Record<EmployeeAccountState, EmployeeAccountAction> = {
  none: { label: "Not invited", tone: "neutral", action: "invite", actionLabel: "Invite" },
  invited: { label: "Invite pending", tone: "pending", action: "reissue", actionLabel: "Reissue link" },
  active: { label: "Active", tone: "ready", action: null, actionLabel: null },
};

export interface EmployeeAccessRow {
  id: number;
  name: string;
  email: string;
  /** The employee's authored job title (#234). */
  jobTitle: string;
  functionName: string;
  departmentName: string;
  accountState: EmployeeAccountState;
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
  /** True when the link replaces an earlier pending invite. */
  reissued?: boolean;
}

type PostInviteResult =
  | { ok: true; invite: InviteResult }
  | { ok: false; error: string };

async function postJson(body: Record<string, unknown>): Promise<PostInviteResult> {
  let response: Response;
  try {
    response = await fetch("/api/admin/employees", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: "The server could not be reached. Check your connection and try again." };
  }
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
 * The Manage Accounts surface: create a new employee account, invite an
 * existing unactivated Employee, or reissue a pending one-time invite link.
 *
 * An Employee belongs to a Function and to a Department *within* that Function,
 * so the invite form asks for both: choosing a Function narrows the Department
 * list, and the directory shows the two side by side. The directory's Account
 * column reflects each Employee's login state (not invited · invite pending ·
 * active) and offers only the action that state allows; the pending state comes
 * from the server read, so it survives a reload. The create form keeps its
 * typed fields when a submit fails so the admin can fix the error and retry.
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
  const [formError, setFormError] = useState<string | null>(null);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [directoryNotice, setDirectoryNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busyEmployeeId, setBusyEmployeeId] = useState<number | null>(null);
  const initialFunctionId = functions[0]?.id ?? 0;
  const firstDepartmentIdFor = (targetFunctionId: number): number =>
    departments.find((department) => department.functionId === targetFunctionId)?.id ?? 0;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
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

  async function createAndInvite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setFormError(null);
    setCreating(true);
    const result = await postJson({
      name,
      email,
      functionId,
      departmentId,
      jobTitle: jobTitle.trim(),
    });
    setCreating(false);
    if (!result.ok) {
      // Leave the typed name, email, job title and both selects in state so the
      // admin can correct the error and retry without retyping everything.
      setFormError(result.error);
      return;
    }
    recordInvite(result.invite);
    setName("");
    setEmail("");
    setJobTitle("");
    setFunctionId(initialFunctionId);
    setDepartmentId(firstDepartmentIdFor(initialFunctionId));
    setRows((current) => [
      ...current,
      {
        id: result.invite.employeeId,
        name: result.invite.name,
        email: result.invite.email,
        jobTitle: jobTitle.trim(),
        functionName: functions.find((entry) => entry.id === functionId)?.name ?? "—",
        departmentName:
          departments.find((entry) => entry.id === departmentId)?.name ?? "—",
        accountState: "invited",
      },
    ]);
  }

  async function inviteExistingEmployee(row: EmployeeAccessRow): Promise<void> {
    setDirectoryError(null);
    setDirectoryNotice(null);
    setBusyEmployeeId(row.id);
    const result = await postJson({ employeeId: row.id });
    setBusyEmployeeId((current) => (current === row.id ? null : current));
    if (!result.ok) {
      setDirectoryError(
        row.accountState === "invited"
          ? `Could not reissue an invite link for ${row.name}: ${result.error}`
          : `Could not invite ${row.name}: ${result.error}`,
      );
      return;
    }
    recordInvite(result.invite);
    setRows((current) =>
      current.map((entry) => (entry.id === row.id ? { ...entry, accountState: "invited" } : entry)),
    );
    setDirectoryNotice(
      result.invite.reissued
        ? `A fresh invite link for ${row.name} is ready under Invite links. The previous link no longer works.`
        : `An invite link for ${row.name} is ready under Invite links.`,
    );
  }

  return (
    <>
      <section className="band access-band bleed scroll-mt-24" id="access" aria-labelledby="access-title">
        <div className="band-inner">
          <h2 id="access-title" className="section-title">
            Employee access
          </h2>
          <p className="section-sub">
            Create a new account and its invite link in one step. To invite someone already in the
            directory below, use the Account column. Every employee belongs to a Function and to a
            Department within it. No email is sent by the platform — copy the link and send it to the
            employee yourself
          </p>
          {formError ? (
            <p role="alert" className="note note-danger mt-4 max-w-[72ch]">
              {formError}
            </p>
          ) : null}
          <form onSubmit={(event) => void createAndInvite(event)} className="access-form">
            <label className="field">
              <span className="label">Name</span>
              <input
                className="input"
                name="name"
                placeholder="Full name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="label">Email</span>
              <input
                className="input"
                name="email"
                type="email"
                placeholder="name@hk.pwc.com"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="label">Job title</span>
              <input
                className="input"
                name="jobTitle"
                placeholder="Senior Consultant"
                required
                maxLength={120}
                value={jobTitle}
                onChange={(event) => setJobTitle(event.target.value)}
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
            <div className="mt-6 max-w-[72ch]" id="invite-links">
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
        {directoryError ? (
          <p role="alert" className="note note-danger mb-4 max-w-[72ch]">
            {directoryError}
          </p>
        ) : null}
        {directoryNotice ? (
          <p role="status" className="note mb-4 max-w-[72ch]">
            {directoryNotice}
          </p>
        ) : null}
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th className="hidden lg:table-cell">Job title</th>
                <th className="hidden md:table-cell">Function</th>
                <th className="hidden sm:table-cell">Department</th>
                <th>Account</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const account = EMPLOYEE_ACCOUNT_ACTIONS[row.accountState];
                const busy = busyEmployeeId === row.id;
                return (
                  <tr key={row.id}>
                    <td><span className="row-title">{row.name}</span></td>
                    <td className="muted">{row.email}</td>
                    <td className="hidden lg:table-cell">{row.jobTitle}</td>
                    <td className="hidden md:table-cell">{row.functionName}</td>
                    <td className="hidden sm:table-cell">{row.departmentName}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-2">
                        <Stamp tone={account.tone}>{account.label}</Stamp>
                        {account.action ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() => void inviteExistingEmployee(row)}
                          >
                            {busy
                              ? account.action === "reissue"
                                ? "Reissuing…"
                                : "Inviting…"
                              : account.actionLabel}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
