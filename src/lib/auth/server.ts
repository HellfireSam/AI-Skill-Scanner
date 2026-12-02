/**
 * Server-component session helpers.
 *
 * Pages and layouts call these instead of reading the session cookie by hand;
 * unauthenticated visitors are redirected to `/login`, and a role that cannot
 * use a surface is sent to its own home rather than shown admin data.
 */

import { redirect } from "next/navigation";
import { getAuth } from "@/auth";
import type { AuthIdentity, Role } from "./identity";
import { resolveIdentity } from "./identity";

export function homePathFor(role: Role): string {
  return role === "admin" ? "/admin/dashboard" : "/employee";
}

/** The signed-in identity, or null. Never redirects. */
export async function currentIdentity(): Promise<AuthIdentity | null> {
  const session = await getAuth().auth();
  if (!session?.user?.id) return null;
  const userId = Number(session.user.id);
  if (!Number.isInteger(userId) || userId <= 0) return null;
  return resolveIdentity(userId, session.user.organizationId);
}

export async function requireAdminIdentity(): Promise<AuthIdentity> {
  const identity = await currentIdentity();
  if (!identity) redirect("/login");
  if (identity.role !== "admin") redirect("/employee");
  return identity;
}

export async function requireEmployeeIdentity(): Promise<AuthIdentity> {
  const identity = await currentIdentity();
  if (!identity) redirect("/login");
  if (identity.role !== "employee") redirect("/admin/dashboard");
  return identity;
}

/** Sends an already-authenticated user to their home surface (used by `/login`). */
export async function redirectIfSignedIn(): Promise<void> {
  const identity = await currentIdentity();
  if (identity) redirect(homePathFor(identity.role));
}
