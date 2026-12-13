import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createLogger } from "@/lib/logging";
import {
  countAttempts,
  deleteQuestion,
  deleteQuestionForce,
  getFunctionById,
  getQuestionByKey,
  updateQuestion,
} from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import { requireAdmin } from "@/lib/auth/session";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { ProviderCatalogError } from "@/lib/provider/catalog";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "questions" });

export async function PATCH(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  try {
    const { key } = await context.params;
    const existing = await getQuestionByKey(organizationId, key);
    if (!existing) return apiError("QUESTION_NOT_FOUND", "Question not found.", 404);
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = parseQuestionBody(body, existing);
    if (!parsed.ok) return invalidInput(parsed.error);
    if (parsed.value.functionId !== null && !(await getFunctionById(organizationId, parsed.value.functionId))) {
      return invalidInput("Function not found.");
    }
    // Only replace answer options when the caller actually edits them: recreating
    // the rows would allocate new ids and break stored Attempt selections.
    const updated = await updateQuestion(organizationId, key, {
      functionId: parsed.value.functionId,
      title: parsed.value.title,
      type: parsed.value.type,
      statement: parsed.value.statement,
      desiredAnswer: parsed.value.desiredAnswer,
      timeLimitSeconds: parsed.value.timeLimitSeconds,
      nRuns: parsed.value.nRuns,
      dimensionWeights: parsed.value.dimensionWeights,
      capabilities: parsed.value.capabilities,
      maxAttempts: parsed.value.maxAttempts,
      unlimitedAttempts: parsed.value.unlimitedAttempts,
      attemptAggregation: parsed.value.attemptAggregation,
      fields: parsed.value.fields.map((field, index) => ({ ...field, sortOrder: index })),
      ...(body.options !== undefined ? { options: parsed.value.options } : {}),
      archived: parsed.value.archived,
    }, { actor: { userId: guarded.identity.userId, name: guarded.identity.name } });
    return NextResponse.json({ ok: true, key: updated.key });
  } catch (error) {
    if (error instanceof ProviderCatalogError) return invalidInput(error.message);
    logger.error("question write failed", { error });
    return internalError();
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  try {
    const { key } = await context.params;
    const existing = await getQuestionByKey(organizationId, key);
    if (!existing) return apiError("QUESTION_NOT_FOUND", "Question not found.", 404);
    const force = new URL(request.url).searchParams.get("force") === "1";
    const attempts = await countAttempts(organizationId, existing.id);
    if (attempts > 0 && !force) {
      return apiError(
        "QUESTION_HAS_ATTEMPTS",
        `This question has ${attempts} recorded attempt(s). Archive it, or retry with force=1 to delete it and its attempts permanently.`,
        409,
      );
    }
    if (force) {
      const result = await deleteQuestionForce(organizationId, key);
      if (!result.deleted) {
        return apiError("QUESTION_IN_USE", result.reason ?? "Could not delete.", 409);
      }
      return NextResponse.json({ ok: true, deletedAttempts: result.deletedAttempts, deletedSessions: result.deletedSessions });
    }
    const result = await deleteQuestion(organizationId, key);
    if (!result.deleted) {
      return apiError("QUESTION_IN_USE", result.reason ?? "Could not delete.", 409);
    }
    return NextResponse.json({ ok: true, deletedAttempts: 0 });
  } catch (error) {
    if (error instanceof ProviderCatalogError) return invalidInput(error.message);
    logger.error("question write failed", { error });
    return internalError();
  }
}
