import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { getDb } from "@/lib/db/client";
import { getQueueClient } from "@/lib/queue/client";
import { sendValidationJobInTransaction } from "@/lib/queue/validation";
import {
  getLatestValidation,
  getLatestValidationRun,
  getQuestionByKey,
  insertQueuedValidation,
} from "@/lib/repository";
import { checkReadiness, materialGate } from "@/lib/readiness";
import { isValidationInFlight } from "@/lib/types";

export const dynamic = "force-dynamic";

class ValidationJobConflictError extends Error {}

function errorResponse(code: string, error: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, code, error, ...extra }, { status });
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

/**
 * Triggers a Validation run. Validation is queued — this request inserts the
 * `queued` run row and publishes the worker job in one transaction, so no
 * Python or model call runs in the request path and a crash cannot leave a row
 * without its job (ADR-0012, ticket #14).
 */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return errorResponse("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  const { key } = await context.params;
  const question = await getQuestionByKey(organizationId, key);
  if (!question) return errorResponse("QUESTION_NOT_FOUND", "Question not found.", 404);
  if (question.type !== "open_ended" && question.type !== "conversation") {
    return errorResponse(
      "VALIDATION_NOT_APPLICABLE",
      "Multiple Choice questions are scored by answer key and need no pipeline validation.",
      422,
    );
  }
  if (question.archived) {
    return errorResponse("QUESTION_ARCHIVED", "Archived questions are not validated. Restore it first.", 409);
  }
  const gate = materialGate(question);
  if (!gate.ok) {
    return errorResponse("VALIDATION_BLOCKED", gate.reason, 409);
  }
  const material = gate.material;
  const inFlight = await getLatestValidationRun(organizationId, question.id);
  if (inFlight && isValidationInFlight(inFlight.status)) {
    return errorResponse("VALIDATION_IN_FLIGHT", "A validation run for this question is already queued.", 409, {
      validationId: inFlight.id,
      runStatus: inFlight.status,
    });
  }

  // Warm the producer client (and migrate the queue schema) before the
  // transaction opens, so the transactional job INSERT stays short.
  let boss;
  try {
    boss = await getQueueClient();
  } catch {
    return errorResponse("QUEUE_UNAVAILABLE", "Validation could not be queued. Try again in a moment.", 503);
  }

  try {
    const queued = await getDb().transaction(async (tx) => {
      const row = await insertQueuedValidation(
        organizationId,
        {
          questionId: question.id,
          actorUserId: guarded.identity.userId,
          actorName: guarded.identity.name,
          configHash: question.configHash,
          materialHash: material.materialHash,
          harnessVersion: material.harness.version,
          modelId: material.harness.model.id,
          configurationVersion: question.configurationVersion,
          harnessHash: material.harnessHash,
        },
        tx,
      );
      const jobId = await sendValidationJobInTransaction(boss, tx, {
        validationId: row.id,
        organizationId,
        questionId: question.id,
        questionKey: question.key,
      });
      if (jobId === null) throw new ValidationJobConflictError();
      return row;
    });
    return NextResponse.json({ ok: true, validation: queued, status: "queued" }, { status: 202 });
  } catch (error) {
    // The partial unique index and the queue singleton both mean "already in
    // flight"; report the conflict instead of a 500. The transaction rolled back,
    // so no run row is left behind.
    if (error instanceof ValidationJobConflictError || isUniqueViolation(error)) {
      return errorResponse("VALIDATION_IN_FLIGHT", "A validation run for this question is already queued.", 409);
    }
    return errorResponse("QUEUE_UNAVAILABLE", "Validation could not be queued. Try again in a moment.", 503);
  }
}

/** Read-only validation state for the Config View's progress poll. */
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return errorResponse("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  const { key } = await context.params;
  const question = await getQuestionByKey(organizationId, key);
  if (!question) return errorResponse("QUESTION_NOT_FOUND", "Question not found.", 404);
  const [run, settled] = await Promise.all([
    getLatestValidationRun(organizationId, question.id),
    getLatestValidation(organizationId, question.id),
  ]);
  const readiness = checkReadiness(question, settled);
  return NextResponse.json({
    ok: true,
    run,
    validation: settled,
    readiness: { status: readiness.status, reason: readiness.reason },
  });
}
