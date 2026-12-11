import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createQuestionAssetDownloadUrl } from "@/lib/artifact-url";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { QuestionAssetError } from "@/lib/question-assets";
import { TextMaterialError, replaceAuthoredTextMaterial } from "@/lib/text-material-assets";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-text-material-replace" });

/**
 * Replaces a text-authored Material's content, keeping its identity (#291).
 *
 * The explicit replace flow exists so an author can fix a text Material without
 * inventing a new file name: the new content is validated, scanned, extracted and
 * recorded as a **new immutable Question Asset under the same file name**, and the
 * previous Asset stays readable for the configuration versions that pin it. The
 * body is JSON `{ assetId, content }`; the editor then points the Material Item at
 * the returned Asset and saves a new configuration version.
 */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { key } = await context.params;

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return invalidInput("Send the replacement material as a JSON object.");
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return invalidInput("The JSON body could not be parsed.");
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return invalidInput("Send one replacement material as a JSON object.");
  }
  const body = payload as Record<string, unknown>;
  const assetId = typeof body.assetId === "number" ? body.assetId : Number(body.assetId);
  if (!Number.isInteger(assetId) || assetId <= 0) {
    return invalidInput("The Material file to replace is required.");
  }
  if (typeof body.content !== "string") {
    return invalidInput("The replacement content is required.");
  }

  try {
    const asset = await replaceAuthoredTextMaterial(
      guarded.identity.organizationId,
      key,
      { assetId, content: body.content },
      { actor: { userId: guarded.identity.userId, name: guarded.identity.name } },
    );
    return NextResponse.json({
      ok: true,
      asset,
      downloadUrl: createQuestionAssetDownloadUrl(asset.id, guarded.identity.organizationId).url,
    });
  } catch (error) {
    if (error instanceof TextMaterialError) return apiError(error.code, error.message, error.status);
    if (error instanceof QuestionAssetError) return apiError(error.code, error.message, error.status);
    logger.error("text material replace failed", { error });
    return internalError();
  }
}
