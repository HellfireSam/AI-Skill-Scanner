import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { submitTurn } from "@/lib/engine";
import { invalidInputResponse, requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

interface TurnBody {
  selectedOptionIds?: unknown;
  examineeInput?: unknown;
  timeSpentMs?: unknown;
}

/** Submits one Turn on an active Session the caller owns. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "mutate");
  if (!access.ok) return access.response;

  let body: TurnBody;
  try {
    body = (await request.json()) as TurnBody;
  } catch {
    return invalidInputResponse("Send a JSON body.");
  }
  const selectedOptionIds = Array.isArray(body.selectedOptionIds)
    ? body.selectedOptionIds.filter((value): value is number => typeof value === "number")
    : undefined;
  const examineeInput = typeof body.examineeInput === "string" ? body.examineeInput : null;
  const timeSpentMs = typeof body.timeSpentMs === "number" ? body.timeSpentMs : undefined;

  try {
    const session = await submitTurn(guarded.identity.organizationId, access.access.id, {
      selectedOptionIds,
      examineeInput,
      timeSpentMs,
    });
    return NextResponse.json({ ok: true, session });
  } catch (error) {
    return sessionErrorResponse(error, "turn");
  }
}
