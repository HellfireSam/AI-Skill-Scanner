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
 * Asset id, so no new Material kind enters the configuration contract.
 *
 * #291 completes the lifecycle:
 * - `convertLegacyTextMaterialItems` turns every non-empty legacy inline text item
 *   into an immutable text-authored Asset on the next configuration save, keeping
 *   the item's id, title and channels so its `{{<title>}}` identifier and Agent
 *   context stay byte-equivalent for the same content;
 * - `replaceAuthoredTextMaterial` is the explicit content-edit flow: it records a
 *   new immutable Asset under the **same file name**, so the Material's identity
 *   (filename, title, Material Item id) stays visible while the pinned historical
 *   versions keep pointing at the old Asset;
 * - the authoring path refuses a title another Material of the same Question already
 *   uses, server-side, not only in the editor.
 *
 * #407: identical bytes may live under a new file name as a separate immutable
 * Asset. A file-name collision (taken name, different content) is still refused;
 * replacing content with bytes already stored under another file name is accepted
 * and records (or reuses) the same-name Asset.
 */

import { validateArtifactUpload } from "./artifact-validation";
import { isFileCapabilitiesEnabled } from "./feature-flags";
import { sha256Bytes } from "./hash";
import {
  authoredTextMaterialFileType,
  authoredTextMaterialFilenameError,
  authoredTextMaterialFilenameFromTitle,
  authoredTextMaterialMimeType,
} from "./material-authoring";
import { DEFAULT_MATERIAL_DISCLOSURE, materialTitleError } from "./material-items";
import { getQuestionByKey, listQuestionAssets } from "./repository";
import { QuestionAssetError, uploadQuestionAsset, type UploadQuestionAssetOptions } from "./question-assets";
import { HARNESS_LIMIT_DEFAULTS, isAnswerKeyQuestionType } from "./types";
import type { MaterialDisclosure, MaterialItem, QuestionAssetRecord, QuestionRecord } from "./types";

/** The validation failures this path owns; pipeline failures stay `QuestionAssetError`. */
export type TextMaterialErrorCode =
  | "MATERIAL_TITLE_INVALID"
  | "MATERIAL_TITLE_DUPLICATE"
  | "MATERIAL_FILENAME_INVALID"
  | "MATERIAL_CONTENT_INVALID"
  | "MATERIAL_FILENAME_COLLISION"
  | "MATERIAL_ASSET_NOT_FOUND"
  | "MATERIALS_UNSUPPORTED";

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
  /** The authored flags: shown to examinee, shared with agent, Allow download and Forwardable. */
  disclosure?: {
    shownToExaminee?: boolean;
    inAgentContext?: boolean;
    downloadable?: boolean;
    forwardable?: boolean;
  };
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

/** The explicit replace flow's input: content only; identity stays put. */
export interface ReplaceAuthoredTextMaterialInput {
  /** The immutable Asset the Material Item currently references. */
  assetId: number;
  content: string;
}

function normaliseDisclosure(input: AuthoredTextMaterialInput["disclosure"]): MaterialDisclosure {
  return {
    shownToExaminee: input?.shownToExaminee ?? DEFAULT_MATERIAL_DISCLOSURE.shownToExaminee,
    // Allow download and Forwardable are independent authored permissions; a new
    // Material defaults both off (#389, #399).
    downloadable: input?.downloadable === true,
    forwardable: input?.forwardable === true,
    inAgentContext: input?.inAgentContext ?? DEFAULT_MATERIAL_DISCLOSURE.inAgentContext,
  };
}

function assetFilenameOf(question: QuestionRecord, item: MaterialItem): string | null {
  if (item.assetId === undefined) return null;
  return question.materialAssets.find((asset) => asset.id === item.assetId)?.filename ?? null;
}

