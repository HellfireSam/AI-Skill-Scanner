/**
 * The three-column Conversation workspace view-model (#286).
 *
 * The Conversation Session keeps its transcript and composer untouched; what
 * changes is the material surface beside it. This module owns the pure parts of
 * that surface so they are testable without a browser:
 *
 * - **What a material is as a file** — the extension badge, the human type label
 *   and which read-only viewer renders it (Markdown, plain text, CSV grid, XLSX
 *   workbook grid, image, or a download-only fallback for formats we do not
 *   render such as PDF).
 * - **The open-tab set** — open/activate/close/reorder rules, including where a
 *   pointer drag lands. Tab state is a client-only Session preference; it is
 *   never written back to the Question Asset or the Session.
 * - **Read-only content parsing** — RFC-4180-style CSV and the tab-separated
 *   XLSX extraction text, including the extractor's `--- Sheet: name ---`
 *   blocks. Nothing here fetches, writes or depends on the DOM.
 * - **The column layout maths** — three columns when a material is open, and
 *   two columns with the chat capped and centred in the freed width when none
 *   is. The runner feeds the result to `grid-template-columns` so the 200ms
 *   collapse is an ordinary CSS grid transition.
 * - **Zoom, grid selection and paging (#293)** — the image viewer's zoom steps,
 *   bounds, percentage readout and fit-to-box scale; the pointer/Shift-click
 *   range maths, its `B2:D5` reference and the TSV it copies; and the page
 *   slice that keeps a long sheet's DOM bounded while the status line tells the
 *   truth about the rows on screen. All of it is deterministic arithmetic, so
 *   the toolbar and the grid stay thin shells over it.
 *
 * Run the tests with: npm run test:material-workspace
 */

import { formatForMimeType, isImageMimeType } from "./extraction/formats";
import type { MaterialView } from "./types";

/** The read-only renderer a shown file gets in the centre column. */
export type MaterialViewerKind = "markdown" | "text" | "csv" | "xlsx" | "image" | "unsupported";

/** One open material tab set. IDs are Material Item ids, so a tab is a reference. */
export interface MaterialTabState {
  tabs: string[];
  activeId: string | null;
}

/** One parsed workbook sheet (XLSX extraction text, or the single CSV grid). */
export interface WorkbookSheet {
  name: string;
  rows: string[][];
}

/** A rectangular cell selection in a grid, zero-based and inclusive. */
export interface CellRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** A zero-based cell address inside one sheet's grid. */
export interface CellAddress {
  row: number;
  column: number;
}

/** The two corners of a grid selection: where the drag began and its focus. */
export interface GridSelection {
  anchor: CellAddress;
  focus: CellAddress;
}

/* -------------------------------------------------------------- file identity */

/** The width the brief rail opens at, and the limits a drag may reach. */
export const BRIEF_DEFAULT_WIDTH = 340;
export const BRIEF_MIN_WIDTH = 280;
export const BRIEF_MAX_WIDTH = 480;
/** The width the chat column opens at, and the limits a drag may reach. */
export const CHAT_DEFAULT_WIDTH = 520;
export const CHAT_MIN_WIDTH = 420;
export const CHAT_MAX_WIDTH = 720;
/** Two-column state: the chat keeps this readable maximum and is centred. */
export const CHAT_TWO_COLUMN_MAX = 720;
/** The pointer-drag gutter between two columns. */
export const WORKSPACE_GUTTER = 12;

const EXTENSION_BY_FORMAT: Record<string, string> = {
  markdown: "MD",
  text: "TXT",
  tsv: "TSV",
  csv: "CSV",
  xlsx: "XLSX",
  pdf: "PDF",
  docx: "DOCX",
  json: "JSON",
  html: "HTML",
};

/** The displayed filename: the appended filename, else the authored title. */
export function materialDisplayName(material: Pick<MaterialView, "title" | "filename">): string {
  const filename = material.filename?.trim();
  return filename && filename.length > 0 ? filename : material.title;
}

/** The extension shown in the file-row badge (`MD`, `XLSX`, `JPG`…). */
export function materialExtension(material: Pick<MaterialView, "title" | "filename" | "mimeType" | "kind">): string {
  const name = materialDisplayName(material);
  const fromName = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  if (fromName?.[1]) return fromName[1].toUpperCase();
  const format = material.mimeType ? formatForMimeType(material.mimeType) : null;
  if (format && EXTENSION_BY_FORMAT[format]) return EXTENSION_BY_FORMAT[format];
  if (material.mimeType && isImageMimeType(material.mimeType)) {
    const subtype = material.mimeType.split("/")[1]?.split(";")[0]?.toUpperCase();
    return subtype === "JPEG" ? "JPG" : (subtype ?? "IMG");
  }
  return material.kind === "text" ? "TXT" : "FILE";
}

