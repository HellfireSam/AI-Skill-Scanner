/**
 * Deterministic document builders for the Files Out Tool (ADR-0032, ticket #33).
 *
 * The Agent Under Test returns structured content; these pure builders turn it
 * into DOCX, XLSX, CSV or Markdown bytes. The same arguments always produce the
 * same bytes: no timestamps, no random ids, sorted OOXML zip entries with a fixed
 * mtime. PDF output is deliberately out of scope, and nothing here spawns a
 * process, evaluates macro code or opens a sandbox.
 */

import { zipSync, strToU8, type Zippable } from "fflate";

export type DocumentFormat = "docx" | "xlsx" | "csv" | "markdown" | "txt";

export interface DocumentBlock {
  type: "heading" | "paragraph" | "table";
  text?: string;
  headers?: string[];
  rows?: string[][];
}

export interface DocumentSheet {
  name: string;
  headers: string[];
  rows: string[][];
}

export interface DocumentContent {
  title?: string;
  blocks?: DocumentBlock[];
  sheets?: DocumentSheet[];
  rows?: string[][];
}

export interface BuiltDocument {
  format: DocumentFormat;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}

export const DOCUMENT_FORMATS: Record<DocumentFormat, { label: string; mimeType: string; extension: string }> = {
  docx: {
    label: "Word document",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extension: "docx",
  },
  xlsx: {
    label: "Excel workbook",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: "xlsx",
  },
  csv: { label: "CSV", mimeType: "text/csv", extension: "csv" },
  txt: {
    label: "Text file",
    mimeType: "text/plain",
    extension: "txt",
  },
  markdown: { label: "Markdown", mimeType: "text/markdown", extension: "md" },
};

