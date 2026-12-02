/**
 * Login identities, Organization roles and one-time invites (ADR-0010).
 *
 * The database owns tenancy: a session resolves to exactly one `memberships`
 * row, which supplies the Organization and role. Requests never accept an
 * Organization from the caller — it always comes from this resolution.
 *
 * The pilot has no outbound email. An admin creates the account, receives a
 * one-time link, and passes it to the employee out of band; the employee
 * exchanges it for a password before their first login.
 */

import { randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import {
  employees,
  functions,
  invites,
  memberships,
  organizations,
  users,
} from "../db/schema";
import { sha256 } from "../hash";
import {
  assertPasswordPolicy,
  hashPassword,
  PasswordPolicyError,
  verifyPassword,
} from "./passwords";

export type Role = "admin" | "employee";

export interface AuthIdentity {
  userId: number;
  organizationId: number;
  organizationSlug: string;
  organizationName: string;
  role: Role;
  employeeId: number | null;
  name: string;
  email: string;
  functionId: number | null;
  functionSlug: string | null;
  functionName: string | null;
}

export class AuthIdentityError extends Error {
  readonly code:
    | "EMAIL_TAKEN"
    | "EMPLOYEE_NOT_FOUND"
    | "ACCOUNT_EXISTS"
    | "FUNCTION_NOT_FOUND"
    | "INVALID_INVITE"
    | "EXPIRED_INVITE"
    | "USED_INVITE"
    | "WEAK_PASSWORD";

  constructor(code: AuthIdentityError["code"], message: string) {
    super(message);
    this.name = "AuthIdentityError";
    this.code = code;
  }
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

function identitySelection() {
  return {
    userId: users.id,
    organizationId: memberships.organizationId,
    organizationSlug: organizations.slug,
    organizationName: organizations.name,
    role: memberships.role,
    employeeId: memberships.employeeId,
    name: users.name,
    email: users.email,
    functionId: employees.functionId,
    functionSlug: functions.slug,
    functionName: functions.name,
  };
}

function identityBaseQuery() {
  return getDb()
    .select(identitySelection())
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .leftJoin(employees, eq(employees.id, memberships.employeeId))
    .leftJoin(functions, eq(functions.id, employees.functionId));
}

function toIdentity(row: {
  userId: number;
  organizationId: number;
  organizationSlug: string;
  organizationName: string;
  role: string;
  employeeId: number | null;
  name: string;
  email: string;
  functionId: number | null;
  functionSlug: string | null;
  functionName: string | null;
}): AuthIdentity {
  return { ...row, role: row.role === "admin" ? "admin" : "employee" };
}

/** Resolves the identity behind a claimed `(userId, organizationId)` pair. */
export async function resolveIdentity(userId: number, organizationId: number): Promise<AuthIdentity | null> {
  const rows = await identityBaseQuery()
    .where(and(eq(memberships.userId, userId), eq(memberships.organizationId, organizationId)))
    .limit(1);
  return rows[0] ? toIdentity(rows[0]) : null;
}

/** The single membership used for login in the pilot (one Organization per user). */
async function resolvePrimaryIdentity(userId: number): Promise<AuthIdentity | null> {
  const rows = await identityBaseQuery()
    .where(eq(memberships.userId, userId))
    .orderBy(asc(memberships.organizationId))
    .limit(1);
  return rows[0] ? toIdentity(rows[0]) : null;
}

/**
 * Verifies invite credentials. A user without a password (invite not yet
 * exchanged) can never authenticate, and unknown emails take the same code path
 * as a wrong password so the endpoint does not reveal which emails exist.
 */
export async function authenticateUser(email: unknown, password: unknown): Promise<AuthIdentity | null> {
  if (typeof email !== "string" || typeof password !== "string") return null;
  const address = normaliseEmail(email);
  if (address.length === 0 || password.length === 0) return null;
  const rows = await getDb().select().from(users).where(eq(users.email, address)).limit(1);
  const user = rows[0];
  if (!user) return null;
  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return null;
  return resolvePrimaryIdentity(user.id);
}

export interface EnsureAdminInput {
  organizationId: number;
  email: string;
  name: string;
  password: string;
}

/**
 * Creates or updates the seeded admin identity. Used by the offline demo seed so
 * the app is usable immediately after `npm run seed`; it is idempotent.
 */
export async function ensureAdminIdentity(input: EnsureAdminInput): Promise<AuthIdentity> {
  const db = getDb();
  const email = normaliseEmail(input.email);
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(input.password);
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  let userId: number;
  if (existing[0]) {
    userId = existing[0].id;
    await db.update(users).set({ name: input.name, passwordHash }).where(eq(users.id, userId));
  } else {
    const [created] = await db
      .insert(users)
      .values({ email, name: input.name, passwordHash, createdAt: now })
      .returning();
    userId = created.id;
  }

  const membership = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.organizationId, input.organizationId), eq(memberships.userId, userId)))
    .limit(1);
  if (membership[0]) {
    await db.update(memberships).set({ role: "admin", employeeId: null }).where(eq(memberships.id, membership[0].id));
  } else {
    await db
      .insert(memberships)
      .values({ organizationId: input.organizationId, userId, role: "admin", employeeId: null, createdAt: now });
  }

  const identity = await resolveIdentity(userId, input.organizationId);
  if (!identity) throw new Error("The seeded admin identity could not be resolved.");
  return identity;
}

