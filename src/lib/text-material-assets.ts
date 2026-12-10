/**
 * Text Material authoring: typed content stored as a real Question Asset (#285).
 *
 * The Question tab authors a text Material by name and content, not as an inline
 * `kind: "text"` body. This service turns that draft into the same immutable thing
 * an upload produces: UTF-8 bytes validated like any file, scanned before anything
 * is recorded (fail closed), extracted once through the extraction port, stored
 * content-addressed in the object store and recorded as an immutable
 * `question_assets` row. It deliberately reuses `uploadQuestionAsset` rather than
 * reimplementing the pipeline, so a text-authored `.md` and an uploaded `.md` with
 * the same bytes produce the same extracted text and the same `{{materials}}`
 * contribution.
 *
 * The Material Item itself still comes from the editor: `kind: "file"` with the
 * Asset id, so no new Material kind enters the configuration contract and legacy
 * text items keep loading unchanged.
 */

import { validateArtifactUpload } from "./artifact-validation";
import { isFileCapabilitiesEnabled } from "./feature-flags";
import { sha256Bytes } from "./hash";
import {
  authoredTextMaterialFilenameError,
  authoredTextMaterialMimeType,
} from "./material-authoring";
import { materialTitleError, DEFAULT_MATERIAL_DISCLOSURE } from "./material-items";
import { findQuestionAssetByHash, getQuestionByKey, listQuestionAssets } from "./repository";
import { QuestionAssetError, uploadQuestionAsset, type UploadQuestionAssetOptions } from "./question-assets";
import { HARNESS_LIMIT_DEFAULTS } from "./types";
import type { MaterialDisclosure, QuestionAssetRecord } from "./types";

/** The validation failures this path owns; pipeline failures stay `QuestionAssetError`. */
export type TextMaterialErrorCode =
  | "MATERIAL_TITLE_INVALID"
  | "MATERIAL_FILENAME_INVALID"
  | "MATERIAL_CONTENT_INVALID"
  | "MATERIAL_FILENAME_COLLISION"
  | "MATERIAL_CONTENT_DUPLICATE";

/** A typed authoring failure the route maps onto the `{ ok, code, error }` contract. */
export class TextMaterialError extends Error {
  readonly code: TextMaterialErrorCode;
  readonly status: number;
  constructor(code: TextMaterialErrorCode, message: string, status = 422) {
    super(message);
    this.name = "TextMaterialError";
    this.code = code;
    this.status = status;
  }
}

/** What the New text material form submits. */
export interface AuthoredTextMaterialInput {
  title: string;
  filename: string;
  content: string;
  /** The two authored channels; download is always allowed, so it is not an input. */
  disclosure?: { shownToExaminee?: boolean; inAgentContext?: boolean };
}

/** The file Material Item shape the editor appends; no new Material kind. */
export interface AuthoredTextMaterialItem {
  kind: "file";
  title: string;
  assetId: number;
  disclosure: MaterialDisclosure;
}

export interface AuthoredTextMaterialResult {
  asset: QuestionAssetRecord;
  material: AuthoredTextMaterialItem;
}

function normaliseDisclosure(input: AuthoredTextMaterialInput["disclosure"]): MaterialDisclosure {
  return {
    shownToExaminee: input?.shownToExaminee ?? DEFAULT_MATERIAL_DISCLOSURE.shownToExaminee,
    // Download is always allowed and is no longer authored (#181); a historical
    // pinned Session keeps whatever its own snapshot stored.
    downloadable: true,
    inAgentContext: input?.inAgentContext ?? DEFAULT_MATERIAL_DISCLOSURE.inAgentContext,
  };
}

/**
 * Validates, screens, extracts, stores and records one authored text Material.
 *
 * The same file name with the same content is idempotent and returns the existing
 * immutable Asset (an upload behaves the same way); a different content under a
 * taken name is refused as a collision, and the same content under a new name is
 * refused because an Asset's file name is immutable too. A content edit is
 * therefore a new file name and a new Asset — never a rewrite of history.
 */
