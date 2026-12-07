import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { interruptSessionTurn } from "@/lib/engine";
import { invalidInputResponse, requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

/**
 * Stops the Turn currently generating for a Conversation Session (#108).
 *
 * The engine aborts the in-flight model run and records one `turn_interrupted`
 * Event; the Turn POST that was running settles with `TURN_INTERRUPTED`. A Stop
 * that arrives after the reply landed is reported as `interrupted: false` rather
 * than an error.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "mutate");
  if (!access.ok) return access.response;
  // The body is optional: a Stop aimed at the Session's only running Turn needs no
  // request id, while one that carries the id cannot cancel a newer Turn.
  const raw = await request.text();
  const body: Record<string, unknown> = {};
  if (raw.trim() !== "") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return invalidInputResponse("Send a JSON body.");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return invalidInputResponse("Send a JSON body.");
    }
    Object.assign(body, parsed);
  }
  const rawClientRequestId = body.clientRequestId;
  if (rawClientRequestId !== undefined && typeof rawClientRequestId !== "string") {
    return invalidInputResponse("clientRequestId must be a string.");
  }
  const clientRequestId =
    typeof rawClientRequestId === "string" && rawClientRequestId.trim() !== ""
      ? rawClientRequestId.trim()
      : null;
  if (clientRequestId !== null && clientRequestId.length > 200) {
    return invalidInputResponse("clientRequestId is too long.");
  }
  try {
    const interrupted = await interruptSessionTurn(
      guarded.identity.organizationId,
      access.access.id,
      clientRequestId,
    );
    return NextResponse.json({ ok: true, interrupted });
  } catch (error) {
    return sessionErrorResponse(error, "interrupt");
  }
}
