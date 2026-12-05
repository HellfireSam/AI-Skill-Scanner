"use client";

import { Menu } from "@/components/Menu";
import { signOutAction } from "@/components/auth-actions";
import type { AuthIdentity } from "@/lib/auth/identity";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

/**
 * The account menu: identity where a standard site puts it. The role appears
 * here and nowhere else in the chrome.
 */
export function AccountMenu({ identity }: { identity: AuthIdentity }) {
  const role = identity.role === "admin" ? "Administrator" : "Employee";
  return (
    <Menu
      label="Account"
      triggerLabel="Account menu"
      triggerClassName="avatar"
      trigger={
        <span aria-hidden="true">{initialsOf(identity.name)}</span>
      }
    >
      <div className="account-summary">
        <div className="name">{identity.name}</div>
        <div className="meta">{identity.email}</div>
      </div>
      <div className="popover-divider" />
      <div className="account-summary">
        <div className="meta">
          {role} · {identity.organizationName}
        </div>
      </div>
      <div className="popover-divider" />
      <form action={signOutAction}>
        <button type="submit">
          Sign out
        </button>
      </form>
    </Menu>
  );
}
