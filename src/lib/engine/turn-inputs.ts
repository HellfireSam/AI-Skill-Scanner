/**
 * Turn file inputs (Files In / Images In, ADR-0031, ticket #35).
 *
 * Pure-ish planning over already-recorded data: uploaded Turn-input Artifacts and
 * forwarded Material Items are resolved into (a) the evidence the Turn freezes,
 * (b) the content parts the provider request carries, and (c) the Artifacts the
 * Turn transaction links to the Turn row. Documents contribute extracted text;
 * images become native image parts through a data URL, so the request stays
 * offline and no storage credential or public URL is exposed to the provider.
 *
 * The upload path (`recordTurnInput` in `engine/index.ts`) owns validation,
 * scanning, extraction and storage; this module only re-checks the pinned
 * capabilities and assembles the request so a Turn can never send an input the
 * Question does not allow.
 */

import { createLocalExtractionPort, isImageMimeType } from "../extraction";
import { isFileCapabilitiesEnabled } from "../feature-flags";
import { resolveMaterialForwardable } from "../material-items";
import type { ExtractionPort, ExtractionResult } from "../extraction/types";
import type { ProviderContentPart } from "../provider/types";
import type { ObjectStorage } from "../storage/types";
import { SessionEngineError, type ArtifactSnapshot, type TurnInputEvidence } from "./types";
import type { QuestionRecord } from "../types";

/** The turn's resolved inputs, ready for the strategy and the Turn transaction. */
export interface TurnInputPlan {
  /** The frozen evidence: what the Agent received, in authored order. */
  inputs: TurnInputEvidence[];
  /** Text blocks appended to the Turn's user message, in input order. */
  textBlocks: string[];
  /** Native image parts, in input order. */
  imageParts: ProviderContentPart[];
  /** Uploaded Artifacts to link to the Turn row (never forwarded Materials). */
  artifacts: ArtifactSnapshot[];
}

/** How a document contributes to the model context, prefixed for provenance. */
export function turnInputTextBlock(input: TurnInputEvidence, text: string): string {
  const label = input.source === "upload" ? "Attachment" : "Forwarded material";
  return `--- ${label}: ${input.filename} (${input.mimeType}) ---\n${text}`.trim();
}

/** The data URL a vision-capable model receives for an uploaded or forwarded image. */
export function imageDataUrl(mimeType: string, bytes: Uint8Array): string {
  return `data:${mimeType};base64,${Buffer.from(bytes).toString("base64")}`;
}

/**
 * The user-message content for a Turn: a plain string when it carries only text,
 * or provider content parts when it also carries images.
 */
export function turnUserMessageContent(
  text: string,
  plan: TurnInputPlan | Pick<TurnInputPlan, "textBlocks" | "imageParts"> | null,
): string | ProviderContentPart[] {
  const blocks = [text.trim(), ...(plan?.textBlocks ?? [])].filter((block) => block.trim() !== "");
  if (!plan || plan.imageParts.length === 0) return blocks.join("\n\n");
  const textPart: ProviderContentPart[] = blocks.length > 0 ? [{ type: "text", text: blocks.join("\n\n") }] : [];
  return [...textPart, ...plan.imageParts];
}

/**
 * The Agent Under Test's user-message content for a Single prompt run (#409,
 * #410): forwarded/reference attachments ride alongside the Question's existing
 * agent input; no attachments leave the base input byte-identical so committed
 * provider fixtures replay unchanged.
 */
export function singlePromptAgentInput(
  base: string,
  plan: TurnInputPlan | Pick<TurnInputPlan, "textBlocks" | "imageParts"> | null | undefined,
): string | ProviderContentPart[] {
  if (!plan || (plan.textBlocks.length === 0 && plan.imageParts.length === 0)) return base;
  return turnUserMessageContent(base, plan);
}

