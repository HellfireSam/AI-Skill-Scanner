/**
 * Native delivery of in-Agent-context image Materials (ticket #44).
 *
 * A Conversation provider is stateless, so every model call must rebuild the
 * Question's disclosed image Materials from the Session's pinned configuration.
 * The bytes are read from the immutable Question Asset's object-store key and
 * sent as base64 data-URL image parts in one leading user message, labelled with
 * the filename so the model can tie an image to the `{{materials}}` note that
 * names it. Text and document Materials keep travelling through the rendered
 * system prompt; a text-only Question produces no extra message and therefore
 * keeps its committed provider fixtures byte-identical.
 *
 * The delivery is deliberately outside the Event log: it is a pure function of
 * the pinned configuration, so it can always be rebuilt for evidence rather than
 * stored per model call.
 */

import { inAgentContextImageMaterials } from "../material-images";
import type { ProviderContentPart } from "../provider/types";
import type { ObjectStorage } from "../storage/types";
import type { MaterialItem, QuestionAssetRecord } from "../types";
import { imageDataUrl } from "./turn-inputs";
import { SessionEngineError } from "./types";

/**
 * Resolves the in-context image Materials into the provider parts that go in one
 * leading user message. A non-clean Asset or an unreadable object fails the Turn
 * with a clear engine error rather than silently dropping an image the examinee
 * was told the Agent received. `excludeQuestionAssetIds` keeps a Turn that
 * forwards an already-in-context image from sending it twice in one request.
 */
export async function loadMaterialImages(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[],
  storage: ObjectStorage,
  excludeQuestionAssetIds: ReadonlySet<number> = new Set(),
): Promise<ProviderContentPart[]> {
  const parts: ProviderContentPart[] = [];
  for (const { item, asset } of inAgentContextImageMaterials(materials, assets)) {
    if (excludeQuestionAssetIds.has(asset.id)) continue;
    if (asset.scanStatus !== "clean") {
      throw new SessionEngineError(
        "QUESTION_ASSET_NOT_CLEAN",
        `The image Material "${item.title}" did not pass the malware scan and cannot be delivered to the Agent.`,
      );
    }
    const object = await storage.getObject(asset.storageKey);
    if (!object) {
      throw new SessionEngineError(
        "STORAGE_FAILED",
        `The image Material "${item.title}" could not be read from object storage. ` +
          "This process cannot see the bytes the seed wrote: use a shared object store " +
          "(OBJECT_STORAGE=filesystem on one machine, or s3) for the seed, web and worker processes.",
      );
    }
    parts.push({
      type: "text",
      text: `--- Image: ${asset.filename} (${asset.mimeType}) ---`,
    });
    parts.push({ type: "image_url", imageUrl: imageDataUrl(asset.mimeType, object.body) });
  }
  return parts;
}
