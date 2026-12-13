/**
 * The built-in `create_document` Tool (ADR-0032, ticket #33).
 *
 * Offered to the Agent Under Test only when the Question's Files Out Capability
 * is enabled and the selected Model declares tools. The model returns structured
 * content; the executor validates it, builds deterministic DOCX/XLSX/CSV/Markdown
 * bytes and stages one generated Artifact per successful call. Storage happens
 * here (bytes before the row, as with Submission uploads); the engine records the
 * Artifact row and its `artifact_created` Event inside the Turn transaction, so a
 * generated file always has bytes and a recorded origin.
 *
 * Nothing here executes arbitrary code, spawns a process or opens a sandbox.
 */

import { sha256Bytes } from "../hash";
import type { ExtractionPort } from "../extraction/types";
import type { ProviderTool, ToolExecutor } from "../provider/types";
import type { ObjectStorage } from "../storage/types";
import { buildDocument, DOCUMENT_FORMATS, type DocumentBlock, type DocumentFormat, type DocumentSheet } from "./builders";

/** One generated Artifact staged by a Tool call, awaiting the engine's row write. */
export interface PendingGeneratedArtifact {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  storageKey: string;
  scanStatus: "clean";
  toolCallId: string | null;
  toolName: string;
  /**
   * Extracted document text, so the Artifact can be judged if the examinee
   * attaches it to the Submission (the same extraction port Turn inputs use).
   * Null when no extraction port was supplied or extraction failed.
   */
  extractedText: string | null;
  /** Extraction provenance as serialised JSON, or null. */
  extractionJson: string | null;
}

export interface DocumentToolkitOptions {
  organizationId: number;
  questionId: number;
  sessionId: number;
  storage: ObjectStorage;
  /** Maximum generated documents in one Turn (also bounded by the step limit). */
  maxDocumentsPerTurn?: number;
  /** The formats the Question allows (#324); absent means the full builder set. */
  allowedFormats?: DocumentFormat[];
  /** The Question's max file bytes (#324); a larger generated file is refused. */
  maxBytes?: number;
  /**
   * Extraction port for the generated document's judge-readable text. Omitted by
   * the Validation replay, which only needs the Artifact identity.
   */
  extraction?: ExtractionPort;
}

export interface DocumentToolkit {
  tool: ProviderTool;
  execute: ToolExecutor;
  /** The Artifacts successfully generated during this Turn, in call order. */
  pendingArtifacts: () => PendingGeneratedArtifact[];
}

/** A validation failure that is returned to the model rather than thrown at it. */
export class DocumentToolArgumentError extends Error {}

const MAX_TEXT_LENGTH = 20_000;
const MAX_ROWS = 2_000;
const MAX_COLUMNS = 40;
const MAX_SHEETS = 10;
const MAX_BLOCKS = 200;

function text(value: unknown, label: string): string {
  if (typeof value !== "string") throw new DocumentToolArgumentError(`${label} must be a string.`);
  if (value.length > MAX_TEXT_LENGTH) {
    throw new DocumentToolArgumentError(`${label} is longer than ${MAX_TEXT_LENGTH} characters.`);
  }
  return value;
}

function rowValues(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new DocumentToolArgumentError(`${label} must be an array of cells.`);
  if (value.length > MAX_COLUMNS) {
    throw new DocumentToolArgumentError(`${label} has more than ${MAX_COLUMNS} columns.`);
  }
  return value.map((cell, index) => {
    if (typeof cell !== "string" && typeof cell !== "number" && typeof cell !== "boolean") {
      throw new DocumentToolArgumentError(`${label}[${index}] must be a string, number or boolean.`);
    }
    return String(cell);
  });
}

function rows(value: unknown, label: string): string[][] {
  if (!Array.isArray(value)) throw new DocumentToolArgumentError(`${label} must be an array of rows.`);
  if (value.length > MAX_ROWS) throw new DocumentToolArgumentError(`${label} has more than ${MAX_ROWS} rows.`);
  return value.map((row, index) => rowValues(row, `${label}[${index}]`));
}

function stringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new DocumentToolArgumentError(`${label} must be an array of strings.`);
  return value.map((entry, index) => {
    if (typeof entry !== "string") throw new DocumentToolArgumentError(`${label}[${index}] must be a string.`);
    return entry;
  });
}