/** A human type label for the viewer toolbar (`Markdown`, `XLSX workbook`…). */
export function materialTypeLabel(
  material: Pick<MaterialView, "title" | "filename" | "mimeType" | "kind">,
): string {
  const kind = materialViewerKind(material);
  switch (kind) {
    case "markdown":
      return "Markdown";
    case "text":
      return "Plain text";
    case "csv":
      return "CSV";
    case "xlsx":
      return "XLSX workbook";
    case "image":
      return "Image";
    default:
      return `${materialExtension(material)} file`;
  }
}

/** Maps an extension to an extraction format when a Material has no MIME type. */
export function formatForExtension(extension: string): string | null {
  switch (extension.toUpperCase()) {
    case "MD":
    case "MARKDOWN":
      return "markdown";
    case "TXT":
    case "TEXT":
      return "text";
    case "TSV":
      return "tsv";
    case "CSV":
      return "csv";
    case "XLSX":
      return "xlsx";
    case "PDF":
      return "pdf";
    case "DOCX":
      return "docx";
    case "JSON":
      return "json";
    case "HTML":
    case "HTM":
      return "html";
    default:
      return null;
  }
}

/**
 * The read-only viewer for a shown Material. A legacy text Material is a file
 * too (#286): its title supplies the extension, and a `.md` name renders as a
 * Markdown document while anything else renders as plain text. A PDF, DOCX,
 * JSON or HTML file is listed and downloadable but has no renderer.
 */
export function materialViewerKind(
  material: Pick<MaterialView, "title" | "filename" | "mimeType" | "kind" | "previewUrl">,
): MaterialViewerKind {
  if (material.kind === "text") {
    return /\.(md|markdown)$/i.test(material.title) ? "markdown" : "text";
  }
  if (material.mimeType && isImageMimeType(material.mimeType)) {
    return material.previewUrl ? "image" : "unsupported";
  }
  const format = material.mimeType
    ? formatForMimeType(material.mimeType)
    : formatForExtension(materialExtension(material));
  switch (format) {
    case "markdown":
      return "markdown";
    case "text":
    case "tsv":
      return "text";
    case "csv":
      return "csv";
    case "xlsx":
      return "xlsx";
    default:
      return "unsupported";
  }
}

/** A short, plain description of what the viewer offers for a file type. */
export function materialRenderHint(kind: MaterialViewerKind): string {
  switch (kind) {
    case "markdown":
    case "text":
      return "select text to copy";
    case "csv":
    case "xlsx":
      return "select cells or text to copy";
    case "image":
      return "read-only image";
    default:
      return "no preview · download the original";
  }
}

/* -------------------------------------------------------------------- tabs */

export const EMPTY_MATERIAL_TABS: MaterialTabState = { tabs: [], activeId: null };

/** The opening tab set: the first shown material, so the workspace starts useful. */
export function initialMaterialTabState(materials: readonly Pick<MaterialView, "id">[]): MaterialTabState {
  const first = materials[0];
  return first ? { tabs: [first.id], activeId: first.id } : EMPTY_MATERIAL_TABS;
}

/** Opens a material (appending a tab) or activates the tab already showing it. */
export function openMaterialTab(state: MaterialTabState, id: string): MaterialTabState {
  if (state.tabs.includes(id)) return state.activeId === id ? state : { ...state, activeId: id };
  return { tabs: [...state.tabs, id], activeId: id };
}

/** Selects an open tab; an unknown id leaves the state untouched. */
export function activateMaterialTab(state: MaterialTabState, id: string): MaterialTabState {
  return state.tabs.includes(id) && state.activeId !== id ? { ...state, activeId: id } : state;
}

/**
 * Closes a tab. When the closed tab was active, its right-hand neighbour takes
 * over, falling back to the left one and finally to the empty state (which puts
 * the Session back into two columns).
 */
