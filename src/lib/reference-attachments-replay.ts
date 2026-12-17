/**
 * Reference-conversation attachment replay (#391).
 *
 * Turns a Reference Conversation Turn's reference-only attachments into the same
 * Turn-input plan an examinee Turn builds: extracted document text appended to
 * the user message as an Attachment / Forwarded material block, or native image
 * parts, plus the frozen input-evidence rows the Validation certificate records.
 *
 * Reference uploads are Question Assets referenced only by the configuration;
 * forwarded Materials are resolved by Material Item id on the pinned Question.
 * Neither is ever shown to an examinee.
 */

import { createLocalExtractionPort, isImageMimeType, type ExtractionPort } from "./extraction";
import { isFileCapabilitiesEnabled } from "./feature-flags";
import {
  imageDataUrl,
  turnInputTextBlock,
  type TurnInputPlan,
} from "./engine/turn-inputs";
import { referenceAttachmentCapabilityError } from "./reference-attachments";
import { HARNESS_LIMIT_DEFAULTS } from "./types";
import type { ObjectStorage } from "./storage/types";
import type {
  QuestionAssetRecord,
  QuestionRecord,
  ReferenceTurnAttachment,
  ValidationReplayInputEvidence,
} from "./types";

export class ReferenceAttachmentReplayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReferenceAttachmentReplayError";
  }
}

export interface PlannedReferenceAttachments {
  plan: TurnInputPlan | null;
  evidence: ValidationReplayInputEvidence[];
}

async function assetDocumentText(
  asset: QuestionAssetRecord,
  storage: ObjectStorage,
  extraction: ExtractionPort,
): Promise<string> {
  if (asset.extractedText !== null) return asset.extractedText;
  const object = await storage.getObject(asset.storageKey);
  if (!object) throw new ReferenceAttachmentReplayError(`"${asset.filename}" could not be read from storage.`);
  const result = await extraction.extract({
    bytes: object.body,
    mimeType: asset.mimeType,
    filename: asset.filename,
  });
  if (!result.ok) throw new ReferenceAttachmentReplayError(`"${asset.filename}" could not be extracted: ${result.error}`);
  return result.document.text;
}

/**
 * Resolves one Turn's attachments into the model request content and the evidence
 * rows. Throws `ReferenceAttachmentReplayError` with a readable reason when an
 * attachment is missing, unclean, no longer on the pinned Question, or gated by a
 * disabled capability; Validation records that as the Turn's failure.
 */
