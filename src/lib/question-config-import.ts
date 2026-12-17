/**
 * Shared server-side import preparation for both Question config entry points
 * (`POST /api/questions` and the Assessment builder's `mode: "import"` route).
 *
 * A `pfe-question-config/2` file carries the embedded Asset bytes, so its import
 * validates/decodes/stores them and needs no source Question. A legacy
 * `pfe-question-config/1` file never embeds bytes: its Asset ids must resolve on
 * the source Question named by the file, otherwise the import fails with a clear
 * reason (ADR-0084, #426).
 */

import {
  ConfigurationSaveError,
  prepareImportedQuestionConfiguration,
  referenceAttachmentGateError,
} from "./configuration-service";
import {
  prepareEmbeddedQuestionAssets,
  QuestionConfigAssetError,
  type PrepareEmbeddedQuestionAssetsInput,
} from "./question-config-assets";
import { QUESTION_CONFIG_FILE_LEGACY_FORMAT, type QuestionConfigFile } from "./question-config-file";
import {
  configurationReferenceAssetIds,
  configurationReferenceAttachments,
} from "./reference-attachments";
import {
  getQuestionAssetsByIds,
  getQuestionByKey,
  type EmbeddedQuestionAssetInput,
} from "./repository";
import {
  HARNESS_LIMIT_DEFAULTS,
  isAnswerKeyQuestionType,
  resolveAllowCopy,
  type AllowCopySettings,
  type MaterialItem,
  type QuestionAssetRecord,
  type QuestionCapabilities,
  type QuestionConfigurationDocument,
  type QuestionType,
} from "./types";

export interface PreparedQuestionConfigImport {
  configuration: QuestionConfigurationDocument | null;
  materials: MaterialItem[];
  allowCopy: AllowCopySettings;
  embeddedQuestionAssets: EmbeddedQuestionAssetInput[];
  cloneMaterialAssetsFromQuestionId?: number;
}

export type PrepareQuestionConfigImportResult =
  | { ok: true; value: PreparedQuestionConfigImport }
  | { ok: false; error: string };

function pseudoAssetRecords(assets: readonly EmbeddedQuestionAssetInput[]): QuestionAssetRecord[] {
  return assets.map((asset) => ({
    id: asset.sourceAssetId,
    organizationId: 0,
    questionId: 0,
    storageKey: asset.storageKey,
    filename: asset.filename,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    contentHash: asset.contentHash,
    scanStatus: asset.scanStatus,
    extractedText: asset.extractedText,
    extraction: asset.extraction,
    createdByUserId: null,
    createdByName: null,
    createdAt: new Date(0).toISOString(),
  }));
}

export async function prepareQuestionConfigImport(args: {
  organizationId: number;
  file: QuestionConfigFile;
  type: QuestionType;
  capabilities: QuestionCapabilities;
  actor: { userId: number | null; name: string };
}): Promise<PrepareQuestionConfigImportResult> {
  const { file, type } = args;
  const snapshot = file.snapshot;
  let prepared: ReturnType<typeof prepareImportedQuestionConfiguration>;
  try {
    prepared = prepareImportedQuestionConfiguration(snapshot, type);
  } catch (error) {
    if (error instanceof ConfigurationSaveError) return { ok: false, error: error.message };
    throw error;
  }
  const allowCopy = resolveAllowCopy(snapshot.shell);
  const configuration = prepared.configuration;
  const base = {
    configuration,
    materials: isAnswerKeyQuestionType(type) ? [] : prepared.materials,
    allowCopy,
  };

  if (file.format !== QUESTION_CONFIG_FILE_LEGACY_FORMAT) {
    let embedded: EmbeddedQuestionAssetInput[];
    try {
      embedded = await prepareEmbeddedQuestionAssets({
        organizationId: args.organizationId,
        assets: file.assets,
        maxBytes:
          configuration?.harness.limits.maxFileBytes ?? HARNESS_LIMIT_DEFAULTS.maxFileBytes,
        actor: args.actor,
      });
    } catch (error) {
      if (error instanceof QuestionConfigAssetError) return { ok: false, error: error.message };
      throw error;
    }
    if (configuration) {
      const attachments = configurationReferenceAttachments(configuration);
      if (attachments.length > 0) {
        const attachmentError = referenceAttachmentGateError({
          questionType: type,
          configuration,
          capabilities: args.capabilities,
          assets: pseudoAssetRecords(embedded),
        });
        if (attachmentError !== null) return { ok: false, error: attachmentError };
      }
    }
    return {
      ok: true,
      value: {
        ...base,
        embeddedQuestionAssets: embedded,
      },
    };
  }

  // Legacy v1: its Asset ids must resolve on the source Question in this
  // Organization; the import clones those Assets onto the new Question.
  const importedAssetIds = [
    ...new Set([
      ...(configuration?.materials ?? [])
        .filter((item) => item.kind === "file" && typeof item.assetId === "number")
        .map((item) => item.assetId as number),
      ...configurationReferenceAssetIds(configuration),
    ]),
  ];
  if (importedAssetIds.length === 0) {
    if (configuration) {
      const attachments = configurationReferenceAttachments(configuration);
      if (attachments.length > 0) {
        return {
          ok: false,
          error:
            "Reference attachments need their source Question's Assets; the file does not name an importable source Question.",
        };
      }
    }
    return { ok: true, value: { ...base, embeddedQuestionAssets: [] } };
  }
  const source = await getQuestionByKey(args.organizationId, file.questionKey);
  if (!source) {
    return {
      ok: false,
      error: `This ${QUESTION_CONFIG_FILE_LEGACY_FORMAT} file references file Materials from Question "${file.questionKey}", which is not available in this Organization. Export the Question as pfe-question-config/2 to embed its Assets.`,
    };
  }
  const assets = await getQuestionAssetsByIds(args.organizationId, source.id, importedAssetIds);
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const missing = importedAssetIds.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    return {
      ok: false,
      error: `This ${QUESTION_CONFIG_FILE_LEGACY_FORMAT} file references Asset id${missing.length === 1 ? "" : "s"} ${missing.join(", ")}, which are not on Question "${file.questionKey}" in this Organization. Export the Question as pfe-question-config/2 to embed its Assets, or import where those Assets exist.`,
    };
  }
  if (configuration) {
    const attachments = configurationReferenceAttachments(configuration);
    if (attachments.length > 0) {
      const attachmentError = referenceAttachmentGateError({
        questionType: type,
        configuration,
        capabilities: args.capabilities,
        assets,
      });
      if (attachmentError !== null) return { ok: false, error: attachmentError };
    }
  }
  return {
    ok: true,
    value: {
      ...base,
      embeddedQuestionAssets: [],
      cloneMaterialAssetsFromQuestionId: source.id,
    },
  };
}
