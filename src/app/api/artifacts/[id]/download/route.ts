import { NextResponse } from "next/server";
import { verifyArtifactDownloadUrl } from "@/lib/artifact-url";
import { getSessionArtifact } from "@/lib/engine";
import { getObjectStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

function invalidLink(code: string, message: string): NextResponse {
  return NextResponse.json({ ok: false, code, error: message }, { status: 403 });
}

function contentDisposition(filename: string): string {
  const fallback = filename.replace(/["\\\r\n]/g, "_").slice(0, 200);
  return `artifact; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Streams an Artifact through a short-lived signed URL.
 *
 * The URL is a capability: the HMAC covers the Artifact, its Organization and an
 * expiry, so no storage credential or bucket endpoint ever reaches the browser.
 * The app verifies the token and streams the object from its storage adapter.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  const url = new URL(request.url);
  const verification = verifyArtifactDownloadUrl(
    id,
    url.searchParams.get("org") ?? "",
    url.searchParams.get("expires"),
    url.searchParams.get("sig"),
  );
  if (!verification.ok) return invalidLink(verification.code, verification.message);

  let artifact;
  try {
    artifact = await getSessionArtifact(verification.organizationId, verification.artifactId);
  } catch {
    return NextResponse.json({ ok: false, code: "ARTIFACT_NOT_FOUND", error: "Artifact not found." }, { status: 404 });
  }
  if (artifact.scanStatus !== "clean") {
    return invalidLink("ARTIFACT_BLOCKED", "This Artifact is not available for download.");
  }
  let object;
  try {
    object = await getObjectStorage().getObject(artifact.storageKey);
  } catch {
    return NextResponse.json(
      { ok: false, code: "STORAGE_FAILED", error: "The stored Artifact could not be read." },
      { status: 502 },
    );
  }
  if (!object) {
    return NextResponse.json({ ok: false, code: "ARTIFACT_NOT_FOUND", error: "Artifact not found." }, { status: 404 });
  }
  const body = new Uint8Array(object.body) as unknown as BodyInit;
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": artifact.mimeType,
      "content-length": String(object.body.byteLength),
      "content-disposition": contentDisposition(artifact.filename),
      "cache-control": "private, max-age=300, no-transform",
      "x-content-type-options": "nosniff",
    },
  });
}