export function closeMaterialTab(state: MaterialTabState, id: string): MaterialTabState {
  const index = state.tabs.indexOf(id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((candidate) => candidate !== id);
  const activeId =
    state.activeId === id ? (tabs[index] ?? tabs[index - 1] ?? null) : state.activeId;
  return { tabs, activeId };
}

/** Moves an open tab to `toIndex` among the remaining tabs (0 … length−1). */
export function moveMaterialTab(state: MaterialTabState, id: string, toIndex: number): MaterialTabState {
  const from = state.tabs.indexOf(id);
  if (from < 0) return state;
  const bounded = Math.max(0, Math.min(Math.round(toIndex), state.tabs.length - 1));
  if (bounded === from) return state;
  const tabs = [...state.tabs];
  tabs.splice(from, 1);
  tabs.splice(bounded, 0, id);
  return { ...state, tabs };
}

/** Keyboard reorder (Alt/Ctrl/Cmd + Arrow): one slot left or right, clamped. */
export function moveMaterialTabBy(state: MaterialTabState, id: string, direction: -1 | 1): MaterialTabState {
  const from = state.tabs.indexOf(id);
  if (from < 0) return state;
  return moveMaterialTab(state, id, from + direction);
}

/** One tab's horizontal midpoint, measured from its rendered box. */
export interface TabMidpoint {
  id: string;
  midpoint: number;
}

/**
 * Where a dragged tab lands: the number of remaining tabs whose midpoint lies
 * left of the pointer. The caller measures the tabs that are not being dragged,
 * so the result indexes into the list without the dragged tab — exactly the
 * contract `moveMaterialTab` expects.
 */
export function tabDropIndex(tabs: readonly TabMidpoint[], pointerX: number): number {
  let index = 0;
  for (const tab of tabs) {
    if (pointerX > tab.midpoint) index += 1;
  }
  return index;
}

/* ------------------------------------------------------------------ tables */

/**
 * Parses CSV/TSV text: quoted fields (including escaped `""`), embedded
 * newlines and CRLF all survive. A trailing newline does not add a blank row.
 */
export function parseDelimitedText(text: string, delimiter = ","): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"' && field === "") {
      quoted = true;
      continue;
    }
    if (character === delimiter) {
      row.push(field);
      field = "";
      continue;
    }
    if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += character;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * Trims trailing whitespace, drops wholly blank rows and pads every row to the
 * widest one so the grid is a rectangle with stable column letters.
 */
export function normaliseTableRows(rows: readonly (readonly string[])[]): string[][] {
  const cleaned = rows
    .map((row) => row.map((cell) => cell.replace(/\r/g, "").trimEnd()))
    .filter((row) => row.some((cell) => cell.trim() !== ""));
  const columns = cleaned.reduce((widest, row) => Math.max(widest, row.length), 0);
  return cleaned.map((row) => [...row, ...Array.from({ length: columns - row.length }, () => "")]);
}

const SHEET_MARKER = /^---\s*Sheet:\s*(.+?)\s*---\s*$/gm;

/**
 * Parses the XLSX extraction text into sheets. The extraction adapter writes
 * `--- Sheet: <name> ---` followed by tab-separated rows; a text without a
 * marker is one unnamed sheet. The viewer never parses the workbook binary.
 */
export function parseWorkbookText(text: string): WorkbookSheet[] {
  const source = text.replace(/^\uFEFF/, "");
  const markers = [...source.matchAll(SHEET_MARKER)];
  if (markers.length === 0) {
    return [{ name: "Sheet 1", rows: normaliseTableRows(parseDelimitedText(source, "\t")) }];
  }
  return markers.map((marker, index) => {
    const start = (marker.index ?? 0) + marker[0].length;
    const end = index + 1 < markers.length ? (markers[index + 1].index ?? source.length) : source.length;
    const name = (marker[1] ?? "").trim() || `Sheet ${index + 1}`;
    return { name, rows: normaliseTableRows(parseDelimitedText(source.slice(start, end), "\t")) };
  });
}

/** Spreadsheet column letters: 0 → `A`, 25 → `Z`, 26 → `AA`. */
export function columnLabel(index: number): string {
  let value = Math.max(0, Math.floor(index)) + 1;
  let label = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
}

/** An A1-style cell reference for the formula bar. */
export function cellReference(rowIndex: number, columnIndex: number): string {
  return `${columnLabel(columnIndex)}${rowIndex + 1}`;
}

