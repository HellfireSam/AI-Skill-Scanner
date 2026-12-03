import { NextResponse } from "next/server";
import { internalError } from "@/lib/api-error";
import { createLogger } from "@/lib/logging";
import { AUTH_IDENTITY_ERROR_STATUS, exchangeInvite } from "@/lib/auth/identity";
import { PasswordPolicyError } from "@/lib/auth/passwords";
import { checkCsrf, csrfErrorResponse } from "@/lib/auth/csrf";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "invite" });

/**
 * Public: redeem a one-time invite for a password. This is the only unauthenticated
 * mutating endpoint besides Auth.js sign-in; the invite token is the credential.
 * It still passes the same CSRF origin check as every other mutating route, so a
 * third-party page cannot silently burn an employee's invite.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  const csrfFailure = checkCsrf(request);
  if (csrfFailure) return csrfErrorResponse(csrfFailure);
  const { token } = await context.params;
  let body: { password?: unknown };
  try {
    body = (await request.json()) as { password?: unknown };
  } catch {
    return NextResponse.json({ ok: false, code: "INVALID_INPUT", error: "Send a JSON body." }, { status: 422 });
  }
  if (typeof body.password !== "string") {
    return NextResponse.json(
      { ok: false, code: "INVALID_INPUT", error: "A password is required." },
      { status: 422 },
    );
  }
  try {
    const result = await exchangeInvite(token, body.password);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, error: "That invite can no longer be redeemed." },
        { status: AUTH_IDENTITY_ERROR_STATUS[result.code] },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      return NextResponse.json({ ok: false, code: "WEAK_PASSWORD", error: error.message }, { status: 422 });
    }
    logger.error("invite redemption failed", { error });
    return internalError();
  }
}
