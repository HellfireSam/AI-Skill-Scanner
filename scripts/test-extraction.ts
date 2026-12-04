/**
 * Document extraction port test (ADR-0029, ticket #32).
 *
 * Offline and deterministic: it reads committed fixture bytes, never the network,
 * and proves the port's contract —
 *
 * - PDF text with page markers, DOCX text, XLSX per-sheet text with sheet names,
 *   and UTF-8 pass-through for CSV/TSV/TXT/MD/JSON;
 * - extraction provenance (extractor name/version, page/sheet counts, character
 *   counts, truncation, duration);
 * - a scanned/image-only PDF is rejected as "needs OCR", never silently empty;
 * - unsupported types (including images, which are never extracted), corrupt
 *   documents, empty text, oversized inputs and timeouts fail with the
 *   machine-readable codes;
 * - the deployment limits are validated.
 *
 * Run with: npm run test:extraction
 */

import fs from "node:fs";
import path from "node:path";
import {
  ACCEPTED_DOCUMENT_MIME_TYPES,
  ExtractionConfigError,
  createLocalExtractionPort,
  formatForMimeType,
  resolveExtractionConfig,
} from "../src/lib/extraction";
import type {
  ExtractionAdapter,
  ExtractionConfig,
  ExtractionResult,
} from "../src/lib/extraction";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

const FIXTURES = path.join(process.cwd(), "data", "extraction-fixtures");

function fixture(name: string): Uint8Array {
  const file = path.join(FIXTURES, name);
  if (!fs.existsSync(file)) {
    throw new Error(`Missing extraction fixture ${name}. Run \`npm run fixtures:extraction\`.`);
  }
  return new Uint8Array(fs.readFileSync(file));
}

function expectOk(result: ExtractionResult, label: string): Extract<ExtractionResult, { ok: true }> {
  if (!result.ok) {
    failed += 1;
    console.error(`  ✗ ${label} — expected success, got ${result.code}: ${result.error}`);
    throw new Error(`${label} did not extract`);
  }
  passed += 1;
  console.log(`  ✓ ${label}`);
  return result;
}

