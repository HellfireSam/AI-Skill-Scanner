/**
 * Embedded Question Asset support for the `pfe-question-config/2` file (ADR-0084).
 *
 * Export reads each referenced immutable Question Asset's bytes from object
 * storage and embeds them (content hash, filename, MIME type, byte size, base64
 * bytes and any extraction metadata) into the file. Import validates the embedded
 * bytes against the content hash and the declared file type/size, stores them at
 * the same content-addressed key (deduplicating identical bytes) and lets Create
 * record new Question Asset rows. An import therefore needs no source Question.
 *
 * This module is server-only: it needs the object store, the extraction port and
 * the database repository.
 */

import { validateArtifactUpload } from "./artifact-validation";
import { createLocalExtractionPort } from "./extraction";
import { isImageMimeType } from "./extraction/formats";
import { ExtractionError } from "./extraction/types";
import { sha256Bytes } from "./hash";
import { configurationReferenceAssetIds } from "./reference-attachments";
import {
  extractionProvenance,
  questionAssetStorageKey,
} from "./question-assets";
import {
  getQuestionAssetsByIds,
  type EmbeddedQuestionAssetInput,
} from "./repository";
import { getObjectStorage } from "./storage";
import { HARNESS_LIMIT_DEFAULTS } from "./types";
import type {
  QuestionAssetExtraction,
  QuestionConfigurationSnapshot,
} from "./types";
import type { QuestionConfigFileAsset } from "./question-config-file";

/** A clear import/export failure for one embedded Asset. */
export class QuestionConfigAssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuestionConfigAssetError";
  }
}

/** Every Asset id a saved snapshot's file Materials and reference uploads reference. */
function snapshotAssetIds(snapshot: QuestionConfigurationSnapshot): number[] {
  const configuration = snapshot.configuration;
  if (!configuration) return [];
  return [
    ...new Set([
      ...configuration.materials
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
      ...configurationReferenceAssetIds(configuration),
    ]),
  ];
}

/**
 * Builds the embedded `assets` array for one exported saved version, sorted
 * deterministically by content hash, filename and source id. Missing storage
 * bytes or a non-clean Asset refuse the export rather than emit a file that
 * cannot be imported truthfully.
 */
export async function buildQuestionConfigAssets(
  organizationId: number,
  questionId: number,
  snapshot: QuestionConfigurationSnapshot,
): Promise<QuestionConfigFileAsset[]> {
  const ids = snapshotAssetIds(snapshot);
  if (ids.length === 0) return [];
  const records = await getQuestionAssetsByIds(organizationId, questionId, ids);
  const byId = new Map(records.map((record) => [record.id, record]));
  const storage = getObjectStorage();
  const assets: QuestionConfigFileAsset[] = [];
  for (const id of [...ids].sort((left, right) => left - right)) {
    const record = byId.get(id);
    if (!record) {
      throw new QuestionConfigAssetError(
        `The saved configuration references Question Asset ${id}, which is not on this Question.`,
      );
    }
    if (record.scanStatus !== "clean") {
      throw new QuestionConfigAssetError(
        `The Question Asset "${record.filename}" did not pass the malware scan and cannot be exported.`,
      );
    }
    const object = await storage.getObject(record.storageKey);
    if (!object) {
      throw new QuestionConfigAssetError(
        `The stored bytes for Question Asset "${record.filename}" are unavailable.`,
      );
    }
    if (sha256Bytes(object.body) !== record.contentHash || object.body.byteLength !== record.sizeBytes) {
      throw new QuestionConfigAssetError(
        `The stored bytes for Question Asset "${record.filename}" do not match its recorded content hash and size.`,
      );
    }
    assets.push({
      assetId: record.id,
      contentHash: record.contentHash,
      filename: record.filename,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      base64: Buffer.from(object.body).toString("base64"),
      extractedText: record.extractedText,
      extraction: record.extraction,
    });
  }
  return assets;
}

export interface PrepareEmbeddedQuestionAssetsInput {
  organizationId: number;
  assets: readonly QuestionConfigFileAsset[];
  /** The imported Question's Harness Profile file-size limit. */
  maxBytes?: number;
  actor: { userId: number | null; name: string };
}

/**
 * Validates decoded embedded bytes, stores them content-addressed and returns the
 * rows to record on the new Question. The file's Asset entries were already
 * scanned at their export origin, so import re-validates the bytes' type
 * signature, size and content hash and records `scanStatus: "clean"` without a
 * second scan; extraction metadata is preserved when the file carries it and
 * otherwise re-derived from the bytes.
 */
export async function prepareEmbeddedQuestionAssets(
  input: PrepareEmbeddedQuestionAssetsInput,
): Promise<EmbeddedQuestionAssetInput[]> {
  if (input.assets.length === 0) return [];
  const storage = getObjectStorage();
  const extractionPort = createLocalExtractionPort();
  const maxBytes = input.maxBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes;
  const prepared: EmbeddedQuestionAssetInput[] = [];
  for (const asset of input.assets) {
    const bytes = Uint8Array.from(Buffer.from(asset.base64, "base64"));
    if (bytes.byteLength !== asset.sizeBytes) {
      throw new QuestionConfigAssetError(
        `Embedded Asset "${asset.filename}" base64 bytes do not match its declared byte size.`,
      );
    }
    const contentHash = sha256Bytes(bytes);
    if (contentHash !== asset.contentHash) {
      throw new QuestionConfigAssetError(
        `Embedded Asset "${asset.filename}" bytes do not match its content hash.`,
      );
    }
    const validation = validateArtifactUpload({
      filename: asset.filename,
      declaredMimeType: asset.mimeType,
      bytes,
      maxBytes,
    });
    if (!validation.ok) {
      throw new QuestionConfigAssetError(`Embedded Asset "${asset.filename}": ${validation.message}`);
    }
    const image = isImageMimeType(validation.mimeType);
    let extractedText: string | null;
    let extraction: QuestionAssetExtraction | null;
    if (asset.extractedText !== undefined) {
      extractedText = asset.extractedText;
      extraction = asset.extraction ?? null;
    } else if (image) {
      extractedText = null;
      extraction = null;
    } else {
      let result;
      try {
        result = await extractionPort.extract({
          bytes,
          mimeType: validation.mimeType,
          filename: validation.filename,
        });
      } catch (error) {
        const message =
          error instanceof ExtractionError ? error.message : "The document could not be read.";
        throw new QuestionConfigAssetError(`Embedded Asset "${asset.filename}": ${message}`);
      }
      if (!result.ok) {
        throw new QuestionConfigAssetError(`Embedded Asset "${asset.filename}": ${result.error}`);
      }
      extractedText = result.document.text;
      extraction = extractionProvenance(result);
    }
    const storageKey = questionAssetStorageKey(input.organizationId, contentHash);
    try {
      await storage.putObject(storageKey, bytes, validation.mimeType);
    } catch {
      throw new QuestionConfigAssetError(
        `Embedded Asset "${asset.filename}" could not be stored; try again.`,
      );
    }
    prepared.push({
      sourceAssetId: asset.assetId,
      contentHash,
      filename: validation.filename,
      mimeType: validation.mimeType,
      sizeBytes: bytes.byteLength,
      storageKey,
      scanStatus: "clean",
      extractedText,
      extraction,
    });
  }
  return prepared;
}
