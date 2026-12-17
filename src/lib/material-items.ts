/**
 * Client-safe Material Item helpers (ADR-0028, tickets #41–#42).
 *
 * These functions carry no database, filesystem or Next.js dependency, so the
 * console's Materials editor, the problem screen, the engine and the harness all
 * render the `{{materials}}` and `{{<title>}}` values from the same code. The
 * positional `{{material_N}}` form survives only as a hidden legacy alias (#215).
 */

import {
  CONVERSATION_LEGACY_VARIABLES,
  CONVERSATION_RESERVED_VARIABLES,
  conversationTemplateContract,
  conversationTemplateError,
  isLegacyMaterialVariable,
  materialVariable,
  type MaterialIdentifierContext,
} from "./conversation-template";
import { isImageQuestionAsset } from "./material-images";
import type { MaterialDisclosure, MaterialItem, QuestionAssetRecord, DeveloperMaterialItem } from "./types";

/**
 * The extraction-provenance marker for a legacy inline text Material that was
 * converted into a file Asset by a save (#291). The body is stored verbatim (while
 * the extraction limits allow) and rendered **without** the file header, so the
 * converted Material's `{{materials}}` and `{{<title>}}` contributions stay
 * byte-equivalent to the inline item it replaced — the committed provider fixtures
 * and a pinned prompt do not move just because history was converted. This is the
 * one documented exception to the file-header rendering in ADR-0058 §5; uploaded
 * and freshly authored files keep their normal header.
 */
export const CONVERTED_INLINE_TEXT_EXTRACTOR = "converted-inline";

/** True for an Asset created by converting a legacy inline text Material (#291). */
export function isConvertedInlineTextAsset(
  asset: Pick<QuestionAssetRecord, "extraction">,
): boolean {
  return asset.extraction?.extractor === CONVERTED_INLINE_TEXT_EXTRACTOR;
}

/**
 * The default Disclosure for a new Material Item: visible and in the Agent
 * context, and **Allow download** and **Forwardable** both off (#389, #399,
 * superseding ADR-0049's always-downloadable rule).
 */
export const DEFAULT_MATERIAL_DISCLOSURE: MaterialDisclosure = {
  shownToExaminee: true,
  downloadable: false,
  forwardable: false,
  inAgentContext: true,
};

/**
 * The effective **Forwardable** permission for a Material Disclosure (#399).
 *
 * New and saved items store the flag explicitly. A historical configuration,
 * export/import or pinned Session that predates the permission carries no
 * `forwardable` value and resolves it from **Allow download** — the old rule —
 * without rewriting the stored record.
 */
export function resolveMaterialForwardable(
  disclosure: { forwardable?: unknown; downloadable?: unknown } | null | undefined,
): boolean {
  const forwardable = disclosure?.forwardable;
  if (typeof forwardable === "boolean") return forwardable;
  // An explicitly malformed stored value fails closed rather than widening access
  // through the historical fallback; absence is the only pre-#399 shape.
  if (forwardable !== undefined && forwardable !== null) return false;
  return disclosure?.downloadable === true;
}

/** Material Items with every item's `forwardable` resolved for a read model. */
export function resolveMaterialItems(materials: readonly MaterialItem[]): MaterialItem[] {
  return materials.map((item) => ({
    ...item,
    disclosure: { ...item.disclosure, forwardable: resolveMaterialForwardable(item.disclosure) },
  }));
}

/**
 * Migration of the seed manifest's authored Conversation Material Items
 * (ADR-0028): one text Material Item per declared entry, in authored order, with
 * its Disclosure. Used by the seed migration only; the runtime reads the database.
 *
 * A manifest's authored Disclosure is preserved verbatim, including its
 * per-item **Allow download** and **Forwardable** choices (#389, #399): the seed
 * declares what the item allows, and the manifest parser requires both flags.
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
        disclosure: { ...item.disclosure },
      };
    }
    return {
      id: item.id,
      kind: "text",
      title: item.title,
      text: item.text,
      disclosure: { ...item.disclosure },
    };
  });
}

/**
 * Converts a pre-ADR-0028 single Materials string into one text Material Item.
 * The text is preserved exactly (no trimming) so a migrated Question renders the
 * same `{{materials}}` value; the caller chooses the stable item id. Its title is
 * the historical "Materials", which is a usable title identifier: only the lowercase
 * reserved runtime variable `materials` is unavailable (#215).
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
  // A converted inline text Material keeps the exact contribution its inline item
  // had: no filename header, so the prompt and the recorded provider exchanges do
  // not move when history is converted (#291).
  if (isConvertedInlineTextAsset(asset)) return asset.extractedText ?? "";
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
 * The titles a Material Item may not use: the reserved runtime variables and the
 * hidden positional alias form (#215).
 */