/** True for a cell that reads as a number, currency or percentage (right-aligned). */
export function isNumericCell(value: string): boolean {
  const compact = value.trim().replace(/[$£€%,\s]/g, "");
  return compact !== "" && /^[-+]?(\d+(\.\d+)?|\.\d+)$/.test(compact);
}

/**
 * Orders the two corners of a selection into the rectangle the grid highlights.
 * A pointer drag or a Shift+click can land anywhere relative to its anchor
 * (up-left as easily as down-right), so every consumer normalises first (#293).
 */
export function normaliseCellRange(range: CellRange): CellRange {
  return {
    top: Math.min(range.top, range.bottom),
    left: Math.min(range.left, range.right),
    bottom: Math.max(range.top, range.bottom),
    right: Math.max(range.left, range.right),
  };
}

/** The rectangle between a selection's anchor and the cell it moved to. */
export function cellRangeFrom(anchor: CellAddress, focus: CellAddress): CellRange {
  return normaliseCellRange({
    top: anchor.row,
    left: anchor.column,
    bottom: focus.row,
    right: focus.column,
  });
}

/** True when the normalised rectangle covers the cell (the grid's highlight test). */
export function cellRangeContains(range: CellRange, row: number, column: number): boolean {
  return row >= range.top && row <= range.bottom && column >= range.left && column <= range.right;
}

/**
 * The range as a spreadsheet reference: `B2:D5` for a rectangle, `B2` for a
 * single cell. This is what the grid's status line shows while selecting.
 */
export function cellRangeReference(range: CellRange): string {
  const normal = normaliseCellRange(range);
  const start = cellReference(normal.top, normal.left);
  const end = cellReference(normal.bottom, normal.right);
  return start === end ? start : `${start}:${end}`;
}

/**
 * Serialises a rectangular cell range as TSV, the clipboard form a spreadsheet
 * and the sheet's own tab-separated extraction text both understand. A reversed
 * selection copies exactly like a forward one, and a range that runs off the
 * sheet is clipped instead of inventing cells.
 */
export function serialiseCellRange(rows: readonly (readonly string[])[], range: CellRange): string {
  const normal = normaliseCellRange(range);
  const top = Math.max(0, normal.top);
  const bottom = Math.min(rows.length - 1, normal.bottom);
  const left = Math.max(0, normal.left);
  const right = normal.right;
  const lines: string[] = [];
  for (let row = top; row <= bottom; row += 1) {
    const cells = rows[row] ?? [];
    const line: string[] = [];
    for (let column = left; column <= right; column += 1) line.push(cells[column] ?? "");
    lines.push(line.join("\t"));
  }
  return lines.join("\n");
}

/* ---------------------------------------------------------------- paging */

/**
 * Rows rendered per grid page (#293). The old hard 200-row cap becomes the page
 * size: a long workbook is still only ever 200 rows of DOM, but every row is
 * reachable and the status line says which slice is on screen.
 */
export const GRID_PAGE_SIZE = 200;

/** One page of a sheet: the slice to render and the numbers the status line states. */
export interface GridPage {
  /** Zero-based page index, clamped into range. */
  index: number;
  /** Number of pages; an empty sheet still has one (empty) page. */
  count: number;
  /** Zero-based inclusive slice start. */
  start: number;
  /** Zero-based exclusive slice end. */
  end: number;
  total: number;
}

/** The page a sheet shows, clamped so an out-of-range index falls back inside. */
export function gridPage(totalRows: number, pageIndex: number, pageSize: number = GRID_PAGE_SIZE): GridPage {
  const total = Math.max(0, Math.floor(totalRows));
  const size = Math.max(1, Math.floor(pageSize));
  const count = Math.max(1, Math.ceil(total / size));
  const requested = Number.isFinite(pageIndex) ? Math.floor(pageIndex) : 0;
  const index = Math.max(0, Math.min(requested, count - 1));
  const start = Math.min(index * size, total);
  const end = Math.min(start + size, total);
  return { index, count, start, end, total };
}

/** `2,350` — grouped so the row counts in a status line read at a glance. */
const COUNT_FORMAT = new Intl.NumberFormat("en-US");

function formatCount(value: number): string {
  return COUNT_FORMAT.format(Math.max(0, Math.round(value)));
}

/**
 * The honest row count for the grid's status line: `rows 201–400 of 2,350`
 * while paging, `2,350 rows` when the whole sheet fits on one page, and
 * `no rows` for an empty sheet.
 */
