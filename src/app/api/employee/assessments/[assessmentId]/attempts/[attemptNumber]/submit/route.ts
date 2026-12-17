import { NextResponse } from "next/server";
import { buildAttemptReportHref } from "@/lib/assessment-attempts";
import { submitAssessmentAttemptWithSessions } from "@/lib/assessment-attempt-runtime";
import { forbiddenResponse, sessionErrorResponse } from "@/lib/engine/http";
import { SessionEngineError } from "@/lib/engine/types";
import { requireRole } from "@/lib/auth/session";
import { parsePositiveInteger } from "@/lib/employee-assessment-attempt";

export const dynamic = "force-dynamic";

/**
 * Explicit, idempotent Assessment Attempt Submit
 * (`POST /api/employee/assessments/[assessmentId]/attempts/[attemptNumber]/submit`,
 * #343) → `{ ok: true, attempt, reportHref }`.
 *
 * The server is authoritative: Submit is accepted at any stage (#420), every
 * live examinee Session in the Attempt is settled first (Turns finish into their
 * pending Session record, zero Turns are abandoned), and unanswered Questions
 * count 0. A repeat Submit is a no-op; at/after the deadline the Attempt
 * completes as `time_limit`.
 */
export async function POST(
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
      "attempt-submit",
    );
  }
  const attemptNumber = parsePositiveInteger(rawAttemptNumber);
  if (attemptNumber === null) {
    return sessionErrorResponse(
      new SessionEngineError("ATTEMPT_NOT_FOUND", "Attempt not found."),
      "attempt-submit",
    );
  }
  try {
    const attempt = await submitAssessmentAttemptWithSessions({
      organizationId: identity.organizationId,
      assessmentId,
      employeeId: identity.employeeId,
      attemptNumber,
    });
    return NextResponse.json({
      ok: true,
      attempt,
      reportHref: buildAttemptReportHref(assessmentId, attempt.attemptNumber),
    });
  } catch (error) {
    return sessionErrorResponse(error, "attempt-submit");
  }
}
