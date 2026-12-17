/**
 * Question Assets: upload, extraction and download metadata (ADR-0028).
 *
 * A Material file upload is validated like a Submission Artifact (extension +
 * declared MIME + magic bytes + Harness size cap), scanned before anything is
 * recorded (fail closed), stored content-addressed in the object store and
 * recorded as an immutable Question Asset. A document is extracted once through
 * the extraction port (ADR-0029); a PNG/JPEG image is never extracted — it
 * reaches a vision-capable Model natively from its immutable bytes (ticket #43). It is owned by a Question's configuration rather than a Session,
 * so configuration versions, rollback and Session evidence can reference it by id
 * forever. The upload route is admin-only and reuses the CSRF and rate-limit
 * boundary through `requireAdmin`.
 */

import { validateArtifactUpload } from "./artifact-validation";
import { sha256Bytes } from "./hash";
import { createLocalExtractionPort } from "./extraction";
import { isImageMimeType } from "./extraction/formats";
import { isFileCapabilitiesEnabled } from "./feature-flags";
import { getMalwareScanner } from "./scanner";
import type { MalwareScanner } from "./scanner";
import { getObjectStorage } from "./storage";
import type { ObjectStorage } from "./storage/types";
import { getQuestionByKey, insertQuestionAsset } from "./repository";
import { HARNESS_LIMIT_DEFAULTS, isAnswerKeyQuestionType } from "./types";
import { CONVERTED_INLINE_TEXT_EXTRACTOR } from "./material-items";
import type { QuestionAssetExtraction, QuestionAssetRecord } from "./types";
import { ExtractionError } from "./extraction/types";
import type { ExtractionPort, ExtractionResult } from "./extraction/types";

export type QuestionAssetErrorCode =
  | "FILE_CAPABILITIES_DISABLED"
  | "MATERIAL_TYPE_REJECTED"
  | "MATERIAL_TOO_LARGE"
  | "MATERIAL_SCAN_FAILED"
  | "MATERIAL_SCAN_BLOCKED"
  | "MATERIAL_EXTRACTION_FAILED"
  | "MATERIAL_NEEDS_OCR"
  | "MATERIAL_STORAGE_FAILED"
  | "MATERIALS_UNSUPPORTED"
  | "QUESTION_NOT_FOUND";

/** A typed upload failure the route maps onto the `{ ok, code, error }` contract. */
export class QuestionAssetError extends Error {
  readonly code: QuestionAssetErrorCode;
  readonly status: number;
  constructor(code: QuestionAssetErrorCode, message: string, status = 422) {
    super(message);
    this.name = "QuestionAssetError";
    this.code = code;
    this.status = status;
  }
}

export interface UploadedMaterialInput {
  filename: string;
  declaredMimeType: string;
  bytes: Uint8Array;
}

export interface UploadQuestionAssetOptions {
  actor?: { userId: number | null; name: string | null };
  scanner?: MalwareScanner;
  storage?: ObjectStorage;
  extraction?: ExtractionPort;
  now?: () => number;
  /**
   * Set to `converted-inline` when the bytes are a legacy inline text Material
   * being converted on save (#291): the Asset stores the text verbatim and its
   * provenance marks it so the Agent context renders it without a file header.
   */
  textMaterialSource?: "authored" | "converted-inline";
}

/** The Question Asset storage key; content-addressed and tenant-scoped. */
export function questionAssetStorageKey(organizationId: number, contentHash: string): string {
  return `org/${organizationId}/question-assets/${contentHash}`;
}

/** The extraction provenance stored with the Asset. */
export function extractionProvenance(
  result: Extract<ExtractionResult, { ok: true }>,
): QuestionAssetExtraction {
  const { metadata } = result.document;
  return {
    extractor: metadata.extractor,
    extractorVersion: metadata.extractorVersion,
    format: metadata.format,
    pageCount: metadata.pageCount,
    sheetCount: metadata.sheetCount,
    characterCount: metadata.characterCount,
    originalCharacterCount: metadata.originalCharacterCount,
    truncated: metadata.truncated,
    warnings: [...metadata.warnings],
    durationMs: metadata.durationMs,
  };
}

/**
 * Validates, scans, extracts, stores and records one Material file for a Question.
 * The Asset is immutable; an identical upload (same bytes and file name) reuses the
 * existing row instead of recording a duplicate. #407: the same bytes under a
 * different file name records a distinct immutable Asset carrying the new name,
 * sharing the content-addressed storage object.
 */
