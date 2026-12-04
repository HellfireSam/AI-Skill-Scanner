/**
 * Generates the committed extraction fixture files (ADR-0029, ticket #32).
 *
 * Run with: npm run fixtures:extraction
 *
 * The suite reads committed bytes, so CI never regenerates them. This script is
 * deliberately dependency-free apart from `fflate` (already a dependency of the
 * extraction adapters): DOCX/XLSX are written as standard OOXML packages and the
 * PDFs are minimal, valid PDF 1.4 documents, so the extractors are exercised
 * against real file formats rather than hand-crafted strings.
 */

import fs from "node:fs";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";

const OUT_DIR = path.join(process.cwd(), "data", "extraction-fixtures");
/** A fixed in-range zip mtime keeps the committed fixtures byte-reproducible. */
const FIXED_ZIP_MTIME = Date.UTC(2000, 0, 1);

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/**
 * Writes a minimal, valid PDF with one Helvetica text line per page. With
 * `withText: false` the pages paint only a rectangle, which is how an
 * image-only/scanned PDF looks to a text extractor.
 */
function makePdf(pages: string[], options: { withText: boolean }): Uint8Array {
  if (!options.withText) {
    // A scanned page must not contain a text-showing operator at all. Object
    // numbering: catalog 1, pages 2, pages 3..(2+n), contents (3+n)..(2+2n).
    const pageCount = pages.length;
    const firstContentObject = 3 + pageCount;
    const kids = Array.from({ length: pageCount }, (_value, index) => `${3 + index} 0 R`).join(" ");
    const pageObjects = pages.map(
      (_page, index) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents ${firstContentObject + index} 0 R >>`,
    );
    const contentObjects = pages.map(() => streamObject("0.9 g 72 720 468 36 re f"));
    return assemblePdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`,
      ...pageObjects,
      ...contentObjects,
    ]);
  }

  const pageCount = pages.length;
  const firstPageObject = 3;
  const firstContentObject = firstPageObject + pageCount;
  const fontObject = firstContentObject + pageCount;
  const kids = Array.from({ length: pageCount }, (_value, index) => `${firstPageObject + index} 0 R`).join(" ");
  const pageObjects: string[] = [];
  const contentObjects: string[] = [];
  pages.forEach((page, index) => {
    const pageObject = firstPageObject + index;
    const contentObject = firstContentObject + index;
    pageObjects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObject} 0 R >> >> /Contents ${contentObject} 0 R >>`,
    );
    contentObjects.push(
      `<< /Length ${Buffer.byteLength(`BT\n/F1 14 Tf\n72 720 Td\n(${escapePdfText(page)}) Tj\nET`, "latin1")} >>\nstream\nBT\n/F1 14 Tf\n72 720 Td\n(${escapePdfText(page)}) Tj\nET\nendstream`,
    );
  });
  return assemblePdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`,
    ...pageObjects,
    ...contentObjects,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ]);
}

/** A PDF stream object; `/Length` must be the exact stream byte count. */
function streamObject(content: string): string {
  return `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`;
}

