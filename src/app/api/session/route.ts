import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** The signed-in identity behind the current cookie (used by the demo shell and tests). */
export async function GET(request: Request): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { identity } = guarded;
  return NextResponse.json({
    ok: true,
    identity: {
      userId: identity.userId,
      organizationId: identity.organizationId,
      organizationSlug: identity.organizationSlug,
      role: identity.role,
      employeeId: identity.employeeId,
      name: identity.name,
      email: identity.email,
      functionId: identity.functionId,
      functionSlug: identity.functionSlug,
    },
  });
}
