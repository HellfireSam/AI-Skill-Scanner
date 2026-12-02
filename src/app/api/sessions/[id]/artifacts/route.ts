import { NextResponse } from "next/server";
import { createArtifactDownloadUrl } from "@/lib/artifact-url";
import { requireSession } from "@/lib/auth/session";
import { listSessionArtifacts, recordArtifact } from "@/lib/engine";
import { invalidInputResponse, requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

/** Every Artifact stored with a Session, with a fresh short-lived download URL. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "read");
  if (!access.ok) return access.response;
  try {
    const artifacts = await listSessionArtifacts(guarded.identity.organizationId, access.access.id);
    return NextResponse.json({
      ok: true,
      artifacts: artifacts.map((artifact) => ({
        id: artifact.id,
        filename: artifact.filename,
        mimeType: artifact.mimeType,
        sizeBytes: artifact.sizeBytes,
        scanStatus: artifact.scanStatus,
        createdAt: artifact.createdAt,
        downloadUrl: createArtifactDownloadUrl(artifact.id, artifact.organizationId).url,
      })),
    });
  } catch (error) {
    return sessionErrorResponse(error, "artifacts");
  }
}

/**
 * Uploads one or more Submission Artifacts as `multipart/form-data` file parts.
 *
 * Validation, malware scanning, content addressing and the `artifact_added` Event
 * all happen in the engine; the route only authenticates, checks ownership and
 * turns File parts into bytes. The JSON response carries a short-lived signed
 * download URL per stored Artifact; no storage credentials are exposed.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "mutate");
  if (!access.ok) return access.response;

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return invalidInputResponse("Send a multipart/form-data upload with one or more file parts.");
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return invalidInputResponse("The multipart upload could not be parsed.");
  }
  const files: File[] = [];
  for (const value of form.values()) {
    if (typeof value === "object" && value !== null && "arrayBuffer" in value && "name" in value) {
      files.push(value as File);
    }
  }
  if (files.length === 0) {
    return invalidInputResponse("Attach at least one file part named \"file\".");
  }

  const uploaded: { id: number; filename: string; mimeType: string; sizeBytes: number; downloadUrl: string }[] = [];
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const artifact = await recordArtifact(guarded.identity.organizationId, access.access.id, {
        filename: file.name || "artifact",
        declaredMimeType: file.type,
        bytes,
      });
      uploaded.push({
        id: artifact.id,
        filename: artifact.filename,
        mimeType: artifact.mimeType,
        sizeBytes: artifact.sizeBytes,
        downloadUrl: createArtifactDownloadUrl(artifact.id, artifact.organizationId).url,
      });
    } catch (error) {
      return sessionErrorResponse(error, "upload");
    }
  }
  return NextResponse.json({ ok: true, artifacts: uploaded }, { status: 201 });
}
