/**
 * Client-safe Material Item helpers (ADR-0028, tickets #41–#42).
 *
 * These functions carry no database, filesystem or Next.js dependency, so the
 * console's Materials editor, the problem screen, the engine and the harness all
 * render the `{{materials}}` and `{{material_N}}` values from the same code.
 */

import { materialVariable } from "./conversation-template";
import { isImageQuestionAsset } from "./material-images";
import type { MaterialDisclosure, MaterialItem, QuestionAssetRecord, DeveloperMaterialItem } from "./types";

/**
 * The default Disclosure for a Material Item: visible and in the Agent context,
 * and always downloadable (#181).
 *
 * Download is no longer an authored per-item choice: every new and saved
 * configuration allows the original file to be downloaded. The stored flag is
 * kept so a historical pinned Session still enforces the channels it snapshotted.
 */
export const DEFAULT_MATERIAL_DISCLOSURE: MaterialDisclosure = {
  shownToExaminee: true,
  downloadable: true,
  inAgentContext: true,
};

/**
 * Migration of the seed manifest's authored Conversation Material Items
 * (ADR-0028): one text Material Item per declared entry, in authored order, with
 * its Disclosure. Used by the seed migration only; the runtime reads the database.
 *
 * A committed manifest predates #181 and may still declare `downloadable: false`.
 * The migration normalises every item's download channel on, so a re-seed produces
 * the new saved shape (and a new material hash) even though the manifest is
 * untouched.
 */
export function materialItemsFromDeveloperItems(
  items: DeveloperMaterialItem[],
  assetIds: ReadonlyMap<string, number> = new Map(),
): MaterialItem[] {
  return items.map((item) => {
    if (item.bytes !== undefined) {
      const assetId = assetIds.get(item.id);
      if (assetId === undefined) {
        throw new Error(
          `Material Item "${item.id}" is a file; upload it as a Question Asset before it can be configured (the Question must exist first).`,
        );
      }
      return {
        id: item.id,
        kind: "file",
        title: item.title,
        assetId,
        disclosure: { ...item.disclosure, downloadable: true },
      };
    }
    return {
      id: item.id,
      kind: "text",
      title: item.title,
      text: item.text,
      disclosure: { ...item.disclosure, downloadable: true },
    };
  });
}

/**
 * Converts a pre-ADR-0028 single Materials string into one text Material Item.
 * The text is preserved exactly (no trimming) so a migrated Question renders the
 * same `{{materials}}` value; the caller chooses the stable item id.
 */
export function materialItemsFromLegacyText(text: string, id = "legacy-materials"): MaterialItem[] {
  if (text.trim() === "") return [];
  return [
    {
      id,
      kind: "text",
      title: "Materials",
      text,
      disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
    },
  ];
}

/**
 * One item's exact contribution to the Agent's context, or the empty string when
 * the item contributes nothing (a file item whose Asset is missing). A text item
 * contributes its body; a document contributes its extracted text under a
 * filename/MIME header (page and sheet markers come from extraction provenance);
 * an image contributes a short human-readable note, because its bytes travel to
 * the model as a native image part rather than as prompt text (ticket #44).
 */
export function agentMaterialBlock(
  item: MaterialItem,
  assets: readonly QuestionAssetRecord[] = [],
): string {
  if (item.kind === "text") return item.text ?? "";
  const asset = item.assetId !== undefined ? assets.find((candidate) => candidate.id === item.assetId) : undefined;
  if (!asset) return "";
  if (isImageQuestionAsset(asset)) {
    return `--- Image: ${asset.filename} (${asset.mimeType}) ---\nDelivered to the Agent as a native image attachment.`;
  }
  return `--- File: ${asset.filename} (${asset.mimeType}) ---\n${asset.extractedText ?? ""}`.trim();
}

/**
 * Renders the `{{materials}}` value the Agent Under Test receives: exactly the
 * items flagged `inAgentContext`, in authored order, joined by a blank line.
 */
export function agentMaterialText(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): string {
  return materialTemplateValues(materials, assets).materials;
}

/**
 * The identifiers a Conversation system prompt may reference: one per Material
 * Item disclosed in the Agent's context, by authored 1-based position. An item
 * toggled out of the Agent's context loses its identifier (save and Ready refuse
 * a reference to it), while a later item keeps its position-based name.
 */
export function availableMaterialIdentifiers(materials: readonly MaterialItem[]): string[] {
  return Object.keys(materialTemplateValues(materials).byIdentifier);
}

export interface MaterialTemplateValues {
  /** The `{{materials}}` value, byte-identical to `agentMaterialText`. */
  materials: string;
  /** The `{{material_N}}` value for every item disclosed in the Agent's context. */
  byIdentifier: Record<string, string>;
}

/**
 * The variable values a Conversation runtime supplies for its Material Items.
 * `materials` joins the in-context per-item blocks, so a `{{material_N}}`
 * substitution is exactly that item's contribution to `{{materials}}`.
 */
export function materialTemplateValues(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): MaterialTemplateValues {
  const byIdentifier: Record<string, string> = {};
  const contributing: string[] = [];
  materials.forEach((item, index) => {
    if (!item.disclosure.inAgentContext) return;
    const block = agentMaterialBlock(item, assets);
    byIdentifier[materialVariable(index + 1)] = block;
    if (block.trim() !== "") contributing.push(block);
  });
  return { materials: contributing.join("\n\n"), byIdentifier };
}

/**
 * The complete template-value map for a Conversation call: `questionContext`,
 * the combined `materials` and every available per-Material identifier. This is
 * the one function save validation, Ready, the workbench preview and the runtime
 * harness share (tickets #40–#42).
 */
export function conversationTemplateValues(
  questionContext: string,
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): Record<string, string> {
  const values = materialTemplateValues(materials, assets);
  return { questionContext, materials: values.materials, ...values.byIdentifier };
}
