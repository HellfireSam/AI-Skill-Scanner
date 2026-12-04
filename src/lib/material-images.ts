/**
 * In-Agent-context image Material predicates (tickets #43–#44).
 *
 * These are configuration/read-model questions about Material Items and their
 * Question Assets — "is this bytes an image", "which disclosed images must reach
 * the Agent", "does delivery need vision" — kept separate from
 * `material-items.ts` (the client-safe renderer of `{{materials}}`) so both the
 * repository/readiness save path and the renderer share one definition without
 * the renderer becoming the configuration module.
 */

import { isImageMimeType } from "./extraction/formats";
import type { MaterialItem, QuestionAssetRecord } from "./types";

/** Whether a file Material Item's immutable Asset is an image. */
export function isImageQuestionAsset(asset: QuestionAssetRecord): boolean {
  return isImageMimeType(asset.mimeType);
}

/** One in-context image Material and the immutable Asset it delivers. */
export interface InContextImageMaterial {
  item: MaterialItem;
  asset: QuestionAssetRecord;
}

/**
 * The image Material Items disclosed in the Agent's context, in authored order.
 * A file item whose Asset is missing is skipped (it cannot be delivered).
 */
export function inAgentContextImageMaterials(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): InContextImageMaterial[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return materials.flatMap((item) => {
    if (item.kind !== "file" || !item.disclosure.inAgentContext || item.assetId === undefined) return [];
    const asset = byId.get(item.assetId);
    return asset !== undefined && isImageQuestionAsset(asset) ? [{ item, asset }] : [];
  });
}

/** Whether delivering this Question's Materials needs a vision-capable Model. */
export function hasImageInAgentContext(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): boolean {
  return inAgentContextImageMaterials(materials, assets).length > 0;
}
