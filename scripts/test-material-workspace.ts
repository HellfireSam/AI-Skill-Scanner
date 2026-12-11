/**
 * Three-column Conversation workspace view-model (#286) and the finished
 * material viewer (#293).
 *
 * Unit tests for the pure seam the material rail, the tab strip, the read-only
 * viewers and the column layout share: file identity (extension, type label and
 * viewer), the tab open/close/reorder rules including a pointer drag's landing
 * slot, the CSV and XLSX extraction-text parsers, the clipboard TSV serialiser,
 * the seven-track grid maths that collapses three columns to two with the chat
 * capped and centred, and the viewer's zoom, range-selection and paging
 * arithmetic (#293).
 *
 * No database, browser or network is needed.
 *
 * Run with: npm run test:material-workspace
 */

import {
  BRIEF_DEFAULT_WIDTH,
  BRIEF_MAX_WIDTH,
  BRIEF_MIN_WIDTH,
  CHAT_DEFAULT_WIDTH,
  CHAT_MAX_WIDTH,
  CHAT_MIN_WIDTH,
  CHAT_TWO_COLUMN_MAX,
  GRID_PAGE_SIZE,
  IMAGE_MAX_ZOOM,
  IMAGE_MIN_ZOOM,
  IMAGE_ZOOM_STEP,
  activateMaterialTab,
  cellRangeContains,
  cellRangeFrom,
  cellRangeReference,
  cellReference,
  clampImageZoom,
  closeMaterialTab,
  columnLabel,
  effectiveImageZoom,
  fitImageZoom,
  formatForExtension,
  gridPage,
  gridRowStatus,
  imageZoomPercent,
  initialMaterialTabState,
  isNumericCell,
  materialDisplayName,
  materialExtension,
  materialRenderHint,
  materialTypeLabel,
  materialViewerKind,
  moveMaterialTab,
  moveMaterialTabBy,
  normaliseCellRange,
  normaliseTableRows,
  openMaterialTab,
  parseDelimitedText,
  parseWorkbookText,
  serialiseCellRange,
  stepImageZoom,
  tabDropIndex,
  workspaceColumns,
  type MaterialTabState,
} from "../src/lib/material-workspace";
import { splitValueFromPointer } from "../src/lib/split-pane";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

type MaterialFixture = Parameters<typeof materialViewerKind>[0] & { id: string; title: string; kind: "file" | "text" };

function fileMaterial(
  id: string,
  filename: string,
  mimeType: string,
  overrides: Partial<MaterialFixture> = {},
): MaterialFixture {
  return { id, title: filename.replace(/\.[^.]+$/, ""), kind: "file", filename, mimeType, ...overrides };
}

