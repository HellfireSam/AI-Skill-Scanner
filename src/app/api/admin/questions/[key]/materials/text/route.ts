import { NextResponse } from "next/server";
import { apiError, internalError, invalidInput } from "@/lib/api-error";
import { createQuestionAssetDownloadUrl } from "@/lib/artifact-url";
import { requireAdmin } from "@/lib/auth/session";
import { createLogger } from "@/lib/logging";
import { QuestionAssetError } from "@/lib/question-assets";
import { TextMaterialError, createAuthoredTextMaterial } from "@/lib/text-material-assets";

export const dynamic = "force-dynamic";

const logger = createLogger({ component: "web", route: "admin-text-materials" });

/** Parses the authored Disclosure flags; an omitted flag falls back to the new-item default. */
function parsedDisclosure(
  body: Record<string, unknown>,
): {
  shownToExaminee?: boolean;
  inAgentContext?: boolean;
  downloadable?: boolean;
  forwardable?: boolean;
} | null {
  const raw = body.disclosure;
  if (raw === undefined) return {};
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const disclosure: {
    shownToExaminee?: boolean;
    inAgentContext?: boolean;
    downloadable?: boolean;
    forwardable?: boolean;
  } = {};
  for (const channel of ["shownToExaminee", "inAgentContext", "downloadable", "forwardable"] as const) {
    const value = record[channel];
    if (value === undefined) continue;
    if (typeof value !== "boolean") return null;
    disclosure[channel] = value;
  }
  return disclosure;
}

/**
 * Authors one text Material as an immutable Question Asset (issue #285).
 *
 * The body is JSON `{ title, filename, content, disclosure: { shownToExaminee,
 * inAgentContext, downloadable, forwardable } }`. The file name's `.txt`/`.md`/`.csv`
 * extension decides the MIME type; the content is validated, screened, extracted,
 * content-addressed and stored through the same Question Asset pipeline as a binary
 * upload (fail closed). The response carries the immutable Asset, the file Material
 * Item the editor appends and a short-lived signed download URL.
 */
export async function POST(request: Request, context: { params: Promise<{ key: string }> }) {
  const guarded = await requireAdmin(request);
  if (!guarded.ok) return guarded.response;
  const { key } = await context.params;

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return invalidInput("Send the text material as a JSON object.");
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return invalidInput("The JSON body could not be parsed.");
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return invalidInput("Send one text material as a JSON object.");
  }
  const body = payload as Record<string, unknown>;
  const disclosure = parsedDisclosure(body);
  if (disclosure === null) {
    return invalidInput("The Material Disclosure flags must be true or false.");
  }

  try {
    const { asset, material } = await createAuthoredTextMaterial(
      guarded.identity.organizationId,
      key,
      {
        title: typeof body.title === "string" ? body.title : "",
        filename: typeof body.filename === "string" ? body.filename : "",
        content: typeof body.content === "string" ? body.content : "",
        disclosure,
      },
      { actor: { userId: guarded.identity.userId, name: guarded.identity.name } },
    );
    return NextResponse.json(
      {
        ok: true,
        asset,
        material,
        downloadUrl: createQuestionAssetDownloadUrl(asset.id, guarded.identity.organizationId).url,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof TextMaterialError) return apiError(error.code, error.message, error.status);
    if (error instanceof QuestionAssetError) return apiError(error.code, error.message, error.status);
    logger.error("text material authoring failed", { error });
    return internalError();
  }
}
