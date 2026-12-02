import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { finishSession } from "@/lib/engine";
import { requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

/** Finishes an active Session; the response carries the Attempt or Preview outcome. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "mutate");
  if (!access.ok) return access.response;
  try {
    const session = await finishSession(guarded.identity.organizationId, access.access.id);
    return NextResponse.json({ ok: true, session });
  } catch (error) {
    return sessionErrorResponse(error, "finish");
  }
}