async function planReferenceAttachments(args: {
  question: QuestionRecord;
  attachments: readonly ReferenceTurnAttachment[];
  label: string;
  storage: ObjectStorage;
  extraction?: ExtractionPort;
  /** When provided, the attachment list is bounded by the Harness Profile's per-Turn file limit. */
  maxFilesPerTurn?: number;
}): Promise<PlannedReferenceAttachments> {
  const { question, attachments, label } = args;
  if (attachments.length === 0) return { plan: null, evidence: [] };
  const maxFilesPerTurn = args.maxFilesPerTurn;
  if (maxFilesPerTurn !== undefined && attachments.length > maxFilesPerTurn) {
    throw new ReferenceAttachmentReplayError(
      `A ${label} can carry at most ${maxFilesPerTurn} file${maxFilesPerTurn === 1 ? "" : "s"}.`,
    );
  }
  // A Single prompt deliberately forwards without authoring Files In / Images
  // In, but the deployment file-capability gate still applies (#410). A
  // Conversation's reference Turns keep their authored capability requirement.
  if (question.type === "open_ended" && !isFileCapabilitiesEnabled()) {
    throw new ReferenceAttachmentReplayError(
      `File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED), so ${label.toLowerCase()} attachments cannot be replayed.`,
    );
  }
  const assetsById = new Map(question.materialAssets.map((asset) => [asset.id, asset]));
  const capabilityError = referenceAttachmentCapabilityError({
    attachments,
    capabilities: question.capabilities,
    materialItems: question.materials,
    assets: question.materialAssets,
    // A Single prompt skips Files In / Images In; Conversation keeps them.
    requireFileCapabilities: question.type === "conversation",
  });
  if (capabilityError !== null) throw new ReferenceAttachmentReplayError(capabilityError);

  const extraction = args.extraction ?? createLocalExtractionPort();
  const plan: TurnInputPlan = { inputs: [], textBlocks: [], imageParts: [], artifacts: [] };
  const evidence: ValidationReplayInputEvidence[] = [];
  for (const attachment of attachments) {
    let asset: QuestionAssetRecord | undefined;
    let materialItemId: string | null = null;
    if (attachment.source === "upload") {
      asset = assetsById.get(attachment.assetId ?? -1);
    } else {
      materialItemId = attachment.materialItemId ?? null;
      const item = question.materials.find((candidate) => candidate.id === materialItemId);
      if (item?.kind !== "file" || item.assetId === undefined) {
        throw new ReferenceAttachmentReplayError(
          `Reference attachment Material "${materialItemId ?? "(missing)"}" is not a file Material Item on this Question.`,
        );
      }
      asset = assetsById.get(item.assetId);
    }
    if (!asset) {
      throw new ReferenceAttachmentReplayError(
        `The file behind reference attachment ${attachment.source === "upload" ? `Asset ${attachment.assetId ?? "(missing)"}` : `Material "${materialItemId}"`} is missing.`,
      );
    }
    if (asset.scanStatus !== "clean") {
      throw new ReferenceAttachmentReplayError(`Reference attachment "${asset.filename}" did not pass the malware scan.`);
    }
    const image = isImageMimeType(asset.mimeType);
    const input: ValidationReplayInputEvidence = {
      source: attachment.source,
      artifactId: null,
      questionAssetId: asset.id,
      materialItemId,
      kind: image ? "image" : "document",
      filename: asset.filename,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      contentHash: asset.contentHash,
      extractedCharacterCount: null,
    };
    if (image) {
      const object = await args.storage.getObject(asset.storageKey);
      if (!object) throw new ReferenceAttachmentReplayError(`"${asset.filename}" could not be read from storage.`);
      plan.imageParts.push({ type: "image_url", imageUrl: imageDataUrl(asset.mimeType, object.body) });
    } else {
      const text = await assetDocumentText(asset, args.storage, extraction);
      input.extractedCharacterCount = text.length;
      plan.textBlocks.push(turnInputTextBlock(input, text));
    }
    evidence.push(input);
    plan.inputs.push(input);
  }
  return { plan, evidence };
}

/**
 * Resolves one Reference Conversation Turn's attachments (#391). Conversation
 * attachments keep the authored Files In / Images In capability requirement.
 */
export async function planReferenceTurnAttachments(args: {
  question: QuestionRecord;
  turn: { input: string; attachments?: readonly ReferenceTurnAttachment[] };
  storage: ObjectStorage;
  extraction?: ExtractionPort;
}): Promise<PlannedReferenceAttachments> {
  return planReferenceAttachments({
    question: args.question,
    attachments: args.turn.attachments ?? [],
    label: "Reference Conversation Turn",
    storage: args.storage,
    ...(args.extraction ? { extraction: args.extraction } : {}),
  });
}

/**
 * Resolves a Single prompt's Reference prompt attachments (#410) into the same
 * text blocks / native image parts a live Turn would build. The Single prompt
 * eligibility rule applies (no authored Files In / Images In), the deployment
 * file gate applies, and the Harness Profile's per-Turn file limit bounds the
 * list.
 */
export async function planReferencePromptAttachments(args: {
  question: QuestionRecord;
  storage: ObjectStorage;
  extraction?: ExtractionPort;
  /** Defaults to the Harness Profile's per-Turn file limit. */
  maxFilesPerTurn?: number;
}): Promise<PlannedReferenceAttachments> {
  const attachments = args.question.configuration?.referencePromptAttachments ?? [];
  return planReferenceAttachments({
    question: args.question,
    attachments,
    label: "Reference prompt",
    storage: args.storage,
    maxFilesPerTurn:
      args.maxFilesPerTurn ??
      args.question.material?.harness.limits.maxFilesPerTurn ??
      HARNESS_LIMIT_DEFAULTS.maxFilesPerTurn,
    ...(args.extraction ? { extraction: args.extraction } : {}),
  });
}
