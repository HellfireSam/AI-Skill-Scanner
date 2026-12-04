import { NextResponse } from "next/server";
import { createArtifactDownloadUrl } from "@/lib/artifact-url";
import { requireSession } from "@/lib/auth/session";
import { recordTurnInput } from "@/lib/engine";
import { invalidInputResponse, requireSessionAccess, sessionErrorResponse } from "@/lib/engine/http";

export const dynamic = "force-dynamic";

/**
 * Uploads files the examinee wants to send INTO their next Turn (Files In /
 * Images In, ADR-0031).
 *
 * The route only authenticates, checks ownership and turns File parts into bytes;
 * the engine enforces the Question's pinned Capabilities, the deployment flag,
 * accepted types and the per-file size cap, scans before recording, extracts
 * documents and stores the Artifact. The Artifact is linked to a Turn when the
 * Turn is submitted, and it is downloadable through the same app-signed route as
 * every other Artifact.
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
    return invalidInputResponse('Attach at least one file part named "file".');
  }

  const uploaded: {
    id: number;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    extractedCharacterCount: number | null;
    downloadUrl: string;
  }[] = [];
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const artifact = await recordTurnInput(guarded.identity.organizationId, access.access.id, {
        filename: file.name || "attachment",
        declaredMimeType: file.type,
        bytes,
      });
      uploaded.push({
        id: artifact.id,
        filename: artifact.filename,
        mimeType: artifact.mimeType,
        sizeBytes: artifact.sizeBytes,
        extractedCharacterCount: artifact.extractedText === null ? null : artifact.extractedText.length,
        downloadUrl: createArtifactDownloadUrl(artifact.id, artifact.organizationId).url,
      });
    } catch (error) {
      return sessionErrorResponse(error, "turn input upload");
    }
  }
  return NextResponse.json({ ok: true, artifacts: uploaded }, { status: 201 });
}
