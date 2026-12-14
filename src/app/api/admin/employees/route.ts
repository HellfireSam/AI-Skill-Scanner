import { NextResponse } from "next/server";
import { internalError } from "@/lib/api-error";
import { createLogger } from "@/lib/logging";
import { AUTH_IDENTITY_ERROR_STATUS, AuthIdentityError, createEmployeeAccount } from "@/lib/auth/identity";
import { loadAuthRuntimeConfig } from "@/lib/auth/runtime";
import { requireAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-employees" });

interface CreateEmployeeBody {
  employeeId?: unknown;
  name?: unknown;
  email?: unknown;
  functionId?: unknown;
  /** The Department within that Function. */
  departmentId?: unknown;
  /** The authored job title (#234). */
  jobTitle?: unknown;
}

/**
 * Admin-only: create an Employee account, invite an existing unactivated
 * Employee, or reissue a pending Employee's one-time invite link, and hand back
 * the link. An existing Employee is named with `employeeId`:
 *
 * - no login yet: creates the login and returns its first invite;
 * - pending (no password set): retires the old link and returns a fresh one;
 * - already active: refused with 409 ACCOUNT_EXISTS — an active account has no
 *   invite action.
 *
 * No email is sent — the admin passes the link to the employee out of band
 * (ADR-0010). The Organization always comes from the admin session, and a
 * cross-Organization `employeeId` is a 404 indistinguishable from a missing one.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { identity } = guarded;

  let body: CreateEmployeeBody;
  try {
    body = (await request.json()) as CreateEmployeeBody;
  } catch {
    return NextResponse.json({ ok: false, code: "INVALID_INPUT", error: "Send a JSON body." }, { status: 422 });
  }

  let employeeId: number | undefined;
  if (body.employeeId !== undefined) {
    if (
      typeof body.employeeId !== "number" ||
      !Number.isInteger(body.employeeId) ||
      body.employeeId <= 0
    ) {
      return NextResponse.json(
        { ok: false, code: "INVALID_INPUT", error: "employeeId must be a positive whole number." },
        { status: 422 },
      );
    }
    employeeId = body.employeeId;
  }

  const runtime = loadAuthRuntimeConfig();
  try {
    const invite = await createEmployeeAccount(
      {
        organizationId: identity.organizationId,
        createdByUserId: identity.userId,
        employeeId,
        name: typeof body.name === "string" ? body.name : undefined,
        email: typeof body.email === "string" ? body.email : undefined,
        functionId: typeof body.functionId === "number" ? body.functionId : undefined,
        departmentId: typeof body.departmentId === "number" ? body.departmentId : undefined,
        jobTitle: typeof body.jobTitle === "string" ? body.jobTitle : undefined,
      },
      runtime.appBaseUrl,
      runtime.inviteTtlHours,
    );
    return NextResponse.json({
      ok: true,
      invite: {
        employeeId: invite.employeeId,
        email: invite.email,
        name: invite.name,
        url: invite.inviteUrl,
        expiresAt: invite.expiresAt,
        reissued: invite.reissued,
      },
    });
  } catch (error) {
    if (error instanceof AuthIdentityError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: AUTH_IDENTITY_ERROR_STATUS[error.code] },
      );
    }
    logger.error("employee invite failed", { error });
    return internalError();
  }
}
