import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { parseDraftUpdate } from "@/lib/assessment-draft";
import { getAssessment, removeAssessment, updateAssessmentDraft } from "@/lib/assessment-repository";

export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Save the Assessment builder draft (T-R1-242). Settings are validated by the
 * repository (weights total 100, Attempt policy, Organization-scoped membership);
 * an invalid draft is refused rather than written.
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const assessmentId = Number(id);
  if (!Number.isInteger(assessmentId) || assessmentId <= 0) return invalidInput("The Assessment id is invalid.");
  const organizationId = guarded.identity.organizationId;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!isRecord(body)) return invalidInput("The Assessment draft is required.");
  const parsed = parseDraftUpdate(body);
  if ("error" in parsed) return invalidInput(parsed.error);

  try {
    const updated = await updateAssessmentDraft(organizationId, assessmentId, parsed);
    if (!updated) return apiError("ASSESSMENT_NOT_FOUND", "Assessment not found.", 404);
    return NextResponse.json({ ok: true, assessment: updated });
  } catch (error) {
    if (error instanceof Error) return invalidInput(error.message);
    return internalError();
  }
}

/** Read the current draft (used by the builder after a save or a publish). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const assessmentId = Number(id);
  if (!Number.isInteger(assessmentId) || assessmentId <= 0) return invalidInput("The Assessment id is invalid.");
  const assessment = await getAssessment(guarded.identity.organizationId, assessmentId);
  if (!assessment) return apiError("ASSESSMENT_NOT_FOUND", "Assessment not found.", 404);
  return NextResponse.json({ ok: true, assessment });
}

/**
 * Delete the Assessment and its memberships/versions (cascades).
 *
 * Recorded Attempts and Sessions block a normal delete with 409
 * `ASSESSMENT_HAS_ATTEMPTS`; the UI confirms and retries with `?force=1`, which
 * removes the recorded history in the same transaction.
 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const assessmentId = Number(id);
  if (!Number.isInteger(assessmentId) || assessmentId <= 0) return invalidInput("The Assessment id is invalid.");
  const force = new URL(request.url).searchParams.get("force") === "1";
  const result = await removeAssessment(guarded.identity.organizationId, assessmentId, { force });
  if (!result.deleted) {
    if (result.requiresForce) {
      return apiError("ASSESSMENT_HAS_ATTEMPTS", result.reason ?? "This Assessment has recorded Attempts.", 409);
    }
    return apiError("ASSESSMENT_NOT_FOUND", "Assessment not found.", 404);
  }
  return NextResponse.json({
    ok: true,
    deletedAttempts: result.deletedAttempts ?? 0,
    deletedSessions: result.deletedSessions ?? 0,
  });
}