export const RESERVED_MATERIAL_TITLES: readonly string[] = [
  ...CONVERSATION_RESERVED_VARIABLES,
  ...CONVERSATION_LEGACY_VARIABLES,
];

/**
 * One Material Item's title error, or null when the title is a usable identifier.
 * The Materials editor shows this inline, and save/Ready refuse with the same
 * words, so the authoring surface and the server cannot disagree (#215). A title
 * must be non-empty, brace-free, unique across the Question's items, and must not
 * collide with a reserved variable or the legacy alias form.
 *
 * `label` names the subject in the message (default: `Material Item <n>`), so the
 * New text material form can report the same rules without renaming itself.
 */
export function materialTitleError(
  materials: readonly { title: string }[],
  index: number,
  label?: string,
): string | null {
  const item = materials[index];
  if (!item) return null;
  const subject = label ?? `Material Item ${index + 1}`;
  const title = item.title.trim();
  if (title === "") {
    return `${subject} needs a title so its identifier can be inserted.`;
  }
  if (title.includes("{") || title.includes("}")) {
    return `${subject}'s title cannot contain "{" or "}" because the title is a template identifier.`;
  }
  if (RESERVED_MATERIAL_TITLES.includes(title) || isLegacyMaterialVariable(title)) {
    return `${subject}'s title "${title}" is reserved for a built-in template variable; choose a different title.`;
  }
  const clash = materials.findIndex((other, otherIndex) => otherIndex !== index && other.title.trim() === title);
  if (clash !== -1) {
    return `${subject} and Material Item ${clash + 1} share the title "${title}"; Material titles must be unique because each is a template identifier.`;
  }
  return null;
}

/** The first title error across the list, or null; save and Ready use this. */
export function firstMaterialTitleError(materials: readonly { title: string }[]): string | null {
  for (let index = 0; index < materials.length; index += 1) {
    const error = materialTitleError(materials, index);
    if (error !== null) return error;
  }
  return null;
}

/**
 * One Examinee-only Material Item's title error, or null (#265).
 *
 * A Multiple Choice Question has no agent and no template, so its Material titles
 * are plain viewer labels rather than template identifiers: they must be non-empty
 * and unique so the examinee can tell the items apart, but the identifier rules
 * (brace-free, not a reserved variable) do not apply.
 */
export function examineeMaterialTitleError(
  materials: readonly { title: string }[],
  index: number,
  label?: string,
): string | null {
  const item = materials[index];
  if (!item) return null;
  const subject = label ?? `Material Item ${index + 1}`;
  const title = item.title.trim();
  if (title === "") return `${subject} needs a title so the examinee can tell the materials apart.`;
  const clash = materials.findIndex((other, otherIndex) => otherIndex !== index && other.title.trim() === title);
  if (clash !== -1) {
    return `${subject} and Material Item ${clash + 1} share the title "${title}"; Material titles must be unique.`;
  }
  return null;
}

/** The first Examinee-only title error across the list, or null. */
export function firstExamineeMaterialTitleError(materials: readonly { title: string }[]): string | null {
  for (let index = 0; index < materials.length; index += 1) {
    const error = examineeMaterialTitleError(materials, index);
    if (error !== null) return error;
  }
  return null;
}

/**
 * The identifier context one Question's Material Items expose to its templates:
 * available titles, every known title (so an out-of-context title is reported as
 * an unavailable material), and the hidden legacy aliases of in-context items.
 */
