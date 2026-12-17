"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { CloseIcon, DownloadIcon } from "@/components/icons";
import { formatBytes } from "@/lib/format";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import {
  IMAGE_MAX_ZOOM,
  IMAGE_MIN_ZOOM,
  cellRangeContains,
  cellRangeFrom,
  cellRangeReference,
  cellReference,
  columnLabel,
  effectiveImageZoom,
  fitImageZoom,
  gridPage,
  gridRowStatus,
  imageZoomPercent,
  isNumericCell,
  materialDisplayName,
  materialExtension,
  materialRenderHint,
  materialTypeLabel,
  materialViewerKind,
  normaliseTableRows,
  parseDelimitedText,
  parseWorkbookText,
  serialiseCellRange,
  stepImageZoom,
  tabDropIndex,
  type CellAddress,
  type GridSelection,
  type MaterialViewerKind,
} from "@/lib/material-workspace";
import { ChatMarkdown } from "./ChatMarkdown";
import { CopyGuard } from "./CopyGuard";

interface MaterialViewerProps {
  materials: ExamineeMaterialItem[];
  /** Open tab ids, in strip order. */
  tabs: string[];
  activeId: string | null;
  onActivate: (materialItemId: string) => void;
  onClose: (materialItemId: string) => void;
  /** Commits a pointer/keyboard reorder; the index excludes the dragged tab. */
  onReorder: (materialItemId: string, toIndex: number) => void;
  /** The Question's Materials Allow copying setting (#389). */
  copyAllowed: boolean;
  /** Files In: offer Attach to prompt for the open file Material when its Forwardable permission is on. */
  filesIn: boolean;
  /** Images In: an image Material needs this capability as well as Files In and Forwardable. */
  imagesIn?: boolean;
  /**
   * Which forwarding rule applies (#409): a Conversation needs the authored
   * Files In / Images In capabilities; a Single prompt forwards an eligible
   * Material (shown, Forwardable, clean Asset, deployment gate) without them;
   * an answer-key Question accepts no file inputs, so it offers no attach action.
   */
  forwardingMode?: "conversation" | "single_prompt" | "none";
  forwardedIds: string[];
  onToggleForward: (materialItemId: string) => void;
  /** Narrow screens: the viewer is a full-screen sheet opened from the header. */
  open?: boolean;
  onCloseSheet?: () => void;
  /** The centre column has collapsed into the two-column state: make it inert. */
  collapsed?: boolean;
}

interface TabDrag {
  id: string;
  /** Viewport position of the floating tab; it follows the pointer horizontally. */
  left: number;
  top: number;
  width: number;
  height: number;
  offsetX: number;
  startX: number;
  /** Landing slot among the tabs that are not being dragged. */
  index: number;
  moved: boolean;
}

/**
 * The centre column of the Conversation workspace (#286).
 *
 * A browser-like tab strip over a read-only viewer. A tab opens from a brief
 * file row, closes with × or a middle-click, reorders by pointer drag (a fixed
 * ghost follows the pointer, a placeholder marks the landing slot and the other
 * tabs FLIP into place) or by Alt/Ctrl/Cmd + ArrowLeft/Right on the focused tab.
 * The strip scrolls horizontally when it overflows; no HTML5 drag is used.
 *
 * Rendering is read-only and, while the Question allows copying Materials,
 * copyable: Markdown through the product's sanitising renderer, TXT with a line-number gutter, CSV and the XLSX extraction text as
 * data grids (client-side, no workbook binary), and images through their signed
 * preview URL. PDF and other formats are listed and downloaded, never rendered.
 * Every frame is `width: 100%` so content fits the resizable column.
 *
 * The grids select a range by pointer drag or Shift+click and copy it as TSV
 * (Ctrl/Cmd+C or the grid's own action), page long sheets 200 rows at a time
 * with a status line that states the visible slice, and the image viewer zooms
 * by fixed steps with a percentage readout and Fit (#293).
 */