export function gridRowStatus(page: GridPage): string {
  if (page.total === 0) return "no rows";
  if (page.count <= 1) return `${formatCount(page.total)} rows`;
  return `rows ${formatCount(page.start + 1)}–${formatCount(page.end)} of ${formatCount(page.total)}`;
}

/* ----------------------------------------------------------------- image */

/**
 * Image zoom bounds and step (#293). The viewer's toolbar is buttons over this
 * arithmetic, so the same numbers decide the readout, the disabled states and
 * what the offline harness asserts.
 */
export const IMAGE_MIN_ZOOM = 0.25;
export const IMAGE_MAX_ZOOM = 4;
export const IMAGE_ZOOM_STEP = 0.25;

/** The box Fit has to work with: the image's natural size and the canvas' content box. */
export interface ImageFitBox {
  naturalWidth: number;
  naturalHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

/** Clamps a zoom factor into the supported range, rounded to whole percents. */
export function clampImageZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  const rounded = Math.round(zoom * 100) / 100;
  return Math.min(IMAGE_MAX_ZOOM, Math.max(IMAGE_MIN_ZOOM, rounded));
}

/** One zoom in/out click: a whole step from wherever the image currently sits. */
export function stepImageZoom(zoom: number, direction: -1 | 1): number {
  const from = Number.isFinite(zoom) ? zoom : 1;
  return clampImageZoom(from + direction * IMAGE_ZOOM_STEP);
}

/** The percentage the toolbar shows: 0.5 → `50`. */
export function imageZoomPercent(zoom: number): number {
  return Math.round(clampImageZoom(zoom) * 100);
}

/**
 * The zoom that fits the whole image inside the canvas: the smaller of the two
 * ratios, never upscaling past 100% (a small image is not stretched), and
 * floored to a whole percent so a fitted image cannot overflow by a sub-pixel.
 * Unknown boxes (before the image loads, or an unmeasured canvas) fall back to
 * 100%, which keeps the viewer useful while the measurements arrive.
 */
export function fitImageZoom(box: ImageFitBox): number {
  const { naturalWidth, naturalHeight, viewportWidth, viewportHeight } = box;
  if (naturalWidth <= 0 || naturalHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0) return 1;
  const ratio = Math.min(viewportWidth / naturalWidth, viewportHeight / naturalHeight, 1);
  return clampImageZoom(Math.floor(ratio * 100) / 100);
}

/**
 * The zoom actually applied: `null` means Fit, so the effective factor follows
 * the canvas while the user has not chosen one. Both inputs are clamped, which
 * is what makes the percentage readout and the rendered width agree.
 */
export function effectiveImageZoom(zoom: number | null, fitZoom: number): number {
  return clampImageZoom(zoom ?? fitZoom);
}

/* ---------------------------------------------------------------- layout */

/**
 * The seven explicit grid tracks the workspace always keeps, so the two- and
 * three-column states interpolate as ordinary lengths (the 200ms collapse) and
 * the chat can be centred without a wrapper:
 *
 * `brief · gutter · viewer · gutter · side · chat · side`
 *
 * Three columns put the viewer in track 3 and the chat in track 6 (tracks 5 and
 * 7 are zero). Two columns zero the viewer and its gutter, size the chat to at
 * most 720px and split the freed width into the two side tracks. Numeric
 * lengths mean both states share one track list, so CSS can animate between
 * them; the runner only applies the string once it has measured the shell.
 */
export function workspaceColumns(args: {
  containerWidth: number;
  briefWidth: number;
  chatWidth: number;
  twoColumn: boolean;
}): string {
  const width = Math.max(0, Math.round(args.containerWidth));
  const brief = Math.max(0, Math.round(args.briefWidth));
  const chat = Math.max(0, Math.round(args.chatWidth));
  if (args.twoColumn) {
    const freed = Math.max(0, width - brief - WORKSPACE_GUTTER);
    const fitted = Math.min(CHAT_TWO_COLUMN_MAX, freed);
    const side = Math.max(0, Math.round((freed - fitted) / 2));
    return [brief, WORKSPACE_GUTTER, 0, 0, side, fitted, side].map((track) => `${track}px`).join(" ");
  }
  const viewer = Math.max(0, width - brief - WORKSPACE_GUTTER * 2 - chat);
  return [brief, WORKSPACE_GUTTER, viewer, WORKSPACE_GUTTER, 0, chat, 0]
    .map((track) => `${track}px`)
    .join(" ");
}
