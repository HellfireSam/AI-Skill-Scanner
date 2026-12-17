/**
 * Reference-conversation attachments (#391).
 *
 * A Conversation Question's **Reference conversation** may carry the same kinds of
 * file inputs an examinee Turn can: local uploads (stored as reference-only
 * Question Assets) and Question Materials forwarded with **Attach to prompt**
 * (referenced by Material Item id). They live in the Question configuration
 * version, enter its fingerprint and export/import, and are replayed by Validation
 * as Turn-input Artifacts; they are never shown to examinees or exposed through
 * the examinee Materials/rail.
 *
 * This module is pure and client-safe: structural normalisation, canonical ids
 * and the capability/eligibility gate. Replay content assembly lives in
 * `reference-attachments-replay.ts` (server/storage side).
 */

import { isImageMimeType } from "./extraction/formats";
import { resolveMaterialForwardable } from "./material-items";
import type {
  MaterialItem,
  QuestionAssetRecord,
  QuestionCapabilities,
  ReferenceTurnAttachment,
} from "./types";

/** One attachment's stable configuration id, derived from its source identity. */
export function referenceAttachmentId(
  source: ReferenceTurnAttachment["source"],
  key: number | string,
): string {
  return `${source}:${key}`;
}

/** Every reference attachment across the Conversation's Turns, in rewrite order. */
export function referenceConversationAttachments(
  referenceConversation: { turns: readonly { attachments?: readonly ReferenceTurnAttachment[] }[] } | null | undefined,
): ReferenceTurnAttachment[] {
  return (referenceConversation?.turns ?? []).flatMap((turn) => [...(turn.attachments ?? [])]);
}

/** The Single prompt's Reference prompt attachments, in authored order (#410). */
export function referencePromptAttachments(
  configuration: { referencePromptAttachments?: readonly ReferenceTurnAttachment[] } | null | undefined,
): ReferenceTurnAttachment[] {
  return [...(configuration?.referencePromptAttachments ?? [])];
}

/**
 * Every reference-only attachment a configuration carries: the Conversation's
 * Reference Turns and the Single prompt's Reference prompt (#391, #410).
 */
export function configurationReferenceAttachments(
  configuration: {
    referenceConversation?: { turns: readonly { attachments?: readonly ReferenceTurnAttachment[] }[] } | null;
    referencePromptAttachments?: readonly ReferenceTurnAttachment[];
  } | null | undefined,
): ReferenceTurnAttachment[] {
  return [
    ...referenceConversationAttachments(configuration?.referenceConversation),
    ...referencePromptAttachments(configuration),
  ];
}

/** True when any Reference Conversation Turn carries at least one attachment. */
export function referenceConversationHasFileTurn(
  referenceConversation: { turns: readonly { attachments?: readonly ReferenceTurnAttachment[] }[] } | null | undefined,
): boolean {
  if (!referenceConversation) return false;
  return referenceConversation.turns.some((turn) => (turn.attachments?.length ?? 0) > 0);
}

/** The reference-only Question Asset ids the configuration's uploads reference. */
export function configurationReferenceAssetIds(
  configuration: {
    referenceConversation?: { turns: readonly { attachments?: readonly ReferenceTurnAttachment[] }[] } | null;
    referencePromptAttachments?: readonly ReferenceTurnAttachment[];
  } | null | undefined,
): number[] {
  const ids = new Set<number>();
  for (const attachment of configurationReferenceAttachments(configuration)) {
    if (attachment.source === "upload" && typeof attachment.assetId === "number") ids.add(attachment.assetId);
  }
  return [...ids];
}

/** True when the configuration carries at least one uploaded reference-only Asset. */
export function hasReferenceUploadAttachments(
  configuration: {
    referenceConversation?: { turns: readonly { attachments?: readonly ReferenceTurnAttachment[] }[] } | null;
    referencePromptAttachments?: readonly ReferenceTurnAttachment[];
  } | null | undefined,
): boolean {
  return configurationReferenceAssetIds(configuration).length > 0;
}

/**
 * The Asset ids a Reference prompt attachment list resolves to (uploaded Assets
 * directly, forwarded Materials through their file Asset). Used by the save and
 * readiness gates to decide whether an image replay needs vision (#410).
 */
export function referenceAttachmentAssetIds(
  attachments: readonly ReferenceTurnAttachment[],
  materials: readonly MaterialItem[],
): number[] {
  const ids = new Set<number>();
  for (const attachment of attachments) {
    if (attachment.source === "upload") {
      if (typeof attachment.assetId === "number") ids.add(attachment.assetId);
      continue;
    }
    const item = materials.find((candidate) => candidate.id === attachment.materialItemId);
    if (item?.kind === "file" && item.assetId !== undefined) ids.add(item.assetId);
  }
  return [...ids];
}

/** True when any Reference prompt attachment resolves to an image Asset (#410). */
export function hasImageReferencePromptAttachment(
  configuration: { referencePromptAttachments?: readonly ReferenceTurnAttachment[] } | null | undefined,
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[],
): boolean {
  const attachments = referencePromptAttachments(configuration);
  if (attachments.length === 0) return false;
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return referenceAttachmentAssetIds(attachments, materials).some((assetId) => {
    const asset = byId.get(assetId);
    return asset !== undefined && isImageMimeType(asset.mimeType);
  });
}

/**
 * Normalises one Turn's attachments against the Question's Materials: derives the
 * stable id, refuses an unknown/unsupported shape, requires a forwarded Material
 * to be a file Material on this Question, and de-duplicates identically sourced
 * attachments while preserving order.
 */