/**
 * One authored title must be unique across the Question's Material Items (#291):
 * the title is the `{{<title>}}` identifier, so two items sharing it make the
 * prompt ambiguous. The editor shows the same words; this is the server-side gate
 * that also covers a direct API call.
 *
 * Re-authoring the same immutable file under the same title is idempotent, not a
 * duplicate: it is the same Material Item's file being reported again.
 */
function assertTitleUnique(
  question: QuestionRecord,
  title: string,
  idempotentFilename?: string,
): void {
  const clash = question.materials.find((item) => item.title.trim() === title);
  if (!clash) return;
  if (
    idempotentFilename !== undefined &&
    clash.kind === "file" &&
    assetFilenameOf(question, clash)?.toLowerCase() === idempotentFilename.toLowerCase()
  ) {
    return;
  }
  // A Material title is a template identifier (#215) and must be unique within a
  // Question (Materials belong to weighted Question Types only, #421).
  throw new TextMaterialError(
    "MATERIAL_TITLE_DUPLICATE",
    `The title "${title}" is already used by another Material in this Question; Material titles are template identifiers and must be unique.`,
    409,
  );
}

/** Validates and stores the authored bytes through the shared Question Asset pipeline. */
async function storeAuthoredTextAsset(
  organizationId: number,
  questionKey: string,
  input: { filename: string; mimeType: string; content: string },
  options: UploadQuestionAssetOptions,
): Promise<QuestionAssetRecord> {
  // UTF-8 bytes of the authored content, exactly as typed: no newline is appended
  // and no whitespace is stripped, so an upload of the same bytes is equivalent.
  const bytes = new TextEncoder().encode(input.content);
  return uploadQuestionAsset(
    organizationId,
    questionKey,
    { filename: input.filename, declaredMimeType: input.mimeType, bytes },
    options,
  );
}

function assertReplaceableContent(content: string): void {
  if (content.trim() === "") {
    throw new TextMaterialError("MATERIAL_CONTENT_INVALID", "Enter the content for the text material.");
  }
  if (content.includes("\u0000")) {
    throw new TextMaterialError("MATERIAL_CONTENT_INVALID", "The content cannot contain a NUL character.");
  }
}

