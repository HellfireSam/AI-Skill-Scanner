import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { submitTurn } from "@/lib/engine";
import { invalidInputResponse, requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

interface TurnBody {
  selectedOptionIds?: unknown;
  examineeInput?: unknown;
  timeSpentMs?: unknown;
  /** Conversation branching: edit this Turn by appending a sibling under its parent. */
  editTurnId?: unknown;
  /** Conversation branching: regenerate this Turn with the same input. */
  regenerateTurnId?: unknown;
  /** Idempotency key; the `Idempotency-Key` header is accepted too. */
  clientRequestId?: unknown;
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
  if (body.editTurnId !== undefined && typeof body.editTurnId !== "number") {
    return invalidInputResponse("editTurnId must be a Turn id.");
  }
  if (body.regenerateTurnId !== undefined && typeof body.regenerateTurnId !== "number") {
    return invalidInputResponse("regenerateTurnId must be a Turn id.");
  }
  if (body.editTurnId !== undefined && body.regenerateTurnId !== undefined) {
    return invalidInputResponse("Send either editTurnId or regenerateTurnId, not both.");
  }
  const headerRequestId = request.headers.get("idempotency-key");
  const clientRequestId =
    typeof body.clientRequestId === "string" && body.clientRequestId.trim() !== ""
      ? body.clientRequestId.trim()
      : headerRequestId && headerRequestId.trim() !== ""
        ? headerRequestId.trim()
        : null;
  if (clientRequestId !== null && clientRequestId.length > 200) {
    return invalidInputResponse("clientRequestId must be 200 characters or fewer.");
  }

  try {
    const session = await submitTurn(guarded.identity.organizationId, access.access.id, {
      selectedOptionIds,
      examineeInput,
      timeSpentMs,
      editTurnId: body.editTurnId as number | undefined,
      regenerateTurnId: body.regenerateTurnId as number | undefined,
      clientRequestId,
    });
    return NextResponse.json({ ok: true, session });
  } catch (error) {
    return sessionErrorResponse(error, "turn");
  }
}