function blocks(value: unknown): DocumentBlock[] {
  if (!Array.isArray(value)) throw new DocumentToolArgumentError("blocks must be an array.");
  if (value.length > MAX_BLOCKS) throw new DocumentToolArgumentError(`blocks may contain at most ${MAX_BLOCKS} entries.`);
  return value.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new DocumentToolArgumentError(`blocks[${index}] must be an object.`);
    }
    const block = entry as Record<string, unknown>;
    if (block.type === "heading" || block.type === "paragraph") {
      return { type: block.type, text: text(block.text ?? "", `blocks[${index}].text`) };
    }
    if (block.type === "table") {
      return {
        type: "table",
        headers: stringArray(block.headers ?? [], `blocks[${index}].headers`),
        rows: rows(block.rows ?? [], `blocks[${index}].rows`),
      };
    }
    throw new DocumentToolArgumentError(`blocks[${index}].type must be heading, paragraph or table.`);
  });
}

function sheets(value: unknown): DocumentSheet[] {
  if (!Array.isArray(value)) throw new DocumentToolArgumentError("sheets must be an array.");
  if (value.length > MAX_SHEETS) throw new DocumentToolArgumentError(`sheets may contain at most ${MAX_SHEETS} entries.`);
  return value.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new DocumentToolArgumentError(`sheets[${index}] must be an object.`);
    }
    const sheet = entry as Record<string, unknown>;
    return {
      name: typeof sheet.name === "string" ? sheet.name.slice(0, 31) : `Sheet ${index + 1}`,
      headers: stringArray(sheet.headers ?? [], `sheets[${index}].headers`),
      rows: rows(sheet.rows ?? [], `sheets[${index}].rows`),
    };
  });
}

/** Parses the model's raw Tool arguments; throws a model-visible argument error. */
export function parseDocumentToolArguments(rawArguments: string): {
  format: DocumentFormat;
  filename: string;
  title?: string;
  blocks?: DocumentBlock[];
  sheets?: DocumentSheet[];
  rows?: string[][];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArguments);
  } catch {
    throw new DocumentToolArgumentError("The tool arguments must be valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new DocumentToolArgumentError("The tool arguments must be a JSON object.");
  }
  const args = parsed as Record<string, unknown>;
  const format = args.format;
  if (format !== "docx" && format !== "xlsx" && format !== "csv" && format !== "markdown") {
    throw new DocumentToolArgumentError('format must be one of "docx", "xlsx", "csv" or "markdown".');
  }
  const filename = text(args.filename, "filename").trim();
  if (filename === "") throw new DocumentToolArgumentError("filename must not be empty.");
  const title = args.title === undefined ? undefined : text(args.title, "title");
  if (format === "csv") {
    return { format, filename, title, rows: rows(args.rows ?? [], "rows") };
  }
  if (format === "xlsx") {
    return { format, filename, title, sheets: sheets(args.sheets ?? []) };
  }
  return { format, filename, title, blocks: blocks(args.blocks ?? []) };
}

const TOOL_DESCRIPTION =
  "Create a downloadable document deliverable for the examinee. Returns the generated file's name, size and MIME type. " +
  "Supported formats: docx (blocks: heading/paragraph/table), xlsx (sheets: name/headers/rows), csv (rows), markdown (blocks). " +
  "PDF is not supported. Use the returned file; do not claim a document you did not create with this tool.";

export const CREATE_DOCUMENT_TOOL: ProviderTool = {
  name: "create_document",
  description: TOOL_DESCRIPTION,
  parameters: {
    type: "object",
    additionalProperties: false,
    properties: {
      filename: { type: "string", description: "Base file name without an extension (the format's extension is added)." },
      format: { type: "string", enum: ["docx", "xlsx", "csv", "markdown"], description: "The output format." },
      title: { type: "string", description: "Optional document title." },
      blocks: {
        type: "array",
        description: "DOCX/Markdown content in reading order.",
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["heading", "paragraph", "table"] },
            text: { type: "string" },
            headers: { type: "array", items: { type: "string" } },
            rows: { type: "array", items: { type: "array", items: { type: "string" } } },
          },
          required: ["type"],
        },
      },
      sheets: {
        type: "array",
        description: "XLSX sheets.",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            headers: { type: "array", items: { type: "string" } },
            rows: { type: "array", items: { type: "array", items: { type: "string" } } },
          },
          required: ["name", "headers", "rows"],
        },
      },
      rows: {
        type: "array",
        description: "CSV rows.",
        items: { type: "array", items: { type: "string" } },
      },
    },
    required: ["filename", "format"],
  },
};

/** Content-addressed storage key for a generated document. */
export function generatedArtifactStorageKey(
  organizationId: number,
  sessionId: number,
  contentHash: string,
): string {
  return `org/${organizationId}/sessions/${sessionId}/generated/${contentHash}`;
}

