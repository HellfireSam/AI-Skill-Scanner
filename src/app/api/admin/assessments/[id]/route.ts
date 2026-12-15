import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { getAssessment, removeAssessment, updateAssessmentDraft, type AssessmentDraftUpdate } from "@/lib/assessment-repository";
import type { AssessmentReportGranularity, AttemptPolicy, DimensionWeights } from "@/lib/types";

export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((entry) => Number.isInteger(entry) && (entry as number) > 0);
}

/**
 * Parse the builder's draft payload defensively. Only the documented fields are
 * read; a wrong type is a 422 rather than a silent coercion.
 */
function parseDraftUpdate(body: Record<string, unknown>): AssessmentDraftUpdate | { error: string } {
  const update: AssessmentDraftUpdate = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string") return { error: "The Assessment name must be text." };
    update.name = body.name;
  }
  if (body.description !== undefined) {
    if (typeof body.description !== "string") return { error: "The description must be text." };
    update.description = body.description;
  }
  if (body.weights !== undefined) {
    if (!isRecord(body.weights)) return { error: "The scoring weights are malformed." };
    update.weights = body.weights as Partial<DimensionWeights>;
  }
  if (body.attemptPolicy !== undefined) {
    if (!isRecord(body.attemptPolicy)) return { error: "The Attempt policy is malformed." };
    update.attemptPolicy = body.attemptPolicy as Partial<AttemptPolicy>;
  }
  if (body.reportGranularity !== undefined) {
    if (!isRecord(body.reportGranularity)) return { error: "The report granularity is malformed." };
    update.reportGranularity = body.reportGranularity as Partial<AssessmentReportGranularity>;
  }
  if (body.timeLimitSeconds !== undefined) {
    if (typeof body.timeLimitSeconds !== "number" || !Number.isFinite(body.timeLimitSeconds)) {
      return { error: "The time limit must be a whole number of seconds." };
    }
    update.timeLimitSeconds = body.timeLimitSeconds;
  }
  if (body.dueDate !== undefined) {
    if (body.dueDate !== null && typeof body.dueDate !== "string") {
      return { error: "The due date must be a date in YYYY-MM-DD form, or empty." };
    }
    update.dueDate = body.dueDate;
  }
  if (body.questionIds !== undefined) {
    if (!isIdArray(body.questionIds)) return { error: "The Question list is malformed." };
    update.questionIds = body.questionIds;
  }
  if (body.functionIds !== undefined) {
    if (!isIdArray(body.functionIds)) return { error: "The Function list is malformed." };
    update.functionIds = body.functionIds;
  }
  if (body.examineeIds !== undefined) {
    if (!isIdArray(body.examineeIds)) return { error: "The Examinee list is malformed." };
    update.examineeIds = body.examineeIds;
  }
  return update;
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