function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return sha256(token);
}

export interface CreateEmployeeAccountInput {
  organizationId: number;
  createdByUserId: number;
  /** Invite an existing Employee row (seeded demo staff). */
  employeeId?: number;
  /** Or create the Employee row as part of the invitation. */
  name?: string;
  email?: string;
  functionId?: number;
}

export interface CreatedEmployeeAccount {
  userId: number;
  employeeId: number;
  email: string;
  name: string;
  inviteToken: string;
  inviteUrl: string;
  expiresAt: string;
}

/**
 * Creates an Employee account with no usable password yet and a one-time invite
 * credential. `appBaseUrl` is passed in so the caller (route or seed) decides
 * how the link is built and tests can assert on it.
 */
export async function createEmployeeAccount(
  input: CreateEmployeeAccountInput,
  appBaseUrl: string,
  inviteTtlHours: number,
): Promise<CreatedEmployeeAccount> {
  const db = getDb();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + inviteTtlHours * 60 * 60 * 1000).toISOString();

  let employeeRow: typeof employees.$inferSelect | undefined;
  if (typeof input.employeeId === "number") {
    const rows = await db
      .select()
      .from(employees)
      .where(and(eq(employees.organizationId, input.organizationId), eq(employees.id, input.employeeId)))
      .limit(1);
    employeeRow = rows[0];
    if (!employeeRow) throw new AuthIdentityError("EMPLOYEE_NOT_FOUND", "Employee not found.");
    const claimed = await db
      .select()
      .from(memberships)
      .where(eq(memberships.employeeId, employeeRow.id))
      .limit(1);
    if (claimed[0]) throw new AuthIdentityError("ACCOUNT_EXISTS", "That Employee already has a login account.");
  } else {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const email = typeof input.email === "string" ? normaliseEmail(input.email) : "";
    if (!name) throw new AuthIdentityError("EMPLOYEE_NOT_FOUND", "name is required.");
    if (!email || !email.includes("@")) throw new AuthIdentityError("EMPLOYEE_NOT_FOUND", "A valid email is required.");
    if (typeof input.functionId !== "number") {
      throw new AuthIdentityError("FUNCTION_NOT_FOUND", "functionId is required.");
    }
    const functionRows = await db
      .select()
      .from(functions)
      .where(and(eq(functions.organizationId, input.organizationId), eq(functions.id, input.functionId)))
      .limit(1);
    if (!functionRows[0]) throw new AuthIdentityError("FUNCTION_NOT_FOUND", "Function not found.");
    const existingEmployee = await db
      .select()
      .from(employees)
      .where(and(eq(employees.organizationId, input.organizationId), eq(employees.email, email)))
      .limit(1);
    if (existingEmployee[0]) {
      throw new AuthIdentityError(
        "EMAIL_TAKEN",
        "An Employee with that email already exists; invite the existing Employee instead.",
      );
    }
    const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingUser[0]) throw new AuthIdentityError("EMAIL_TAKEN", "A login with that email already exists.");
    const [created] = await db
      .insert(employees)
      .values({
        organizationId: input.organizationId,
        name,
        email,
        functionId: input.functionId,
        seniority: "Mid",
      })
      .returning();
    employeeRow = created;
  }

  const email = employeeRow.email;
  const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existingUser[0]) throw new AuthIdentityError("EMAIL_TAKEN", "A login with that email already exists.");

  const [user] = await db
    .insert(users)
    .values({ email, name: employeeRow.name, passwordHash: null, createdAt: now })
    .returning();

  await db.insert(memberships).values({
    organizationId: input.organizationId,
    userId: user.id,
    role: "employee",
    employeeId: employeeRow.id,
    createdAt: now,
  });

  const token = generateInviteToken();
  await db.insert(invites).values({
    organizationId: input.organizationId,
    userId: user.id,
    createdByUserId: input.createdByUserId,
    tokenHash: hashInviteToken(token),
    expiresAt,
    usedAt: null,
    createdAt: now,
  });

  return {
    userId: user.id,
    employeeId: employeeRow.id,
    email,
    name: employeeRow.name,
    inviteToken: token,
    inviteUrl: `${appBaseUrl.replace(/\/+$/, "")}/invite/${token}`,
    expiresAt,
  };
}

