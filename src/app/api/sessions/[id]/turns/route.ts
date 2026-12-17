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
  /** Files In: uploaded Turn-input Artifact ids sent with this Turn (ADR-0031). */
  attachmentIds?: unknown;
  /** Files In: forwardable Material Item ids attached to the prompt by reference (ADR-0031, ADR-0073). */
  forwardedMaterialIds?: unknown;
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
  // Pass the raw array through to the strategy: Multiple choice and Ordering each
  // validate their own answer channel, including rejecting non-integer ids rather
  // than silently dropping them into an empty submission (#402).
  const selectedOptionIds = Array.isArray(body.selectedOptionIds)
    ? (body.selectedOptionIds as number[])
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
  if (body.attachmentIds !== undefined) {
    if (
      !Array.isArray(body.attachmentIds) ||
      body.attachmentIds.some((value) => !Number.isInteger(value) || value <= 0)
    ) {
      return invalidInputResponse("attachmentIds must be an array of positive Artifact ids.");
    }
  }
  if (body.forwardedMaterialIds !== undefined) {
    if (
      !Array.isArray(body.forwardedMaterialIds) ||
      body.forwardedMaterialIds.some((value) => typeof value !== "string" || value.trim() === "")
    ) {
      return invalidInputResponse("forwardedMaterialIds must be an array of Material Item ids.");
    }
  }
  const attachmentIds = body.attachmentIds as number[] | undefined;
  const forwardedMaterialIds = body.forwardedMaterialIds as string[] | undefined;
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
      ...(attachmentIds !== undefined ? { attachmentIds } : {}),
      ...(forwardedMaterialIds !== undefined ? { forwardedMaterialIds } : {}),
      clientRequestId,
    });
    return NextResponse.json({ ok: true, session });
  } catch (error) {
    return sessionErrorResponse(error, "turn");
  }
}
