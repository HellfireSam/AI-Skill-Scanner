/**
 * Artifact upload validation.
 *
 * Accepted kinds are PDF, DOCX, XLSX, CSV, TXT, MD, JSON, PNG and JPEG. A file is
 * accepted only when its extension, its browser-declared MIME type and its magic
 * bytes agree, and it is not larger than the Harness Profile's `maxFileBytes`.
 * This is the deterministic validation seam; the malware scan happens after it.
 */

import type { SessionEngineErrorCode } from "./engine/types";

export type ArtifactSniffKind = "pdf" | "zip" | "text" | "png" | "jpeg";

export interface AcceptedArtifactType {
  mimeType: string;
  extensions: string[];
  sniff: ArtifactSniffKind;
  label: string;
}

export const ACCEPTED_ARTIFACT_TYPES: AcceptedArtifactType[] = [
  { mimeType: "application/pdf", extensions: ["pdf"], sniff: "pdf", label: "PDF" },
  {
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extensions: ["docx"],
    sniff: "zip",
    label: "Word document",
  },
  {
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extensions: ["xlsx"],
    sniff: "zip",
    label: "Excel workbook",
  },
  { mimeType: "text/csv", extensions: ["csv"], sniff: "text", label: "CSV" },
  { mimeType: "text/plain", extensions: ["txt"], sniff: "text", label: "Text" },
  { mimeType: "text/markdown", extensions: ["md", "markdown"], sniff: "text", label: "Markdown" },
  { mimeType: "application/json", extensions: ["json"], sniff: "text", label: "JSON" },
  { mimeType: "image/png", extensions: ["png"], sniff: "png", label: "PNG image" },
  { mimeType: "image/jpeg", extensions: ["jpg", "jpeg"], sniff: "jpeg", label: "JPEG image" },
];

export const ACCEPTED_ARTIFACT_LABEL = ACCEPTED_ARTIFACT_TYPES.map((type) => type.label).join(", ");

/** The declared MIME type for a filename's extension, or null when unsupported. */
export function artifactMimeTypeForFilename(filename: string): string | null {
  const extension = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  for (const type of ACCEPTED_ARTIFACT_TYPES) {
    if (type.extensions.includes(extension)) return type.mimeType;
  }
  return null;
}

export type ArtifactValidationErrorCode = Extract<
  SessionEngineErrorCode,
  "ARTIFACT_TYPE_REJECTED" | "ARTIFACT_TOO_LARGE"
>;

export type ArtifactValidation =
  | { ok: true; filename: string; mimeType: string; label: string }
  | { ok: false; code: ArtifactValidationErrorCode; message: string };

/** Removes path components and control characters; caps the name length. */
export function safeArtifactFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
  return cleaned.length > 0 ? cleaned : "attachment";
}

function extensionOf(filename: string): string {
  const index = filename.lastIndexOf(".");
  return index < 0 ? "" : filename.slice(index + 1).toLowerCase();
}

function normaliseDeclaredMime(declared: string): string {
  return (declared.split(";")[0] ?? "").trim().toLowerCase();
}

function startsWithBytes(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function isPdf(bytes: Uint8Array): boolean {
  return startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
}

function isPng(bytes: Uint8Array): boolean {
  return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
}

function isJpeg(bytes: Uint8Array): boolean {
  return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
}

function isZip(bytes: Uint8Array): boolean {
  return startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]);
}

function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.some((value) => value === 0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function sniffMatches(kind: ArtifactSniffKind, bytes: Uint8Array, mimeType: string): boolean {
  switch (kind) {
    case "pdf":
      return isPdf(bytes);
    case "png":
      return isPng(bytes);
    case "jpeg":
      return isJpeg(bytes);
    case "zip":
      return isZip(bytes);
    case "text": {
      if (!isUtf8Text(bytes)) return false;
      if (mimeType === "application/json") {
        try {
          JSON.parse(new TextDecoder("utf-8").decode(bytes));
          return true;
        } catch {
          return false;
        }
      }
      return true;
    }
    default:
      return false;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Validates one upload. `maxBytes` comes from the Question's Harness Profile
 * (defaulting to 10 MiB when a Question has no material).
 */
export function validateArtifactUpload(input: {
  filename: string;
  declaredMimeType: string;
  bytes: Uint8Array;
  maxBytes: number;
}): ArtifactValidation {
  const filename = safeArtifactFilename(input.filename);
  if (input.bytes.length === 0) {
    return { ok: false, code: "ARTIFACT_TYPE_REJECTED", message: "The file is empty." };
  }
  if (input.bytes.length > input.maxBytes) {
    return {
      ok: false,
      code: "ARTIFACT_TOO_LARGE",
      message: `"${filename}" is ${formatBytes(input.bytes.length)}; the limit is ${formatBytes(input.maxBytes)}.`,
    };
  }

  const extension = extensionOf(filename);
  const declared = normaliseDeclaredMime(input.declaredMimeType);
  const GENERIC_MIME = new Set(["", "application/octet-stream", "binary/octet-stream"]);
  const byMime = ACCEPTED_ARTIFACT_TYPES.find((type) => type.mimeType === declared) ?? null;
  const byExtension = ACCEPTED_ARTIFACT_TYPES.find((type) => type.extensions.includes(extension)) ?? null;
  if (declared !== "" && !GENERIC_MIME.has(declared) && !byMime) {
    return {
      ok: false,
      code: "ARTIFACT_TYPE_REJECTED",
      message: `The declared type "${declared}" is not an accepted kind. Accepted kinds: ${ACCEPTED_ARTIFACT_LABEL}.`,
    };
  }
  const resolved = byMime ?? byExtension;
  if (!resolved) {
    return {
      ok: false,
      code: "ARTIFACT_TYPE_REJECTED",
      message: `Unsupported file type. Accepted kinds: ${ACCEPTED_ARTIFACT_LABEL}.`,
    };
  }
  if (!resolved.extensions.includes(extension)) {
    return {
      ok: false,
      code: "ARTIFACT_TYPE_REJECTED",
      message: `"${filename}" does not have a .${resolved.extensions[0]} extension for its declared type.`,
    };
  }
  if (byMime && byExtension && byMime.mimeType !== byExtension.mimeType) {
    return {
      ok: false,
      code: "ARTIFACT_TYPE_REJECTED",
      message: `"${filename}" declares ${byMime.label} but its extension says ${byExtension.label}.`,
    };
  }
  if (!sniffMatches(resolved.sniff, input.bytes, resolved.mimeType)) {
    return {
      ok: false,
      code: "ARTIFACT_TYPE_REJECTED",
      message: `"${filename}" does not look like a valid ${resolved.label} file.`,
    };
  }
  return { ok: true, filename, mimeType: resolved.mimeType, label: resolved.label };
}
