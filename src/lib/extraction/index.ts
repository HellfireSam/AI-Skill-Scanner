/**
 * The document extraction port and its local adapters (ADR-0029, ticket #32).
 *
 * One operation from validated bytes plus MIME type to extracted text plus
 * provenance. The port enforces the deployment limits (bytes before parsing,
 * characters after, wall-clock timeout around the adapter), maps every failure to
 * the machine-readable `{ ok, code, error }` contract, and never touches the
 * network or executes uploaded code.
 *
 * The adapter set is injectable so the port's limit/timeout behaviour can be
 * proven deterministically, and so a future provider-native extractor can be
 * added without touching the contract.
 */

import { docxExtractionAdapter, passthroughExtractionAdapter, xlsxExtractionAdapter } from "./adapters/documents";
import { htmlExtractionAdapter } from "./adapters/html";
import { pdfExtractionAdapter } from "./adapters/pdf";
import { resolveExtractionConfig } from "./config";
import { formatForMimeType, isImageMimeType, normaliseMimeType } from "./formats";
import { ExtractionError } from "./types";
import type {
  ExtractionAdapter,
  ExtractionConfig,
  ExtractionFormat,
  ExtractionInput,
  ExtractionMetadata,
  ExtractionPort,
  ExtractionResult,
} from "./types";

export * from "./types";
export {
  DEFAULT_EXTRACTION_MAX_BYTES,
  DEFAULT_EXTRACTION_MAX_CHARACTERS,
  DEFAULT_EXTRACTION_TIMEOUT_MS,
  ExtractionConfigError,
  resolveExtractionConfig,
} from "./config";
export {
  ACCEPTED_DOCUMENT_MIME_TYPES,
  IMAGE_MIME_TYPES,
  formatForMimeType,
  isImageMimeType,
  normaliseMimeType,
} from "./formats";
export { decodeXmlEntities, extractDocxText, extractXlsxText } from "./ooxml";
export { pdfExtractionAdapter } from "./adapters/pdf";
export { htmlExtractionAdapter, htmlToText } from "./adapters/html";
export {
  docxExtractionAdapter,
  passthroughExtractionAdapter,
  xlsxExtractionAdapter,
} from "./adapters/documents";

/** The default local adapter per format: no network, no process spawn. */
export const LOCAL_EXTRACTION_ADAPTERS: Record<ExtractionFormat, ExtractionAdapter> = {
  pdf: pdfExtractionAdapter,
  docx: docxExtractionAdapter,
  xlsx: xlsxExtractionAdapter,
  csv: passthroughExtractionAdapter,
  tsv: passthroughExtractionAdapter,
  text: passthroughExtractionAdapter,
  markdown: passthroughExtractionAdapter,
  json: passthroughExtractionAdapter,
  html: htmlExtractionAdapter,
};

export interface CreateExtractionPortOptions {
  /** Deployment limits; defaults to `resolveExtractionConfig()`. */
  config?: ExtractionConfig;
  /** Overrides one or more adapters (tests, future extractors). */
  adapters?: Partial<Record<ExtractionFormat, ExtractionAdapter>>;
}

function isExtractionError(error: unknown): error is ExtractionError {
  return error instanceof ExtractionError;
}

/**
 * Rejects a promise after `timeoutMs`. This releases the caller for an adapter
 * that waits (I/O, async parse), but it cannot preempt a synchronous CPU-bound
 * parse: JavaScript has no in-process kill. The byte cap (`maxBytes`) is the real
 * resource bound for those adapters, and the port also fails a call that returns
 * after the budget (see the elapsed check below), so the limit is observable even
 * when the timer could not fire. ADR-0016 keeps the sandbox out of scope.
 */
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new ExtractionError(
              "timeout",
              `Extraction exceeded the ${timeoutMs}ms time limit.`,
            ),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function unsupportedTypeMessage(input: ExtractionInput): string {
  const mime = normaliseMimeType(input.mimeType);
  if (isImageMimeType(mime)) {
    return `"${mime}" is an image, not a document: images are sent to a vision-capable Model natively and are never extracted.`;
  }
  return `"${mime || "unknown"}" is not an accepted document type. Supported: PDF, DOCX, XLSX, CSV, TSV, TXT, Markdown and JSON.`;
}

/**
 * Creates the local extraction port. Pure over the injected config and adapters,
 * so the same port runs in the worker, an admin upload route and the test suite.
 */
export function createLocalExtractionPort(options: CreateExtractionPortOptions = {}): ExtractionPort {
  const config = options.config ?? resolveExtractionConfig();
  const adapters: Record<ExtractionFormat, ExtractionAdapter> = {
    ...LOCAL_EXTRACTION_ADAPTERS,
    ...(options.adapters ?? {}),
  };
  return {
    async extract(input: ExtractionInput): Promise<ExtractionResult> {
      const started = Date.now();
      const mimeType = normaliseMimeType(input.mimeType);
      const format = formatForMimeType(mimeType);
      if (format === null) {
        return { ok: false, code: "unsupported_type", error: unsupportedTypeMessage(input) };
      }
      if (input.bytes.byteLength > config.maxBytes) {
        return {
          ok: false,
          code: "too_large",
          error: `The file is ${input.bytes.byteLength} bytes; extraction accepts at most ${config.maxBytes}.`,
        };
      }

      const adapter = adapters[format];
      let extracted;
      try {
        extracted = await withTimeout(
          adapter.extract({ ...input, mimeType }, { config }),
          config.timeoutMs,
        );
      } catch (error) {
        if (isExtractionError(error)) {
          return { ok: false, code: error.code, error: error.message };
        }
        return {
          ok: false,
          code: "extraction_failed",
          error: `Extraction failed (${error instanceof Error ? error.message : String(error)}).`,
        };
      }
      // A synchronous adapter can finish after blowing the budget without the
      // timer ever firing; fail it rather than return a result past the limit.
      const parseDurationMs = Date.now() - started;
      if (parseDurationMs > config.timeoutMs) {
        return {
          ok: false,
          code: "timeout",
          error: `Extraction took ${parseDurationMs}ms, exceeding the ${config.timeoutMs}ms time limit.`,
        };
      }

      const rawText = extracted.text.trim();
      if (rawText === "") {
        return {
          ok: false,
          code: "empty_text",
          error:
            "Extraction returned no text. The document may be blank, or its content may not be text-extractable.",
        };
      }
      const truncated = rawText.length > config.maxCharacters;
      const text = truncated ? rawText.slice(0, config.maxCharacters) : rawText;
      const metadata: ExtractionMetadata = {
        extractor: adapter.name,
        extractorVersion: adapter.version,
        format,
        mimeType,
        originalBytes: input.bytes.byteLength,
        characterCount: text.length,
        originalCharacterCount: rawText.length,
        truncated,
        pageCount: extracted.pageCount ?? null,
        sheetCount: extracted.sheetCount ?? null,
        durationMs: parseDurationMs,
        warnings: [...(extracted.warnings ?? [])],
      };
      if (truncated) {
        metadata.warnings.push(
          `Extracted text was truncated from ${rawText.length} to ${text.length} characters.`,
        );
      }
      return { ok: true, document: { text, metadata } };
    },
  };
}

/** One-shot convenience over a local port; callers that extract repeatedly share a port. */
export async function extractDocument(
  input: ExtractionInput,
  options: CreateExtractionPortOptions = {},
): Promise<ExtractionResult> {
  return createLocalExtractionPort(options).extract(input);
}
