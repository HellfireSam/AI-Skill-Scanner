import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { getQuestionByKey } from "@/lib/repository";
import {
  ConfigurationSaveError,
  buildConfigurationWorkbench,
  rollbackQuestionConfiguration,
} from "@/lib/configuration-service";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-question-configuration-rollback" });

/**
 * Rollback to an immutable configuration version (ADR-0026).
 *
 * Rollback never rewrites history: it appends a **new** version from the old
 * snapshot under the acting Admin's identity, so the configuration version moves
 * and Ready drops until the restored instrument is revalidated (user story 39).
 */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const organizationId = guarded.identity.organizationId;
  const { key } = await context.params;
  try {
    const question = await getQuestionByKey(organizationId, key);
    if (!question) return apiError("QUESTION_NOT_FOUND", "Question not found.", 404);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const version = Number(body.version);
    if (!Number.isInteger(version) || version <= 0) return invalidInput("A configuration version is required.");
    await rollbackQuestionConfiguration(
      organizationId,
      question.id,
      version,
      { userId: guarded.identity.userId, name: guarded.identity.name },
    );
    const workbench = await buildConfigurationWorkbench(organizationId, key);
    return NextResponse.json({ ok: true, ...workbench });
  } catch (error) {
    if (error instanceof ConfigurationSaveError) {
      if (error.code === "VERSION_NOT_FOUND") return apiError("VERSION_NOT_FOUND", error.message, 404);
      return invalidInput(error.message);
    }
    logger.error("configuration rollback failed", { error });
    return internalError();
  }
}
