import { NextResponse } from "next/server";
import { buildAssessmentAttemptEntry, buildAssessmentAttemptState } from "@/lib/assessment-attempt-reads";
import { startOrResumeAssessmentAttemptWithSessions } from "@/lib/assessment-attempt-runtime";
import { getAssessment } from "@/lib/assessment-repository";
import { forbiddenResponse, sessionErrorResponse } from "@/lib/engine/http";
import { SessionEngineError } from "@/lib/engine/types";
import { requireRole } from "@/lib/auth/session";
import { parsePositiveInteger } from "@/lib/employee-assessment-attempt";

export const dynamic = "force-dynamic";

/**
 * Employee Attempt entry API (#343; contract route
 * `/api/employee/assessments/[assessmentId]/attempts`).
 *
 * `GET` returns the Attempt entry read model `{ ok: true, entry }`. `POST`
 * starts or resumes the one in-progress Attempt (Retake is the same call after a
 * finished Attempt while the policy allows) and returns `{ ok: true, attempt,
 * state }`. The Organization and Employee always come from the signed-in
 * employee's session.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
): Promise<NextResponse> {
  const guarded = await requireRole(request, ["employee"]);
  if (!guarded.ok) return guarded.response;
  const { identity } = guarded;
  if (identity.employeeId === null) {
    return forbiddenResponse("This account is not linked to an Employee record.");
  }
  const { assessmentId: rawAssessmentId } = await context.params;
  const assessmentId = parsePositiveInteger(rawAssessmentId);
  if (assessmentId === null) {
    return sessionErrorResponse(
      new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found."),
      "attempt-entry",
    );
  }
  try {
    const assessment = await getAssessment(identity.organizationId, assessmentId);
    if (!assessment) {
      return sessionErrorResponse(
        new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found."),
        "attempt-entry",
      );
    }
    const entry = await buildAssessmentAttemptEntry({
      organizationId: identity.organizationId,
      assessmentId,
      employeeId: identity.employeeId,
    });
    if (!entry) {
      if (assessment.publishedVersion === null) {
        return sessionErrorResponse(
          new SessionEngineError(
            "NOT_READY",
            "This Assessment has not been published; publish it before delivering it.",
          ),
          "attempt-entry",
        );
      }
      return sessionErrorResponse(
        new SessionEngineError("FORBIDDEN", "This Assessment is not assigned to you."),
        "attempt-entry",
      );
    }
    return NextResponse.json({ ok: true, entry });
  } catch (error) {
    return sessionErrorResponse(error, "attempt-entry");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
): Promise<NextResponse> {
  const guarded = await requireRole(request, ["employee"]);
  if (!guarded.ok) return guarded.response;
  const { identity } = guarded;
  if (identity.employeeId === null) {
    return forbiddenResponse("This account is not linked to an Employee record.");
  }
  const { assessmentId: rawAssessmentId } = await context.params;
  const assessmentId = parsePositiveInteger(rawAssessmentId);
  if (assessmentId === null) {
    return sessionErrorResponse(
      new SessionEngineError("ASSESSMENT_NOT_FOUND", "Assessment not found."),
      "attempt-start",
    );
  }
  try {
    const started = await startOrResumeAssessmentAttemptWithSessions({
      organizationId: identity.organizationId,
      assessmentId,
      employeeId: identity.employeeId,
    });
    const state = await buildAssessmentAttemptState({
      organizationId: identity.organizationId,
      assessmentId,
      employeeId: identity.employeeId,
      attemptNumber: started.attempt.attemptNumber,
    });
    return NextResponse.json({ ok: true, attempt: started.attempt, state });
  } catch (error) {
    return sessionErrorResponse(error, "attempt-start");
  }
}
