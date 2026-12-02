import { NextResponse } from "next/server";
import { AuthIdentityError, createEmployeeAccount } from "@/lib/auth/identity";
import { loadAuthRuntimeConfig } from "@/lib/auth/runtime";
import { requireAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

interface CreateEmployeeBody {
  employeeId?: unknown;
  name?: unknown;
  email?: unknown;
  functionId?: unknown;
}

const ERROR_STATUS: Record<AuthIdentityError["code"], number> = {
  EMPLOYEE_NOT_FOUND: 404,
  FUNCTION_NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  ACCOUNT_EXISTS: 409,
  INVALID_INVITE: 400,
  EXPIRED_INVITE: 410,
  USED_INVITE: 410,
  WEAK_PASSWORD: 422,
};

/**
 * Admin-only: create an Employee account (or invite a seeded Employee) and hand
 * back the one-time invite link. No email is sent — the admin passes the link to
 * the employee out of band (ADR-0010).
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

  const runtime = loadAuthRuntimeConfig();
  try {
    const invite = await createEmployeeAccount(
      {
        organizationId: identity.organizationId,
        createdByUserId: identity.userId,
        employeeId: typeof body.employeeId === "number" ? body.employeeId : undefined,
        name: typeof body.name === "string" ? body.name : undefined,
        email: typeof body.email === "string" ? body.email : undefined,
        functionId: typeof body.functionId === "number" ? body.functionId : undefined,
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
      },
    });
  } catch (error) {
    if (error instanceof AuthIdentityError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: ERROR_STATUS[error.code] ?? 400 },
      );
    }
    throw error;
  }
}