export function MaterialViewer({
  materials,
  tabs,
  activeId,
  onActivate,
  onClose,
  onReorder,
  copyAllowed,
  filesIn,
  imagesIn = false,
  forwardingMode = "conversation",
  forwardedIds,
  onToggleForward,
  open = false,
  onCloseSheet,
  collapsed = false,
}: MaterialViewerProps) {
  const byId = useMemo(() => new Map(materials.map((material) => [material.id, material])), [materials]);
  const tabIds = useMemo(() => tabs.filter((id) => byId.has(id)), [byId, tabs]);
  const resolvedActiveId = activeId !== null && tabIds.includes(activeId) ? activeId : (tabIds[0] ?? null);
  const activeMaterial = resolvedActiveId !== null ? (byId.get(resolvedActiveId) ?? null) : null;

  const [drag, setDrag] = useState<TabDrag | null>(null);
  const [copyNotice, setCopyNotice] = useState<string>("");
  const dragRef = useRef<TabDrag | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const previousRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const reorderRef = useRef(onReorder);
  reorderRef.current = onReorder;
  const activateRef = useRef(onActivate);
  activateRef.current = onActivate;
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      document.body.classList.remove("is-tab-dragging");
    };
  }, []);

  const flashCopyNotice = useCallback((message: string) => {
    setCopyNotice(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setCopyNotice(""), 2_000);
  }, []);

  /* ---------------------------------------------------------- tab drag */

  const dragging = drag !== null;

  useEffect(() => {
    if (!dragging) return;
    let frame = 0;
    let queued: PointerEvent | null = null;

    const paint = (): void => {
      frame = 0;
      const pointer = queued;
      queued = null;
      const state = dragRef.current;
      if (!pointer || !state) return;
      const strip = tabsRef.current;
      if (strip) {
        const box = strip.getBoundingClientRect();
        // Edge auto-scroll so a tab can be dragged beyond the visible strip.
        if (pointer.clientX < box.left + 40) strip.scrollLeft = Math.max(0, strip.scrollLeft - 16);
        else if (pointer.clientX > box.right - 40) strip.scrollLeft += 16;
      }
      const left = pointer.clientX - state.offsetX;
      const midpoints: { id: string; midpoint: number }[] = [];
      tabsRef.current?.querySelectorAll<HTMLElement>("[data-tab-id]").forEach((node) => {
        const id = node.dataset.tabId;
        if (!id || id === state.id) return;
        const rect = node.getBoundingClientRect();
        midpoints.push({ id, midpoint: rect.left + rect.width / 2 });
      });
      const index = tabDropIndex(midpoints, pointer.clientX);
      const moved = state.moved || Math.abs(pointer.clientX - state.startX) > 3;
      if (left === state.left && index === state.index && moved === state.moved) return;
      const next = { ...state, left, index, moved };
      dragRef.current = next;
      setDrag(next);
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (!dragRef.current) return;
      event.preventDefault();
      queued = event;
      if (frame === 0) frame = requestAnimationFrame(paint);
    };

    const finish = (): void => {
      const state = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      document.body.classList.remove("is-tab-dragging");
      if (state?.moved) reorderRef.current(state.id, state.index);
      else if (state) activateRef.current(state.id);
    };

    const onPointerUp = (): void => finish();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") finish();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dragging]);

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>, id: string): void => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".tab-close")) return;
    if (dragRef.current) return;
    // Dragging a non-focused tab focuses it: the viewer follows what is moved.
    onActivate(id);
    const rect = event.currentTarget.getBoundingClientRect();
    const state: TabDrag = {
      id,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      offsetX: event.clientX - rect.left,
      startX: event.clientX,
      index: tabIds.indexOf(id),
      moved: false,
    };
    dragRef.current = state;
    previousRectsRef.current.clear();
    setDrag(state);
    document.body.classList.add("is-tab-dragging");
  };

  // Keep the active tab in view when it opens or is selected from the brief; the
  // strip scrolls horizontally when the filenames overflow the centre column.
  useEffect(() => {
    if (resolvedActiveId === null || dragging) return;
    const nodes = tabsRef.current?.querySelectorAll<HTMLElement>("[data-tab-id]") ?? [];
    const active = Array.from(nodes).find((node) => node.dataset.tabId === resolvedActiveId);
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [resolvedActiveId, dragging]);

  // FLIP the tabs that slid between slots while a drag is in progress.
  const dragIndex = drag?.index ?? -1;
  const dragId = drag?.id ?? "";
  useLayoutEffect(() => {
    const strip = tabsRef.current;
    if (!strip) return;
    const next = new Map<string, DOMRect>();
    strip.querySelectorAll<HTMLElement>("[data-tab-id]").forEach((node) => {
      const id = node.dataset.tabId;
      if (!id) return;
      const rect = node.getBoundingClientRect();
      const previous = previousRectsRef.current.get(id);
      const delta = previous ? previous.left - rect.left : 0;
      if (dragId !== "" && id !== dragId && Math.abs(delta) > 0.5 && typeof node.animate === "function") {
        node.animate([{ transform: `translateX(${delta}px)` }, { transform: "translateX(0)" }], {
          duration: 160,
          easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
        });
      }
      next.set(id, rect);
    });
    previousRectsRef.current = next;
  }, [dragId, dragIndex, tabIds.length, resolvedActiveId]);

  /* --------------------------------------------------------- tab actions */

  const closeTab = useCallback(
    (id: string) => {
      onClose(id);
    },
    [onClose],
  );

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, id: string): void => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onActivate(id);
      return;
    }
    if ((event.altKey || event.ctrlKey || event.metaKey) && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      onReorder(id, tabIds.indexOf(id) + direction);
    }
  };

  /* --------------------------------------------------------- copy action */

  const copyViewerContent = useCallback(async () => {
    if (!copyAllowed) return;
    const selected = window.getSelection()?.toString().trim() ?? "";
    const text = selected !== "" ? selected : (contentRef.current?.innerText.trim() ?? "");
    if (text === "") {
      flashCopyNotice("Nothing to copy");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      flashCopyNotice(selected !== "" ? "Copied selection" : "Copied viewer text");
    } catch {
      flashCopyNotice("Copy is unavailable in this browser");
    }
  }, [copyAllowed, flashCopyNotice]);

  /* ------------------------------------------------------------- render */

  const placeholder = drag ? (
    <div
      key="tab-placeholder"
      className="tab-placeholder"
      style={{ width: `${drag.width}px` }}
      aria-hidden="true"
    />
  ) : null;
  const visibleTabIds = drag ? tabIds.filter((id) => id !== drag.id) : tabIds;
  const placeholderIndex = drag ? Math.max(0, Math.min(drag.index, visibleTabIds.length)) : 0;
  const dragMaterial = drag ? byId.get(drag.id) : undefined;

  const renderTab = (id: string): ReactNode => {
    const material = byId.get(id);
    if (!material) return null;
    const name = materialDisplayName(material);
    return (
      <div
        key={id}
        role="tab"
        aria-selected={id === resolvedActiveId}
        tabIndex={0}
        data-tab-id={id}
        className="tab"
        onPointerDown={(event) => beginDrag(event, id)}
        onKeyDown={(event) => onTabKeyDown(event, id)}
        onAuxClick={(event) => {
          if (event.button === 1) {
            event.preventDefault();
            closeTab(id);
          }
        }}
        title={name}
      >
        <span className="tab-ext" aria-hidden="true">
          {materialExtension(material)}
        </span>
        <span className="tab-label">{name}</span>
        <button
          type="button"
          className="tab-close"
          aria-label={`Close ${name}`}
          title={`Close ${name}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            closeTab(id);
          }}
        >
          <CloseIcon aria-hidden="true" />
        </button>
      </div>
    );
  };

  const viewerKind = activeMaterial ? materialViewerKind(activeMaterial) : null;
  const downloadUrl = activeMaterial?.downloadUrl;
  const forwarded = activeMaterial ? forwardedIds.includes(activeMaterial.id) : false;
  // Attach to prompt is independent of Allow download (#399): a Conversation
  // follows the item's resolved Forwardable permission plus the Files In /
  // Images In capability; a Single prompt follows Forwardable plus the shown,
  // clean and deployment gates the Examinee View already folded into
  // `forwardable` (#409). An image there is gated by the server Turn input's
  // vision-capability check.
  const canAttach =
    activeMaterial !== null &&
    forwardingMode !== "none" &&
    activeMaterial.forwardable === true &&
    (forwardingMode === "single_prompt"
      ? true
      : filesIn && (viewerKind === "image" ? imagesIn : true));

  return (
    <section
      id="material-viewer"
      className={open ? "material-viewer viewer-open" : "material-viewer"}
      aria-label="Material viewer"
      inert={collapsed}
    >
      <div className="tabstrip">
        <div className="tabs" role="tablist" aria-label="Open materials" ref={tabsRef}>
          {visibleTabIds.map((id, index) => (
            <Fragment key={id}>
              {drag && index === placeholderIndex ? placeholder : null}
              {renderTab(id)}
            </Fragment>
          ))}
          {drag && placeholderIndex === visibleTabIds.length ? placeholder : null}
          {drag && dragMaterial ? (
            <div
              className="tab tab-ghost"
              style={{
                left: `${drag.left}px`,
                top: `${drag.top}px`,
                width: `${drag.width}px`,
                height: `${drag.height}px`,
              }}
              aria-hidden="true"
            >
              <span className="tab-ext">{materialExtension(dragMaterial)}</span>
              <span className="tab-label">{materialDisplayName(dragMaterial)}</span>
            </div>
          ) : null}
        </div>
        {tabIds.length === 0 ? <span className="tabs-empty">No file open</span> : null}
        {onCloseSheet ? (
          <button type="button" className="viewer-sheet-close" onClick={onCloseSheet} aria-label="Close materials viewer">
            <CloseIcon aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {activeMaterial ? (
        <>
          <div className="viewer-toolbar">
            <span className="viewer-name" title={materialDisplayName(activeMaterial)}>
              {materialDisplayName(activeMaterial)}
            </span>
            <span className="viewer-tag">Read-only</span>
            <span className="viewer-meta">
              {materialTypeLabel(activeMaterial)}
              {activeMaterial.sizeBytes !== undefined ? ` · ${formatBytes(activeMaterial.sizeBytes)}` : ""}
              {` · ${materialRenderHint(viewerKind ?? "unsupported")}`}
            </span>
            <span className="viewer-actions">
              {canAttach ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-pressed={forwarded}
                  onClick={() => onToggleForward(activeMaterial.id)}
                >
                  {forwarded ? "Attached to prompt" : "Attach to prompt"}
                </button>
              ) : null}
              {copyAllowed ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyViewerContent()}>
                  Copy
                </button>
              ) : null}
              {downloadUrl ? (
                <a
                  className="btn btn-secondary btn-sm viewer-download"
                  href={downloadUrl}
                  title={`Download ${materialDisplayName(activeMaterial)}`}
                >
                  <DownloadIcon aria-hidden="true" />
                  Download
                </a>
              ) : null}
              <span className="viewer-copy-note" role="status" aria-live="polite">
                {copyAllowed ? copyNotice : "Copying is turned off for this Assessment."}
              </span>
            </span>
          </div>
          <div className="viewer-content" ref={contentRef} role="tabpanel" aria-label={materialDisplayName(activeMaterial)}>
            <CopyGuard allowed={copyAllowed} label="Material text">
              <MaterialPanel
                key={activeMaterial.id}
                material={activeMaterial}
                kind={viewerKind ?? "unsupported"}
                copyAllowed={copyAllowed}
              />
            </CopyGuard>
          </div>
        </>
      ) : (
        <div className="viewer-content viewer-empty">
          <h3>No file open</h3>
          <p>Open a material from the brief to view it here.</p>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------- panels */

function MaterialPanel({
  material,
  kind,
  copyAllowed,
}: {
  material: ExamineeMaterialItem;
  kind: MaterialViewerKind;
  copyAllowed: boolean;
}) {
  const text = material.kind === "text" ? (material.text ?? "") : (material.extractedText ?? "");
  switch (kind) {
    case "markdown":
      return <MarkdownPanel material={material} text={text} />;
    case "text":
      return <TextPanel material={material} text={text} />;
    case "csv":
      return <CsvPanel material={material} text={text} copyAllowed={copyAllowed} />;
    case "xlsx":
      return <XlsxPanel material={material} text={text} copyAllowed={copyAllowed} />;
    case "image":
      return <ImagePanel material={material} />;
    default:
      return <UnsupportedPanel material={material} />;
  }
}

function MarkdownPanel({ material, text }: { material: ExamineeMaterialItem; text: string }) {
  const name = materialDisplayName(material);
  return (
    <div className="doc-frame">
      <div className="doc-frame-head">
        <span className="doc-kind">Markdown document</span>
        <span>
          {name} · rendered · read-only
        </span>
      </div>
      <div className="doc-frame-body">
        {text.trim() === "" ? <p className="viewer-muted">This file has no rendered text.</p> : <ChatMarkdown>{text}</ChatMarkdown>}
      </div>
    </div>
  );
}

function TextPanel({ material, text }: { material: ExamineeMaterialItem; text: string }) {
  const name = materialDisplayName(material);
  const lines = text.split("\n");
  return (
    <div className="txt-frame" aria-label={`${name} text`}>
      <ol className="txt-lines">
        {lines.map((line, index) => (
          <li key={index}>
            <span className="txt-line-no" aria-hidden="true">
              {index + 1}
            </span>
            <span className="txt-line">{line === "" ? " " : line}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The arrow keys' cell offsets, for the grid's own keyboard selection. */
const ARROW_DIRECTIONS: Record<string, CellAddress> = {
  ArrowUp: { row: -1, column: 0 },
  ArrowDown: { row: 1, column: 0 },
  ArrowLeft: { row: 0, column: -1 },
  ArrowRight: { row: 0, column: 1 },
};

/** The grid cell under a node or a viewport point, read from its data attributes. */
function cellAddressFrom(node: Element | null): CellAddress | null {
  const cell = node?.closest<HTMLElement>("td[data-row][data-column]");
  if (!cell) return null;
  const row = Number(cell.dataset.row);
  const column = Number(cell.dataset.column);
  if (!Number.isInteger(row) || !Number.isInteger(column)) return null;
  return { row, column };
}

interface GridSurfaceProps {
  rows: readonly (readonly string[])[];
  /** The sheet's widest row; every grid row draws this many cells. */
  columns: number;
  label: string;
  /** What an empty file or sheet says instead of a grid. */
  emptyText: string;
  /** False when the Question disables copying the Materials text (#389). */
  copyAllowed: boolean;
}

/**
 * One sheet's data grid (#293).
 *
 * A range is selected by pointer drag or Shift+click and shown as `B2:D5`;
 * Ctrl/Cmd+C or the Copy selection action copies exactly that rectangle as TSV.
 * Selection lives in sheet coordinates, not page coordinates, so it survives
 * paging and a rectangle spanning two pages still copies whole.
 *
 * Paging replaces the old hard 200-row cap: a long workbook is always one page
 * of DOM, every row is reachable, and the status line says which slice is up.
 */
function GridSurface({ rows, columns, label, emptyText, copyAllowed }: GridSurfaceProps) {
  const [pageIndex, setPageIndex] = useState(0);
  const page = gridPage(rows.length, pageIndex);
  const [selection, setSelection] = useState<GridSelection | null>(null);
  const [notice, setNotice] = useState("");
  const gridRef = useRef<HTMLTableElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<GridSelection | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const range = useMemo(
    () => (selection ? cellRangeFrom(selection.anchor, selection.focus) : null),
    [selection],
  );

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const flash = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(""), 2_000);
  }, []);

  const copySelection = useCallback(async () => {
    if (!copyAllowed || !selection) return;
    const selected = cellRangeFrom(selection.anchor, selection.focus);
    const tsv = serialiseCellRange(rows, selected);
    if (tsv === "") {
      flash("Nothing to copy");
      return;
    }
    try {
      await navigator.clipboard.writeText(tsv);
      flash(`Copied ${cellRangeReference(selected)} as TSV`);
    } catch {
      flash("Copy is unavailable in this browser");
    }
  }, [copyAllowed, flash, rows, selection]);

  /* --------------------------------------------------- range selection */

  const beginSelection = (event: ReactPointerEvent<HTMLTableElement>): void => {
    if (event.button !== 0) return;
    const cell = event.target instanceof Element ? cellAddressFrom(event.target) : null;
    if (!cell) return;
    // The drag is the selection gesture: suppress the browser's own text
    // selection and take focus so the grid keeps the keyboard afterwards.
    event.preventDefault();
    gridRef.current?.focus({ preventScroll: true });
    const next: GridSelection =
      event.shiftKey && selection
        ? { anchor: selection.anchor, focus: cell }
        : { anchor: cell, focus: cell };
    dragRef.current = next;
    setSelection(next);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const extendSelection = (event: ReactPointerEvent<HTMLTableElement>): void => {
    const drag = dragRef.current;
    if (!drag) return;
    // Edge auto-scroll, so a drag can reach the rows just past the viewport.
    const scroller = scrollerRef.current;
    if (scroller) {
      const box = scroller.getBoundingClientRect();
      if (event.clientY < box.top + 24) scroller.scrollTop = Math.max(0, scroller.scrollTop - 14);
      else if (event.clientY > box.bottom - 24) scroller.scrollTop += 14;
    }
    const cell = cellAddressFrom(document.elementFromPoint(event.clientX, event.clientY));
    if (!cell || (cell.row === drag.focus.row && cell.column === drag.focus.column)) return;
    const next: GridSelection = { anchor: drag.anchor, focus: cell };
    dragRef.current = next;
    setSelection(next);
  };

  const endSelection = (): void => {
    dragRef.current = null;
  };

  const onGridKeyDown = (event: ReactKeyboardEvent<HTMLTableElement>): void => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
      if (!selection) return;
      event.preventDefault();
      if (copyAllowed) void copySelection();
      return;
    }
    if (event.key === "Escape") {
      if (!selection) return;
      event.preventDefault();
      setSelection(null);
      return;
    }
    const direction = ARROW_DIRECTIONS[event.key];
    if (!direction || page.end <= page.start) return;
    event.preventDefault();
    const base = selection?.focus ?? { row: page.start, column: 0 };
    const next: CellAddress = {
      row: Math.max(page.start, Math.min(page.end - 1, base.row + direction.row)),
      column: Math.max(0, Math.min(Math.max(0, columns - 1), base.column + direction.column)),
    };
    setSelection({ anchor: event.shiftKey && selection ? selection.anchor : next, focus: next });
  };

  /* ------------------------------------------------------------- render */

  const reference = range ? cellRangeReference(range) : "";
  const visible = rows.slice(page.start, page.end);
  return (
    <>
      <div className="dv-body" ref={scrollerRef}>
        {visible.length === 0 || columns === 0 ? (
          <p className="viewer-muted">{emptyText}</p>
        ) : (
          <table
            className="dv-grid"
            role="grid"
            aria-label={label}
            aria-multiselectable="true"
            tabIndex={0}
            ref={gridRef}
            onPointerDown={beginSelection}
            onPointerMove={extendSelection}
            onPointerUp={endSelection}
            onPointerCancel={endSelection}
            onKeyDown={onGridKeyDown}
          >
            <thead>
              <tr>
                <th className="dv-corner" aria-hidden="true" />
                {Array.from({ length: columns }, (_, columnIndex) => (
                  <th
                    key={columnIndex}
                    scope="col"
                    aria-selected={
                      range && columnIndex >= range.left && columnIndex <= range.right ? true : undefined
                    }
                  >
                    {columnLabel(columnIndex)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row, offset) => {
                const rowIndex = page.start + offset;
                return (
                  <tr key={rowIndex} data-row={rowIndex}>
                    <th
                      className="dv-rownum"
                      scope="row"
                      aria-selected={range && rowIndex >= range.top && rowIndex <= range.bottom ? true : undefined}
                    >
                      {rowIndex + 1}
                    </th>
                    {Array.from({ length: columns }, (_, columnIndex) => {
                      const value = row[columnIndex] ?? "";
                      const selected = range !== null && cellRangeContains(range, rowIndex, columnIndex);
                      return (
                        <td
                          key={columnIndex}
                          data-row={rowIndex}
                          data-column={columnIndex}
                          data-cell={cellReference(rowIndex, columnIndex)}
                          data-anchor={
                            selection &&
                            selection.anchor.row === rowIndex &&
                            selection.anchor.column === columnIndex
                              ? "true"
                              : undefined
                          }
                          className={isNumericCell(value) ? "num" : undefined}
                          aria-selected={selected ? true : undefined}
                        >
                          {value}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="dv-status">
        <span className="dv-status-text">{gridRowStatus(page)}</span>
        {range ? (
          <span className="dv-selection">
            <span className="dv-selection-ref" title={`Selected range ${reference}`}>
              {reference}
            </span>
            {copyAllowed ? (
              <button
                type="button"
                className="dv-copy"
                onClick={() => void copySelection()}
                aria-label={`Copy selection ${reference} as TSV`}
              >
                Copy selection
              </button>
            ) : null}
          </span>
        ) : (
          <span className="dv-hint">drag or Shift-click to select cells</span>
        )}
        {page.count > 1 ? (
          <span className="dv-pager" role="group" aria-label="Grid pages">
            <button
              type="button"
              className="dv-page-btn"
              aria-label="First page"
              title="First page"
              disabled={page.index === 0}
              onClick={() => setPageIndex(0)}
            >
              «
            </button>
            <button
              type="button"
              className="dv-page-btn"
              aria-label="Previous page"
              title="Previous page"
              disabled={page.index === 0}
              onClick={() => setPageIndex(page.index - 1)}
            >
              ‹
            </button>
            <span className="dv-page-no">
              Page {page.index + 1} of {page.count}
            </span>
            <button
              type="button"
              className="dv-page-btn"
              aria-label="Next page"
              title="Next page"
              disabled={page.index >= page.count - 1}
              onClick={() => setPageIndex(page.index + 1)}
            >
              ›
            </button>
            <button
              type="button"
              className="dv-page-btn"
              aria-label="Last page"
              title="Last page"
              disabled={page.index >= page.count - 1}
              onClick={() => setPageIndex(page.count - 1)}
            >
              »
            </button>
          </span>
        ) : null}
        <span className="dv-note" role="status" aria-live="polite">
          {notice}
        </span>
      </div>
    </>
  );
}

function CsvPanel({
  material,
  text,
  copyAllowed,
}: {
  material: ExamineeMaterialItem;
  text: string;
  copyAllowed: boolean;
}) {
  const name = materialDisplayName(material);
  const rows = useMemo(() => normaliseTableRows(parseDelimitedText(text)), [text]);
  const columns = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  return (
    <div className="dv-frame">
      <div className="dv-bar">
        <span className="dv-title">{name}</span>
        <span className="dv-meta">
          {rows.length} rows × {columns} columns · comma separated
        </span>
        <span className="dv-tag">Read-only</span>
      </div>
      <GridSurface
        rows={rows}
        columns={columns}
        label={`${name} data`}
        emptyText="This file has no rows."
        copyAllowed={copyAllowed}
      />
    </div>
  );
}

function XlsxPanel({
  material,
  text,
  copyAllowed,
}: {
  material: ExamineeMaterialItem;
  text: string;
  copyAllowed: boolean;
}) {
  const name = materialDisplayName(material);
  const sheets = useMemo(() => parseWorkbookText(text), [text]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const index = Math.min(sheetIndex, sheets.length - 1);
  const sheet = sheets[index] ?? { name: "Sheet 1", rows: [] };
  const columns = sheet.rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  return (
    <div className="dv-frame">
      <div className="dv-bar">
        <span className="dv-title">{name}</span>
        <span className="dv-meta">
          {sheets.length} sheet{sheets.length === 1 ? "" : "s"} · {sheet.rows.length} rows
        </span>
        <span className="dv-tag">Read-only</span>
      </div>
      {/* Keyed by sheet: a different sheet starts on page 1 with no selection. */}
      <GridSurface
        key={index}
        rows={sheet.rows}
        columns={columns}
        label={`${name} · ${sheet.name}`}
        emptyText="This sheet has no rows."
        copyAllowed={copyAllowed}
      />
      <div className="xl-sheetbar">
        {sheets.length > 1 ? (
          <div className="xl-sheet-tabs" role="tablist" aria-label="Workbook sheets">
            {sheets.map((candidate, candidateIndex) => (
              <button
                key={`${candidate.name}-${candidateIndex}`}
                type="button"
                role="tab"
                aria-selected={candidateIndex === index}
                className="xl-sheet-tab"
                onClick={() => setSheetIndex(candidateIndex)}
              >
                {candidate.name}
              </button>
            ))}
          </div>
        ) : null}
        <span className="xl-sheet-status">
          Sheet {index + 1} of {sheets.length} · {columns} columns
        </span>
      </div>
    </div>
  );
}

function ImagePanel({ material }: { material: ExamineeMaterialItem }) {
  const name = materialDisplayName(material);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [canvasBox, setCanvasBox] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  /** `null` is Fit (#293): the factor follows the canvas until the user zooms. */
  const [zoom, setZoom] = useState<number | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<HTMLImageElement>(null);

  const measureCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The padding belongs to the frame, not to the area Fit may use.
    const style = window.getComputedStyle(canvas);
    const horizontal = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
    const vertical = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    setCanvasBox({
      width: Math.max(0, canvas.clientWidth - horizontal),
      height: Math.max(0, canvas.clientHeight - vertical),
    });
  }, []);

  // Fit is measured, never guessed: a column drag or a window resize re-runs the
  // same arithmetic, so the percentage readout stays truthful.
  useLayoutEffect(() => {
    measureCanvas();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureCanvas);
    if (canvasRef.current) observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, [measureCanvas]);

  // A cached image can finish before React attaches onLoad, so read it on mount too.
  useLayoutEffect(() => {
    const art = artRef.current;
    if (art?.complete && art.naturalWidth > 0) {
      setNatural({ width: art.naturalWidth, height: art.naturalHeight });
    }
  }, [material.previewUrl]);

  const onImageLoad = (event: SyntheticEvent<HTMLImageElement>): void => {
    const art = event.currentTarget;
    setNatural({ width: art.naturalWidth, height: art.naturalHeight });
  };

  const fit = natural
    ? fitImageZoom({
        naturalWidth: natural.width,
        naturalHeight: natural.height,
        viewportWidth: canvasBox.width,
        viewportHeight: canvasBox.height,
      })
    : 1;
  const applied = effectiveImageZoom(zoom, fit);
  const percent = imageZoomPercent(applied);
  const zoomBy = (direction: -1 | 1): void => setZoom(stepImageZoom(applied, direction));

  return (
    <div className="img-frame">
      <div className="viewer-bar">
        <span className="vb-title">{name}</span>
        <span className="vb-meta">Image · read-only</span>
        <span className="img-zoom" role="group" aria-label="Image zoom">
          <button
            type="button"
            className="img-zoom-btn"
            onClick={() => zoomBy(-1)}
            disabled={applied <= IMAGE_MIN_ZOOM}
            aria-label="Zoom out"
            title="Zoom out"
          >
            <span aria-hidden="true">−</span>
          </button>
          <span className="img-zoom-readout" role="status" aria-live="polite">
            {percent}%
          </span>
          <button
            type="button"
            className="img-zoom-btn"
            onClick={() => zoomBy(1)}
            disabled={applied >= IMAGE_MAX_ZOOM}
            aria-label="Zoom in"
            title="Zoom in"
          >
            <span aria-hidden="true">+</span>
          </button>
          <button
            type="button"
            className="img-fit"
            onClick={() => setZoom(null)}
            aria-pressed={zoom === null}
            title="Fit the image to the viewer"
          >
            Fit
          </button>
        </span>
      </div>
      <div className="img-canvas" ref={canvasRef}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL */}
        <img
          className="img-art"
          ref={artRef}
          src={material.previewUrl}
          alt={name}
          onLoad={onImageLoad}
          style={natural ? { width: `${Math.round(natural.width * applied)}px`, maxWidth: "none" } : undefined}
        />
      </div>
      <p className="img-caption">
        {name} · read-only · zoom with − / + or Fit; the original downloads from the toolbar or the brief rail.
      </p>
    </div>
  );
}

function UnsupportedPanel({ material }: { material: ExamineeMaterialItem }) {
  return (
    <div className="viewer-unsupported">
      <h3>No preview for this file type</h3>
      <p>
        {materialDisplayName(material)} is part of the case file, but this viewer does not render{" "}
        {materialExtension(material)} files. Download the original to read it in full.
      </p>
      {material.downloadUrl ? (
        <a className="btn btn-secondary btn-sm" href={material.downloadUrl}>
          <DownloadIcon aria-hidden="true" />
          Download {materialDisplayName(material)}
        </a>
      ) : (
        <p className="viewer-muted">This file is not offered as a download.</p>
      )}
    </div>
  );
}