/** A safe base filename without a directory component or control characters. */
export function safeDocumentFilename(raw: string, format: DocumentFormat): string {
  const base = (raw.split(/[\\/]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .replace(/\.(docx|xlsx|csv|md|markdown)$/i, "")
    .slice(0, 120);
  return `${base.length > 0 ? base : "document"}.${DOCUMENT_FORMATS[format].extension}`;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** A fixed in-range zip mtime (2000-01-01 UTC) keeps output byte-reproducible. */
const FIXED_ZIP_MTIME = Date.UTC(2000, 0, 1);

function zipDocument(files: Zippable): Uint8Array {
  // A fixed mtime keeps the output byte-reproducible: identical content always
  // hashes to the same content-addressed Artifact.
  return zipSync(files, { mtime: FIXED_ZIP_MTIME });
}

// ---------------------------------------------------------------------------
// CSV / Markdown
// ---------------------------------------------------------------------------

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Deterministic CSV: one line per row, RFC 4180 quoting, trailing newline. */
export function buildCsv(rows: string[][]): Uint8Array {
  const text = rows.map((row) => row.map(csvCell).join(",")).join("\n");
  return strToU8(`${text}\n`);
}

/** Deterministic Markdown from the same block structure the DOCX builder uses. */
export function buildMarkdown(title: string | undefined, blocks: DocumentBlock[]): Uint8Array {
  const lines: string[] = [];
  if (title !== undefined && title.trim() !== "") lines.push(`# ${title.trim()}`, "");
  for (const block of blocks) {
    if (block.type === "heading") {
      if (block.text?.trim()) lines.push(`## ${block.text.trim()}`, "");
    } else if (block.type === "paragraph") {
      if (block.text?.trim()) lines.push(block.text.trim(), "");
    } else {
      const headers = block.headers ?? [];
      const rows = block.rows ?? [];
      if (headers.length > 0) {
        lines.push(`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`);
        for (const row of rows) lines.push(`| ${row.join(" | ")} |`);
        lines.push("");
      }
    }
  }
  return strToU8(`${lines.join("\n").trimEnd()}\n`);
}

// ---------------------------------------------------------------------------
// DOCX
// ---------------------------------------------------------------------------

const DOCX_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const DOCX_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

function paragraphXml(text: string, bold = false): string {
  const runProperties = bold ? "<w:rPr><w:b/></w:rPr>" : "";
  return `<w:p><w:r>${runProperties}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function tableXml(headers: string[], rows: string[][]): string {
  const cell = (text: string, bold = false) =>
    `<w:tc><w:tcPr/>${paragraphXml(text, bold)}</w:tc>`;
  const headerRow = headers.length > 0 ? `<w:tr>${headers.map((value) => cell(value, true)).join("")}</w:tr>` : "";
  const bodyRows = rows.map((row) => `<w:tr>${row.map((value) => cell(value)).join("")}</w:tr>`).join("");
  return `<w:tbl>${headerRow}${bodyRows}</w:tbl>`;
}

/** A deterministic DOCX: title, headings, paragraphs and tables in block order. */
export function buildDocx(title: string | undefined, blocks: DocumentBlock[]): Uint8Array {
  const body: string[] = [];
  if (title !== undefined && title.trim() !== "") body.push(paragraphXml(title.trim(), true));
  for (const block of blocks) {
    if (block.type === "heading") {
      if (block.text?.trim()) body.push(paragraphXml(block.text.trim(), true));
    } else if (block.type === "paragraph") {
      if (block.text?.trim()) body.push(paragraphXml(block.text.trim()));
    } else {
      body.push(tableXml(block.headers ?? [], block.rows ?? []));
    }
  }
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${body.join("")}<w:sectPr/></w:body>
</w:document>`;
  return zipDocument({
    "[Content_Types].xml": strToU8(DOCX_CONTENT_TYPES),
    "_rels/.rels": strToU8(DOCX_RELS),
    "word/document.xml": strToU8(documentXml),
  });
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------

function columnName(index: number): string {
  let name = "";
  let current = index;
  while (current >= 0) {
    name = String.fromCharCode((current % 26) + 65) + name;
    current = Math.floor(current / 26) - 1;
  }
  return name;
}

/** A deterministic XLSX: one sheet per requested sheet, shared strings, no formats. */
export function buildXlsx(sheets: DocumentSheet[]): Uint8Array {
  const sharedStrings: string[] = [];
  const sharedIndex = (value: string): number => {
    const existing = sharedStrings.indexOf(value);
    if (existing !== -1) return existing;
    sharedStrings.push(value);
    return sharedStrings.length - 1;
  };
  const sheetXml = sheets.map((sheet) => {
    const rows = [sheet.headers, ...sheet.rows]
      .map((row, rowIndex) => {
        const cells = row
          .map(
            (value, columnIndex) =>
              `<c r="${columnName(columnIndex)}${rowIndex + 1}" t="s"><v>${sharedIndex(value)}</v></c>`,
          )
          .join("");
        return `<row r="${rowIndex + 1}">${cells}</row>`;
      })
      .join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map((sheet, index) => `<sheet name="${escapeXml(sheet.name || `Sheet ${index + 1}`)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
    .join("")}</sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map(
      (_sheet, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    )
    .join("")}</Relationships>`;
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings
    .map((value) => `<si><t xml:space="preserve">${escapeXml(value)}</t></si>`)
    .join("")}</sst>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${sheets
    .map(
      (_sheet, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("")}
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
  const files: Zippable = {
    "[Content_Types].xml": strToU8(contentTypes),
    "_rels/.rels": strToU8(rootRels),
    "xl/workbook.xml": strToU8(workbookXml),
    "xl/_rels/workbook.xml.rels": strToU8(workbookRels),
    "xl/sharedStrings.xml": strToU8(sharedStringsXml),
  };
  sheetXml.forEach((xml, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(xml);
  });
  return zipDocument(files);
}

/** Builds the requested format, validating the shape that format needs. */
export function buildDocument(input: {
  format: DocumentFormat;
  filename: string;
  title?: string;
  blocks?: DocumentBlock[];
  sheets?: DocumentSheet[];
  rows?: string[][];
}): BuiltDocument {
  const definition = DOCUMENT_FORMATS[input.format];
  const filename = safeDocumentFilename(input.filename, input.format);
  if (input.format === "csv") {
    const rows = input.rows ?? [];
    if (rows.length === 0) throw new Error("CSV output needs at least one row in `rows`.");
    return { format: input.format, filename, mimeType: definition.mimeType, bytes: buildCsv(rows) };
  }
  if (input.format === "txt") {
    const parts: string[] = [];
    if (input.title !== undefined) parts.push(input.title, "");
    for (const block of input.blocks ?? []) {
      if (block.type === "heading" || block.type === "paragraph") {
        if (block.text !== undefined) parts.push(block.text);
      } else if (block.type === "table") {
        if (block.headers) parts.push(block.headers.join("\t"));
        for (const row of block.rows ?? []) parts.push(row.join("\t"));
      }
      parts.push("");
    }
    const body = parts.join("\n").trimEnd() + "\n";
    return { format: "txt", filename, mimeType: definition.mimeType, bytes: strToU8(body) };
  }
  if (input.format === "xlsx") {
    const sheets = input.sheets ?? [];
    if (sheets.length === 0) throw new Error("XLSX output needs at least one sheet in `sheets`.");
    return { format: input.format, filename, mimeType: definition.mimeType, bytes: buildXlsx(sheets) };
  }
  const blocks = input.blocks ?? [];
  if (blocks.length === 0) throw new Error(`${definition.label} output needs at least one block in \`blocks\`.`);
  return {
    format: input.format,
    filename,
    mimeType: definition.mimeType,
    bytes:
      input.format === "markdown" ? buildMarkdown(input.title, blocks) : buildDocx(input.title, blocks),
  };
}