/**
 * Fixed capability checks shared by upload, request build and the tests.
 *
 * Conversation Turns require Files In (and Images In for images). A Single
 * prompt does not author those capabilities: its forwarding eligibility is
 * Forwardable plus the shown/clean/deployment gates (and vision for an image),
 * modelled deliberately because the examinee can only forward authored Materials,
 * never upload a new file (#409).
 */
export function assertTurnInputCapability(question: QuestionRecord, mimeType: string): void {
  if (question.type === "open_ended") return;
  if (!question.capabilities.filesIn) {
    throw new SessionEngineError(
      "CAPABILITY_DISABLED",
      "This Question does not accept files in the conversation.",
    );
  }
  if (isImageMimeType(mimeType) && !question.capabilities.imagesIn) {
    throw new SessionEngineError("CAPABILITY_DISABLED", "This Question accepts documents, not images.");
  }
}

/** Resolves attachments and forwarded Materials into request content + evidence. */
export async function planTurnInputs(args: {
  question: QuestionRecord;
  /** Every Artifact recorded on the Session. */
  artifacts: ArtifactSnapshot[];
  attachmentIds: readonly number[];
  forwardedMaterialIds: readonly string[];
  maxFilesPerTurn: number;
  storage: ObjectStorage;
  /** Injectable for tests; extraction already ran at upload, this is a fallback. */
  extraction?: ExtractionPort;
}): Promise<TurnInputPlan> {
  const attachmentIds = [...new Set(args.attachmentIds)];
  const forwardedMaterialIds = [...new Set(args.forwardedMaterialIds)];
  // Forwarding a Material Item reuses the file Capability, so the deployment flag
  // that gates file Materials also refuses a forward (ticket #45).
  if (forwardedMaterialIds.length > 0 && !isFileCapabilitiesEnabled()) {
    throw new SessionEngineError(
      "CAPABILITY_DISABLED",
      "File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED), so a Material cannot be forwarded.",
    );
  }
  const total = attachmentIds.length + forwardedMaterialIds.length;
  if (total === 0) return { inputs: [], textBlocks: [], imageParts: [], artifacts: [] };
  if (total > args.maxFilesPerTurn) {
    throw new SessionEngineError(
      "ARTIFACT_LIMIT_REACHED",
      `A Turn can carry at most ${args.maxFilesPerTurn} file${args.maxFilesPerTurn === 1 ? "" : "s"}.`,
      { limit: args.maxFilesPerTurn },
    );
  }

  // Only a Conversation accepts uploaded file Artifacts; a Single prompt can
  // only forward authored Materials by reference (#409).
  if (attachmentIds.length > 0 && args.question.type !== "conversation") {
    throw new SessionEngineError("INVALID_INPUT", "Only Conversation Turns accept uploaded file inputs.");
  }
  if (
    forwardedMaterialIds.length > 0 &&
    args.question.type !== "conversation" &&
    args.question.type !== "open_ended"
  ) {
    throw new SessionEngineError("INVALID_INPUT", "This Question type does not accept forwarded Materials.");
  }

  const byId = new Map(args.artifacts.map((artifact) => [artifact.id, artifact]));
  const plan: TurnInputPlan = { inputs: [], textBlocks: [], imageParts: [], artifacts: [] };
  const extraction = args.extraction ?? createLocalExtractionPort();

  for (const artifactId of attachmentIds) {
    const artifact = byId.get(artifactId);
    if (!artifact) {
      throw new SessionEngineError("ARTIFACT_NOT_FOUND", "One or more attached files are not on this Session.");
    }
    if (artifact.kind !== "turn_input") {
      throw new SessionEngineError("INVALID_INPUT", "Only a Turn-input file can be attached to a Turn.");
    }
    if (artifact.scanStatus !== "clean") {
      throw new SessionEngineError("ARTIFACT_SCAN_FAILED", `"${artifact.filename}" did not pass the malware scan.`);
    }
    if (artifact.turnId !== null) {
      throw new SessionEngineError("INVALID_INPUT", `"${artifact.filename}" is already attached to a Turn.`);
    }
    assertTurnInputCapability(args.question, artifact.mimeType);
    const input: TurnInputEvidence = {
      source: "upload",
      artifactId: artifact.id,
      questionAssetId: null,
      materialItemId: null,
      kind: isImageMimeType(artifact.mimeType) ? "image" : "document",
      filename: artifact.filename,
      mimeType: artifact.mimeType,
      sizeBytes: artifact.sizeBytes,
      contentHash: artifact.contentHash,
      extractedCharacterCount: null,
    };
    if (input.kind === "image") {
      plan.imageParts.push({ type: "image_url", imageUrl: await storedImageDataUrl(artifact, args.storage) });
    } else {
      const text = await documentText(artifact.extractedText, artifact, extraction, args.storage);
      input.extractedCharacterCount = text.length;
      plan.textBlocks.push(turnInputTextBlock(input, text));
    }
    plan.inputs.push(input);
    plan.artifacts.push(artifact);
  }

  for (const materialItemId of forwardedMaterialIds) {
    const item = args.question.materials.find((candidate) => candidate.id === materialItemId);
    if (!item) {
      throw new SessionEngineError("INVALID_INPUT", "One or more forwarded Material Items are not on this Question.");
    }
    if (item.kind !== "file" || item.assetId === undefined) {
      throw new SessionEngineError("INVALID_INPUT", `"${item.title}" is not a file Material Item.`);
    }
    // The independent Forwardable permission (#399) governs Attach to prompt;
    // Allow download is irrelevant to forwarding, so a non-downloadable file can
    // still be attached and a downloadable one still cannot when not forwardable.
    if (!item.disclosure.shownToExaminee) {
      throw new SessionEngineError(
        "CAPABILITY_DISABLED",
        `"${item.title}" is not shown to examinees, so it cannot be attached to the prompt.`,
      );
    }
    if (!resolveMaterialForwardable(item.disclosure)) {
      throw new SessionEngineError(
        "CAPABILITY_DISABLED",
        `"${item.title}" is not attachable to the prompt, so it cannot be forwarded into the conversation.`,
      );
    }
    const asset = args.question.materialAssets.find((candidate) => candidate.id === item.assetId);
    if (!asset) {
      throw new SessionEngineError("QUESTION_ASSET_NOT_FOUND", `The file behind "${item.title}" is missing.`);
    }
    if (asset.scanStatus !== "clean") {
      throw new SessionEngineError(
        "QUESTION_ASSET_NOT_CLEAN",
        `The file behind "${item.title}" did not pass the malware scan.`,
      );
    }
    assertTurnInputCapability(args.question, asset.mimeType);
    const input: TurnInputEvidence = {
      source: "material",
      artifactId: null,
      questionAssetId: asset.id,
      materialItemId: item.id,
      kind: isImageMimeType(asset.mimeType) ? "image" : "document",
      filename: asset.filename,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      contentHash: asset.contentHash,
      extractedCharacterCount: null,
    };
    if (input.kind === "image") {
      const object = await args.storage.getObject(asset.storageKey);
      if (!object) {
        throw new SessionEngineError("STORAGE_FAILED", `The file behind "${item.title}" could not be read.`);
      }
      plan.imageParts.push({ type: "image_url", imageUrl: imageDataUrl(asset.mimeType, object.body) });
    } else {
      const text = asset.extractedText ?? "";
      input.extractedCharacterCount = text.length;
      plan.textBlocks.push(turnInputTextBlock(input, text));
    }
    plan.inputs.push(input);
  }

  return plan;
}