function main(): void {
  console.log("File identity");
  const markdown = fileMaterial("md", "Client email.md", "text/markdown");
  const csv = fileMaterial("csv", "Utilisation.csv", "text/csv");
  const xlsx = fileMaterial(
    "xlsx",
    "Job register.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  const text = fileMaterial("txt", "Account notes.txt", "text/plain");
  const image = fileMaterial("jpg", "Site photo.jpg", "image/jpeg", {
    previewUrl: "https://example.test/photo.jpg",
  });
  const imageWithoutPreview = fileMaterial("jpg2", "Site photo.jpg", "image/jpeg");
  const pdf = fileMaterial("pdf", "Vendor policy.pdf", "application/pdf");
  const docx = fileMaterial(
    "docx",
    "Brief.docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  const legacyText = { id: "legacy", title: "Materials", kind: "text" as const };
  const legacyMarkdown = { id: "legacy-md", title: "Policy.md", kind: "text" as const };

  equal(materialExtension(markdown), "MD", "a Markdown filename gives an MD badge");
  equal(materialExtension(xlsx), "XLSX", "an XLSX filename gives an XLSX badge");
  equal(materialExtension(image), "JPG", "a JPEG filename gives a JPG badge");
  equal(materialExtension(pdf), "PDF", "a PDF filename gives a PDF badge");
  equal(materialExtension(legacyText), "TXT", "a legacy text Material without a filename shows TXT");
  equal(materialDisplayName(legacyText), "Materials", "a legacy text Material uses its title as the filename");
  equal(
    materialDisplayName({ title: "Authored title", filename: "invoice.md" }),
    "invoice.md",
    "the appended filename wins over the authored title",
  );

  equal(materialViewerKind(markdown), "markdown", "Markdown opens the Markdown document viewer");
  equal(materialViewerKind(csv), "csv", "CSV opens the data-table viewer");
  equal(materialViewerKind(xlsx), "xlsx", "XLSX opens the workbook grid");
  equal(materialViewerKind(text), "text", "TXT opens the plain-text viewer");
  equal(materialViewerKind(image), "image", "an image with a preview URL opens the image viewer");
  equal(
    materialViewerKind(imageWithoutPreview),
    "unsupported",
    "an image without a preview URL falls back to download-only",
  );
  equal(materialViewerKind(pdf), "unsupported", "PDF is never rendered (#286 round 4)");
  equal(materialViewerKind(docx), "unsupported", "DOCX is download-only too");
  equal(materialViewerKind(legacyText), "text", "a legacy text Material renders as plain text");
  equal(materialViewerKind(legacyMarkdown), "markdown", "a legacy .md text Material renders as Markdown");
  equal(materialTypeLabel(xlsx), "XLSX workbook", "the viewer toolbar names the XLSX workbook");
  equal(materialTypeLabel(pdf), "PDF file", "the viewer toolbar names the file type it cannot render");
  equal(formatForExtension("markdown"), "markdown", "the extension map recognises Markdown");
  equal(formatForExtension("tsv"), "tsv", "the extension map recognises TSV");
  equal(formatForExtension("zip"), null, "an unknown extension has no viewer format");
  assert(materialRenderHint("csv").includes("select cells"), "the CSV hint names cell selection");
  equal(materialRenderHint("unsupported"), "no preview · download the original", "an unsupported file points at the download");

  console.log("Tab state");
  const none: MaterialTabState = { tabs: [], activeId: null };
  equal(none.tabs.length, 0, "the empty tab state has no tabs");
  equal(
    initialMaterialTabState([{ id: "a" }, { id: "b" }]),
    { tabs: ["a"], activeId: "a" },
    "the first shown material opens so the workspace starts three-column",
  );
  equal(initialMaterialTabState([]), none, "no materials means no initial tab");

  let state = openMaterialTab(none, "a");
  state = openMaterialTab(state, "b");
  equal(state, { tabs: ["a", "b"], activeId: "b" }, "opening a second material appends and focuses its tab");
  equal(openMaterialTab(state, "a"), { tabs: ["a", "b"], activeId: "a" }, "opening an open material activates it");
  equal(activateMaterialTab(state, "a").activeId, "a", "selecting a tab activates it");
  equal(activateMaterialTab(state, "missing"), state, "selecting an unknown tab is a no-op");

  let closing = openMaterialTab(openMaterialTab(none, "a"), "b");
  closing = openMaterialTab(closing, "c");
  closing = activateMaterialTab(closing, "b");
  equal(
    closeMaterialTab(closing, "b"),
    { tabs: ["a", "c"], activeId: "c" },
    "closing the active middle tab activates its right-hand neighbour",
  );
  equal(
    closeMaterialTab(activateMaterialTab(closing, "c"), "c"),
    { tabs: ["a", "b"], activeId: "b" },
    "closing the active last tab falls back to the left-hand neighbour",
  );
  equal(
    closeMaterialTab(activateMaterialTab(closing, "a"), "a"),
    { tabs: ["b", "c"], activeId: "b" },
    "closing the active first tab activates its right-hand neighbour",
  );
  equal(
    closeMaterialTab(closing, "a"),
    { tabs: ["b", "c"], activeId: "b" },
    "closing an inactive tab keeps the active tab",
  );
  equal(closeMaterialTab(none, "a"), none, "closing a tab that is not open is a no-op");
  equal(
    closeMaterialTab({ tabs: ["a"], activeId: "a" }, "a"),
    { tabs: [], activeId: null },
    "closing the last tab returns the empty state (two columns)",
  );

  console.log("Tab reorder");
  const ordered: MaterialTabState = { tabs: ["a", "b", "c"], activeId: "a" };
  equal(moveMaterialTab(ordered, "a", 2), { tabs: ["b", "c", "a"], activeId: "a" }, "a drag can move a tab to the end");
  equal(moveMaterialTab(ordered, "c", 0), { tabs: ["c", "a", "b"], activeId: "a" }, "a drag can move a tab to the front");
  equal(moveMaterialTab(ordered, "b", 0), { tabs: ["b", "a", "c"], activeId: "a" }, "a drag into index 0 moves it first");
  equal(moveMaterialTab(ordered, "b", 9), { tabs: ["a", "c", "b"], activeId: "a" }, "an out-of-range index clamps to the end");
  equal(moveMaterialTab(ordered, "b", -3), { tabs: ["b", "a", "c"], activeId: "a" }, "a negative index clamps to the front");
  equal(moveMaterialTab(ordered, "b", 1), ordered, "dropping a tab where it already is leaves the order untouched");
  equal(moveMaterialTab(ordered, "missing", 0), ordered, "moving an unknown tab is a no-op");
  equal(moveMaterialTabBy(ordered, "a", 1), { tabs: ["b", "a", "c"], activeId: "a" }, "keyboard right moves one slot");
  equal(moveMaterialTabBy(ordered, "a", -1), ordered, "keyboard left at the start is a no-op");
  equal(moveMaterialTabBy(ordered, "c", 1), ordered, "keyboard right at the end is a no-op");

  const midpoints = [
    { id: "a", midpoint: 50 },
    { id: "b", midpoint: 150 },
    { id: "c", midpoint: 250 },
  ];
  equal(tabDropIndex(midpoints, 10), 0, "a pointer left of every tab lands first");
  equal(tabDropIndex(midpoints, 50), 0, "a pointer exactly on a midpoint is still before that tab");
  equal(tabDropIndex(midpoints, 100), 1, "a pointer between midpoints lands between the tabs");
  equal(tabDropIndex(midpoints, 260), 3, "a pointer right of every tab lands last");
  equal(
    moveMaterialTab(ordered, "b", tabDropIndex(midpoints, 260)),
    { tabs: ["a", "c", "b"], activeId: "a" },
    "the measured landing index feeds the reorder directly",
  );

  console.log("CSV parsing");
  equal(parseDelimitedText("a,b\n1,2"), [["a", "b"], ["1", "2"]], "a simple two-row CSV parses");
  equal(parseDelimitedText("a,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]], "CRLF and a trailing newline add no blank row");
  equal(parseDelimitedText('a,"b, still b"\n"quoted ""word""",2'), [["a", "b, still b"], ['quoted "word"', "2"]], "quotes protect commas and escape doubled quotes");
  equal(parseDelimitedText('a,"line one\nline two"'), [["a", "line one\nline two"]], "a quoted newline stays inside the cell");
  equal(parseDelimitedText("a\tb\n1\t2", "\t"), [["a", "b"], ["1", "2"]], "the parser also reads tab-separated rows");
  equal(parseDelimitedText("a,b,,d"), [["a", "b", "", "d"]], "empty interior cells are preserved");
  equal(parseDelimitedText(""), [], "empty input has no rows");
  equal(parseDelimitedText("\uFEFFa,b"), [["a", "b"]], "a BOM is dropped from the first cell");

  console.log("Table normalisation");
  equal(
    normaliseTableRows([["a"], ["b", "c"], ["", ""]]),
    [["a", ""], ["b", "c"]],
    "rows pad to the widest row and wholly blank rows are dropped",
  );
  equal(normaliseTableRows([[" a ", "b  "]]), [[" a", "b"]], "trailing cell whitespace is trimmed");
  equal(normaliseTableRows([]), [], "an empty table stays empty");

  console.log("XLSX extraction text");
  const workbook = parseWorkbookText(
    "--- Sheet: Job register ---\nJob ID\tClient\tValue\nRM-1\tCalder\t18,400\n\n--- Sheet: Value by client ---\nClient\tShare\nCalder\t38%",
  );
  equal(workbook.map((sheet) => sheet.name), ["Job register", "Value by client"], "each --- Sheet: marker opens a sheet");
  equal(
    workbook[0]?.rows,
    [["Job ID", "Client", "Value"], ["RM-1", "Calder", "18,400"]],
    "sheet rows are tab-separated cells",
  );
  equal(workbook[1]?.rows[1], ["Calder", "38%"], "the second sheet keeps its own rows");
  const unmarked = parseWorkbookText("A\tB\n1\t2");
  equal(unmarked, [{ name: "Sheet 1", rows: [["A", "B"], ["1", "2"]] }], "text without markers is one unnamed sheet");
  equal(parseWorkbookText("").length, 1, "empty extraction text still yields one empty sheet");
  equal(parseWorkbookText("").at(0)?.rows, [], "the empty sheet has no rows");

  console.log("Grid helpers");
  equal(columnLabel(0), "A", "column 0 is A");
  equal(columnLabel(25), "Z", "column 25 is Z");
  equal(columnLabel(26), "AA", "column 26 is AA");
  equal(columnLabel(51), "AZ", "column 51 is AZ");
  equal(columnLabel(52), "BA", "column 52 is BA");
  equal(cellReference(0, 0), "A1", "the first cell is A1");
  equal(cellReference(11, 5), "F12", "row 12 column F is F12");
  assert(isNumericCell("142"), "a whole number is numeric");
  assert(isNumericCell("£412,600"), "a currency amount is numeric");
  assert(isNumericCell("88.8%"), "a percentage is numeric");
  assert(isNumericCell("-4.5"), "a negative decimal is numeric");
  assert(!isNumericCell("Calder Health"), "a name is not numeric");
  assert(!isNumericCell("2027-06-02"), "a date is not numeric");
  assert(!isNumericCell(""), "an empty cell is not numeric");

  const grid = [
    ["Client", "Jobs", "Value"],
    ["Calder", "34", "412,600"],
    ["Halden", "21", "208,400"],
  ];
  equal(
    serialiseCellRange(grid, { top: 0, left: 0, bottom: 2, right: 2 }),
    "Client\tJobs\tValue\nCalder\t34\t412,600\nHalden\t21\t208,400",
    "a whole-table range serialises as TSV",
  );
  equal(
    serialiseCellRange(grid, { top: 1, left: 1, bottom: 2, right: 2 }),
    "34\t412,600\n21\t208,400",
    "an interior range serialises only the selected cells",
  );
  equal(
    serialiseCellRange(grid, { top: 2, left: 2, bottom: 1, right: 1 }),
    "34\t412,600\n21\t208,400",
    "a reversed drag normalises to the same rectangle",
  );
  equal(
    serialiseCellRange(grid, { top: 9, left: 0, bottom: 9, right: 0 }),
    "",
    "a range beyond the rows serialises to nothing",
  );

  console.log("Range selection (#293)");
  const rectangle = { top: 1, left: 1, bottom: 4, right: 3 };
  equal(cellRangeReference(rectangle), "B2:D5", "a four-by-three rectangle reads as B2:D5");
  equal(cellRangeReference({ top: 1, left: 1, bottom: 1, right: 1 }), "B2", "a single cell drops the colon");
  equal(
    cellRangeReference({ top: 4, left: 3, bottom: 1, right: 1 }),
    "B2:D5",
    "a reversed rectangle reads the same",
  );
  equal(
    cellRangeFrom({ row: 1, column: 1 }, { row: 4, column: 3 }),
    { top: 1, left: 1, bottom: 4, right: 3 },
    "a drag down-right selects its rectangle",
  );
  equal(
    cellRangeFrom({ row: 4, column: 3 }, { row: 1, column: 1 }),
    { top: 1, left: 1, bottom: 4, right: 3 },
    "a drag up-left normalises to the same rectangle",
  );
  equal(
    cellRangeFrom({ row: 6, column: 2 }, { row: 2, column: 5 }),
    { top: 2, left: 2, bottom: 6, right: 5 },
    "a diagonal drag normalises rows and columns independently",
  );
  equal(
    normaliseCellRange({ top: 4, left: 3, bottom: 1, right: 1 }),
    { top: 1, left: 1, bottom: 4, right: 3 },
    "normalising is idempotent for a forward rectangle too",
  );
  assert(cellRangeContains(rectangle, 1, 1), "the anchor cell is inside the selection");
  assert(cellRangeContains(rectangle, 4, 3), "the far corner is inside the selection");
  assert(cellRangeContains(rectangle, 3, 2), "an interior cell is inside the selection");
  assert(!cellRangeContains(rectangle, 0, 1), "a row above the selection is outside");
  assert(!cellRangeContains(rectangle, 5, 2), "a row below the selection is outside");
  assert(!cellRangeContains(rectangle, 2, 0), "a column left of the selection is outside");
  assert(!cellRangeContains(rectangle, 2, 4), "a column right of the selection is outside");
  equal(
    serialiseCellRange(grid, cellRangeFrom({ row: 1, column: 1 }, { row: 2, column: 2 })),
    "34\t412,600\n21\t208,400",
    "a drag-selected rectangle is exactly the TSV payload",
  );
  equal(
    serialiseCellRange(grid, cellRangeFrom({ row: 0, column: 0 }, { row: 0, column: 0 })),
    "Client",
    "a single-cell selection copies without tabs or newlines",
  );
  equal(
    serialiseCellRange(grid, cellRangeFrom({ row: 2, column: 2 }, { row: 1, column: 1 })),
    "34\t412,600\n21\t208,400",
    "a reversed drag copies the same rectangle",
  );

  console.log("Large grid paging (#293)");
  equal(GRID_PAGE_SIZE, 200, "a page is 200 rows");
  const firstPage = gridPage(2350, 0);
  equal(firstPage, { index: 0, count: 12, start: 0, end: 200, total: 2350 }, "page 1 holds rows 1–200");
  equal(gridRowStatus(firstPage), "rows 1–200 of 2,350", "the status line names the visible slice");
  const secondPage = gridPage(2350, 1);
  equal(secondPage, { index: 1, count: 12, start: 200, end: 400, total: 2350 }, "page 2 starts at row 201");
  equal(gridRowStatus(secondPage), "rows 201–400 of 2,350", "page 2 states rows 201–400 of 2,350");
  equal(
    gridPage(2350, 99),
    { index: 11, count: 12, start: 2200, end: 2350, total: 2350 },
    "an out-of-range page clamps to the last page",
  );
  equal(gridRowStatus(gridPage(2350, 99)), "rows 2,201–2,350 of 2,350", "the last page ends on the last row");
  equal(gridPage(2350, -5), { index: 0, count: 12, start: 0, end: 200, total: 2350 }, "a negative page clamps to the first");
  equal(gridPage(200, 0), { index: 0, count: 1, start: 0, end: 200, total: 200 }, "a sheet of exactly one page stays one page");
  equal(gridRowStatus(gridPage(200, 0)), "200 rows", "a sheet that fits on one page states its row count");
  equal(gridPage(0, 0), { index: 0, count: 1, start: 0, end: 0, total: 0 }, "an empty sheet still has one empty page");
  equal(gridRowStatus(gridPage(0, 0)), "no rows", "an empty sheet says it has no rows");
  equal(gridPage(401, 2), { index: 2, count: 3, start: 400, end: 401, total: 401 }, "a 401-row sheet has a one-row last page");
  equal(
    gridPage(2350, 1, 100),
    { index: 1, count: 24, start: 100, end: 200, total: 2350 },
    "a custom page size still slices and counts correctly",
  );

  // The large-grid path end to end: a 2,350-row extraction text through the
  // parsers, then the page slice that is actually rendered and its last row.
  const largeText = Array.from({ length: 2350 }, (_, index) => `RM-${index + 1}\t${(index + 1) * 100}`).join("\n");
  const largeRows = normaliseTableRows(parseDelimitedText(largeText, "\t"));
  equal(largeRows.length, 2350, "a 2,350-row extraction parses whole");
  equal(
    gridRowStatus(gridPage(largeRows.length, 1)),
    "rows 201–400 of 2,350",
    "the parser's row count feeds the paged status line",
  );
  equal(largeRows.slice(secondPage.start, secondPage.end).length, GRID_PAGE_SIZE, "the rendered page is one page of rows");
  equal(largeRows.slice(secondPage.start, secondPage.end)[0], ["RM-201", "20100"], "the rendered slice starts at row 201");
  equal(
    serialiseCellRange(largeRows, cellRangeFrom({ row: 2349, column: 0 }, { row: 2349, column: 1 })),
    "RM-2350\t235000",
    "the last row of a long sheet still selects and copies",
  );

  console.log("Image zoom (#293)");
  equal(IMAGE_MIN_ZOOM, 0.25, "the zoom floor is 25%");
  equal(IMAGE_MAX_ZOOM, 4, "the zoom ceiling is 400%");
  equal(IMAGE_ZOOM_STEP, 0.25, "one click is a 25% step");
  equal(clampImageZoom(0.1), 0.25, "a zoom under the floor clamps up to 25%");
  equal(clampImageZoom(9), 4, "a zoom over the ceiling clamps down to 400%");
  equal(clampImageZoom(0.5), 0.5, "a zoom inside the bounds is unchanged");
  equal(clampImageZoom(0.3333), 0.33, "a zoom keeps two decimals so the readout cannot wobble");
  equal(clampImageZoom(Number.NaN), 1, "an unreadable zoom falls back to 100%");
  equal(stepImageZoom(1, 1), 1.25, "zoom in takes one step from 100%");
  equal(stepImageZoom(1, -1), 0.75, "zoom out takes one step from 100%");
  equal(stepImageZoom(0.25, -1), 0.25, "zoom out at the floor stays at the floor");
  equal(stepImageZoom(4, 1), 4, "zoom in at the ceiling stays at the ceiling");
  equal(stepImageZoom(0.37, 1), 0.62, "a fitted zoom steps from where it actually is");
  equal(stepImageZoom(Number.NaN, 1), 1.25, "an unreadable zoom steps from 100%");
  equal(imageZoomPercent(1), 100, "100% reads as 100");
  equal(imageZoomPercent(0.25), 25, "25% reads as 25");
  equal(imageZoomPercent(4), 400, "400% reads as 400");
  equal(imageZoomPercent(0.4571), 46, "the readout rounds to a whole percent");
  equal(imageZoomPercent(0.001), 25, "the readout clamps with the zoom");
  equal(
    fitImageZoom({ naturalWidth: 1600, naturalHeight: 900, viewportWidth: 800, viewportHeight: 600 }),
    0.5,
    "a wide image fits by width",
  );
  equal(
    fitImageZoom({ naturalWidth: 800, naturalHeight: 1200, viewportWidth: 800, viewportHeight: 600 }),
    0.5,
    "a tall image fits by height",
  );
  equal(
    fitImageZoom({ naturalWidth: 1000, naturalHeight: 1000, viewportWidth: 800, viewportHeight: 600 }),
    0.6,
    "a square image fits by its shorter side",
  );
  equal(
    fitImageZoom({ naturalWidth: 400, naturalHeight: 300, viewportWidth: 800, viewportHeight: 600 }),
    1,
    "fit never upscales a small image past its natural size",
  );
  equal(
    fitImageZoom({ naturalWidth: 0, naturalHeight: 0, viewportWidth: 800, viewportHeight: 600 }),
    1,
    "an image that has not loaded fits at 100%",
  );
  equal(
    fitImageZoom({ naturalWidth: 1000, naturalHeight: 1000, viewportWidth: 0, viewportHeight: 0 }),
    1,
    "an unmeasured canvas fits at 100%",
  );
  equal(
    fitImageZoom({ naturalWidth: 10000, naturalHeight: 10000, viewportWidth: 800, viewportHeight: 600 }),
    0.25,
    "fit clamps to the zoom floor for an enormous image",
  );
  equal(
    fitImageZoom({ naturalWidth: 1000, naturalHeight: 1000, viewportWidth: 333, viewportHeight: 900 }),
    0.33,
    "fit floors to a whole percent so the fitted image cannot overflow",
  );
  equal(effectiveImageZoom(null, 0.42), 0.42, "Fit follows the measured scale until the user zooms");
  equal(effectiveImageZoom(2, 0.42), 2, "a chosen zoom wins over Fit");
  equal(effectiveImageZoom(null, 9), 4, "the effective zoom is clamped like any other");
  equal(imageZoomPercent(effectiveImageZoom(null, 0.3333)), 33, "the readout follows the fitted scale");
  let zoom = effectiveImageZoom(null, 0.5);
  equal(imageZoomPercent(zoom), 50, "the viewer opens at the fitted percentage");
  zoom = stepImageZoom(zoom, 1);
  equal(zoom, 0.75, "zooming in from Fit lands on the next 25% step");
  zoom = stepImageZoom(zoom, 1);
  equal(zoom, 1, "a second step reaches 100%");
  zoom = stepImageZoom(zoom, -1);
  equal(zoom, 0.75, "zooming out steps back down, not to Fit");
  equal(effectiveImageZoom(null, fitImageZoom({ naturalWidth: 1600, naturalHeight: 900, viewportWidth: 800, viewportHeight: 600 })), 0.5, "Fit resets to the measured 50%");

  console.log("Right-anchored chat separator");
  const anchored = (pointerX: number, grabOffset = 0): number =>
    splitValueFromPointer({
      pointerX,
      containerLeft: 0,
      containerWidth: 1440,
      unit: "pixels",
      min: CHAT_MIN_WIDTH,
      max: CHAT_MAX_WIDTH,
      grabOffset,
      anchor: "end",
    });
  equal(anchored(1440 - CHAT_DEFAULT_WIDTH), CHAT_DEFAULT_WIDTH, "a pointer on the right-anchored edge gives the chat width");
  equal(anchored(1440 - CHAT_DEFAULT_WIDTH - 16), CHAT_DEFAULT_WIDTH + 16, "dragging the divider left widens the chat");
  equal(anchored(1440 - CHAT_DEFAULT_WIDTH + 16), CHAT_DEFAULT_WIDTH - 16, "dragging the divider right narrows the chat");
  equal(anchored(1440 - 900), CHAT_MAX_WIDTH, "a right-anchored drag clamps to the maximum width");
  equal(anchored(1440 - 100), CHAT_MIN_WIDTH, "a right-anchored drag clamps to the minimum width");
  equal(anchored(1440 - CHAT_DEFAULT_WIDTH + 20, 20), CHAT_DEFAULT_WIDTH, "the grabbed offset does not jump the pane edge");

  console.log("Column layout");
  equal(
    workspaceColumns({ containerWidth: 1440, briefWidth: BRIEF_DEFAULT_WIDTH, chatWidth: CHAT_DEFAULT_WIDTH, twoColumn: false }),
    "340px 12px 556px 12px 0px 520px 0px",
    "three columns: brief, gutter, viewer, gutter, zero, chat, zero",
  );
  equal(
    workspaceColumns({ containerWidth: 1440, briefWidth: BRIEF_DEFAULT_WIDTH, chatWidth: CHAT_DEFAULT_WIDTH, twoColumn: true }),
    "340px 12px 0px 0px 184px 720px 184px",
    "two columns: the viewer collapses and the chat is capped at 720px and centred",
  );
  equal(
    workspaceColumns({ containerWidth: 1200, briefWidth: BRIEF_DEFAULT_WIDTH, chatWidth: CHAT_DEFAULT_WIDTH, twoColumn: true }),
    "340px 12px 0px 0px 64px 720px 64px",
    "two columns past the cap centre the 720px chat in the freed width",
  );
  equal(
    workspaceColumns({ containerWidth: 1024, briefWidth: BRIEF_DEFAULT_WIDTH, chatWidth: CHAT_DEFAULT_WIDTH, twoColumn: true }),
    "340px 12px 0px 0px 0px 672px 0px",
    "two columns under the cap let the chat fill the freed width so it stays usable",
  );
  equal(
    workspaceColumns({ containerWidth: 900, briefWidth: BRIEF_MAX_WIDTH, chatWidth: CHAT_MAX_WIDTH, twoColumn: false }),
    "480px 12px 0px 12px 0px 720px 0px",
    "a narrow three-column shell clamps the viewer track to zero rather than overflowing",
  );
  equal(
    workspaceColumns({ containerWidth: 0, briefWidth: 0, chatWidth: 0, twoColumn: true }),
    "0px 12px 0px 0px 0px 0px 0px",
    "an unmeasured shell yields no content tracks",
  );
  assert(
    BRIEF_MIN_WIDTH < BRIEF_DEFAULT_WIDTH && BRIEF_DEFAULT_WIDTH < BRIEF_MAX_WIDTH,
    "the brief default sits inside its drag bounds",
  );
  assert(
    CHAT_MIN_WIDTH < CHAT_DEFAULT_WIDTH && CHAT_DEFAULT_WIDTH < CHAT_MAX_WIDTH,
    "the chat default sits inside its drag bounds",
  );
  equal(CHAT_TWO_COLUMN_MAX, 720, "the two-column chat cap is 720px");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
