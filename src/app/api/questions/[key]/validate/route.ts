import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { getQueueClient } from "@/lib/queue/client";
import { sendValidationJob } from "@/lib/queue/validation";
import {
  failValidation,
  getLatestValidation,
  getLatestValidationRun,
  getQuestionByKey,
  insertQueuedValidation,
} from "@/lib/repository";
import { checkReadiness, materialGate } from "@/lib/readiness";

export const dynamic = "force-dynamic";

function errorResponse(code: string, error: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, code, error, ...extra }, { status });
}

/**
 * Triggers a Validation run. Validation is queued — this request only inserts the
 * `queued` run row and publishes the worker job, so no Python or model call runs
 * in the request path (ADR-0012, ticket #14).
 */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  const { key } = await context.params;
  const question = await getQuestionByKey(organizationId, key);
  if (!question) return errorResponse("QUESTION_NOT_FOUND", "Question not found.", 404);
  if (question.type !== "open_ended") {
    return errorResponse(
      "VALIDATION_NOT_APPLICABLE",
      "Multiple Choice questions are scored by answer key and need no pipeline validation.",
      400,
    );
  }
  if (question.archived) {
    return errorResponse("QUESTION_ARCHIVED", "Archived questions are not validated. Restore it first.", 409);
  }
  const gate = materialGate(question);
  if (!gate.ok || !gate.material) {
    return errorResponse("VALIDATION_BLOCKED", gate.reason, 409);
  }
  const material = gate.material;
  const inFlight = await getLatestValidationRun(organizationId, question.id);
  if (inFlight && (inFlight.status === "queued" || inFlight.status === "running")) {
    return errorResponse("VALIDATION_IN_FLIGHT", "A validation run for this question is already queued.", 409, {
      validationId: inFlight.id,
      runStatus: inFlight.status,
    });
  }

  let queued: Awaited<ReturnType<typeof insertQueuedValidation>>;
  try {
    queued = await insertQueuedValidation(organizationId, {
      questionId: question.id,
      configHash: question.configHash,
      materialHash: material.materialHash,
      harnessVersion: material.harness.version,
      modelId: material.harness.model.id,
    });
  } catch (error) {
    // The partial unique index guards a race between two triggers; report the
    // in-flight run instead of a 500.
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "23505") {
      return errorResponse("VALIDATION_IN_FLIGHT", "A validation run for this question is already queued.", 409);
    }
    throw error;
  }

  try {
    const boss = await getQueueClient();
    const jobId = await sendValidationJob(boss, {
      validationId: queued.id,
      organizationId,
      questionId: question.id,
      questionKey: question.key,
    });
    if (jobId === null) {
      // A stately singleton already holds a job for this Question. That should be
      // impossible while the run row above was freshly queued, so fail loudly
      // instead of leaving the row stuck without a consumer.
      await failValidation(organizationId, queued.id, "A validation job for this question is already queued.");
      return errorResponse("VALIDATION_IN_FLIGHT", "A validation run for this question is already queued.", 409);
    }
  } catch (error) {
    await failValidation(organizationId, queued.id, `Could not dispatch the validation job: ${(error as Error).message}`);
    return errorResponse("QUEUE_UNAVAILABLE", "Validation could not be queued. Try again in a moment.", 503);
  }

  return NextResponse.json({ ok: true, validation: queued, status: "queued" }, { status: 202 });
}

/** Read-only validation state for the Config View's progress poll. */
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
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
  // A revalidation does not invalidate a still-current certificate, but when the
  // Question is not otherwise Ready the in-flight run is the reason to show.
  const inFlight = run?.status === "queued" || run?.status === "running";
  const reportedReason =
    inFlight && readiness.status === "not_ready"
      ? "Validation is in progress — the worker is replaying the Golden Answer."
      : readiness.reason;
  return NextResponse.json({
    ok: true,
    run,
    validation: settled,
    readiness: { status: readiness.status, reason: reportedReason },
  });
}