function expectError(
  result: ExtractionResult,
  code: string,
  label: string,
  messageIncludes?: string,
): Extract<ExtractionResult, { ok: false }> {
  if (result.ok) {
    failed += 1;
    console.error(`  ✗ ${label} — expected ${code}, got success`);
    throw new Error(`${label} unexpectedly extracted`);
  }
  assert(result.code === code, label);
  if (messageIncludes !== undefined) {
    assert(result.error.includes(messageIncludes), `${label} — the message explains why`);
  }
  return result;
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function baseConfig(overrides: Partial<ExtractionConfig> = {}): ExtractionConfig {
  return { maxCharacters: 120_000, timeoutMs: 10_000, maxBytes: 10 * 1024 * 1024, ...overrides };
}

async function testPdf(): Promise<void> {
  console.log("PDF extraction");
  const port = createLocalExtractionPort({ config: baseConfig() });
  const extracted = expectOk(
    await port.extract({ bytes: fixture("sample.pdf"), mimeType: "application/pdf", filename: "sample.pdf" }),
    "a text PDF extracts",
  );
  const { text, metadata } = extracted.document;
  assert(text.includes("--- Page 1 ---") && text.includes("--- Page 2 ---"), "the extracted text carries page markers");
  assert(text.includes("Northwind renewal brief."), "page one text is extracted");
  assert(
    text.includes("The customer renewed the contract for twelve months."),
    "page two text is extracted",
  );
  assert(metadata.format === "pdf" && metadata.pageCount === 2, "provenance records the format and page count");
  assert(
    metadata.extractor === "unpdf-pdfjs" && metadata.extractorVersion.startsWith("unpdf@"),
    "provenance records the extractor and its version",
  );
  assert(metadata.characterCount === text.length && metadata.truncated === false, "provenance records the character count");
  assert(metadata.originalBytes > 0 && metadata.durationMs >= 0, "provenance records the input size and duration");
}

async function testScannedPdf(): Promise<void> {
  console.log("Scanned PDF rejection");
  const port = createLocalExtractionPort({ config: baseConfig() });
  const result = expectError(
    await port.extract({ bytes: fixture("scanned.pdf"), mimeType: "application/pdf", filename: "scanned.pdf" }),
    "needs_ocr",
    "an image-only PDF is rejected with an explicit needs-OCR reason",
    "needs OCR",
  );
  assert(result.error.includes("2 pages"), "the needs-OCR reason names the page count");
}

async function testDocx(): Promise<void> {
  console.log("DOCX extraction");
  const port = createLocalExtractionPort({ config: baseConfig() });
  const extracted = expectOk(
    await port.extract({ bytes: fixture("sample.docx"), mimeType: DOCX_MIME, filename: "sample.docx" }),
    "a DOCX document extracts",
  );
  const { text, metadata } = extracted.document;
  assert(text.startsWith("Quarterly renewal brief"), "DOCX paragraphs keep their order");
  assert(text.includes("delayed onboarding and a pending security review"), "DOCX body text is extracted");
  assert(metadata.format === "docx" && metadata.extractor === "ooxml-docx", "DOCX provenance names the local reader");
  const corrupt = expectError(
    await port.extract({ bytes: fixture("corrupt.docx"), mimeType: DOCX_MIME }),
    "extraction_failed",
    "a corrupt DOCX fails with extraction_failed",
    "not a readable Office document",
  );
  assert(corrupt.code === "extraction_failed", "the corrupt-document failure is machine-readable");
}

async function testXlsx(): Promise<void> {
  console.log("XLSX extraction");
  const port = createLocalExtractionPort({ config: baseConfig() });
  const extracted = expectOk(
    await port.extract({ bytes: fixture("sample.xlsx"), mimeType: XLSX_MIME, filename: "sample.xlsx" }),
    "an XLSX workbook extracts",
  );
  const { text, metadata } = extracted.document;
  assert(text.includes("--- Sheet: Budget ---"), "the first sheet is named in the text");
  assert(text.includes("--- Sheet: Notes ---"), "the second sheet is named in the text");
  assert(text.includes("Licences\t12000\t13500"), "sheet rows keep tab-separated cell values");
  assert(text.includes("Renewal is conditional on the security review."), "shared strings are extracted");
  assert(metadata.format === "xlsx" && metadata.sheetCount === 2, "provenance records the sheet count");
  assert(metadata.extractor === "ooxml-xlsx", "XLSX provenance names the local reader");
}

async function testPassthrough(): Promise<void> {
  console.log("Plain-text formats");
  const port = createLocalExtractionPort({ config: baseConfig() });
  const csv = expectOk(
    await port.extract({ bytes: fixture("sample.csv"), mimeType: "text/csv" }),
    "CSV passes through as text",
  );
  assert(csv.document.text.startsWith("name,amount,status"), "CSV content is preserved");
  assert(csv.document.metadata.format === "csv", "CSV provenance names the format");
  const tsv = expectOk(
    await port.extract({ bytes: fixture("sample.tsv"), mimeType: "text/tab-separated-values" }),
    "TSV passes through as text",
  );
  assert(tsv.document.text.includes("licences\t12000\trenewed"), "TSV tabs are preserved");
  const text = expectOk(
    await port.extract({ bytes: fixture("sample.txt"), mimeType: "text/plain; charset=utf-8" }),
    "TXT passes through as text",
  );
  assert(text.document.metadata.mimeType === "text/plain", "MIME parameters are normalised away");
  const markdown = expectOk(
    await port.extract({ bytes: fixture("sample.md"), mimeType: "text/markdown" }),
    "Markdown passes through as text",
  );
  assert(markdown.document.text.startsWith("# Renewal notes"), "Markdown headings are preserved");
  const json = expectOk(
    await port.extract({ bytes: fixture("sample.json"), mimeType: "application/json" }),
    "JSON passes through as text",
  );
  assert(json.document.text.includes('"account": "Northwind"'), "JSON content is preserved");
  assert(
    json.document.metadata.extractor === "utf8-passthrough",
    "pass-through provenance names the UTF-8 adapter",
  );
  expectError(
    await port.extract({ bytes: fixture("empty.txt"), mimeType: "text/plain" }),
    "empty_text",
    "an empty text document fails instead of returning empty text",
  );
}

async function testUnsupportedTypes(): Promise<void> {
  console.log("Unsupported types");
  const port = createLocalExtractionPort({ config: baseConfig() });
  assert(
    ACCEPTED_DOCUMENT_MIME_TYPES.every((mime) => formatForMimeType(mime) !== null),
    "every declared accepted MIME type maps to an extraction format",
  );
  expectError(
    await port.extract({ bytes: fixture("not-an-office.bin"), mimeType: "image/png" }),
    "unsupported_type",
    "an image is not extracted by this port",
    "sent to a vision-capable Model",
  );
  expectError(
    await port.extract({ bytes: fixture("not-an-office.bin"), mimeType: "application/zip" }),
    "unsupported_type",
    "an unaccepted document type is refused",
    "not an accepted document type",
  );
}

async function testLimits(): Promise<void> {
  console.log("Limits and provenance");
  const truncated = expectOk(
    await createLocalExtractionPort({ config: baseConfig({ maxCharacters: 20 }) }).extract({
      bytes: fixture("sample.txt"),
      mimeType: "text/plain",
    }),
    "text longer than the character limit still extracts",
  );
  assert(truncated.document.text.length === 20, "the returned text is truncated to the character limit");
  assert(truncated.document.metadata.truncated === true, "provenance records the truncation");
  assert(
    truncated.document.metadata.originalCharacterCount > 20 &&
      truncated.document.metadata.characterCount === 20,
    "provenance records both original and returned character counts",
  );
  assert(
    truncated.document.metadata.warnings.some((warning) => warning.includes("truncated")),
    "truncation is also recorded as a warning",
  );

  const tooLarge = expectError(
    await createLocalExtractionPort({ config: baseConfig({ maxBytes: 2 }) }).extract({
      bytes: fixture("sample.pdf"),
      mimeType: "application/pdf",
    }),
    "too_large",
    "bytes above the size limit fail before parsing",
  );
  assert(tooLarge.error.includes("at most 2"), "the too-large reason states the limit");

  const slowAdapter: ExtractionAdapter = {
    name: "slow-test-adapter",
    version: "1",
    extract: () => new Promise(() => undefined),
  };
  const timedOut = expectError(
    await createLocalExtractionPort({
      config: baseConfig({ timeoutMs: 10 }),
      adapters: { pdf: slowAdapter },
    }).extract({ bytes: fixture("sample.pdf"), mimeType: "application/pdf" }),
    "timeout",
    "a slow adapter is released by the time limit",
  );
  assert(timedOut.error.includes("10ms"), "the timeout reason states the limit");

  const blockingAdapter: ExtractionAdapter = {
    name: "blocking-test-adapter",
    version: "1",
    extract: async () => {
      // A synchronous CPU-bound parse: the timer cannot fire while the event loop
      // is blocked, so the port's elapsed check must catch it after it returns.
      const until = Date.now() + 25;
      while (Date.now() < until) {
        // busy-wait to model a synchronous Office-file parse
      }
      return { text: "blocked but finished", warnings: [] };
    },
  };
  const blockingTimeout = expectError(
    await createLocalExtractionPort({
      config: baseConfig({ timeoutMs: 10 }),
      adapters: { docx: blockingAdapter },
    }).extract({ bytes: fixture("sample.docx"), mimeType: DOCX_MIME }),
    "timeout",
    "a synchronous adapter that overruns the budget fails instead of returning a late result",
  );
  assert(blockingTimeout.error.includes("time limit"), "the elapsed-limit failure states the limit");

  const failingAdapter: ExtractionAdapter = {
    name: "failing-test-adapter",
    version: "1",
    extract: () => Promise.reject(new Error("adapter exploded")),
  };
  const adapterFailure = expectError(
    await createLocalExtractionPort({ adapters: { text: failingAdapter } }).extract({
      bytes: fixture("sample.txt"),
      mimeType: "text/plain",
    }),
    "extraction_failed",
    "an unexpected adapter error is a recorded extraction failure",
    "adapter exploded",
  );
  assert(adapterFailure.code === "extraction_failed", "unexpected errors never escape as an unhandled throw");
}

function testConfig(): void {
  console.log("Deployment limits");
  const defaults = resolveExtractionConfig({ NODE_ENV: "test" });
  assert(
    defaults.maxCharacters > 0 && defaults.timeoutMs > 0 && defaults.maxBytes > 0,
    "the extraction limits have defaults",
  );
  const configured = resolveExtractionConfig({
    NODE_ENV: "test",
    EXTRACTION_MAX_CHARACTERS: "500",
    EXTRACTION_TIMEOUT_MS: "250",
    EXTRACTION_MAX_BYTES: "2048",
  });
  assert(
    configured.maxCharacters === 500 && configured.timeoutMs === 250 && configured.maxBytes === 2048,
    "the extraction limits are deployment-configurable",
  );
  let configError: unknown = null;
  try {
    resolveExtractionConfig({ NODE_ENV: "test", EXTRACTION_TIMEOUT_MS: "0" });
  } catch (error) {
    configError = error;
  }
  assert(
    configError instanceof ExtractionConfigError,
    "an invalid extraction limit fails loudly instead of silently defaulting",
  );
}

async function testOffline(): Promise<void> {
  console.log("Offline guarantee");
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("network access is forbidden in the extraction suite");
  }) as typeof fetch;
  try {
    const port = createLocalExtractionPort({ config: baseConfig() });
    expectOk(
      await port.extract({ bytes: fixture("sample.pdf"), mimeType: "application/pdf" }),
      "PDF extraction completes with a blocking fetch",
    );
    expectOk(
      await port.extract({ bytes: fixture("sample.docx"), mimeType: DOCX_MIME }),
      "DOCX extraction completes with a blocking fetch",
    );
    assert(fetchCalls === 0, "the extraction port never touches the network");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main(): Promise<void> {
  console.log("document extraction port test (offline fixtures, no network)\n");
  testConfig();
  await testPdf();
  await testScannedPdf();
  await testDocx();
  await testXlsx();
  await testPassthrough();
  await testUnsupportedTypes();
  await testLimits();
  await testOffline();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exit(1);
});