export type ExchangeInviteResult =
  | { ok: true; identity: AuthIdentity }
  | { ok: false; code: "INVALID_INVITE" | "EXPIRED_INVITE" | "USED_INVITE" };

/** Redeems a one-time invite for a password. The credential is single-use. */
export async function exchangeInvite(token: string, password: string): Promise<ExchangeInviteResult> {
  try {
    assertPasswordPolicy(password);
  } catch (error) {
    if (error instanceof PasswordPolicyError) throw error;
    throw error;
  }
  if (typeof token !== "string" || token.trim().length === 0) return { ok: false, code: "INVALID_INVITE" };
  const db = getDb();
  const rows = await db
    .select()
    .from(invites)
    .where(eq(invites.tokenHash, hashInviteToken(token.trim())))
    .limit(1);
  const invite = rows[0];
  if (!invite) return { ok: false, code: "INVALID_INVITE" };
  if (invite.usedAt) return { ok: false, code: "USED_INVITE" };
  if (new Date(invite.expiresAt).getTime() <= Date.now()) return { ok: false, code: "EXPIRED_INVITE" };

  const passwordHash = await hashPassword(password);
  const usedAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, invite.userId));
    await tx.update(invites).set({ usedAt }).where(eq(invites.id, invite.id));
  });
  const identity = await resolveIdentity(invite.userId, invite.organizationId);
  if (!identity) return { ok: false, code: "INVALID_INVITE" };
  return { ok: true, identity };
}

/** True when the Employee already has a login membership (for admin lists). */
export async function employeeHasAccount(employeeId: number): Promise<boolean> {
  const rows = await getDb().select().from(memberships).where(eq(memberships.employeeId, employeeId)).limit(1);
  return rows.length > 0;
}

export interface EmployeeAccountStatus {
  employeeId: number;
  email: string;
  invited: boolean;
}

/** Login status for every Employee in an Organization, for the admin invite list. */
export async function listEmployeeAccountStatuses(
  organizationId: number,
): Promise<Map<number, EmployeeAccountStatus>> {
  const rows = await getDb()
    .select({
      employeeId: memberships.employeeId,
      email: users.email,
      passwordHash: users.passwordHash,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.role, "employee")));
  const statuses = new Map<number, EmployeeAccountStatus>();
  for (const row of rows) {
    if (row.employeeId === null) continue;
    statuses.set(row.employeeId, {
      employeeId: row.employeeId,
      email: row.email,
      invited: row.passwordHash === null,
    });
  }
  return statuses;
}

