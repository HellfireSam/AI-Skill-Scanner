/**
 * Pure helpers for the Reference material picker (#419).
 *
 * The Reference prompt and each Reference conversation Turn attach eligible
 * Materials through one picker instead of a per-Material button. Eligibility is
 * the existing Reference-attachment gate — the same rule save, import and replay
 * enforce — and the preview is shaped from the draft's already-loaded Material
 * Asset metadata, extracted text and signed Asset URLs (no new API).
 *
 * Client-safe: no database, filesystem or Next.js dependency.
 */

import { isImageMimeType } from "./extraction/formats";
import { referenceAttachmentCapabilityError, referenceAttachmentId } from "./reference-attachments";
import type {
  MaterialItem,
  QuestionAssetRecord,
  QuestionCapabilities,
  ReferenceTurnAttachment,
} from "./types";

/** Which Reference surface offers the picker; Conversation adds Files In / Images In. */
export type ReferenceMaterialTarget = "reference-prompt" | "reference-conversation";

/** One eligible Material option: the Material Item and its clean file Asset. */
export interface EligibleReferenceMaterial {
  item: MaterialItem;
  asset: QuestionAssetRecord;
}

/** The draft facts the picker's eligibility rule reads. */
export interface EligibleReferenceMaterialArgs {
  materialItems: readonly MaterialItem[];
  assets: readonly QuestionAssetRecord[];
  /** The deployment file Material gate (FILE_CAPABILITIES_ENABLED). */
  fileCapabilitiesEnabled: boolean;
  target: ReferenceMaterialTarget;
  capabilities: Pick<QuestionCapabilities, "filesIn" | "imagesIn">;
  /** True when the pinned Model declares vision; only a Reference prompt image needs it. */
  modelSupportsVision: boolean;
}

/**
 * The Materials the picker may list, in authored order.
 *
 * This delegates the shown / Forwardable / clean file / Files In / Images In rules
 * to `referenceAttachmentCapabilityError` and adds only the two gates that helper
 * leaves to its callers: the deployment file gate and, for a Single prompt
 * Reference prompt image, a vision-capable Model. No new eligibility rule.
 */
export function eligibleReferenceMaterials(args: EligibleReferenceMaterialArgs): EligibleReferenceMaterial[] {
  if (!args.fileCapabilitiesEnabled) return [];
  const assetsById = new Map(args.assets.map((asset) => [asset.id, asset]));
  const eligible: EligibleReferenceMaterial[] = [];
  for (const item of args.materialItems) {
    if (item.kind !== "file" || item.assetId === undefined) continue;
    const asset = assetsById.get(item.assetId);
    if (!asset) continue;
    const capabilityError = referenceAttachmentCapabilityError({
      attachments: [
        {
          id: referenceAttachmentId("material", item.id),
          source: "material",
          materialItemId: item.id,
        },
      ],
      capabilities: args.capabilities,
      materialItems: args.materialItems,
      assets: args.assets,
      requireFileCapabilities: args.target === "reference-conversation",
    });
    if (capabilityError !== null) continue;
    if (
      args.target === "reference-prompt" &&
      isImageMimeType(asset.mimeType) &&
      !args.modelSupportsVision
    ) {
      continue;
    }
    eligible.push({ item, asset });
  }
  return eligible;
}

/** The Material Item ids already attached to a Reference prompt or Turn. */
export function attachedReferenceMaterialIds(
  attachments: readonly ReferenceTurnAttachment[],
): string[] {
  return attachments.flatMap((attachment) =>
    attachment.source === "material" && typeof attachment.materialItemId === "string"
      ? [attachment.materialItemId]
      : [],
  );
}

/** The honest empty state when no Material is eligible to attach. */
export function referenceMaterialEmptyMessage(target: ReferenceMaterialTarget): string {
  if (target === "reference-prompt") {
    return "No Materials are eligible to attach. A Material must be shown to examinees, marked Attachable to prompt, have a clean file Asset, and file Material Items must be enabled for this deployment. An image also needs a vision-capable Model";
  }
  return "No Materials are eligible to attach. A Material must be shown to examinees, marked Attachable to prompt, have a clean file Asset, and this Question must enable Files In (and Images In for an image)";
}

/** A truncated extracted-text excerpt's default character limit. */
export const REFERENCE_MATERIAL_EXCERPT_LIMIT = 1200;

/** A file size in the Materials editor's shared format. */
export function formatReferenceMaterialBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The preview pane's read model for one eligible Material. */
export interface ReferenceMaterialPreview {
  title: string;
  kind: "image" | "document";
  kindLabel: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  /** Kind, filename, MIME type and size in one sentence-case metadata line. */
  meta: string;
  /** The extracted-text excerpt, truncated to the limit, or null when there is none. */
  excerpt: string | null;
  /** True when the excerpt is shorter than the stored extracted text. */
  excerptTruncated: boolean;
  /** A signed image URL when one exists for an image Asset, otherwise null. */
  imageUrl: string | null;
  /** An honest explanation when the pane has nothing else to render, otherwise null. */
  emptyMessage: string | null;
}

/**
 * Shapes one Material's preview from existing draft data: Asset metadata, extracted
 * text and the signed Asset URL map. Text excerpts are truncated; an image without
 * a signed URL (or a document without extracted text) gets an honest empty state.
 */
export function referenceMaterialPreview(args: {
  item: Pick<MaterialItem, "title">;
  asset: Pick<QuestionAssetRecord, "filename" | "mimeType" | "sizeBytes" | "extractedText">;
  assetUrl?: string | null;
  excerptLimit?: number;
}): ReferenceMaterialPreview {
  const { item, asset } = args;
  const image = isImageMimeType(asset.mimeType);
  const limit = args.excerptLimit ?? REFERENCE_MATERIAL_EXCERPT_LIMIT;
  const text = asset.extractedText ?? "";
  const hasText = text.trim().length > 0;
  const excerpt = hasText ? text.slice(0, limit) : null;
  const excerptTruncated = hasText && text.length > limit;
  const imageUrl =
    image && typeof args.assetUrl === "string" && args.assetUrl.trim() !== "" ? args.assetUrl : null;
  const kindLabel = image ? "Image" : "Document";
  const sizeLabel = formatReferenceMaterialBytes(asset.sizeBytes);
  const meta = `${kindLabel} · ${asset.filename} · ${asset.mimeType} · ${sizeLabel}`;
  let emptyMessage: string | null = null;
  if (image && imageUrl === null) {
    emptyMessage = "No preview image is available for this file";
  } else if (!image && !hasText) {
    emptyMessage = "No extracted text is available for this file";
  }
  return {
    title: item.title,
    kind: image ? "image" : "document",
    kindLabel,
    filename: asset.filename,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    sizeLabel,
    meta,
    excerpt,
    excerptTruncated,
    imageUrl,
    emptyMessage,
  };
}
