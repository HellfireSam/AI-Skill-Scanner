import { verifyQuestionAssetDownloadUrl } from "@/lib/artifact-url";
import { getQuestionAsset } from "@/lib/repository";
import {
  downloadNotFoundResponse,
  downloadStorageFailureResponse,
  invalidLinkResponse,
  streamStoredObject,
} from "@/lib/download-response";

export const dynamic = "force-dynamic";

/**
 * Streams a Question Asset through a short-lived signed URL (ADR-0028).
 *
 * The signature is discriminated by resource type, so an Artifact signature can
 * never verify for a Question Asset with the same numeric id. The clean-scan rule
 * is enforced here as well as at upload: a non-clean Asset is never served.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  const url = new URL(request.url);
  const verification = verifyQuestionAssetDownloadUrl(
    id,
    url.searchParams.get("org") ?? "",
    url.searchParams.get("expires"),
    url.searchParams.get("sig"),
  );
  if (!verification.ok) return invalidLinkResponse(verification.code, verification.message);

  const asset = await getQuestionAsset(verification.organizationId, verification.resourceId);
  if (!asset) return downloadNotFoundResponse("MATERIAL_NOT_FOUND", "Material file not found.");
  if (asset.scanStatus !== "clean") {
    return invalidLinkResponse("MATERIAL_BLOCKED", "This Material file is not available for download.");
  }
  return streamStoredObject({
    storageKey: asset.storageKey,
    mimeType: asset.mimeType,
    filename: asset.filename,
    disposition: "attachment",
    storageFailure: downloadStorageFailureResponse("STORAGE_FAILED", "The stored Material file could not be read."),
    notFound: downloadNotFoundResponse("MATERIAL_NOT_FOUND", "Material file not found."),
  });
}
