/**
 * Accepted document formats and the MIME → adapter mapping (ADR-0029).
 *
 * The upload pipeline validates the declared MIME type and magic bytes before
 * extraction runs; this module is the second, independent declaration of what the
 * platform accepts, so an unsupported type fails with an explicit reason rather
 * than reaching an adapter.
 */

import type { ExtractionFormat } from "./types";

/**
 * The accepted document MIME types. PDF output is out of scope for Phase 4 (#33), and
 * images are not documents: they travel to a vision-capable Model natively.
 */
export const ACCEPTED_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/tab-separated-values",
  "text/plain",
  "text/markdown",
  "application/json",
] as const;

/** Image MIME types the file-input slice may send natively; never extracted here. */
export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

const FORMAT_BY_MIME: Record<string, ExtractionFormat> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "csv",
  "application/csv": "csv",
  "text/comma-separated-values": "csv",
  "text/tab-separated-values": "tsv",
  "text/plain": "text",
  "text/markdown": "markdown",
  "application/json": "json",
  "text/json": "json",
  // HTML is accepted only by the governed page-fetch path (ADR-0037), never by
  // the upload pipeline (which has its own accepted-document allowlist).
  "text/html": "html",
  "application/xhtml+xml": "html",
};

/** Lower-cases a MIME type and drops parameters (`; charset=utf-8`). */
export function normaliseMimeType(raw: string): string {
  return (raw.split(";")[0] ?? "").trim().toLowerCase();
}

export function isImageMimeType(raw: string): boolean {
  const mime = normaliseMimeType(raw);
  return (IMAGE_MIME_TYPES as readonly string[]).includes(mime) || mime.startsWith("image/");
}

/** Maps a MIME type to the extraction format, or null when it is not a document. */
export function formatForMimeType(raw: string): ExtractionFormat | null {
  return FORMAT_BY_MIME[normaliseMimeType(raw)] ?? null;
}
