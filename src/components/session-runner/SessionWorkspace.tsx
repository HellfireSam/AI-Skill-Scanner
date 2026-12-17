"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { SplitterHandle, useResizableSplit, type ResizableSplit } from "@/components/SplitPane";
import { ChatRail } from "@/components/examinee/ChatRail";
import { MaterialViewer } from "@/components/examinee/MaterialViewer";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import type { AllowCopySettings } from "@/lib/types";
import {
  BRIEF_DEFAULT_WIDTH,
  BRIEF_MAX_WIDTH,
  BRIEF_MIN_WIDTH,
  CHAT_DEFAULT_WIDTH,
  CHAT_MAX_WIDTH,
  CHAT_MIN_WIDTH,
  EMPTY_MATERIAL_TABS,
  activateMaterialTab,
  closeMaterialTab,
  initialMaterialTabState,
  moveMaterialTab,
  openMaterialTab,
  workspaceColumns,
  type MaterialTabState,
} from "@/lib/material-workspace";

/**
 * The three-column Session workspace shell (#353; three-column workspace #286).
 *
 * The Conversation and single-turn surfaces share the case-file rail, the
 * Materials viewer with its tab strip, the two resizable splits and the
 * narrow-screen sheets; only the split's persistence key, accessible label and
 * the answer column's contents differ. Keeping that chrome here means a
 * workspace change lands once and every delivery mode gets it.
 *
 * The open material tabs are a client-only Session preference: the Attempt
 * journey starts with the Materials viewer closed, while direct and Preview
 * mounts open the first shown Material. Nothing is written anywhere.
 */
export interface SessionWorkspaceOptions {
  materialItems: ExamineeMaterialItem[];
  /** Whether the workspace starts with the first shown Material open. */
  openMaterialsInitially: boolean;
  /** Browser-storage key for the brief rail split. */
  briefSplitKey: string;
  /** Browser-storage key and accessible label for the answer column split. */
  answerSplitKey: string;
  answerLabel: string;
}

/** The controls the surface's header and workspace need from one shell instance. */
export interface SessionWorkspaceChrome {
  shellRef: RefObject<HTMLDivElement | null>;
  briefSplit: ResizableSplit;
  answerSplit: ResizableSplit;
  gridColumns: string | undefined;
  twoColumn: boolean;
  railOpen: boolean;
  openRail: () => void;
  closeRail: () => void;
  viewerOpen: boolean;
  closeViewer: () => void;
  /** The header's Materials control; undefined when the Question has no Materials. */
  onOpenMaterials: (() => void) | undefined;
  openMaterial: (materialItemId: string) => void;
  activeMaterialId: string | null;
  openTabs: string[];
  activateMaterial: (materialItemId: string) => void;
  closeMaterial: (materialItemId: string) => void;
  reorderMaterial: (materialItemId: string, toIndex: number) => void;
}