function assemblePdf(objects: string[]): Uint8Array {
  const header = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
  const chunks: string[] = [header];
  const offsets: number[] = [];
  let length = Buffer.byteLength(header, "latin1");
  objects.forEach((object, index) => {
    offsets.push(length);
    const body = `${index + 1} 0 obj\n${object}\nendobj\n`;
    chunks.push(body);
    length += Buffer.byteLength(body, "latin1");
  });
  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(xref, trailer);
  return new Uint8Array(Buffer.from(chunks.join(""), "latin1"));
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

function makeDocx(paragraphs: string[]): Uint8Array {
  const body = paragraphs
    .map((paragraph) => `<w:p><w:r><w:t xml:space="preserve">${paragraph}</w:t></w:r></w:p>`)
    .join("");
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${body}<w:sectPr/></w:body>
</w:document>`;
  // `mtime: 0` keeps the committed fixture bytes reproducible: the generator can
  // be re-run without dirtying the tree.
  return zipSync(
    {
      "[Content_Types].xml": strToU8(DOCX_CONTENT_TYPES),
      "_rels/.rels": strToU8(DOCX_RELS),
      "word/document.xml": strToU8(documentXml),
    },
    { mtime: FIXED_ZIP_MTIME },
  );
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------

interface SheetFixture {
  name: string;
  /** Rows of cell values; numbers are written as numeric cells, strings as shared strings. */
  rows: Array<Array<string | number>>;
}

function makeXlsx(sheets: SheetFixture[]): Uint8Array {
  const sharedStrings: string[] = [];
  const sharedIndex = (value: string): number => {
    const existing = sharedStrings.indexOf(value);
    if (existing !== -1) return existing;
    sharedStrings.push(value);
    return sharedStrings.length - 1;
  };
  const columnName = (index: number): string => {
    let name = "";
    let current = index;
    while (current >= 0) {
      name = String.fromCharCode((current % 26) + 65) + name;
      current = Math.floor(current / 26) - 1;
    }
    return name;
  };

  const sheetXml = sheets.map((sheet) => {
    const rows = sheet.rows
      .map((row, rowIndex) => {
        const cells = row
          .map((value, columnIndex) => {
            const reference = `${columnName(columnIndex)}${rowIndex + 1}`;
            if (typeof value === "number") return `<c r="${reference}"><v>${value}</v></c>`;
            return `<c r="${reference}" t="s"><v>${sharedIndex(value)}</v></c>`;
          })
          .join("");
        return `<row r="${rowIndex + 1}">${cells}</row>`;
      })
      .join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  });

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map((sheet, index) => `<sheet name="${sheet.name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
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
    .map((value) => `<si><t xml:space="preserve">${value}</t></si>`)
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

  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(contentTypes),
    "_rels/.rels": strToU8(rootRels),
    "xl/workbook.xml": strToU8(workbookXml),
    "xl/_rels/workbook.xml.rels": strToU8(workbookRels),
    "xl/sharedStrings.xml": strToU8(sharedStringsXml),
  };
  sheetXml.forEach((xml, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(xml);
  });
  return zipSync(files, { mtime: FIXED_ZIP_MTIME });
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

function write(name: string, bytes: Uint8Array | string): void {
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, typeof bytes === "string" ? bytes : bytes);
  console.log(`  wrote ${name} (${fs.statSync(file).size} bytes)`);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
console.log(`Generating extraction fixtures in ${path.relative(process.cwd(), OUT_DIR)}`);

write(
  "sample.pdf",
  makePdf(
    [
      "Northwind renewal brief.",
      "The customer renewed the contract for twelve months.",
    ],
    { withText: true },
  ),
);
write(
  "scanned.pdf",
  makePdf(["scanned page one", "scanned page two"], { withText: false }),
);
write(
  "sample.docx",
  makeDocx([
    "Quarterly renewal brief",
    "The customer renewed the contract for twelve months.",
    "Risks: delayed onboarding and a pending security review.",
    "Next step: schedule the executive readout.",
  ]),
);
write(
  "sample.xlsx",
  makeXlsx([
    {
      name: "Budget",
      rows: [
        ["Item", "Q1", "Q2"],
        ["Licences", 12000, 13500],
        ["Services", 8000, 8200],
      ],
    },
    {
      name: "Notes",
      rows: [["Note", "Renewal is conditional on the security review."]],
    },
  ]),
);
write("sample.csv", "name,amount,status\nlicences,12000,renewed\nservices,8000,pending\n");
write("sample.tsv", "name\tamount\tstatus\nlicences\t12000\trenewed\nservices\t8000\tpending\n");
write("sample.txt", "A plain text document with two lines.\nThe second line mentions the renewal.\n");
write("sample.md", "# Renewal notes\n\n- Contract renewed for twelve months.\n- Security review still pending.\n");
write("sample.json", JSON.stringify({ account: "Northwind", renewed: true, months: 12 }, null, 2) + "\n");
write("empty.txt", "   \n\n\t\n");
write("corrupt.docx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00]));
write("not-an-office.bin", new Uint8Array(64).fill(0x41));

console.log("Done.");
