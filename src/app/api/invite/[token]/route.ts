import { NextResponse } from "next/server";
import { exchangeInvite } from "@/lib/auth/identity";
import { PasswordPolicyError } from "@/lib/auth/passwords";

export const dynamic = "force-dynamic";

const EXCHANGE_STATUS = { INVALID_INVITE: 404, EXPIRED_INVITE: 410, USED_INVITE: 410 } as const;

/**
 * Public: redeem a one-time invite for a password. This is the only unauthenticated
 * mutating endpoint besides Auth.js sign-in; the invite token is the credential.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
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
        { status: EXCHANGE_STATUS[result.code] },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      return NextResponse.json({ ok: false, code: "WEAK_PASSWORD", error: error.message }, { status: 422 });
    }
    throw error;
  }
}
