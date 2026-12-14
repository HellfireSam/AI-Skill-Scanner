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
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "../db/client";
import {
  departments,
  employees,
  functions,
  invites,
  memberships,
  organizations,
  users,
} from "../db/schema";
import { sha256 } from "../hash";
import { getDepartmentById, getFirstDepartmentForFunction } from "../repository";
import { assertPasswordPolicy, hashPassword, verifyPassword } from "./passwords";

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
  /** The Employee's Department within their Function; null for an admin identity. */
  departmentId: number | null;
  departmentSlug: string | null;
  departmentName: string | null;
  /** The employee's authored job title; null for an admin identity (#234). */
  jobTitle: string | null;
}

export type AuthIdentityErrorCode =
  | "INVALID_INPUT"
  | "EMAIL_TAKEN"
  | "EMPLOYEE_NOT_FOUND"
  | "ACCOUNT_EXISTS"
  | "FUNCTION_NOT_FOUND"
  | "DEPARTMENT_NOT_FOUND"
  | "INVALID_INVITE"
  | "EXPIRED_INVITE"
  | "USED_INVITE"
  | "WEAK_PASSWORD";

/** HTTP status for each identity/invite failure, shared by the API routes. */
export const AUTH_IDENTITY_ERROR_STATUS: Record<AuthIdentityErrorCode, number> = {
  INVALID_INPUT: 422,
  EMAIL_TAKEN: 409,
  EMPLOYEE_NOT_FOUND: 404,
  ACCOUNT_EXISTS: 409,
  FUNCTION_NOT_FOUND: 404,
  DEPARTMENT_NOT_FOUND: 404,
  INVALID_INVITE: 404,
  EXPIRED_INVITE: 410,
  USED_INVITE: 410,
  WEAK_PASSWORD: 422,
};

export class AuthIdentityError extends Error {
  readonly code: AuthIdentityErrorCode;

  constructor(code: AuthIdentityErrorCode, message: string) {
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
    departmentId: employees.departmentId,
    departmentSlug: departments.slug,
    departmentName: departments.name,
    jobTitle: employees.jobTitle,
  };
}

function identityBaseQuery() {
  return getDb()
    .select(identitySelection())
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .leftJoin(employees, eq(employees.id, memberships.employeeId))
    .leftJoin(functions, eq(functions.id, employees.functionId))
    .leftJoin(departments, eq(departments.id, employees.departmentId));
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
  departmentId: number | null;
  departmentSlug: string | null;
  departmentName: string | null;
  jobTitle: string | null;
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
  /**
   * Offline demo seed only: allow the short, published demo password. The
   * normal password policy still applies to invites and every other account.
   */
  demoSeed?: boolean;
}

/**
 * Creates or updates the seeded admin identity. Used by the offline demo seed so
 * the app is usable immediately after `npm run seed`; it is idempotent.
 */