/**
 * Validates, screens, extracts, stores and records one authored text Material.
 *
 * The same file name with the same content is idempotent and returns the existing
 * immutable Asset (an upload behaves the same way); a different content under a
 * taken name is refused as a collision. #407: the same content under a different
 * file name is accepted and records a separate immutable Asset carrying the new
 * name — an Asset's bytes are shared in storage, but its row and file name are its
 * identity. A content edit is the explicit replace flow (below), never a rewrite
 * of history.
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
  const filename = input.filename;
  const filenameError = authoredTextMaterialFilenameError(filename);
  if (filenameError !== null) throw new TextMaterialError("MATERIAL_FILENAME_INVALID", filenameError);

  const content = input.content;
  assertReplaceableContent(content);

  const question = await getQuestionByKey(organizationId, questionKey);
  if (!question) throw new QuestionAssetError("QUESTION_NOT_FOUND", "Question not found.", 404);
  // Multiple choice and Ordering carry no Materials (#421, ADR-0082).
  if (isAnswerKeyQuestionType(question.type)) {
    throw new TextMaterialError(
      "MATERIALS_UNSUPPORTED",
      "Multiple choice and Ordering Questions have no Materials.",
    );
  }
  const title = input.title.trim();
  const titleError = materialTitleError([{ title }], 0, "The text material");
  if (titleError !== null) throw new TextMaterialError("MATERIAL_TITLE_INVALID", titleError);
  // The server-side duplicate-title gate (#291). An idempotent re-author of the
  // same file under the same title is allowed, so the check exempts that pair.
  assertTitleUnique(question, title, filename);

  const mimeType = authoredTextMaterialMimeType(filename);
  if (mimeType === null) {
    throw new TextMaterialError("MATERIAL_FILENAME_INVALID", "The file name must end with .txt, .md or .csv.");
  }
  const maxBytes = question.material?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const validation = validateArtifactUpload({
    filename,
    declaredMimeType: mimeType,
    bytes: new TextEncoder().encode(content),
    maxBytes,
  });
  if (!validation.ok) {
    const isSize = validation.code === "ARTIFACT_TOO_LARGE";
    throw new QuestionAssetError(isSize ? "MATERIAL_TOO_LARGE" : "MATERIAL_TYPE_REJECTED", validation.message);
  }

  const disclosure = normaliseDisclosure(input.disclosure);
  const contentHash = sha256Bytes(new TextEncoder().encode(content));
  const assets = await listQuestionAssets(organizationId, question.id);
  const targetFilename = filename.toLowerCase();
  const sameFile = assets.find(
    (asset) => asset.filename.toLowerCase() === targetFilename && asset.contentHash === contentHash,
  );
  if (sameFile) {
    // Re-authoring the same file (same file name and same bytes) is idempotent:
    // the immutable Asset is reused rather than duplicated, exactly as an
    // identical upload is.
    return {
      asset: sameFile,
      material: { kind: "file", title, assetId: sameFile.id, disclosure },
    };
  }
  const clash = assets.find((asset) => asset.filename.toLowerCase() === targetFilename);
  if (clash) {
    throw new TextMaterialError(
      "MATERIAL_FILENAME_COLLISION",
      `A file named "${clash.filename}" already exists in this Question; choose a different file name.`,
      409,
    );
  }

  const asset = await storeAuthoredTextAsset(
    organizationId,
    questionKey,
    { filename: validation.filename, mimeType: validation.mimeType, content },
    options,
  );
  return { asset, material: { kind: "file", title, assetId: asset.id, disclosure } };
}

/**
 * Replaces a text-authored Material's content, keeping its identity (#291).
 *
 * The flow edits the content of an existing immutable text Asset: it validates,
 * screens, extracts and records a **new** Asset under the same file name, so the
 * Material Item (id, title, filename) the session, report and download speak about
 * is unchanged. The previous Asset is never rewritten — a historical pinned
 * configuration version keeps pointing at it and stays readable. The editor then
 * points the Material Item at the returned Asset and saves a new configuration
 * version.
 */
export async function replaceAuthoredTextMaterial(
  organizationId: number,
  questionKey: string,
  input: ReplaceAuthoredTextMaterialInput,
  options: UploadQuestionAssetOptions = {},
): Promise<QuestionAssetRecord> {
  if (!isFileCapabilitiesEnabled()) {
    throw new QuestionAssetError(
      "FILE_CAPABILITIES_DISABLED",
      "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED).",
    );
  }
  const question = await getQuestionByKey(organizationId, questionKey);
  if (!question) throw new QuestionAssetError("QUESTION_NOT_FOUND", "Question not found.", 404);
  // Multiple choice and Ordering carry no Materials (#421, ADR-0082).
  if (isAnswerKeyQuestionType(question.type)) {
    throw new TextMaterialError(
      "MATERIALS_UNSUPPORTED",
      "Multiple choice and Ordering Questions have no Materials.",
    );
  }
  const assets = await listQuestionAssets(organizationId, question.id);
  const current = assets.find((asset) => asset.id === input.assetId);
  if (!current) {
    throw new TextMaterialError(
      "MATERIAL_ASSET_NOT_FOUND",
      "The Material file to replace was not found in this Question.",
      404,
    );
  }
  if (authoredTextMaterialFileType(current.filename) === null) {
    throw new TextMaterialError(
      "MATERIAL_FILENAME_INVALID",
      "Only authored text Material files (.txt, .md or .csv) can have their content replaced.",
    );
  }
  const content = input.content;
  assertReplaceableContent(content);
  const maxBytes = question.material?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const bytes = new TextEncoder().encode(content);
  const validation = validateArtifactUpload({
    filename: current.filename,
    declaredMimeType: current.mimeType,
    bytes,
    maxBytes,
  });
  if (!validation.ok) {
    const isSize = validation.code === "ARTIFACT_TOO_LARGE";
    throw new QuestionAssetError(isSize ? "MATERIAL_TOO_LARGE" : "MATERIAL_TYPE_REJECTED", validation.message);
  }
  const contentHash = sha256Bytes(bytes);
  if (contentHash === current.contentHash) return current;
  // #407: replacing with bytes that already exist under another file name is
  // accepted — the Material keeps its file name and a new immutable Asset carries
  // those bytes under that name. If an Asset with this file name and content
  // already exists (for example a previously replaced version), reuse it rather
  // than recording a duplicate row.
  const sameFile = assets.find(
    (asset) =>
      asset.filename.toLowerCase() === current.filename.toLowerCase() &&
      asset.contentHash === contentHash,
  );
  if (sameFile) return sameFile;
  return storeAuthoredTextAsset(
    organizationId,
    questionKey,
    { filename: current.filename, mimeType: current.mimeType, content },
    options,
  );
}

