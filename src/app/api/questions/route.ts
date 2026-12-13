import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createLogger } from "@/lib/logging";
import { createQuestion, getFunctionById } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import { requireAdmin } from "@/lib/auth/session";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { ProviderCatalogError } from "@/lib/provider/catalog";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "questions" });

export async function POST(request: Request) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parsed = parseQuestionBody(body);
    if (!parsed.ok) {
      return invalidInput(parsed.error);
    }
    if (
      parsed.value.functionId !== null &&
      !(await getFunctionById(organizationId, parsed.value.functionId))
    ) {
      // A cross-tenant Function and a missing Function are deliberately the same
      // 422 INVALID_INPUT response, so the route never reveals another tenant's id.
      return invalidInput("Function not found.");
    }
    const question = await createQuestion(organizationId, {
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
      options: parsed.value.options,
      rationale: parsed.value.rationale,
    }, { actor: { userId: guarded.identity.userId, name: guarded.identity.name } });
    return NextResponse.json({ ok: true, key: question.key });
  } catch (error) {
    if (error instanceof ProviderCatalogError) return invalidInput(error.message);
    logger.error("question create failed", { error });
    return internalError();
  }
}
