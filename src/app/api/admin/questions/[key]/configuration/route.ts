import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { getQuestionByKey } from "@/lib/repository";
import { parseQuestionBody } from "@/lib/question-input";
import {
  ConfigurationSaveError,
  buildConfigurationWorkbench,
  saveQuestionConfiguration,
} from "@/lib/configuration-service";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-question-configuration" });

/**
 * The config workbench's read and save seam (ADR-0026/0027).
 *
 * GET returns the workbench read model; PUT saves the shell fields and the
 * configuration document in one atomic operation and appends an immutable version
 * when an instrument input changed. Both are operator powers: the deployment flag
 * is checked server-side before the role, so a customer-Organization Admin never
 * inherits them.
 */
export async function GET(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { key } = await context.params;
  try {
    const workbench = await buildConfigurationWorkbench(guarded.identity.organizationId, key);
    if (!workbench) return apiError("QUESTION_NOT_FOUND", "Question not found.", 404);
    return NextResponse.json({ ok: true, ...workbench });
  } catch (error) {
    logger.error("configuration read failed", { error });
    return internalError();
  }
}

export async function PUT(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  const { key } = await context.params;
  try {
    const existing = await getQuestionByKey(organizationId, key);
    if (!existing) return apiError("QUESTION_NOT_FOUND", "Question not found.", 404);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const shellCandidate = body.question ?? body;
    if (typeof shellCandidate !== "object" || shellCandidate === null) {
      return invalidInput("The question body is required.");
    }
    const shellRaw = shellCandidate as Record<string, unknown>;
    const parsed = parseQuestionBody(shellRaw, existing);
    if (!parsed.ok) return invalidInput(parsed.error);
    const saved = await saveQuestionConfiguration(
      organizationId,
      key,
      { userId: guarded.identity.userId, name: guarded.identity.name },
      {
        shell: {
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
          ...(shellRaw.options !== undefined ? { options: parsed.value.options } : {}),
          rationale: parsed.value.rationale,
          archived: parsed.value.archived,
        },
        configuration: body.configuration,
        // Answer-key Questions persist their examinee-only Materials beside the
        // shell (#265); weighted Questions carry theirs in the document.
        materials: body.materials,
      },
    );
    const workbench = await buildConfigurationWorkbench(organizationId, saved.key);
    return NextResponse.json({ ok: true, ...workbench });
  } catch (error) {
    if (error instanceof ConfigurationSaveError) {
      return invalidInput(error.message);
    }
    logger.error("configuration save failed", { error });
    return internalError();
  }
}
