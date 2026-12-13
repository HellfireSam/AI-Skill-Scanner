import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { getAssessment, publishAssessment } from "@/lib/assessment-repository";

export const dynamic = "force-dynamic";

/**
 * Publish the Assessment (T-R1-242): the freeze point. The repository resolves
 * every Question's readiness, validates the weights and Attempt policy, appends
 * one immutable version snapshot and marks the Assessment Published. A blocked
 * publish is a 409 with the exact reason the button shows.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const assessmentId = Number(id);
  if (!Number.isInteger(assessmentId) || assessmentId <= 0) return invalidInput("The Assessment id is invalid.");
  const organizationId = guarded.identity.organizationId;
  try {
    const result = await publishAssessment(organizationId, assessmentId, {
      userId: guarded.identity.userId,
      name: guarded.identity.name,
    });
    if ("error" in result) return apiError("NOT_READY", result.error, 409);
    const assessment = await getAssessment(organizationId, assessmentId);
    return NextResponse.json({ ok: true, version: result.version, assessment });
  } catch (error) {
    if (error instanceof Error) return invalidInput(error.message);
    return internalError();
  }
}
