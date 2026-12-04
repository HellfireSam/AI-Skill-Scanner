/**
 * Shared text normalisation for the extraction adapters (ADR-0029).
 *
 * One implementation for every adapter so a DOCX paragraph, an XLSX row and a
 * pasted TXT file are tidied the same way: BOM removed where relevant, CRLF
 * normalised, trailing whitespace stripped, long blank runs collapsed.
 */

/** Normalises already-decoded free text. */
export function tidyExtractedText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Normalises an ordered list of extracted lines (paragraphs, rows, blocks). */
export function tidyExtractedLines(lines: string[]): string {
  return tidyExtractedText(lines.join("\n"));
}
