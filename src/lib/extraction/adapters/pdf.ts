/**
 * PDF text extraction with page markers (ADR-0029).
 *
 * Uses `unpdf` (the serverless PDF.js build) locally in the worker process: no
 * network, no provider, no OCR. A PDF with no extractable text is rejected as
 * "needs OCR" instead of returning empty text that would silently poison a
 * Session; OCR is explicitly out of scope for this phase.
 */

import { extractText } from "unpdf";
import { ExtractionError } from "../types";
import type { AdapterExtraction, ExtractionAdapter } from "../types";

export const PDF_EXTRACTOR_NAME = "unpdf-pdfjs";
/** Pinned to the `unpdf` dependency in package.json; bump both together. */
export const PDF_EXTRACTOR_VERSION = "unpdf@2.2.3";

/** Joins per-page text with stable page markers so evidence can cite a page. */
export function formatPdfPages(pages: string[]): string {
  return pages
    .map((page, index) => `--- Page ${index + 1} ---\n${page.trim()}`)
    .join("\n\n")
    .trim();
}

export const pdfExtractionAdapter: ExtractionAdapter = {
  name: PDF_EXTRACTOR_NAME,
  version: PDF_EXTRACTOR_VERSION,
  async extract(input): Promise<AdapterExtraction> {
    let totalPages: number;
    let pages: string[];
    try {
      // `mergePages: false` keeps the page boundary, which is the provenance the
      // extracted text needs for review.
      const extracted = await extractText(new Uint8Array(input.bytes), { mergePages: false });
      totalPages = extracted.totalPages;
      pages = Array.isArray(extracted.text) ? extracted.text : [extracted.text];
    } catch (error) {
      throw new ExtractionError(
        "extraction_failed",
        `The PDF could not be read (${error instanceof Error ? error.message : String(error)}).`,
      );
    }
    const text = formatPdfPages(pages);
    if (text.trim() === "" || pages.every((page) => page.trim() === "")) {
      throw new ExtractionError(
        "needs_ocr",
        `The PDF has ${totalPages} page${totalPages === 1 ? "" : "s"} but no extractable text; it looks scanned or image-only and needs OCR (not supported in this phase).`,
      );
    }
    return { text, pageCount: totalPages, warnings: [] };
  },
};
