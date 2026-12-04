/**
 * Client-safe Material Item helpers (ADR-0028).
 *
 * These functions carry no database, filesystem or Next.js dependency, so the
 * console's Materials editor, the problem screen and the engine all render the
 * `{{materials}}` value from the same code.
 */

import type { MaterialDisclosure, MaterialItem, QuestionAssetRecord } from "./types";

/**
 * The default Disclosure for a Material Item: visible and in the Agent context,
 * not downloadable. Operators change each channel independently.
 */
export const DEFAULT_MATERIAL_DISCLOSURE: MaterialDisclosure = {
  shownToExaminee: true,
  downloadable: false,
  inAgentContext: true,
};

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
 * Renders the `{{materials}}` value the Agent Under Test receives: exactly the
 * items flagged `inAgentContext`, in authored order. A text item contributes its
 * body; a file item contributes its extracted text under a filename/MIME header.
 * Page and sheet markers, when the file has them, come from extraction provenance.
 */
export function agentMaterialText(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): string {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return materials
    .filter((item) => item.disclosure.inAgentContext)
    .map((item) => {
      if (item.kind === "text") return item.text ?? "";
      const asset = item.assetId !== undefined ? byId.get(item.assetId) : undefined;
      if (!asset) return "";
      return `--- File: ${asset.filename} (${asset.mimeType}) ---\n${asset.extractedText ?? ""}`.trim();
    })
    .filter((block) => block.trim() !== "")
    .join("\n\n");
}

/** Renders a system-prompt template for the console's live preview. */
export function previewSystemPrompt(
  template: string | null,
  variables: { questionContext: string; materials: string },
): string {
  if (template === null) return "";
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, name: string) => {
    const value = variables[name as keyof typeof variables];
    return value === undefined ? match : value;
  });
}