export function materialIdentifierContext(materials: readonly MaterialItem[]): MaterialIdentifierContext {
  const known: string[] = [];
  const available: string[] = [];
  const availableAliases: string[] = [];
  materials.forEach((item, index) => {
    const title = item.title.trim();
    if (title !== "") known.push(title);
    if (!item.disclosure.inAgentContext) return;
    if (title !== "") available.push(title);
    availableAliases.push(materialVariable(index + 1));
  });
  return { available, known, availableAliases };
}

export interface MaterialTemplateValues {
  /** The `{{materials}}` value, byte-identical to `agentMaterialText`. */
  materials: string;
  /** The `{{<title>}}` value: the title header plus the item's contribution. */
  byTitle: Record<string, string>;
  /** The hidden `{{material_N}}` alias value: the pre-#215 untitled contribution. */
  byLegacyAlias: Record<string, string>;
}

/** The titled value one identifier substitutes: a title header plus its content. */
export function titledMaterialValue(title: string, block: string): string {
  return block === "" ? `--- ${title} ---` : `--- ${title} ---\n${block}`;
}

/**
 * The variable values a Conversation runtime supplies for its Material Items.
 * `materials` joins the in-context per-item contributions exactly as before (#215
 * keeps it byte-identical for the fixtures); a title identifier substitutes the
 * item's **title header plus content**, so a resolved prompt names which material
 * it came from (a deliberate difference from ADR-0028's "identifier equals its
 * contribution", ADR-0055). The hidden positional alias keeps the old untitled
 * contribution, so an already-saved prompt renders exactly as it did.
 */
export function materialTemplateValues(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): MaterialTemplateValues {
  const byTitle: Record<string, string> = {};
  const byLegacyAlias: Record<string, string> = {};
  const contributing: string[] = [];
  materials.forEach((item, index) => {
    if (!item.disclosure.inAgentContext) return;
    const block = agentMaterialBlock(item, assets);
    const title = item.title.trim();
    // Save and Ready refuse a blank title, so this is only a mid-edit draft: the
    // hidden alias resolves to the block alone rather than inventing a title.
    if (title !== "") byTitle[title] = titledMaterialValue(title, block);
    // The hidden alias resolves to the item's original contribution, exactly as
    // ADR-0028's positional identifier did, so an already-saved prompt is unchanged.
    byLegacyAlias[materialVariable(index + 1)] = block;
    if (block.trim() !== "") contributing.push(block);
  });
  return { materials: contributing.join("\n\n"), byTitle, byLegacyAlias };
}

/**
 * The complete template-value map for a Conversation call: `problemStatement`,
 * its legacy `questionContext` alias, the combined `materials`, every available
 * title identifier and the hidden legacy aliases. This is the one function save
 * validation, Ready, the workbench preview, the judge criteria substitution and
 * the runtime harness share (#40–#42, #215, #322).
 */
export function conversationTemplateValues(
  problemStatement: string,
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[] = [],
): Record<string, string> {
  const values = materialTemplateValues(materials, assets);
  return {
    problemStatement,
    // The legacy alias keeps a saved prompt resolving; nothing new writes it (#322).
    questionContext: problemStatement,
    materials: values.materials,
    ...values.byTitle,
    ...values.byLegacyAlias,
  };
}

/**
 * The template error in any Conversation Rubric Field's Assessment criteria, or
 * null. One shared check feeds the inline editor warning, save and the Ready gate
 * (#216); the field label names which criterion is wrong.
 */
export function conversationFieldsTemplateError(
  fields: readonly { label: string; description: string; guidance?: string | null }[],
  materials: readonly MaterialItem[],
): string | null {
  const context = materialIdentifierContext(materials);
  for (const field of fields) {
    const error = conversationTemplateError(conversationTemplateContract(field.description, context));
    if (error !== null) {
      return `Assessment criteria for Rubric field "${field.label.trim() || "Untitled field"}": ${error}`;
    }
    // Question-specific guidance may reference the same identifiers; an
    // unresolvable token fails Ready/save with the same wording.
    if (field.guidance && field.guidance.trim() !== "") {
      const guidanceError = conversationTemplateError(conversationTemplateContract(field.guidance, context));
      if (guidanceError !== null) {
        return `Question-specific guidance for Rubric field "${field.label.trim() || "Untitled field"}": ${guidanceError}`;
      }
    }
  }
  return null;
}