export async function uploadQuestionAsset(
  organizationId: number,
  questionKey: string,
  input: UploadedMaterialInput,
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
    throw new QuestionAssetError(
      "MATERIALS_UNSUPPORTED",
      "Multiple choice and Ordering Questions have no Materials.",
    );
  }
  const maxBytes = question.material?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const validation = validateArtifactUpload({
    filename: input.filename,
    declaredMimeType: input.declaredMimeType,
    bytes: input.bytes,
    maxBytes,
  });
  if (!validation.ok) {
    const isSize = validation.code === "ARTIFACT_TOO_LARGE";
    throw new QuestionAssetError(isSize ? "MATERIAL_TOO_LARGE" : "MATERIAL_TYPE_REJECTED", validation.message);
  }
  // Images (PNG/JPEG) are immutable Question Assets too, but they are never
  // extracted: an image Material reaches a vision-capable Model natively, so the
  // Asset records `extractedText: null` and `extraction: null` (ticket #43).
  const image = isImageMimeType(validation.mimeType);

  const scanner = options.scanner ?? getMalwareScanner();
  let scan;
  try {
    scan = await scanner.scan({
      filename: validation.filename,
      mimeType: validation.mimeType,
      bytes: input.bytes,
    });
  } catch (error) {
    throw new QuestionAssetError(
      "MATERIAL_SCAN_FAILED",
      `"${validation.filename}" could not be scanned; try again.`,
    );
  }
  if (scan.status === "infected") {
    throw new QuestionAssetError("MATERIAL_SCAN_BLOCKED", `"${validation.filename}" was blocked by the malware scanner.`);
  }
  if (scan.status !== "clean") {
    throw new QuestionAssetError(
      "MATERIAL_SCAN_FAILED",
      `"${validation.filename}" could not be scanned; try again.`,
    );
  }

  let extraction: Extract<ExtractionResult, { ok: true }> | null = null;
  if (!image) {
    const extractionPort = options.extraction ?? createLocalExtractionPort();
    let result: ExtractionResult;
    try {
      result = await extractionPort.extract({
        bytes: input.bytes,
        mimeType: validation.mimeType,
        filename: validation.filename,
      });
    } catch (error) {
      const message = error instanceof ExtractionError ? error.message : "The document could not be read.";
      throw new QuestionAssetError("MATERIAL_EXTRACTION_FAILED", message);
    }
    if (!result.ok) {
      throw new QuestionAssetError(
        result.code === "needs_ocr" ? "MATERIAL_NEEDS_OCR" : "MATERIAL_EXTRACTION_FAILED",
        result.error,
      );
    }
    extraction = result;
  }

  const bytes = Uint8Array.from(input.bytes);
  const contentHash = sha256Bytes(bytes);
  const storageKey = questionAssetStorageKey(organizationId, contentHash);
  const storage = options.storage ?? getObjectStorage();
  try {
    await storage.putObject(storageKey, bytes, validation.mimeType);
  } catch (error) {
    throw new QuestionAssetError("MATERIAL_STORAGE_FAILED", "The Material file could not be stored; try again.", 502);
  }
  // A converted legacy text item keeps its exact body (no extraction tidy-up) and
  // is marked so the Agent context renders it byte-equivalently to the inline
  // Material it replaced (#291).
  const convertedInline = options.textMaterialSource === "converted-inline" && extraction !== null;
  // The extraction limits still apply to a converted legacy body (#291): while the
  // body fits them the original text is stored verbatim so the prompt contribution
  // is byte-equivalent; an over-limit body stores the extraction port's truncated
  // text and records that truncation truthfully instead of bypassing the limit.
  const convertedTruncated = extraction !== null && extraction.document.metadata.truncated;
  const convertedText =
    convertedInline && !convertedTruncated ? new TextDecoder().decode(bytes) : null;
  const convertedProvenance: QuestionAssetExtraction | null =
    convertedInline && extraction !== null
      ? {
          extractor: CONVERTED_INLINE_TEXT_EXTRACTOR,
          extractorVersion: "1",
          format: extraction.document.metadata.format,
          pageCount: null,
          sheetCount: null,
          characterCount: extraction.document.metadata.characterCount,
          originalCharacterCount: extraction.document.metadata.originalCharacterCount,
          truncated: extraction.document.metadata.truncated,
          warnings: [...extraction.document.metadata.warnings],
          durationMs: extraction.document.metadata.durationMs,
        }
      : null;
  const now = options.now ?? (() => Date.now());
  return insertQuestionAsset({
    organizationId,
    questionId: question.id,
    storageKey,
    filename: validation.filename,
    mimeType: validation.mimeType,
    sizeBytes: bytes.byteLength,
    contentHash,
    scanStatus: "clean",
    // An image stores no extracted text; null extraction records "not performed".
    // A converted inline text Material stores its original body verbatim.
    extractedText: extraction === null ? null : (convertedText ?? extraction.document.text),
    extraction: extraction === null ? null : (convertedProvenance ?? extractionProvenance(extraction)),
    createdByUserId: options.actor?.userId ?? null,
    createdByName: options.actor?.name ?? null,
    createdAt: new Date(now()).toISOString(),
  });
}
