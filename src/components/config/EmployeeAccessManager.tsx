"use client";

import { useState } from "react";
import { CheckIcon } from "@/components/icons";

export interface EmployeeAccessRow {
  id: number;
  name: string;
  email: string;
  seniority: string;
  functionName: string;
  /** `none` = no login yet, `invited` = link issued but password not set, `active` = password set. */
  account: "none" | "invited" | "active";
}

export interface FunctionOption {
  id: number;
  name: string;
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
    return { ok: false, error: payload.error ?? `Request failed (${response.status}).` };
  }
  return { ok: true, invite: payload.invite };
}

/**
 * The People surface: one page for creating an account and checking the
 * directory's login status. Login status is plain text; only exceptions
 * (invited, not set up) carry a marker.
 */
export function EmployeeAccessManager({
  employees,
  functions,
}: {
  employees: EmployeeAccessRow[];
  functions: FunctionOption[];
}) {
  const [rows, setRows] = useState(employees);
  const [invites, setInvites] = useState<InviteResult[]>([]);
  const [copied, setCopied] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  function recordInvite(invite: InviteResult): void {
    setInvites((current) => [invite, ...current.filter((entry) => entry.employeeId !== invite.employeeId)]);
    setRows((current) =>
      current.map((row) => (row.id === invite.employeeId ? { ...row, account: "invited" } : row)),
    );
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

  async function inviteExisting(employeeId: number): Promise<void> {
    setError(null);
    setBusy(`employee-${employeeId}`);
    const result = await postJson({ employeeId });
    setBusy(null);
    if (result.ok) recordInvite(result.invite);
    else setError(result.error);
  }

  async function createAndInvite(formData: FormData): Promise<void> {
    setError(null);
    setBusy("create");
    const result = await postJson({
      name: String(formData.get("name") ?? ""),
      email: String(formData.get("email") ?? ""),
      functionId: Number(formData.get("functionId") ?? 0),
    });
    setBusy(null);
    if (result.ok) {
      recordInvite(result.invite);
      setRows((current) => [
        ...current,
        {
          id: result.invite.employeeId,
          name: result.invite.name,
          email: result.invite.email,
          seniority: "Mid",
          functionName:
            functions.find((entry) => entry.id === Number(formData.get("functionId")))?.name ?? "—",
          account: "invited",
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
            Create the account and the invite link in one step. No email provider is required — copy the
            link and send it to the employee yourself.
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
              <input className="input" name="email" type="email" placeholder="name@northstar-demo.com" required />
            </label>
            <label className="field">
              <span className="label">Function</span>
              <select className="select" name="functionId" required defaultValue={functions[0]?.id ?? ""}>
                {functions.map((fn) => (
                  <option key={fn.id} value={fn.id}>
                    {fn.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn btn-primary w-full" disabled={busy === "create"}>
              {busy === "create" ? "Creating…" : "Create account & invite"}
            </button>
          </form>

          {invites.length > 0 ? (
            <div className="mt-6 max-w-[72ch]">
              <h3 className="text-[16px] font-bold text-ink">Invite links to pass on out of band</h3>
              <p className="section-sub">
                No email is sent by the platform. Each link can be redeemed once and expires.
              </p>
              <ul className="mt-3 space-y-2">
                {invites.map((invite) => (
                  <li key={invite.employeeId} className="note">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[14px] font-bold text-ink">
                        {invite.name} · {invite.email}
                      </span>
                      <span className="text-[13px] text-faint">
                        expires {new Date(invite.expiresAt).toLocaleString("en-GB")}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <code className="min-w-0 flex-1 break-all text-[13px] text-text">{invite.url}</code>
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
            <h2 id="directory-title">Directory</h2>
            <p className="section-sub">
              <span className="num">{rows.length}</span> people across{" "}
              <span className="num">{functions.length}</span> functions. Login status is shown as text;
              only exceptions carry a marker.
            </p>
          </div>
          <div className="legend">
            <span className="legend-item">
              <span className="status status-pending">Invited</span>
            </span>
            <span className="legend-item">Active and Not set up are plain text</span>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th className="hidden sm:table-cell">Function</th>
                <th className="hidden sm:table-cell">Seniority</th>
                <th>Login</th>
                <th className="right">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="strong">{row.name}</td>
                  <td className="muted">{row.email}</td>
                  <td className="hidden sm:table-cell">{row.functionName}</td>
                  <td className="hidden sm:table-cell">{row.seniority}</td>
                  <td>
                    {row.account === "active" ? (
                      <span className="text-[13px] text-ink">Active</span>
                    ) : row.account === "invited" ? (
                      <span className="status status-pending">Invited</span>
                    ) : (
                      <span className="text-[13px] text-muted">Not set up</span>
                    )}
                  </td>
                  <td className="right">
                    {row.account === "none" ? (
                      <button
                        type="button"
                        className="row-action"
                        disabled={busy === `employee-${row.id}`}
                        onClick={() => void inviteExisting(row.id)}
                      >
                        {busy === `employee-${row.id}` ? "Inviting…" : "Invite"}
                      </button>
                    ) : row.account === "invited" ? (
                      <button
                        type="button"
                        className="row-action"
                        disabled={busy === `employee-${row.id}`}
                        onClick={() => void inviteExisting(row.id)}
                      >
                        {busy === `employee-${row.id}` ? "Sending…" : "Resend link"}
                      </button>
                    ) : (
                      <span className="text-[13px] text-faint">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
