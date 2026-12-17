import { apiError, internalError } from "@/lib/api-error";
import { requireAdmin } from "@/lib/auth/session";
import { configurationHistory } from "@/lib/configuration-service";
import { attachmentResponse } from "@/lib/download-response";
import { createLogger } from "@/lib/logging";
import { buildQuestionConfigFile, questionConfigFileName, serialiseQuestionConfigFile } from "@/lib/question-config-file";
import { buildQuestionConfigAssets, QuestionConfigAssetError } from "@/lib/question-config-assets";
import { getQuestionByKey } from "@/lib/repository";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-question-configuration-export" });

/**
 * Exports a Question's last saved configuration version as a JSON file (#208).
 *
 * The body is composed server-side from the immutable saved version — never from
 * the editor — so two Admins exporting the same version get byte-identical files.
 * The route is an Organization Admin capability like the workbench (#395): the
 * operator deployment flag does not gate it, and the lookup is Organization-scoped,
 * so it can never cross tenants. The response reuses the shared attachment
 * convention for its filename sanitisation and anti-sniffing headers.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ key: string }> },
): Promise<Response> {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { key } = await context.params;
  try {
    const question = await getQuestionByKey(guarded.identity.organizationId, key);
    if (!question) return apiError("QUESTION_NOT_FOUND", "Question not found.", 404);
    const [latest] = await configurationHistory(guarded.identity.organizationId, question.id);
    // Defensive: a Question gains a version on its first write, but the route must
    // never 500 on a Question that somehow has none.
    if (!latest) {
      return apiError(
        "CONFIGURATION_NOT_FOUND",
        "This Question has no saved configuration version to export.",
        404,
      );
    }
    // Embed every referenced Asset's bytes in the v2 file (#426). The snapshot is
    // the last saved version, never the editor; missing or unclean bytes refuse
    // the export rather than emit a file that cannot be imported truthfully.
    const assets = await buildQuestionConfigAssets(guarded.identity.organizationId, question.id, latest.snapshot);
    const body = serialiseQuestionConfigFile(
      buildQuestionConfigFile({
        questionKey: question.key,
        questionType: question.type,
        version: latest.version,
        createdAt: latest.createdAt,
        actor: { userId: latest.actorUserId, name: latest.actorName },
        hashes: {
          configHash: latest.configHash,
          harnessHash: latest.harnessHash,
          materialHash: latest.materialHash,
        },
        snapshot: latest.snapshot,
        assets,
      }),
    );
    return attachmentResponse({
      body,
      filename: questionConfigFileName(question.key, latest.version),
      contentType: "application/json; charset=utf-8",
      // The file is a saved-version read: never cache it behind a shared proxy.
      cacheControl: "private, no-store",
    });
  } catch (error) {
    if (error instanceof QuestionConfigAssetError) {
      return apiError("CONFIGURATION_ASSET_UNAVAILABLE", error.message, 500);
    }
    logger.error("configuration export failed", { error });
    return internalError();
  }
}
