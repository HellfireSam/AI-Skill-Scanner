/**
 * Derivations shared by the two Examinee View hosts (ticket #24/#22, #34).
 *
 * The employee's take page and the admin's Examinee View render the same runners
 * over the same Question, so the two presentation inputs that require a domain
 * rule — the Material Items the problem screen shows, and whether Multiple Choice
 * is multi-select — live here rather than being copied into each page.
 */

import { createQuestionAssetDownloadUrl } from "./artifact-url";
import type { DeveloperMaterial, MaterialItem, MaterialView, QuestionAssetRecord, QuestionRecord } from "./types";

/** One Material Item as the problem screen renders it. */
export type ExamineeMaterialItem = MaterialView;

/** The examinee-visible Material views for a set of Material Items and Assets. */
export function materialViews(
  materials: readonly MaterialItem[],
  assets: readonly QuestionAssetRecord[],
  organizationId: number,
): MaterialView[] {
  const byId = new Map<number, QuestionAssetRecord>(assets.map((asset) => [asset.id, asset]));
  return materials
    .filter((item) => item.disclosure.shownToExaminee)
    .map((item) => {
      if (item.kind === "text") {
        return { id: item.id, title: item.title, kind: "text" as const, text: item.text ?? "" };
      }
      const asset = item.assetId !== undefined ? byId.get(item.assetId) : undefined;
      return {
        id: item.id,
        title: item.title,
        kind: "file" as const,
        ...(asset
          ? {
              filename: asset.filename,
              mimeType: asset.mimeType,
              sizeBytes: asset.sizeBytes,
              ...(item.disclosure.downloadable && asset.scanStatus === "clean"
                ? { downloadUrl: safeQuestionAssetUrl(asset.id, organizationId) }
                : {}),
            }
          : {}),
      };
    });
}

/**
 * The Material Items shown on the examinee's problem screen: only the items
 * flagged `shownToExaminee`, in authored order. A downloadable file item gets a
 * short-lived signed link; a non-downloadable one still shows its filename and
 * size so the examinee knows what the Agent received.
 */
export function examineeMaterials(
  question: Pick<QuestionRecord, "materials" | "materialAssets">,
  organizationId: number,
): ExamineeMaterialItem[] {
  return materialViews(question.materials, question.materialAssets, organizationId);
}

/** A signed Asset URL, or undefined when the deployment has no signing secret. */
function safeQuestionAssetUrl(assetId: number, organizationId: number): string | undefined {
  try {
    return createQuestionAssetDownloadUrl(assetId, organizationId).url;
  } catch {
    return undefined;
  }
}

/** The Agent-context Material text the problem screen shows for older Questions. */
export function agentMaterialFallback(material: DeveloperMaterial | null): string | null {
  if (!material) return null;
  const liveCase =
    material.manifest.testCases.find((testCase) => testCase.id === material.liveTestCaseId) ??
    material.manifest.testCases[0];
  return liveCase?.input ?? null;
}

/** Multiple Choice is multi-select (and negatively marked) when more than one option is correct. */
export function isMultiSelect(question: Pick<QuestionRecord, "options">): boolean {
  return question.options.filter((option) => option.isCorrect).length > 1;
}

/** The Material Item list a runner renders, for Questions whose configuration has none. */
export function materialItemsOrFallback(
  items: ExamineeMaterialItem[],
  material: DeveloperMaterial | null,
): ExamineeMaterialItem[] {
  if (items.length > 0) return items;
  const fallback = agentMaterialFallback(material);
  if (fallback === null || fallback.trim() === "") return [];
  return [{ id: "live-case", title: "Materials", kind: "text", text: fallback }];
}