/** Owns the Session workspace state: splits, materials tabs, sheets and the narrow layout. */
export function useSessionWorkspace(options: SessionWorkspaceOptions): SessionWorkspaceChrome {
  const { materialItems, openMaterialsInitially, briefSplitKey, answerSplitKey, answerLabel } = options;
  const [railOpen, setRailOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [tabState, setTabState] = useState<MaterialTabState>(() =>
    openMaterialsInitially ? initialMaterialTabState(materialItems) : EMPTY_MATERIAL_TABS,
  );
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [shellWidth, setShellWidth] = useState(0);
  const [narrow, setNarrow] = useState(false);

  // Two reading widths, both persisted per browser: the brief is 340px (280–480)
  // and the answer column 520px (420–720), growing leftwards from the right edge.
  const briefSplit = useResizableSplit({
    storageKey: briefSplitKey,
    defaultValue: BRIEF_DEFAULT_WIDTH,
    min: BRIEF_MIN_WIDTH,
    max: BRIEF_MAX_WIDTH,
    unit: "pixels",
    step: 8,
    label: "Brief rail width",
    cssVariable: "--rail-width",
    containerRef: shellRef,
  });
  const answerSplit = useResizableSplit({
    storageKey: answerSplitKey,
    defaultValue: CHAT_DEFAULT_WIDTH,
    min: CHAT_MIN_WIDTH,
    max: CHAT_MAX_WIDTH,
    unit: "pixels",
    step: 8,
    label: answerLabel,
    cssVariable: "--chat-width",
    anchor: "end",
    containerRef: shellRef,
  });

  // At ≤1100px the answer column owns the width and the brief/viewer are sheets,
  // so the desktop grid columns must not be applied inline. A layout effect so a
  // narrow first paint never flashes the desktop grid.
  useLayoutEffect(() => {
    const query = window.matchMedia("(max-width: 1100px)");
    const update = (): void => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // The workspace's seven grid tracks are explicit pixel lengths so the 200ms
  // three-to-two-column collapse is one animatable grid transition. Measure the
  // shell once it exists and whenever the viewport (or a stored width) changes.
  useLayoutEffect(() => {
    const element = shellRef.current;
    if (!element) return;
    const measure = (): void => setShellWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [narrow]);

  // Close either narrow sheet with Escape, like any other disclosure.
  useEffect(() => {
    if (!railOpen && !viewerOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setRailOpen(false);
      setViewerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [railOpen, viewerOpen]);

  const materialIds = useMemo(() => new Set(materialItems.map((material) => material.id)), [materialItems]);
  const openTabs = useMemo(
    () => tabState.tabs.filter((id) => materialIds.has(id)),
    [materialIds, tabState.tabs],
  );
  const activeMaterialId =
    tabState.activeId !== null && openTabs.includes(tabState.activeId) ? tabState.activeId : (openTabs[0] ?? null);
  // No material open: the centre column and its separator collapse and the answer
  // column is capped at 720px and centred in the freed width (#286).
  const twoColumn = !narrow && openTabs.length === 0;
  const gridColumns =
    !narrow && shellWidth > 0
      ? workspaceColumns({
          containerWidth: shellWidth,
          briefWidth: briefSplit.value,
          chatWidth: answerSplit.value,
          twoColumn,
        })
      : undefined;

  const openRail = useCallback(() => setRailOpen(true), []);
  const closeRail = useCallback(() => setRailOpen(false), []);
  const closeViewer = useCallback(() => setViewerOpen(false), []);
  const openMaterial = useCallback((materialItemId: string) => {
    setTabState((current) => openMaterialTab(current, materialItemId));
    setViewerOpen(true);
    // On a narrow screen the brief is a sheet: opening a file replaces it with
    // the viewer sheet rather than leaving both stacked.
    setRailOpen(false);
  }, []);
  const activateMaterial = useCallback((materialItemId: string) => {
    setTabState((current) => activateMaterialTab(current, materialItemId));
  }, []);
  const closeMaterial = useCallback((materialItemId: string) => {
    setTabState((current) => closeMaterialTab(current, materialItemId));
  }, []);
  const reorderMaterial = useCallback((materialItemId: string, toIndex: number) => {
    setTabState((current) => moveMaterialTab(current, materialItemId, toIndex));
  }, []);

  return {
    shellRef,
    briefSplit,
    answerSplit,
    gridColumns,
    twoColumn,
    railOpen,
    openRail,
    closeRail,
    viewerOpen,
    closeViewer,
    onOpenMaterials: materialItems.length > 0 ? () => setViewerOpen(true) : undefined,
    openMaterial,
    activeMaterialId,
    openTabs,
    activateMaterial,
    closeMaterial,
    reorderMaterial,
  };
}

/**
 * The shared workspace markup: brief rail, resizable splits, Materials viewer
 * and the answer column the surface passes as children.
 */
export function SessionWorkspace({
  workspace,
  statement,
  desiredAnswer,
  materialItems,
  allowCopy,
  filesIn,
  imagesIn = false,
  forwardingMode = "conversation",
  forwardedIds,
  onToggleForward,
  children,
}: {
  workspace: SessionWorkspaceChrome;
  statement: string;
  desiredAnswer: string;
  materialItems: ExamineeMaterialItem[];
  allowCopy: AllowCopySettings;
  /** Files In: offer Attach to prompt for the open file Material when Forwardable is on. */
  filesIn: boolean;
  /** Images In: required for an image Material to be attached to the prompt. */
  imagesIn?: boolean;
  /**
   * Forwarding rule (#409): Conversation needs Files In / Images In; Single
   * prompt forwards eligible Materials without those authored capabilities; an
   * answer-key Question offers no attach action.
   */
  forwardingMode?: "conversation" | "single_prompt" | "none";
  forwardedIds: string[];
  onToggleForward: (materialItemId: string) => void;
  children: ReactNode;
}) {
  return (
    <div
      ref={workspace.shellRef}
      className={[
        "chat-shell",
        workspace.twoColumn ? "is-two-col" : "",
        workspace.briefSplit.isDragging || workspace.answerSplit.isDragging ? "is-resizing" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        ...workspace.briefSplit.containerProps.style,
        ...workspace.answerSplit.containerProps.style,
        ...(workspace.gridColumns ? { gridTemplateColumns: workspace.gridColumns } : {}),
      }}
    >
      <ChatRail
        statement={statement}
        // #226's hidden-while-working rule is superseded by the settled round-4
        // decision (#343): Expected output shows in the rail throughout Single
        // prompt and Multiple choice sessions too, exactly as Conversation does.
        desiredAnswer={desiredAnswer}
        materials={materialItems}
        allowCopy={allowCopy}
        activeMaterialId={workspace.activeMaterialId}
        onOpenMaterial={workspace.openMaterial}
        open={workspace.railOpen}
        onClose={workspace.closeRail}
      />

      <SplitterHandle split={workspace.briefSplit} className="chat-rail-handle" />

      <MaterialViewer
        materials={materialItems}
        tabs={workspace.openTabs}
        activeId={workspace.activeMaterialId}
        onActivate={workspace.activateMaterial}
        onClose={workspace.closeMaterial}
        onReorder={workspace.reorderMaterial}
        copyAllowed={allowCopy.materials}
        filesIn={filesIn}
        imagesIn={imagesIn}
        forwardingMode={forwardingMode}
        forwardedIds={forwardedIds}
        onToggleForward={onToggleForward}
        open={workspace.viewerOpen}
        onCloseSheet={workspace.closeViewer}
        collapsed={workspace.twoColumn}
      />

      <SplitterHandle split={workspace.answerSplit} className="chat-viewer-handle" />

      {children}
    </div>
  );
}
