import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { startSession } from "@/lib/engine";
import { forbiddenResponse, invalidInputResponse, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

interface StartSessionBody {
  questionKey?: unknown;
  origin?: unknown;
  employeeId?: unknown;
  /** The published Assessment to deliver the Session under (#334). */
  assessmentId?: unknown;
  /** The one-based Assessment Attempt this Session runs inside (#343). */
  attempt?: unknown;
}

/**
 * Starts a Session. An employee starts an examinee Session for their own
 * Employee record; an admin starts a persisted Preview Session (ADR-0014).
 * The Organization always comes from the session, never the body.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { identity } = guarded;

  let body: StartSessionBody;
  try {
    body = (await request.json()) as StartSessionBody;
  } catch {
    return invalidInputResponse("Send a JSON body.");
  }
  if (typeof body.questionKey !== "string" || body.questionKey.trim().length === 0) {
    return invalidInputResponse("questionKey is required.");
  }
  if (body.employeeId !== undefined) {
    // The Employee is always the signed-in identity; never caller-supplied.
    return invalidInputResponse("employeeId is derived from the signed-in session.");
  }
  if (
    body.assessmentId !== undefined &&
    (typeof body.assessmentId !== "number" || !Number.isInteger(body.assessmentId) || body.assessmentId < 1)
  ) {
    return invalidInputResponse("assessmentId must be a positive integer when supplied.");
  }
  if (body.assessmentId !== undefined && identity.role === "admin") {
    return forbiddenResponse("Admins start Preview Sessions, which are not Assessment deliveries.");
  }
  if (
    body.attempt !== undefined &&
    (typeof body.attempt !== "number" || !Number.isInteger(body.attempt) || body.attempt < 1)
  ) {
    return invalidInputResponse("attempt must be a positive integer when supplied.");
  }
  if (body.attempt !== undefined && body.assessmentId === undefined) {
    return invalidInputResponse("attempt requires assessmentId.");
  }
  if (body.attempt !== undefined && identity.role === "admin") {
    return forbiddenResponse("Admins start Preview Sessions, which are not Assessment deliveries.");
  }

  let origin: "examinee" | "preview";
  if (identity.role === "admin") {
    if (body.origin !== undefined && body.origin !== "preview") {
      return forbiddenResponse("Admins start Preview Sessions only.");
    }
    origin = "preview";
  } else {
    if (body.origin !== undefined && body.origin !== "examinee") {
      return forbiddenResponse("Employees cannot start Preview Sessions.");
    }
    if (!identity.employeeId) {
      return forbiddenResponse("This account is not linked to an Employee record.");
    }
    origin = "examinee";
  }

  try {
    const session = await startSession(identity.organizationId, {
      questionKey: body.questionKey.trim(),
      origin,
      employeeId: identity.role === "employee" ? identity.employeeId : null,
      assessmentId: typeof body.assessmentId === "number" ? body.assessmentId : null,
      assessmentAttemptNumber: typeof body.attempt === "number" ? body.attempt : null,
      actor: identity.role === "admin" ? "admin" : "employee",
    });
    return NextResponse.json({ ok: true, session }, { status: 201 });
  } catch (error) {
    return sessionErrorResponse(error, "start");
  }
}
