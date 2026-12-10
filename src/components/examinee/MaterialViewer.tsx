"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { CloseIcon, DownloadIcon } from "@/components/icons";
import { formatBytes } from "@/lib/format";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import {
  cellReference,
  columnLabel,
  isNumericCell,
  materialDisplayName,
  materialExtension,
  materialRenderHint,
  materialTypeLabel,
  materialViewerKind,
  normaliseTableRows,
  parseDelimitedText,
  parseWorkbookText,
  tabDropIndex,
  type MaterialViewerKind,
} from "@/lib/material-workspace";
import { ChatMarkdown } from "./ChatMarkdown";

/** Rows rendered per sheet: enough to read the data, never an unbounded DOM. */
const GRID_ROW_LIMIT = 200;

interface MaterialViewerProps {
  materials: ExamineeMaterialItem[];
  /** Open tab ids, in strip order. */
  tabs: string[];
  activeId: string | null;
  onActivate: (materialItemId: string) => void;
  onClose: (materialItemId: string) => void;
  /** Commits a pointer/keyboard reorder; the index excludes the dragged tab. */
  onReorder: (materialItemId: string, toIndex: number) => void;
  /** Files In: offer the open downloadable material for forwarding into a Turn. */
  forwardable: boolean;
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
 * Rendering is read-only and copyable: Markdown through the product's sanitising
 * renderer, TXT with a line-number gutter, CSV and the XLSX extraction text as
 * data grids (client-side, no workbook binary), and images through their signed
 * preview URL. PDF and other formats are listed and downloaded, never rendered.
 * Every frame is `width: 100%` so content fits the resizable column.
 */
export function MaterialViewer({
  materials,
  tabs,
  activeId,
  onActivate,
  onClose,
  onReorder,
  forwardable,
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
  }, [flashCopyNotice]);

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
              {forwardable && downloadUrl ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-pressed={forwarded}
                  onClick={() => onToggleForward(activeMaterial.id)}
                >
                  {forwarded ? "Forwarded to agent" : "Forward into a Turn"}
                </button>
              ) : null}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyViewerContent()}>
                Copy
              </button>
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
                {copyNotice}
              </span>
            </span>
          </div>
          <div className="viewer-content" ref={contentRef} role="tabpanel" aria-label={materialDisplayName(activeMaterial)}>
            <MaterialPanel key={activeMaterial.id} material={activeMaterial} kind={viewerKind ?? "unsupported"} />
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

function MaterialPanel({ material, kind }: { material: ExamineeMaterialItem; kind: MaterialViewerKind }) {
  const text = material.kind === "text" ? (material.text ?? "") : (material.extractedText ?? "");
  switch (kind) {
    case "markdown":
      return <MarkdownPanel material={material} text={text} />;
    case "text":
      return <TextPanel material={material} text={text} />;
    case "csv":
      return <CsvPanel material={material} text={text} />;
    case "xlsx":
      return <XlsxPanel material={material} text={text} />;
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

function DataGrid({ rows, label }: { rows: readonly (readonly string[])[]; label: string }) {
  const columns = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  const visible = rows.slice(0, GRID_ROW_LIMIT);
  return (
    <table className="dv-grid" aria-label={label}>
      <thead>
        <tr>
          <th className="dv-corner" aria-hidden="true" />
          {Array.from({ length: columns }, (_, index) => (
            <th key={index} scope="col">
              {columnLabel(index)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {visible.map((row, rowIndex) => (
          <tr key={rowIndex}>
            <th className="dv-rownum" scope="row">
              {rowIndex + 1}
            </th>
            {Array.from({ length: columns }, (_, columnIndex) => {
              const value = row[columnIndex] ?? "";
              return (
                <td key={columnIndex} data-cell={cellReference(rowIndex, columnIndex)} className={isNumericCell(value) ? "num" : undefined}>
                  {value}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GridStatus({ shown, total }: { shown: number; total: number }) {
  return (
    <div className="dv-status">
      Read-only · select cells or text to copy
      {total > shown ? ` · showing ${shown} of ${total} rows` : ` · ${total} rows`}
    </div>
  );
}

function CsvPanel({ material, text }: { material: ExamineeMaterialItem; text: string }) {
  const name = materialDisplayName(material);
  const rows = useMemo(() => normaliseTableRows(parseDelimitedText(text)), [text]);
  const columns = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  const shown = Math.min(rows.length, GRID_ROW_LIMIT);
  return (
    <div className="dv-frame">
      <div className="dv-bar">
        <span className="dv-title">{name}</span>
        <span className="dv-meta">
          {rows.length} rows × {columns} columns · comma separated
        </span>
        <span className="dv-tag">Read-only</span>
      </div>
      <div className="dv-body">
        {rows.length === 0 ? (
          <p className="viewer-muted">This file has no rows.</p>
        ) : (
          <DataGrid rows={rows.slice(0, GRID_ROW_LIMIT)} label={`${name} data`} />
        )}
      </div>
      <GridStatus shown={shown} total={rows.length} />
    </div>
  );
}

function XlsxPanel({ material, text }: { material: ExamineeMaterialItem; text: string }) {
  const name = materialDisplayName(material);
  const sheets = useMemo(() => parseWorkbookText(text), [text]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const index = Math.min(sheetIndex, sheets.length - 1);
  const sheet = sheets[index] ?? { name: "Sheet 1", rows: [] };
  const columns = sheet.rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  const shown = Math.min(sheet.rows.length, GRID_ROW_LIMIT);
  return (
    <div className="dv-frame">
      <div className="dv-bar">
        <span className="dv-title">{name}</span>
        <span className="dv-meta">
          {sheets.length} sheet{sheets.length === 1 ? "" : "s"} · {sheet.rows.length} rows
        </span>
        <span className="dv-tag">Read-only</span>
      </div>
      <div className="dv-body">
        {sheet.rows.length === 0 ? (
          <p className="viewer-muted">This sheet has no rows.</p>
        ) : (
          <DataGrid rows={sheet.rows.slice(0, GRID_ROW_LIMIT)} label={`${name} · ${sheet.name}`} />
        )}
      </div>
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
          {sheet.rows.length > shown ? ` · ${shown} of ${sheet.rows.length} rows` : ""}
        </span>
      </div>
    </div>
  );
}

function ImagePanel({ material }: { material: ExamineeMaterialItem }) {
  const name = materialDisplayName(material);
  return (
    <div className="img-frame">
      <div className="viewer-bar">
        <span className="vb-title">{name}</span>
        <span className="vb-meta">Image · read-only</span>
      </div>
      <div className="img-canvas">
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL */}
        <img className="img-art" src={material.previewUrl} alt={name} />
      </div>
      <p className="img-caption">{name} · read-only · the original downloads from the toolbar or the brief rail.</p>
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
