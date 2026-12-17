"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Dialog } from "@/components/Dialog";
import { CheckIcon, CloseIcon, PlusIcon } from "@/components/icons";
import { PageHeader, Stamp } from "@/components/ui";
import styles from "./EmployeeAccessManager.module.css";
import {
  EMPLOYEE_ACCOUNT_ACTIONS,
  type EmployeeAccountState,
} from "./employee-account-actions";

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

function formatExpiry(expiresAt: string): string {
  return `expires ${new Date(expiresAt).toLocaleString("en-GB")}`;
}

/** One invite link: who it is for, when it expires, the URL and the copy action. */
function InviteLink({
  invite,
  copied,
  onCopy,
}: {
  invite: InviteResult;
  copied: boolean;
  onCopy: (invite: InviteResult) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="row-title">
          {invite.name} · {invite.email}
        </span>
        <span className="helper faint">{formatExpiry(invite.expiresAt)}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <code className="min-w-0 flex-1 break-all helper">{invite.url}</code>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onCopy(invite)}
        >
          {copied ? (
            <>
              <CheckIcon className="icon" aria-hidden="true" />
              Copied
            </>
          ) : (
            "Copy link"
          )}
        </button>
      </div>
    </>
  );
}

/**
 * The Manage Accounts surface for the directory-led page (T-20261214-004).
 *
 * The Directory leads the page: the add-account workflow (Name, Email, Job
 * title, Function, Department, Create account & invite) lives behind the page
 * head's **New account** button in a right-hand drawer styled on the shared
 * `Dialog` primitive (focus trap, Escape/backdrop close, scroll lock). The
 * page state is preserved behind it, and closing returns focus to **New
 * account**. The drawer's fields, validation and copy stay the shipped ones.
 *
 * The Directory keeps the account semantics: the Account column still shows
 * each employee's login state and offers only the invite/reissue action that
 * state allows; a newly created account appears in the Directory with its
 * pending invite. After a create, the invite-link result appears in the drawer;
 * **Done** closes it and leaves the link in the shipped Invite links band above
 * the Directory, so the link can be copied and sent out of band. The Function →
 * Department narrowing, typed-field retention on error and all shipped API
 * calls are unchanged.
 *
 * The Directory also carries the Question log's flat filter treatment: Function
 * and Department filter links, a Keyword search and a live result count. The
 * filters are client-side over the loaded Directory, so a newly created account
 * is included before a reload.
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
  const [newIds, setNewIds] = useState<Set<number>>(() => new Set());
  const [invites, setInvites] = useState<InviteResult[]>([]);
  const [copied, setCopied] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [directoryNotice, setDirectoryNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busyEmployeeId, setBusyEmployeeId] = useState<number | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerView, setDrawerView] = useState<"form" | "result">("form");
  const [resultInvite, setResultInvite] = useState<InviteResult | null>(null);

  const [functionFilter, setFunctionFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [keyword, setKeyword] = useState("");

  const openButtonRef = useRef<HTMLButtonElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  const initialFunctionId = functions[0]?.id ?? 0;
  const firstDepartmentIdFor = (targetFunctionId: number): number =>
    departments.find((department) => department.functionId === targetFunctionId)?.id ?? 0;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [functionId, setFunctionId] = useState(initialFunctionId);
  const [departmentId, setDepartmentId] = useState(() => firstDepartmentIdFor(initialFunctionId));

  const functionDepartments = departments.filter((department) => department.functionId === functionId);
  const departmentNames = [...new Set(departments.map((department) => department.name))];

  function closeWorkflow(): void {
    setDrawerOpen(false);
  }

  // The shared Dialog owns focus-on-open, the Tab trap, Escape/backdrop close
  // and the page scroll lock. The caller returns focus to the trigger on close;
  // the frame retry keeps focus on the trigger after a backdrop pointer click.
  useEffect(() => {
    if (!wasOpen.current || drawerOpen) {
      wasOpen.current = drawerOpen;
      return undefined;
    }
    wasOpen.current = false;
    openButtonRef.current?.focus();
    const frame = requestAnimationFrame(() => openButtonRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [drawerOpen]);

  // Done gets focus when the result appears; a fresh form focuses Name.
  useEffect(() => {
    if (!drawerOpen) return;
    const target = drawerView === "result" ? doneButtonRef.current : nameInputRef.current;
    target?.focus();
  }, [drawerOpen, drawerView]);

  function chooseFunction(nextFunctionId: number): void {
    setFunctionId(nextFunctionId);
    setDepartmentId(firstDepartmentIdFor(nextFunctionId));
  }

  function openWorkflow(): void {
    setFormError(null);
    setResultInvite(null);
    setDrawerView("form");
    setDrawerOpen(true);
  }

  function showFormAgain(): void {
    setResultInvite(null);
    setDrawerView("form");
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
    setRows((current) => [
      ...current,
      {
        id: result.invite.employeeId,
        name: result.invite.name,
        email: result.invite.email,
        jobTitle: jobTitle.trim(),
        functionName: functions.find((entry) => entry.id === functionId)?.name ?? "—",
        departmentName: departments.find((entry) => entry.id === departmentId)?.name ?? "—",
        accountState: "invited",
      },
    ]);
    setNewIds((current) => new Set(current).add(result.invite.employeeId));
    setName("");
    setEmail("");
    setJobTitle("");
    setFunctionId(initialFunctionId);
    setDepartmentId(firstDepartmentIdFor(initialFunctionId));
    setDirectoryNotice(null);
    setResultInvite(result.invite);
    setDrawerView("result");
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
        ? `A fresh invite link for ${row.name} is ready in Invite links above the Directory. The previous link no longer works.`
        : `An invite link for ${row.name} is ready in Invite links above the Directory.`,
    );
  }

  function chooseFunctionFilter(value: string): void {
    setFunctionFilter(value);
    setDepartmentFilter("");
  }

  const normalizedKeyword = keyword.trim().toLowerCase();
  const filteredRows = rows.filter((row) => {
    if (functionFilter !== "" && row.functionName !== functionFilter) return false;
    if (departmentFilter !== "" && row.departmentName !== departmentFilter) return false;
    if (normalizedKeyword !== "") {
      const haystack = `${row.name} ${row.email} ${row.jobTitle} ${row.functionName} ${row.departmentName}`.toLowerCase();
      if (!haystack.includes(normalizedKeyword)) return false;
    }
    return true;
  });
  const statusText =
    filteredRows.length === rows.length
      ? `Showing all ${rows.length} people`
      : `Showing ${filteredRows.length} of ${rows.length} people`;

  return (
    <>
      <PageHeader
        title="Manage Accounts"
        subtitle="Everyone in your Organization who can be assessed"
        actions={
          <button
            ref={openButtonRef}
            type="button"
            className="btn btn-primary"
            aria-haspopup="dialog"
            aria-controls="employee-access-drawer"
            aria-expanded={drawerOpen}
            onClick={openWorkflow}
          >
            <PlusIcon />
            New account
          </button>
        }
      />

      {invites.length > 0 && !drawerOpen ? (
        <section className={styles.inviteBand} id="invite-links" aria-labelledby="invite-links-band-title">
          <h2 className="section-title" id="invite-links-band-title">
            Invite links to pass on out of band
          </h2>
          <p className="section-sub">No email is sent by the platform. Each link can be redeemed once and expires</p>
          <ul className={styles.inviteList}>
            {invites.map((invite) => (
              <li key={invite.employeeId} className="note">
                <InviteLink
                  invite={invite}
                  copied={copied === invite.employeeId}
                  onCopy={(entry) => void copyLink(entry)}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="section" aria-labelledby="directory-title">
        <div className="section-head">
          <div>
            <h2 id="directory-title" className="section-title">
              Directory
            </h2>
            <p className="section-sub">
              <span className="num">{rows.length}</span> people across{" "}
              <span className="num">{functions.length}</span> functions and{" "}
              <span className="num">{departments.length}</span> departments
            </p>
          </div>
        </div>

        <nav aria-label="Directory filters">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <span className="helper">Function</span>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <button
                type="button"
                className={functionFilter === "" ? "filter-link filter-link-active" : "filter-link"}
                aria-pressed={functionFilter === ""}
                onClick={() => chooseFunctionFilter("")}
              >
                All functions
              </button>
              {functions.map((fn) => (
                <button
                  key={fn.id}
                  type="button"
                  className={functionFilter === fn.name ? "filter-link filter-link-active" : "filter-link"}
                  aria-pressed={functionFilter === fn.name}
                  onClick={() => chooseFunctionFilter(fn.name)}
                >
                  {fn.name}
                </button>
              ))}
            </div>
          </div>
          <div className={`${styles.filterRow} flex flex-wrap items-baseline gap-x-6 gap-y-2`}>
            <span className="helper">Department</span>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <button
                type="button"
                className={departmentFilter === "" ? "filter-link filter-link-active" : "filter-link"}
                aria-pressed={departmentFilter === ""}
                onClick={() => setDepartmentFilter("")}
              >
                All departments
              </button>
              {departmentNames.map((departmentName) => (
                <button
                  key={departmentName}
                  type="button"
                  className={departmentFilter === departmentName ? "filter-link filter-link-active" : "filter-link"}
                  aria-pressed={departmentFilter === departmentName}
                  onClick={() => setDepartmentFilter(departmentName)}
                >
                  {departmentName}
                </button>
              ))}
            </div>
          </div>
          <form role="search" className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(event) => event.preventDefault()}>
            <div>
              <label className="label" htmlFor="directory-keyword">
                Keyword
              </label>
              <input
                id="directory-keyword"
                className="input mt-1 w-[260px]"
                type="search"
                placeholder="Search name, email or job title"
                maxLength={200}
                name="q"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-secondary">
              Search
            </button>
          </form>
        </nav>

        <p className={`helper ${styles.status}`} role="status" aria-live="polite">
          {statusText}
        </p>

        {directoryError ? (
          <p role="alert" className="note note-danger mt-4 max-w-[72ch]">
            {directoryError}
          </p>
        ) : null}
        {directoryNotice ? (
          <p role="status" className="note mt-4 max-w-[72ch]">
            {directoryNotice}
          </p>
        ) : null}

        <div className="table-wrap mt-6">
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
              {filteredRows.map((row) => {
                const account = EMPLOYEE_ACCOUNT_ACTIONS[row.accountState];
                const busy = busyEmployeeId === row.id;
                return (
                  <tr key={row.id} className={newIds.has(row.id) ? styles.newRow : undefined}>
                    <td>
                      <span className="row-title">{row.name}</span>
                    </td>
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

        {filteredRows.length === 0 ? (
          <p className={`empty ${styles.empty}`}>
            <span className="empty-title">No people match those filters</span>
            <span className="empty-body">Clear the Function, Department or Keyword filter to see the full Directory.</span>
          </p>
        ) : null}
      </section>

      {drawerOpen ? (
        <Dialog
          id="employee-access-drawer"
          labelledBy="employee-access-title"
          onClose={closeWorkflow}
          initialFocus={nameInputRef}
          panelClassName={styles.drawer}
        >
          <div className="replay-head">
            <div className="min-w-0">
              <h2 className="replay-title" id="employee-access-title">
                Employee access
              </h2>
              <p className="section-sub">
                Create a new account and its invite link in one step. To invite someone already in the
                directory below, use the Account column. Every employee belongs to a Function and to a
                Department within it. No email is sent by the platform — copy the link and send it to the
                employee yourself
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={closeWorkflow}>
              <CloseIcon className="icon" aria-hidden="true" />
              Close
            </button>
          </div>

          <div className={styles.drawerBody}>
            {drawerView === "form" ? (
              <>
                {formError ? (
                  <p role="alert" className="note note-danger mt-4 max-w-[72ch]">
                    {formError}
                  </p>
                ) : null}
                <form onSubmit={(event) => void createAndInvite(event)} className={`access-form ${styles.form}`}>
                  <label className="field">
                    <span className="label">Name</span>
                    <input
                      ref={nameInputRef}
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
                <p className={styles.cancel}>
                  <button type="button" className="btn btn-link" onClick={closeWorkflow}>
                    Cancel
                  </button>
                </p>
              </>
            ) : resultInvite ? (
              <>
                <h3 className="sub-title">Invite links to pass on out of band</h3>
                <p className={`section-sub ${styles.resultLead}`}>
                  No email is sent by the platform. Each link can be redeemed once and expires
                </p>
                <div className={`note ${styles.invite}`}>
                  <InviteLink
                    invite={resultInvite}
                    copied={copied === resultInvite.employeeId}
                    onCopy={(entry) => void copyLink(entry)}
                  />
                </div>
                <div className={styles.resultActions}>
                  <button ref={doneButtonRef} type="button" className="btn btn-primary" onClick={closeWorkflow}>
                    Done
                  </button>
                  <button type="button" className="btn btn-link" onClick={showFormAgain}>
                    Create another account
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </Dialog>
      ) : null}

      <span role="status" aria-live="polite" className="sr-only">
        {copied !== null ? "Invite link copied" : ""}
      </span>
    </>
  );
}
