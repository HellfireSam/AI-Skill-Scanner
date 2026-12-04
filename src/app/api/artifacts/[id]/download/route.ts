import { verifyArtifactDownloadUrl } from "@/lib/artifact-url";
import { getSessionArtifact } from "@/lib/engine";
import {
  downloadNotFoundResponse,
  downloadStorageFailureResponse,
  invalidLinkResponse,
  streamStoredObject,
} from "@/lib/download-response";

export const dynamic = "force-dynamic";

/**
 * Streams an Artifact through a short-lived signed URL.
 *
 * The URL is a capability: the HMAC covers the Artifact, its Organization and an
 * expiry, so no storage credential or bucket endpoint ever reaches the browser.
 * The app verifies the token and streams the object from its storage adapter.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  const url = new URL(request.url);
  const verification = verifyArtifactDownloadUrl(
    id,
    url.searchParams.get("org") ?? "",
    url.searchParams.get("expires"),
    url.searchParams.get("sig"),
  );
  if (!verification.ok) return invalidLinkResponse(verification.code, verification.message);

  let artifact;
  try {
    artifact = await getSessionArtifact(verification.organizationId, verification.artifactId);
  } catch {
    return downloadNotFoundResponse("ARTIFACT_NOT_FOUND", "Artifact not found.");
  }
  if (artifact.scanStatus !== "clean") {
    return invalidLinkResponse("ARTIFACT_BLOCKED", "This Artifact is not available for download.");
  }
  return streamStoredObject({
    storageKey: artifact.storageKey,
    mimeType: artifact.mimeType,
    filename: artifact.filename,
    disposition: "artifact",
    storageFailure: downloadStorageFailureResponse("STORAGE_FAILED", "The stored Artifact could not be read."),
    notFound: downloadNotFoundResponse("ARTIFACT_NOT_FOUND", "Artifact not found."),
  });
}