export function normaliseReferenceAttachments(
  raw: unknown,
  materials: readonly MaterialItem[],
  label = "Reference Conversation Turn",
): ReferenceTurnAttachment[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error(`${label} attachments must be an array.`);
  const attachments: ReferenceTurnAttachment[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error(`${label} attachment ${index + 1} must be an object.`);
    }
    const row = entry as Record<string, unknown>;
    if (row.source !== "upload" && row.source !== "material") {
      throw new Error(`${label} attachment ${index + 1} source must be upload or material.`);
    }
    let attachment: ReferenceTurnAttachment;
    if (row.source === "upload") {
      const assetId = typeof row.assetId === "number" ? row.assetId : Number(row.assetId);
      if (!Number.isInteger(assetId) || assetId <= 0) {
        throw new Error(`${label} attachment ${index + 1} needs a valid Asset id.`);
      }
      attachment = {
        id: referenceAttachmentId("upload", assetId),
        source: "upload",
        assetId,
      };
    } else {
      const materialItemId = typeof row.materialItemId === "string" ? row.materialItemId.trim() : "";
      if (materialItemId === "") {
        throw new Error(`${label} attachment ${index + 1} needs a Material Item id.`);
      }
      const item = materials.find((candidate) => candidate.id === materialItemId);
      if (!item) {
        throw new Error(
          `${label} attachment ${index + 1} references Material Item "${materialItemId}", which is not on this Question.`,
        );
      }
      if (item.kind !== "file") {
        throw new Error(
          `${label} attachment ${index + 1} references "${item.title}", which is not a file Material Item.`,
        );
      }
      attachment = {
        id: referenceAttachmentId("material", materialItemId),
        source: "material",
        materialItemId,
      };
    }
    if (seen.has(attachment.id)) continue;
    seen.add(attachment.id);
    attachments.push(attachment);
  }
  return attachments;
}

/** The canonical fingerprint/material-hash shape of one Turn's attachments. */
export function canonicalReferenceAttachments(
  attachments: readonly ReferenceTurnAttachment[] | undefined,
  assetHashes: Readonly<Record<number, string>> = {},
): Record<string, unknown>[] {
  return (attachments ?? []).map((attachment) =>
    attachment.source === "upload"
      ? {
          id: attachment.id,
          source: "upload",
          assetId: attachment.assetId ?? null,
          contentHash: assetHashes[attachment.assetId ?? -1] ?? "",
        }
      : {
          id: attachment.id,
          source: "material",
          materialItemId: attachment.materialItemId ?? null,
        },
  );
}

/**
 * The capability and eligibility gate shared by save, import and Validation:
 * a reference attachment is permitted only when the Question enables the matching
 * file capability, and a forwarded Material must be a clean, examinee-visible file
 * Material flagged **Forwardable** on this Question (#399) — the same forwarding
 * eligibility as an examinee Turn. **Allow download** is irrelevant to a Reference
 * attachment. Reference attachments are admin-only and never shown to examinees
 * (#389 vs #391).
 */
export function referenceAttachmentCapabilityError(args: {
  attachments: readonly ReferenceTurnAttachment[];
  capabilities: Pick<QuestionCapabilities, "filesIn" | "imagesIn">;
  materialItems: readonly MaterialItem[];
  assets: readonly QuestionAssetRecord[];
  /**
   * Conversation (default) requires the matching Files In / Images In
   * capability. A Single prompt deliberately skips those authored capabilities:
   * its attachment eligibility is the same shown/Forwardable/clean Material
   * rule plus the deployment gate (#410).
   */
  requireFileCapabilities?: boolean;
}): string | null {
  const { attachments, capabilities, materialItems, assets } = args;
  const requireFileCapabilities = args.requireFileCapabilities !== false;
  if (attachments.length === 0) return null;
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  for (const attachment of attachments) {
    let asset: QuestionAssetRecord | undefined;
    let item: MaterialItem | undefined;
    if (attachment.source === "upload") {
      asset = byId.get(attachment.assetId ?? -1);
      if (!asset) {
        return `Reference attachment Asset ${attachment.assetId ?? "(missing)"} was not found on this Question; upload the file again before saving.`;
      }
    } else {
      item = materialItems.find((candidate) => candidate.id === attachment.materialItemId);
      if (!item || item.kind !== "file" || item.assetId === undefined) {
        return `Reference attachment Material "${attachment.materialItemId ?? "(missing)"}" is not a file Material Item on this Question.`;
      }
      if (!item.disclosure.shownToExaminee) {
        return `Reference attachment Material "${item.title}" is not shown to examinees, so it is not eligible to forward.`;
      }
      if (!resolveMaterialForwardable(item.disclosure)) {
        return `Reference attachment Material "${item.title}" is not attachable to the prompt, so it is not eligible to forward.`;
      }
      asset = byId.get(item.assetId);
      if (!asset) {
        return `The file behind reference attachment Material "${item.title}" is missing.`;
      }
    }
    if (asset.scanStatus !== "clean") {
      return `Reference attachment "${asset.filename}" did not pass the malware scan.`;
    }
    if (requireFileCapabilities) {
      if (!capabilities.filesIn) {
        return "This Question does not accept files in the conversation, so the Reference conversation cannot carry attachments.";
      }
      if (isImageMimeType(asset.mimeType) && !capabilities.imagesIn) {
        return "This Question accepts documents, not images, so the Reference conversation cannot carry an image attachment.";
      }
    }
  }
  return null;
}
