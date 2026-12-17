/**
 * Derivations shared by the two Examinee View hosts (ticket #24/#22, #34).
 *
 * The employee's take page and the admin's Examinee View render the same runners
 * over the same Question, so the two presentation inputs that require a domain
 * rule — the Material Items the problem screen shows, and whether Multiple Choice
 * is multi-select — live here rather than being copied into each page.
 */

import { safeQuestionAssetDownloadUrl } from "./artifact-url";
import { formatForMimeType, isImageMimeType } from "./extraction/formats";
import { resolveMaterialForwardable } from "./material-items";
import type { DeveloperMaterial, MaterialItem, MaterialView, QuestionAssetRecord, QuestionRecord } from "./types";

/** One Material Item as the problem screen renders it. */
export type ExamineeMaterialItem = MaterialView;

/**
 * Whether a file item's extracted content is carried to the Examinee View so a
 * read-only viewer can render it (#211, #286). Markdown and plain text render as
 * prose; CSV and XLSX render as client-side data grids from the extraction text.
 * PDF, DOCX, JSON and HTML stay filename rows (no renderer), so their extraction
 * text is never shipped to the browser for this surface.
 */
function carriesViewerText(mimeType: string): boolean {
  const format = formatForMimeType(mimeType);
  return format === "markdown" || format === "text" || format === "csv" || format === "xlsx";
}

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
        return {
          id: item.id,
          title: item.title,
          kind: "text" as const,
          text: item.text ?? "",
          forwardable: false,
        };
      }
      const asset = item.assetId !== undefined ? byId.get(item.assetId) : undefined;
      const clean = asset?.scanStatus === "clean";
      return {
        id: item.id,
        title: item.title,
        kind: "file" as const,
        // The independent permissions (#399): Download follows Allow download,
        // Attach to prompt follows Forwardable. Both still require a clean Asset;
        // the runner additionally enforces Files In / Images In.
        forwardable: clean === true && resolveMaterialForwardable(item.disclosure),
        ...(asset
          ? {
              filename: asset.filename,
              mimeType: asset.mimeType,
              sizeBytes: asset.sizeBytes,
              // Showing an image needs its bytes, so a shown image gets a
              // short-lived preview URL; the download affordance stays governed by
              // the downloadable channel (ticket #43).
              ...(clean && isImageMimeType(asset.mimeType)
                ? { previewUrl: safeQuestionAssetDownloadUrl(asset.id, organizationId) ?? undefined }
                : {}),
              ...(item.disclosure.downloadable && clean
                ? { downloadUrl: safeQuestionAssetDownloadUrl(asset.id, organizationId) ?? undefined }
                : {}),
              // A shown Markdown, plain-text, CSV or XLSX file keeps its extracted
              // content for the centre viewer; richer formats stay filename rows.
              ...(clean && carriesViewerText(asset.mimeType) && asset.extractedText
                ? { extractedText: asset.extractedText }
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
 * size so the examinee knows what the Agent received, and a forwardable one can
 * be attached to the prompt without downloading.
 */
export function examineeMaterials(
  question: Pick<QuestionRecord, "materials" | "materialAssets">,
  organizationId: number,
): ExamineeMaterialItem[] {
  return materialViews(question.materials, question.materialAssets, organizationId);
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
