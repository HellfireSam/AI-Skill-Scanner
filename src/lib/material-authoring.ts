/**
 * Authored text Materials (`docs/specs/materials-as-files.md`, issue #285).
 *
 * A text Material authored in the Question tab is a real file: the author picks a
 * file name with a `.txt`, `.md` or `.csv` extension and types the content, and the
 * server stores it as an immutable Question Asset through the same scan and
 * extraction pipeline as an upload. These are the client-safe rules the editor and
 * the provisioning service share, so a name the form accepts is a name the route
 * accepts. Nothing here touches the database, storage or Next.js, so the same code
 * runs in the browser and in the test suite.
 */

import { artifactMimeTypeForFilename } from "./artifact-validation";

/** The file types a text Material may be authored as. */
export type AuthoredTextMaterialFileType = "txt" | "md" | "csv";

export const AUTHORED_TEXT_MATERIAL_FILE_TYPES: readonly AuthoredTextMaterialFileType[] = ["txt", "md", "csv"];

/** The File type select's options, in reading order. */
export const AUTHORED_TEXT_MATERIAL_FILE_TYPE_OPTIONS: readonly {
  value: AuthoredTextMaterialFileType;
  label: string;
}[] = [
  { value: "txt", label: "Plain text (.txt)" },
  { value: "md", label: "Markdown (.md)" },
  { value: "csv", label: "Comma-separated (.csv)" },
];

export const AUTHORED_TEXT_MATERIAL_MAX_FILENAME_LENGTH = 200;

/** The file type a file name's extension declares, or null for anything else. */
export function authoredTextMaterialFileType(filename: string): AuthoredTextMaterialFileType | null {
  const extension = /\.([A-Za-z0-9]+)$/.exec(filename.trim())?.[1]?.toLowerCase();
  return extension === "txt" || extension === "md" || extension === "csv" ? extension : null;
}

/**
 * The MIME type a validated authored file name declares, or null when the
 * extension is not one of the three text types. The upload pipeline resolves the
 * same value from the extension; this helper exists so the service and the tests
 * cannot disagree with it.
 */
export function authoredTextMaterialMimeType(filename: string): string | null {
  if (authoredTextMaterialFileType(filename) === null) return null;
  return artifactMimeTypeForFilename(filename);
}

/**
 * One authored file name's error, or null when the route will accept it.
 *
 * The rules match the upload pipeline's `safeArtifactFilename` expectations: a
 * plain file name (no path separators, no control characters, at most 200
 * characters) with one of the three text extensions. A name is stored verbatim, so
 * surrounding whitespace is refused rather than silently trimmed.
 */
export function authoredTextMaterialFilenameError(
  filename: string,
  expectedType?: AuthoredTextMaterialFileType,
): string | null {
  if (filename.trim() === "") return "Enter a file name for the text material.";
  if (filename !== filename.trim()) return "The file name cannot start or end with a space.";
  if (filename.length > AUTHORED_TEXT_MATERIAL_MAX_FILENAME_LENGTH) {
    return `The file name is ${filename.length} characters; use ${AUTHORED_TEXT_MATERIAL_MAX_FILENAME_LENGTH} or fewer.`;
  }
  if (filename === "." || filename === "..") return 'The file name must be a name such as "notes.md".';
  if (/[/\\]/.test(filename)) return 'The file name cannot contain "/" or "\\".';
  if (/[\u0000-\u001f\u007f]/.test(filename)) return "The file name cannot contain control characters.";
  const fileType = authoredTextMaterialFileType(filename);
  if (fileType === null) return "The file name must end with .txt, .md or .csv.";
  if (expectedType !== undefined && fileType !== expectedType) {
    return `The file name must end with .${expectedType} for the selected file type.`;
  }
  const stem = filename.slice(0, filename.length - fileType.length - 1).trim();
  if (stem === "") return "Enter a file name before the extension, for example notes.md.";
  return null;
}

/**
 * Replaces a file name's extension with `fileType`, so the File type select can
 * steer the name without destroying the stem the author typed. An empty or
 * extension-only name falls back to `material`.
 */
export function replaceAuthoredTextMaterialExtension(
  filename: string,
  fileType: AuthoredTextMaterialFileType,
): string {
  const stem = filename
    .trim()
    .replace(/\.[^./\\]*$/, "")
    .trim();
  const base = stem === "" || stem === "." || stem === ".." ? "material" : stem;
  return `${base}.${fileType}`;
}

/**
 * A usable default Title from a file name (`utilisation-brief.md` → `Utilisation
 * Brief`), matching how the Materials plate names a file. The title is the
 * `{{<title>}}` identifier, so the editor still runs it through the shared title
 * rules before saving.
 */
export function authoredTextMaterialTitleFromFilename(filename: string): string {
  const stem = filename
    .trim()
    .replace(/\.[^./\\]*$/, "");
  const words = stem.split(/[\s_-]+/).filter((word) => word !== "");
  if (words.length === 0) return "Material";
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

/**
 * A safe authored file name for a legacy text Material being converted on save
 * (#291): the item keeps its title (a template identifier) and gains a file name
 * derived from it, so the file-only model can represent the same content. The
 * result always has one of the three text extensions and never contains a path
 * separator; the caller makes it unique against the Question's existing Assets.
 */
export function authoredTextMaterialFilenameFromTitle(
  title: string,
  fileType: AuthoredTextMaterialFileType = "md",
): string {
  const stem = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  const base = stem === "" ? "material" : stem.slice(0, AUTHORED_TEXT_MATERIAL_MAX_FILENAME_LENGTH - 4);
  return `${base}.${fileType}`;
}
