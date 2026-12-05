/**
 * Document extraction port (ADR-0029, ticket #32).
 *
 * Turns an accepted uploaded document into Agent-usable text exactly once, with
 * provenance, limits and explicit failure. The only adapter in this phase runs
 * locally in the worker process and needs no network. Images are deliberately
 * never extracted: they are sent to a vision-capable Model natively.
 *
 * The port is pure over bytes plus a validated MIME type, so the same code runs
 * in the worker, in a future admin upload route and in the offline suite.
 */

export type ExtractionFormat = "pdf" | "docx" | "xlsx" | "csv" | "tsv" | "text" | "markdown" | "json" | "html";

/** Settings that bound one extraction; deployment-configurable, never per-request. */
export interface ExtractionConfig {
  /** Maximum characters returned; longer text is truncated with a recorded flag. */
  maxCharacters: number;
  /** Wall-clock budget for one adapter call. */
  timeoutMs: number;
  /** Maximum input size accepted before any parsing starts. */
  maxBytes: number;
}

/** How the text was produced: stored with the Asset so evidence can explain it. */
export interface ExtractionMetadata {
  /** Adapter name, e.g. `unpdf-pdfjs` or `ooxml-docx`. */
  extractor: string;
  /** Adapter/package version, so a later upgrade is visible in provenance. */
  extractorVersion: string;
  format: ExtractionFormat;
  mimeType: string;
  originalBytes: number;
  /** Characters returned after truncation. */
  characterCount: number;
  /** Characters extracted before the limit was applied. */
  originalCharacterCount: number;
  truncated: boolean;
  /** PDF only. */
  pageCount: number | null;
  /** XLSX only. */
  sheetCount: number | null;
  durationMs: number;
  warnings: string[];
}

export interface ExtractedDocument {
  text: string;
  metadata: ExtractionMetadata;
}

export type ExtractionErrorCode =
  | "unsupported_type"
  | "too_large"
  | "timeout"
  | "extraction_failed"
  | "needs_ocr"
  | "empty_text";

export type ExtractionResult =
  | { ok: true; document: ExtractedDocument }
  | { ok: false; code: ExtractionErrorCode; error: string };

export interface ExtractionInput {
  bytes: Uint8Array;
  /** A validated MIME type; the port does not guess from the filename alone. */
  mimeType: string;
  filename?: string;
}

/** What one adapter returns before the port applies limits and builds metadata. */
export interface AdapterExtraction {
  text: string;
  pageCount?: number;
  sheetCount?: number;
  warnings?: string[];
}

export interface ExtractionAdapterContext {
  config: ExtractionConfig;
}

export interface ExtractionAdapter {
  name: string;
  version: string;
  extract(input: ExtractionInput, context: ExtractionAdapterContext): Promise<AdapterExtraction>;
}

/** A typed extraction failure; the port maps it onto the API error contract. */
export class ExtractionError extends Error {
  readonly code: ExtractionErrorCode;
  constructor(code: ExtractionErrorCode, message: string) {
    super(message);
    this.name = "ExtractionError";
    this.code = code;
  }
}

/** The seam the upload path and the file-Material slice consume. */
export interface ExtractionPort {
  extract(input: ExtractionInput): Promise<ExtractionResult>;
}