/**
 * Builds the Files Out toolkit for one Turn: the Tool definition, the executor
 * that stages Artifacts, and the drain used by the engine after the Turn.
 */
export function createDocumentToolkit(options: DocumentToolkitOptions): DocumentToolkit {
  const pending: PendingGeneratedArtifact[] = [];
  const maxDocuments = options.maxDocumentsPerTurn ?? 3;
  const allowedFormats = options.allowedFormats ?? (Object.keys(DOCUMENT_FORMATS) as DocumentFormat[]);
  // The Question's allowed formats bound the Tool the model sees and the executor:
  // a disallowed format is refused by the runtime, not merely hidden (#324).
  const tool: ProviderTool = {
    ...CREATE_DOCUMENT_TOOL,
    parameters: {
      ...CREATE_DOCUMENT_TOOL.parameters,
      properties: {
        ...(CREATE_DOCUMENT_TOOL.parameters.properties as Record<string, unknown>),
        format: {
          ...((CREATE_DOCUMENT_TOOL.parameters.properties as Record<string, Record<string, unknown>>).format ?? {}),
          enum: allowedFormats,
        },
      },
    },
  };

  const execute: ToolExecutor = async (call) => {
    try {
      if (pending.length >= maxDocuments) {
        throw new DocumentToolArgumentError(
          `This Turn may generate at most ${maxDocuments} documents; explain the result instead.`,
        );
      }
      if (call.name !== tool.name) {
        throw new DocumentToolArgumentError(`Unknown tool "${call.name}".`);
      }
      const parsed = parseDocumentToolArguments(call.arguments);
      if (!allowedFormats.includes(parsed.format)) {
        throw new DocumentToolArgumentError(
          `This Question allows only ${allowedFormats.map((format) => DOCUMENT_FORMATS[format].label).join(", ")} in the deliverable.`,
        );
      }
      const document = buildDocument(parsed);
      if (options.maxBytes !== undefined && document.bytes.byteLength > options.maxBytes) {
        throw new DocumentToolArgumentError(
          `This Question allows files up to ${options.maxBytes} bytes; the requested file is ${document.bytes.byteLength} bytes.`,
        );
      }
      const contentHash = sha256Bytes(document.bytes);
      const storageKey = generatedArtifactStorageKey(options.organizationId, options.sessionId, contentHash);
      await options.storage.putObject(storageKey, document.bytes, document.mimeType);
      // The generated document is extracted once, exactly like an uploaded
      // document, so a Submission that attaches it can be judged from its content
      // (ADR-0036). A builder output is always a valid document; a failure here
      // leaves the text null rather than failing the Agent's Turn.
      let extractedText: string | null = null;
      let extractionJson: string | null = null;
      if (options.extraction) {
        try {
          const result = await options.extraction.extract({
            bytes: document.bytes,
            mimeType: document.mimeType,
            filename: document.filename,
          });
          if (result.ok) {
            extractedText = result.document.text;
            extractionJson = JSON.stringify({
              extractor: result.document.metadata.extractor,
              extractorVersion: result.document.metadata.extractorVersion,
              format: result.document.metadata.format,
              pageCount: result.document.metadata.pageCount,
              sheetCount: result.document.metadata.sheetCount,
              characterCount: result.document.metadata.characterCount,
              originalCharacterCount: result.document.metadata.originalCharacterCount,
              truncated: result.document.metadata.truncated,
              warnings: [...result.document.metadata.warnings],
              durationMs: result.document.metadata.durationMs,
            });
          }
        } catch {
          extractedText = null;
          extractionJson = null;
        }
      }
      pending.push({
        filename: document.filename,
        mimeType: document.mimeType,
        sizeBytes: document.bytes.byteLength,
        contentHash,
        storageKey,
        scanStatus: "clean",
        toolCallId: call.id || null,
        toolName: tool.name,
        extractedText,
        extractionJson,
      });
      return JSON.stringify({
        ok: true,
        filename: document.filename,
        mimeType: document.mimeType,
        sizeBytes: document.bytes.byteLength,
        format: DOCUMENT_FORMATS[document.format].label,
        note: "The file is attached to this Turn as a downloadable Artifact.",
      });
    } catch (error) {
      // A builder or argument failure is thrown so the adapter records a failed
      // `tool_result` and feeds the reason back to the model: a failure is never
      // a silent crash or a fabricated success (ADR-0032).
      throw error instanceof Error ? error : new DocumentToolArgumentError(String(error));
    }
  };

  return {
    tool,
    execute,
    pendingArtifacts: () => [...pending],
  };
}