export async function createAuthoredTextMaterial(
  organizationId: number,
  questionKey: string,
  input: AuthoredTextMaterialInput,
  options: UploadQuestionAssetOptions = {},
): Promise<AuthoredTextMaterialResult> {
  if (!isFileCapabilitiesEnabled()) {
    throw new QuestionAssetError(
      "FILE_CAPABILITIES_DISABLED",
      "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED).",
    );
  }
  const title = input.title.trim();
  const titleError = materialTitleError([{ title }], 0, "The text material");
  if (titleError !== null) throw new TextMaterialError("MATERIAL_TITLE_INVALID", titleError);

  const filename = input.filename;
  const filenameError = authoredTextMaterialFilenameError(filename);
  if (filenameError !== null) throw new TextMaterialError("MATERIAL_FILENAME_INVALID", filenameError);

  const content = input.content;
  if (content.trim() === "") {
    throw new TextMaterialError("MATERIAL_CONTENT_INVALID", "Enter the content for the text material.");
  }
  if (content.includes("\u0000")) {
    throw new TextMaterialError("MATERIAL_CONTENT_INVALID", "The content cannot contain a NUL character.");
  }

  const question = await getQuestionByKey(organizationId, questionKey);
  if (!question) throw new QuestionAssetError("QUESTION_NOT_FOUND", "Question not found.", 404);
  if (question.type !== "conversation") {
    throw new QuestionAssetError("MATERIAL_TYPE_REJECTED", "Materials apply to Conversation Questions only.");
  }

  const mimeType = authoredTextMaterialMimeType(filename);
  if (mimeType === null) {
    throw new TextMaterialError("MATERIAL_FILENAME_INVALID", "The file name must end with .txt, .md or .csv.");
  }
  // UTF-8 bytes of the authored content, exactly as typed: no newline is appended
  // and no whitespace is stripped, so an upload of the same bytes is equivalent.
  const bytes = new TextEncoder().encode(content);
  const maxBytes = question.material?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const validation = validateArtifactUpload({
    filename,
    declaredMimeType: mimeType,
    bytes,
    maxBytes,
  });
  if (!validation.ok) {
    const isSize = validation.code === "ARTIFACT_TOO_LARGE";
    throw new QuestionAssetError(isSize ? "MATERIAL_TOO_LARGE" : "MATERIAL_TYPE_REJECTED", validation.message);
  }

  const disclosure = normaliseDisclosure(input.disclosure);
  const contentHash = sha256Bytes(bytes);
  const existingContent = await findQuestionAssetByHash(organizationId, question.id, contentHash);
  if (existingContent) {
    if (existingContent.filename.toLowerCase() === filename.toLowerCase()) {
      // Re-authoring the same file is idempotent: the immutable Asset is reused
      // rather than duplicated, exactly as an identical upload is.
      return {
        asset: existingContent,
        material: { kind: "file", title, assetId: existingContent.id, disclosure },
      };
    }
    throw new TextMaterialError(
      "MATERIAL_CONTENT_DUPLICATE",
      `This content already exists in this Question as "${existingContent.filename}"; choose a different file name or change the content.`,
      409,
    );
  }

  const clash = (await listQuestionAssets(organizationId, question.id)).find(
    (asset) => asset.filename.toLowerCase() === filename.toLowerCase(),
  );
  if (clash) {
    throw new TextMaterialError(
      "MATERIAL_FILENAME_COLLISION",
      `A file named "${clash.filename}" already exists in this Question; choose a different file name.`,
      409,
    );
  }

  const asset = await uploadQuestionAsset(
    organizationId,
    questionKey,
    { filename: validation.filename, declaredMimeType: validation.mimeType, bytes },
    options,
  );
  return { asset, material: { kind: "file", title, assetId: asset.id, disclosure } };
}
