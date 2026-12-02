"use client";

import { useState } from "react";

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

export function EmployeeAccessManager({
  employees,
  functions,
}: {
  employees: EmployeeAccessRow[];
  functions: FunctionOption[];
}) {
  const [rows, setRows] = useState(employees);
  const [invites, setInvites] = useState<InviteResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  function recordInvite(invite: InviteResult): void {
    setInvites((current) => [invite, ...current.filter((entry) => entry.employeeId !== invite.employeeId)]);
    setRows((current) =>
      current.map((row) => (row.id === invite.employeeId ? { ...row, account: "invited" } : row)),
    );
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
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="note note-danger">
          {error}
        </p>
      ) : null}

      {invites.length > 0 ? (
        <section className="plate" aria-labelledby="invites-heading">
          <div className="plate-head">
            <div>
              <p className="figure-ref">One-time credentials</p>
              <h2 id="invites-heading" className="text-[15px] font-medium text-ink">
                Invite links to pass on out of band
              </h2>
            </div>
          </div>
          <div className="plate-body space-y-2">
            <p className="text-[12.5px] leading-relaxed text-muted">
              No email is sent by the platform. Copy the link and give it to the employee; each link can be redeemed
              once and expires.
            </p>
            {invites.map((invite) => (
              <div key={invite.employeeId} className="border border-rule bg-paper px-3 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-ink">
                    {invite.name} · {invite.email}
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">
                    expires {new Date(invite.expiresAt).toLocaleString("en-GB")}
                  </span>
                </div>
                <code className="mt-1 block break-all font-mono text-[12px] text-graphite">{invite.url}</code>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="plate" aria-labelledby="new-employee-heading">
        <div className="plate-head">
          <div>
            <p className="figure-ref">Account</p>
            <h2 id="new-employee-heading" className="text-[15px] font-medium text-ink">
              Create an employee account
            </h2>
          </div>
        </div>
        <form action={createAndInvite} className="plate-body grid gap-3 sm:grid-cols-4">
          <label className="field">
            <span className="label">Name</span>
            <input className="input" name="name" required />
          </label>
          <label className="field">
            <span className="label">Email</span>
            <input className="input" name="email" type="email" required />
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
          <div className="flex items-end">
            <button type="submit" className="btn btn-primary w-full" disabled={busy === "create"}>
              {busy === "create" ? "Creating…" : "Create + invite"}
            </button>
          </div>
        </form>
      </section>

      <section className="plate" aria-labelledby="employees-heading">
        <div className="plate-head">
          <div>
            <p className="figure-ref">Directory</p>
            <h2 id="employees-heading" className="text-[15px] font-medium text-ink">
              Employees ({rows.length})
            </h2>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th className="hidden sm:table-cell">Function</th>
                <th className="hidden sm:table-cell">Seniority</th>
                <th>Login</th>
                <th className="w-[120px]" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="font-medium text-ink">{row.name}</td>
                  <td className="text-muted">{row.email}</td>
                  <td className="hidden text-muted sm:table-cell">{row.functionName}</td>
                  <td className="hidden text-muted sm:table-cell">{row.seniority}</td>
                  <td>
                    <span className="stamp stamp-neutral">
                      {row.account === "active" ? "Active" : row.account === "invited" ? "Invited" : "None"}
                    </span>
                  </td>
                  <td className="text-right">
                    {row.account === "none" ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy === `employee-${row.id}`}
                        onClick={() => void inviteExisting(row.id)}
                      >
                        {busy === `employee-${row.id}` ? "Inviting…" : "Invite"}
                      </button>
                    ) : (
                      <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