/**
 * Rebuilds request content for a completed Turn's recorded file inputs. The
 * provider is stateless, so a document attached or a Material forwarded on an
 * earlier Turn must be re-sent in the chat history (ADR-0031): otherwise the
 * Agent can see it only in the Turn that carried it. Text comes from the stored
 * extraction / Question Asset; images come from object storage as data URLs.
 */
export async function resolveRecordedTurnInputs(args: {
  question: QuestionRecord;
  artifacts: ArtifactSnapshot[];
  inputs: readonly TurnInputEvidence[];
  storage: ObjectStorage;
  extraction?: ExtractionPort;
  /** Images already delivered every Turn (in-Agent-context Materials) are not re-sent here. */
  excludeQuestionAssetIds?: ReadonlySet<number>;
}): Promise<TurnInputPlan> {
  const textBlocks: string[] = [];
  const imageParts: ProviderContentPart[] = [];
  const inputs = [...args.inputs];
  if (inputs.length === 0) return { inputs, textBlocks, imageParts, artifacts: [] };
  const byArtifactId = new Map(args.artifacts.map((artifact) => [artifact.id, artifact]));
  const extraction = args.extraction ?? createLocalExtractionPort();
  for (const input of inputs) {
    if (input.kind === "image") {
      if (input.source === "material" && input.questionAssetId !== null) {
        if (args.excludeQuestionAssetIds?.has(input.questionAssetId)) continue;
        const asset = args.question.materialAssets.find((candidate) => candidate.id === input.questionAssetId);
        if (!asset) {
          throw new SessionEngineError("QUESTION_ASSET_NOT_FOUND", `The file behind "${input.filename}" is missing.`);
        }
        const object = await args.storage.getObject(asset.storageKey);
        if (!object) throw new SessionEngineError("STORAGE_FAILED", `"${input.filename}" could not be read.`);
        imageParts.push({ type: "image_url", imageUrl: imageDataUrl(asset.mimeType, object.body) });
      } else if (input.source === "upload" && input.artifactId !== null) {
        const artifact = byArtifactId.get(input.artifactId);
        if (!artifact) {
          throw new SessionEngineError("ARTIFACT_NOT_FOUND", `"${input.filename}" is no longer on this Session.`);
        }
        imageParts.push({ type: "image_url", imageUrl: await storedImageDataUrl(artifact, args.storage) });
      }
      continue;
    }
    let text = "";
    if (input.source === "upload" && input.artifactId !== null) {
      const artifact = byArtifactId.get(input.artifactId);
      if (!artifact) {
        throw new SessionEngineError("ARTIFACT_NOT_FOUND", `"${input.filename}" is no longer on this Session.`);
      }
      text = await documentText(artifact.extractedText, artifact, extraction, args.storage);
    } else if (input.source === "material" && input.questionAssetId !== null) {
      const asset = args.question.materialAssets.find((candidate) => candidate.id === input.questionAssetId);
      if (!asset) {
        throw new SessionEngineError("QUESTION_ASSET_NOT_FOUND", `The file behind "${input.filename}" is missing.`);
      }
      text = asset.extractedText ?? "";
    }
    textBlocks.push(turnInputTextBlock(input, text));
  }
  return { inputs, textBlocks, imageParts, artifacts: [] };
}

async function storedImageDataUrl(artifact: ArtifactSnapshot, storage: ObjectStorage): Promise<string> {
  const object = await storage.getObject(artifact.storageKey);
  if (!object) throw new SessionEngineError("STORAGE_FAILED", `"${artifact.filename}" could not be read.`);
  return imageDataUrl(artifact.mimeType, object.body);
}

/**
 * The extracted text for a document input. Extraction normally ran at upload and
 * the text is stored on the row; a missing value is re-extracted from storage so
 * an older row (or a rebuild from an Event that predates the text column) still
 * reaches the model instead of silently contributing nothing.
 */
async function documentText(
  stored: string | null,
  artifact: ArtifactSnapshot,
  extraction: ExtractionPort,
  storage: ObjectStorage,
): Promise<string> {
  if (stored !== null) return stored;
  const object = await storage.getObject(artifact.storageKey);
  if (!object) throw new SessionEngineError("STORAGE_FAILED", `"${artifact.filename}" could not be read.`);
  const result: ExtractionResult = await extraction.extract({
    bytes: object.body,
    mimeType: artifact.mimeType,
    filename: artifact.filename,
  });
  if (!result.ok) throw new SessionEngineError("EXTRACTION_FAILED", result.error);
  return result.document.text;
}
