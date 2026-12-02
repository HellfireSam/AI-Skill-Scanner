import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { updateSubmission } from "@/lib/engine";
import { invalidInputResponse, requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

interface SubmissionBody {
  text?: unknown;
  artifactIds?: unknown;
}

/**
 * Records a Conversation Submission revision. Every call is an Event; the last
 * revision before finish is stored. The examinee can revise until they finish.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "mutate");
  if (!access.ok) return access.response;

  let body: SubmissionBody;
  try {
    body = (await request.json()) as SubmissionBody;
  } catch {
    return invalidInputResponse("Send a JSON body.");
  }
  if (body.text !== undefined && body.text !== null && typeof body.text !== "string") {
    return invalidInputResponse("text must be a string.");
  }
  let artifactIds: number[] | undefined;
  if (body.artifactIds !== undefined) {
    if (!Array.isArray(body.artifactIds)) return invalidInputResponse("artifactIds must be an array of ids.");
    artifactIds = body.artifactIds.filter((value): value is number => typeof value === "number");
    if (artifactIds.length !== body.artifactIds.length) {
      return invalidInputResponse("artifactIds must contain only numeric ids.");
    }
  }

  try {
    const session = await updateSubmission(guarded.identity.organizationId, access.access.id, {
      text: body.text === undefined || body.text === null ? undefined : body.text,
      artifactIds,
    });
    return NextResponse.json({ ok: true, session });
  } catch (error) {
    return sessionErrorResponse(error, "submission");
  }
}
