import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createQuestionAssetDownloadUrl } from "@/lib/artifact-url";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { isOperatorConsoleEnabled } from "@/lib/operator-console";
import { QuestionAssetError, uploadQuestionAsset } from "@/lib/question-assets";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-material-assets" });

/**
 * Uploads one file Material Item as `multipart/form-data` (ADR-0028).
 *
 * Operator power: the deployment flag and Admin role are checked server-side, and
 * the request goes through the same CSRF and per-user rate-limit boundary as every
 * other mutating admin route. Validation, malware scanning, extraction and content
 * addressing happen in the Question Asset service; the response carries the
 * immutable Asset metadata and a short-lived signed download URL.
 */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  if (!isOperatorConsoleEnabled()) return apiError("NOT_FOUND", "Not found.", 404);
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { key } = await context.params;

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return invalidInput('Send a multipart/form-data upload with one file part named "file".');
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return invalidInput("The multipart upload could not be parsed.");
  }
  const file = form.get("file");
  if (typeof file !== "object" || file === null || !("arrayBuffer" in file) || !("name" in file)) {
    return invalidInput('Attach one file part named "file".');
  }
  try {
    const asset = await uploadQuestionAsset(
      guarded.identity.organizationId,
      key,
      {
        filename: (file as File).name || "material",
        declaredMimeType: (file as File).type,
        bytes: new Uint8Array(await (file as File).arrayBuffer()),
      },
      { actor: { userId: guarded.identity.userId, name: guarded.identity.name } },
    );
    // The URL is always returned so the editor can show provenance; the download
    // route additionally enforces the clean-scan rule.
    return NextResponse.json(
      {
        ok: true,
        asset,
        downloadUrl: createQuestionAssetDownloadUrl(asset.id, guarded.identity.organizationId).url,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof QuestionAssetError) {
      return apiError(error.code, error.message, error.status);
    }
    logger.error("material asset upload failed", { error });
    return internalError();
  }
}
