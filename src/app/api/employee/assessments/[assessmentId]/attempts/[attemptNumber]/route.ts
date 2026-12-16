import { NextResponse } from "next/server";
import { buildAssessmentAttemptState } from "@/lib/assessment-attempt-reads";
import { getAssessment } from "@/lib/assessment-repository";
import { forbiddenResponse, sessionErrorResponse } from "@/lib/engine/http";
import { SessionEngineError } from "@/lib/engine/types";
import { requireRole } from "@/lib/auth/session";
import { parsePositiveInteger } from "@/lib/employee-assessment-attempt";

export const dynamic = "force-dynamic";

/**
 * One Attempt's journey state (`GET /api/employee/assessments/[assessmentId]/
 * attempts/[attemptNumber]`, #343): `{ ok: true, state }`.
 *
 * The read lazily expires a due Attempt with its live Sessions before returning,
 * so a client whose countdown reached zero lands on the submitted state and its
 * report route without any client-side Attempt write.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ assessmentId: string; attemptNumber: string }> },
): Promise<NextResponse> {
  const guarded = await requireRole(request, ["employee"]);
  if (!guarded.ok) return guarded.response;
  const { identity } = guarded;
  if (identity.employeeId === null) {
    return forbiddenResponse("This account is not linked to an Employee record.");
  }
  const { assessmentId: rawAssessmentId, attemptNumber: rawAttemptNumber } = await context.params;
  const assessmentId = parsePositiveInteger(rawAssessmentId);
  if (assessmentId === null) {
    return sessionErrorResponse(
      new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found."),
      "attempt-state",
    );
  }
  const attemptNumber = parsePositiveInteger(rawAttemptNumber);
  if (attemptNumber === null) {
    return sessionErrorResponse(
      new SessionEngineError("ATTEMPT_NOT_FOUND", "Attempt not found."),
      "attempt-state",
    );
  }
  try {
    const assessment = await getAssessment(identity.organizationId, assessmentId);
    if (!assessment) {
      return sessionErrorResponse(
        new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found."),
        "attempt-state",
      );
    }
    const state = await buildAssessmentAttemptState({
      organizationId: identity.organizationId,
      assessmentId,
      employeeId: identity.employeeId,
      attemptNumber,
    });
    if (!state) {
      return sessionErrorResponse(
        new SessionEngineError("ATTEMPT_NOT_FOUND", "Attempt not found."),
        "attempt-state",
      );
    }
    return NextResponse.json({ ok: true, state });
  } catch (error) {
    return sessionErrorResponse(error, "attempt-state");
  }
}