export async function ensureAdminIdentity(input: EnsureAdminInput): Promise<AuthIdentity> {
  const db = getDb();
  const email = normaliseEmail(input.email);
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(input.password, { enforcePolicy: !input.demoSeed });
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

function hashInviteToken(token: string): string {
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
  /**
   * The Department within `functionId`. The invite form requires it; a caller
   * that omits it falls back to the Function's first Department.
   */
  departmentId?: number;
  /** The authored job title (#234); the invite form requires it. */
  jobTitle?: string;
}

export interface CreatedEmployeeAccount {
  userId: number;
  employeeId: number;
  email: string;
  name: string;
  inviteToken: string;
  inviteUrl: string;
  expiresAt: string;
  /** True when a pending account's previous invite was retired and a fresh link issued. */
  reissued: boolean;
}

/**
 * Creates an Employee account with no usable password yet and a one-time invite
 * credential. When `input.employeeId` names an existing Employee:
 *
 * - no login account yet: creates the login and membership, then issues the
 *   first invite;
 * - a login exists but has never activated (`password_hash` is null): retires
 *   every still-open invite for that login and issues a fresh one, so only the
 *   newly returned link can be redeemed;
 * - the login is already active: refuses with `ACCOUNT_EXISTS`, because an
 *   active account needs no invite.
 *
 * `appBaseUrl` is passed in so the caller (route or seed) decides how the link
 * is built and tests can assert on it.
 */
export async function createEmployeeAccount(
  input: CreateEmployeeAccountInput,
  appBaseUrl: string,
  inviteTtlHours: number,
): Promise<CreatedEmployeeAccount> {
  const db = getDb();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + inviteTtlHours * 60 * 60 * 1000).toISOString();
  const inviteUrlFor = (token: string): string => `${appBaseUrl.replace(/\/+$/, "")}/invite/${token}`;

  let employeeRow: typeof employees.$inferSelect | undefined;
  if (typeof input.employeeId === "number") {
    const rows = await db
      .select()
      .from(employees)
      .where(and(eq(employees.organizationId, input.organizationId), eq(employees.id, input.employeeId)))
      .limit(1);
    employeeRow = rows[0];
    if (!employeeRow) throw new AuthIdentityError("EMPLOYEE_NOT_FOUND", "Employee not found.");
    const existingMembership = (
      await db
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.organizationId, input.organizationId),
            eq(memberships.employeeId, employeeRow.id),
          ),
        )
        .limit(1)
    )[0];
    if (existingMembership) {
      const loginUser = (
        await db.select().from(users).where(eq(users.id, existingMembership.userId)).limit(1)
      )[0];
      if (!loginUser) throw new Error("The Employee's login identity could not be resolved.");
      if (loginUser.passwordHash !== null) {
        throw new AuthIdentityError(
          "ACCOUNT_EXISTS",
          "That Employee's account is already active; no invite is needed.",
        );
      }
      // Reissue: retire every still-open invite for this login in the Organization
      // in the same transaction as the replacement, so the previously handed-out
      // link stops redeeming the moment the fresh one exists. Stamping `used_at`
      // makes the retired credential report USED_INVITE, the same refusal as a
      // link the employee already consumed.
      const token = generateInviteToken();
      await db.transaction(async (tx) => {
        await tx
          .update(invites)
          .set({ usedAt: now })
          .where(
            and(
              eq(invites.organizationId, input.organizationId),
              eq(invites.userId, loginUser.id),
              isNull(invites.usedAt),
            ),
          );
        await tx.insert(invites).values({
          organizationId: input.organizationId,
          userId: loginUser.id,
          createdByUserId: input.createdByUserId,
          tokenHash: hashInviteToken(token),
          expiresAt,
          usedAt: null,
          createdAt: now,
        });
      });
      return {
        userId: loginUser.id,
        employeeId: employeeRow.id,
        email: loginUser.email,
        name: loginUser.name,
        inviteToken: token,
        inviteUrl: inviteUrlFor(token),
        expiresAt,
        reissued: true,
      };
    }
  } else {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const email = typeof input.email === "string" ? normaliseEmail(input.email) : "";
    if (!name) throw new AuthIdentityError("INVALID_INPUT", "name is required.");
    if (!email || !email.includes("@")) throw new AuthIdentityError("INVALID_INPUT", "A valid email is required.");
    if (typeof input.functionId !== "number") {
      throw new AuthIdentityError("INVALID_INPUT", "functionId is required.");
    }
    const jobTitle = typeof input.jobTitle === "string" ? input.jobTitle.trim() : "";
    if (jobTitle.length === 0) {
      throw new AuthIdentityError("INVALID_INPUT", "A job title is required to create an Employee account.");
    }
    if (jobTitle.length > 120) {
      throw new AuthIdentityError("INVALID_INPUT", "The job title must be at most 120 characters.");
    }
    const functionRows = await db
      .select()
      .from(functions)
      .where(and(eq(functions.organizationId, input.organizationId), eq(functions.id, input.functionId)))
      .limit(1);
    if (!functionRows[0]) throw new AuthIdentityError("FUNCTION_NOT_FOUND", "Function not found.");
    // The Department is required, but a programmatic caller may name only the
    // Function (the invite form always sends both): resolve the named Department and
    // verify it belongs to the Function, else fall back to the Function's first
    // Department through the one repository seam that owns that rule.
    const resolvedDepartment =
      typeof input.departmentId === "number"
        ? await getDepartmentById(input.organizationId, input.departmentId)
        : await getFirstDepartmentForFunction(input.organizationId, input.functionId);
    if (!resolvedDepartment || resolvedDepartment.functionId !== input.functionId) {
      throw new AuthIdentityError(
        "DEPARTMENT_NOT_FOUND",
        typeof input.departmentId === "number"
          ? "The Department does not belong to that Function."
          : "That Function has no Department; create one before inviting an Employee.",
      );
    }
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
        departmentId: resolvedDepartment.id,
        jobTitle,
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
    inviteUrl: inviteUrlFor(token),
    expiresAt,
    reissued: false,
  };
}

export type ExchangeInviteResult =
  | { ok: true; identity: AuthIdentity }
  | { ok: false; code: "INVALID_INVITE" | "EXPIRED_INVITE" | "USED_INVITE" };

/** Redeems a one-time invite for a password. The credential is single-use. */
export async function exchangeInvite(token: string, password: string): Promise<ExchangeInviteResult> {
  assertPasswordPolicy(password);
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
  // Claim the invite with a conditional update so two concurrent redemptions
  // cannot both succeed: only the request that flips `used_at` from null wins.
  const claimed = await db.transaction(async (tx) => {
    const rows = await tx
      .update(invites)
      .set({ usedAt })
      .where(and(eq(invites.id, invite.id), isNull(invites.usedAt)))
      .returning({ id: invites.id });
    if (rows.length === 0) return false;
    await tx.update(users).set({ passwordHash }).where(eq(users.id, invite.userId));
    return true;
  });
  if (!claimed) return { ok: false, code: "USED_INVITE" };
  const identity = await resolveIdentity(invite.userId, invite.organizationId);
  if (!identity) return { ok: false, code: "INVALID_INVITE" };
  return { ok: true, identity };
}


export interface EmployeeAccountStatus {
  employeeId: number;
  email: string;
  /**
   * True while the account has an open invite: it exists with no password yet.
   * False once the Employee has exchanged an invite and activated the login.
   */
  invited: boolean;
}

/**
 * Login status for every Employee who has an account in an Organization, for the
 * Manage Accounts directory. Employees absent from the map have no login account
 * yet and are the ones an admin can invite; `invited` distinguishes a pending
 * account (offer a fresh link) from an already active one (no invite action).
 */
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

