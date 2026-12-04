/**
 * Local adapters for Office and plain-text documents (ADR-0029).
 *
 * DOCX/XLSX are read by the repository's own OOXML reader; CSV/TSV/TXT/MD/JSON
 * are UTF-8 pass-through. Every adapter runs in-process with no network and no
 * code execution.
 */

import { extractDocxText, extractXlsxText } from "../ooxml";
import { tidyExtractedText } from "../text";
import { ExtractionError } from "../types";
import type { AdapterExtraction, ExtractionAdapter, ExtractionInput } from "../types";

export const OOXML_DOCX_EXTRACTOR_NAME = "ooxml-docx";
export const OOXML_XLSX_EXTRACTOR_NAME = "ooxml-xlsx";
export const PASSTHROUGH_EXTRACTOR_NAME = "utf8-passthrough";
/** The repository's own reader, versioned with the extraction port. */
export const LOCAL_OOXML_EXTRACTOR_VERSION = "1";
export const PASSTHROUGH_EXTRACTOR_VERSION = "1";

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch (error) {
    throw new ExtractionError(
      "extraction_failed",
      `The text file is not valid UTF-8 (${error instanceof Error ? error.message : String(error)}).`,
    );
  }
}

export const docxExtractionAdapter: ExtractionAdapter = {
  name: OOXML_DOCX_EXTRACTOR_NAME,
  version: LOCAL_OOXML_EXTRACTOR_VERSION,
  async extract(input): Promise<AdapterExtraction> {
    const extracted = extractDocxText(new Uint8Array(input.bytes));
    return { text: extracted.text, warnings: extracted.warnings };
  },
};

export const xlsxExtractionAdapter: ExtractionAdapter = {
  name: OOXML_XLSX_EXTRACTOR_NAME,
  version: LOCAL_OOXML_EXTRACTOR_VERSION,
  async extract(input): Promise<AdapterExtraction> {
    const extracted = extractXlsxText(new Uint8Array(input.bytes));
    return {
      text: extracted.text,
      sheetCount: extracted.sheetCount,
      warnings: extracted.warnings,
    };
  },
};

/** TXT/MD/JSON/CSV/TSV: the bytes are already the text the Agent should read. */
export const passthroughExtractionAdapter: ExtractionAdapter = {
  name: PASSTHROUGH_EXTRACTOR_NAME,
  version: PASSTHROUGH_EXTRACTOR_VERSION,
  async extract(input: ExtractionInput): Promise<AdapterExtraction> {
    return { text: tidyExtractedText(decodeUtf8(new Uint8Array(input.bytes))), warnings: [] };
  },
};
