/**
 * Local OOXML (DOCX/XLSX) text extraction (ADR-0029).
 *
 * Office files are ZIP containers of XML. This module reads the zip with
 * `fflate` and pulls text out of the standard parts — `word/document.xml` for
 * DOCX and `xl/workbook.xml` + `xl/worksheets/*` + `xl/sharedStrings.xml` for
 * XLSX — without executing macros, spawning a process or opening a sandbox.
 *
 * It is a text extractor, not a renderer: it keeps paragraph/row order and sheet
 * names, ignores styling, and never evaluates formulas (a formula's cached
 * `<v>` value is what an earlier application computed).
 */

import { strFromU8, unzipSync } from "fflate";
import { tidyExtractedLines } from "./text";
import { ExtractionError } from "./types";

export interface OfficeExtraction {
  text: string;
  pageCount?: number;
  sheetCount?: number;
  warnings: string[];
}

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Decodes the five XML entities and numeric character references. */
export function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return XML_ENTITIES[entity] ?? match;
  });
}

function readEntry(entries: Record<string, Uint8Array>, name: string): string | null {
  const entry = entries[name];
  return entry === undefined ? null : strFromU8(entry);
}

function unzip(bytes: Uint8Array, label: string): Record<string, Uint8Array> {
  try {
    return unzipSync(bytes);
  } catch (error) {
    throw new ExtractionError(
      "extraction_failed",
      `The ${label} file is not a readable Office document (${error instanceof Error ? error.message : String(error)}).`,
    );
  }
}

// ---------------------------------------------------------------------------
// DOCX
// ---------------------------------------------------------------------------

/**
 * Extracts DOCX body text. Paragraphs become lines, tabs/line breaks keep their
 * meaning, table cells are tab-separated and table rows are lines. Field
 * instruction text (e.g. `MERGEFIELD`) is dropped.
 */
export function extractDocxText(bytes: Uint8Array): OfficeExtraction {
  const entries = unzip(bytes, "DOCX");
  const documentXml = readEntry(entries, "word/document.xml");
  if (documentXml === null) {
    throw new ExtractionError("extraction_failed", "The DOCX file has no word/document.xml part.");
  }
  const withoutFieldCodes = documentXml.replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, "");
  const withStructure = withoutFieldCodes
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:br\b[^>]*\/>/g, "\n")
    .replace(/<\/w:tc>/g, "\t")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:p>/g, "\n");
  const text = tidyExtractedLines(decodeXmlEntities(withStructure.replace(/<[^>]+>/g, "")).split(/\r?\n/));
  return { text, warnings: [] };
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------

interface WorkbookSheet {
  name: string;
  relationshipId: string | null;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(tag);
  return match ? decodeXmlEntities(match[1]) : null;
}

function parseWorkbookSheets(xml: string): WorkbookSheet[] {
  const sheets: WorkbookSheet[] = [];
  for (const match of xml.matchAll(/<sheet\b[^>]*>/g)) {
    const tag = match[0];
    const name = attribute(tag, "name");
    if (name === null) continue;
    sheets.push({ name, relationshipId: attribute(tag, "r:id") });
  }
  return sheets;
}

function parseRelationships(xml: string): Map<string, string> {
  const relations = new Map<string, string>();
  for (const match of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = match[0];
    const id = attribute(tag, "Id");
    const target = attribute(tag, "Target");
    if (id !== null && target !== null) relations.set(id, target);
  }
  return relations;
}

/** Resolves a relationship target against the `xl/` package root. */
function sheetEntryName(target: string): string {
  const normalised = target.replace(/^\/+/, "");
  return normalised.startsWith("xl/") ? normalised : `xl/${normalised}`;
}

function parseSharedStrings(xml: string | null): string[] {
  if (xml === null) return [];
  const strings: string[] = [];
  for (const match of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    const parts: string[] = [];
    for (const textMatch of match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
      parts.push(decodeXmlEntities(textMatch[1]));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function parseSheetRows(xml: string, sharedStrings: string[]): string[] {
  const rows: string[] = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const type = attribute(attrs, "t");
      let value = "";
      if (type === "inlineStr") {
        for (const textMatch of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) {
          value += decodeXmlEntities(textMatch[1]);
        }
      } else {
        const valueMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body);
        if (valueMatch) {
          const raw = decodeXmlEntities(valueMatch[1]);
          value = type === "s" ? (sharedStrings[Number(raw)] ?? "") : raw;
        }
      }
      if (value.trim() !== "") cells.push(value.trim());
    }
    const line = cells.join("\t").replace(/\t+$/, "");
    if (line.trim() !== "") rows.push(line);
  }
  return rows;
}

/** Extracts every sheet as `--- Sheet: <name> ---` followed by its rows. */
export function extractXlsxText(bytes: Uint8Array): OfficeExtraction {
  const entries = unzip(bytes, "XLSX");
  const workbookXml = readEntry(entries, "xl/workbook.xml");
  if (workbookXml === null) {
    throw new ExtractionError("extraction_failed", "The XLSX file has no xl/workbook.xml part.");
  }
  const sheets = parseWorkbookSheets(workbookXml);
  if (sheets.length === 0) {
    throw new ExtractionError("extraction_failed", "The XLSX file declares no sheets.");
  }
  const relationships = parseRelationships(
    readEntry(entries, "xl/_rels/workbook.xml.rels") ?? "",
  );
  const sharedStrings = parseSharedStrings(readEntry(entries, "xl/sharedStrings.xml"));
  const warnings: string[] = [];
  const blocks: string[] = [];
  let extractedSheets = 0;
  for (const sheet of sheets) {
    const target = sheet.relationshipId !== null ? relationships.get(sheet.relationshipId) : undefined;
    if (target === undefined) {
      warnings.push(`sheet "${sheet.name}" has no resolvable worksheet part.`);
      continue;
    }
    const sheetXml = readEntry(entries, sheetEntryName(target));
    if (sheetXml === null) {
      warnings.push(`sheet "${sheet.name}" worksheet part "${sheetEntryName(target)}" is missing.`);
      continue;
    }
    const rows = parseSheetRows(sheetXml, sharedStrings);
    blocks.push(`--- Sheet: ${sheet.name} ---\n${rows.join("\n")}`.trimEnd());
    extractedSheets += 1;
  }
  if (extractedSheets === 0) {
    throw new ExtractionError("extraction_failed", "No XLSX worksheet could be read.");
  }
  return { text: tidyExtractedLines(blocks.join("\n\n").split("\n")), sheetCount: sheets.length, warnings };
}