export interface ConvertLegacyTextMaterialsResult {
  items: MaterialItem[];
  converted: number;
}

/** A file name for a converted legacy text item that no existing Asset holds. */
function uniqueConvertedFilename(title: string, used: Set<string>): string {
  const base = authoredTextMaterialFilenameFromTitle(title, "md");
  const stem = base.slice(0, base.length - 3);
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${stem}-${suffix}.md`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Converts legacy inline text Material Items into immutable text-authored Assets
 * on the next configuration save (#291, materials-as-files).
 *
 * The item keeps its id, title and both channels, so a `{{<title>}}` identifier
 * and the Agent context keep resolving to the same content; the body is stored as
 * the file's extracted text, so the `{{materials}}` contribution is
 * byte-equivalent for the same text. An empty legacy item carries no content to
 * store and is left as-is (it contributes nothing); file-only remains the shape of
 * every new authored or converted Material.
 *
 * Skipped entirely when the deployment has file Materials disabled, so such a
 * deployment can still save its existing inline items (never rewriting history).
 */
export async function convertLegacyTextMaterialItems(
  organizationId: number,
  questionKey: string,
  items: readonly MaterialItem[],
  options: UploadQuestionAssetOptions = {},
): Promise<ConvertLegacyTextMaterialsResult> {
  if (!isFileCapabilitiesEnabled()) return { items: [...items], converted: 0 };
  if (!items.some((item) => item.kind === "text" && (item.text ?? "").trim() !== "")) {
    return { items: [...items], converted: 0 };
  }
  const question = await getQuestionByKey(organizationId, questionKey);
  if (!question) throw new QuestionAssetError("QUESTION_NOT_FOUND", "Question not found.", 404);
  const used = new Set((await listQuestionAssets(organizationId, question.id)).map((asset) => asset.filename.toLowerCase()));
  const convertedItems: MaterialItem[] = [];
  let converted = 0;
  for (const item of items) {
    if (item.kind !== "text" || (item.text ?? "").trim() === "") {
      convertedItems.push(item);
      continue;
    }
    const filename = uniqueConvertedFilename(item.title.trim() || "material", used);
    const asset = await storeAuthoredTextAsset(
      organizationId,
      questionKey,
      { filename, mimeType: authoredTextMaterialMimeType(filename) ?? "text/markdown", content: item.text ?? "" },
      // #291: keep the inline body verbatim and render it header-free, so the
      // converted Material's Agent-context contribution is byte-equivalent.
      { ...options, textMaterialSource: "converted-inline" },
    );
    convertedItems.push({
      id: item.id,
      kind: "file",
      title: item.title,
      assetId: asset.id,
      // The legacy item's authored Disclosure, including Allow download, carries
      // over unchanged (#389).
      disclosure: { ...item.disclosure },
    });
    converted += 1;
  }
  return { items: convertedItems, converted };
}
