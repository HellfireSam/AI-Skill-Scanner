import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { getSession } from "@/lib/engine";
import { requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

/** Reads a Session read model (turns, outcome, Attempt). Owner or Organization admin. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "read");
  if (!access.ok) return access.response;
  try {
    const session = await getSession(guarded.identity.organizationId, access.access.id);
    return NextResponse.json({ ok: true, session });
  } catch (error) {
    return sessionErrorResponse(error, "read");
  }
}
