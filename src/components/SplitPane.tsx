"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clampSplitValue,
  describeSplitValue,
  parseStoredSplitValue,
  splitAriaPercent,
  splitValueFromPointer,
  stepSplitValue,
  type SplitAnchor,
  type SplitBounds,
  type SplitUnit,
} from "@/lib/split-pane";

/**
 * One resizable split, shared by the two Question surfaces (Exam Question UI).
 *
 * The single-turn Materials panel measures itself as a fraction of its container
 * so it scales with the viewport; the Conversation case-file rail measures itself
 * in pixels because the design pins it to a fixed reading width. Everything else
 * — pointer capture, keyboard stepping, double-click reset, clamped persistence —
 * is identical, so it lives here once. Layout stays with the CSS: the hook only
 * publishes the value through a CSS custom property.
 */
export interface ResizableSplitOptions extends SplitBounds {
  /** Browser-storage key, per surface, so the two panes remember independently. */
  storageKey: string;
  /** `fraction` of the container width, or a `pixels` width. */
  unit: SplitUnit;
  /** Keyboard step in the same unit as the value. */
  step: number;
  /** Accessible name for the separator, e.g. "Materials panel width". */
  label: string;
  /** CSS custom property the layout reads (e.g. `--split-fraction`). */
  cssVariable: string;
  /**
   * Which container edge the pane grows from. The Conversation's chat column is
   * right-anchored, so dragging its separator left makes it wider.
   */
  anchor?: SplitAnchor;
  /**
   * A container element shared with another split. The Conversation has two
   * separators inside one grid, so both hooks measure the same element.
   */
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

export interface ResizableSplit {
  /** The current split value in the configured unit (pixels or fraction). */
  value: number;
  isDragging: boolean;
  /** Spread onto the layout container: owns the measurement ref and the CSS variable. */
  containerProps: {
    ref: React.RefObject<HTMLDivElement | null>;
    style: React.CSSProperties;
  };
  /** Spread onto the divider element: separator semantics, pointer and key handling. */
  handleProps: React.HTMLAttributes<HTMLDivElement>;
}

function readStoredValue(storageKey: string, bounds: SplitBounds): number | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) return null;
    return parseStoredSplitValue(raw, bounds);
  } catch {
    // Private mode or a blocked storage partition: keep the default silently.
    return null;
  }
}

function storeValue(storageKey: string, value: number): void {
  try {
    window.localStorage.setItem(storageKey, String(value));
  } catch {
    // Persistence is a convenience, never a requirement: the split still works.
  }
}

export function useResizableSplit(options: ResizableSplitOptions): ResizableSplit {
  const {
    storageKey,
    unit,
    step,
    label,
    cssVariable,
    min,
    max,
    defaultValue,
    anchor = "start",
    containerRef: sharedContainerRef,
  } = options;
  const [value, setValueState] = useState(() => clampSplitValue(defaultValue, min, max));
  const [isDragging, setIsDragging] = useState(false);
  const ownedContainerRef = useRef<HTMLDivElement | null>(null);
  const containerRef = sharedContainerRef ?? ownedContainerRef;
  const valueRef = useRef(value);
  const dragOffsetRef = useRef(0);
  valueRef.current = value;

  // Restore after mount, not during render: the server cannot know the stored
  // width, and reading storage in the initialiser would break hydration.
  useEffect(() => {
    const restored = readStoredValue(storageKey, { min, max, defaultValue });
    if (restored === null) return;
    valueRef.current = restored;
    setValueState(restored);
  }, [storageKey, min, max, defaultValue]);

  const setValue = useCallback(
    (next: number, persist: boolean) => {
      const clamped = clampSplitValue(next, min, max);
      valueRef.current = clamped;
      setValueState(clamped);
      if (persist) storeValue(storageKey, clamped);
    },
    [storageKey, min, max],
  );

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      // Remember where inside the divider the pointer grabbed it, so the pane edge
      // does not jump to the pointer when the drag starts.
      const paneEdge =
        anchor === "end"
          ? unit === "fraction"
            ? rect.left + (1 - valueRef.current) * rect.width
            : rect.left + rect.width - valueRef.current
          : unit === "fraction"
            ? rect.left + valueRef.current * rect.width
            : rect.left + valueRef.current;
      dragOffsetRef.current = event.clientX - paneEdge;
      event.currentTarget.setPointerCapture(event.pointerId);
      setIsDragging(true);
      event.preventDefault();
    },
    [anchor, unit, containerRef],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging) return;
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      setValue(
        splitValueFromPointer({
          pointerX: event.clientX,
          containerLeft: rect.left,
          containerWidth: rect.width,
          unit,
          min,
          max,
          grabOffset: dragOffsetRef.current,
          anchor,
        }),
        false,
      );
    },
    [isDragging, unit, min, max, anchor, setValue, containerRef],
  );

  const finishDrag = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    storeValue(storageKey, valueRef.current);
  }, [isDragging, storageKey]);

  const onLostPointerCapture = useCallback(() => {
    setIsDragging(false);
    storeValue(storageKey, valueRef.current);
  }, [storageKey]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      let next: number | null = null;
      // A right-anchored pane grows as its divider moves left.
      const arrowLeft: -1 | 1 = anchor === "end" ? 1 : -1;
      const arrowRight: -1 | 1 = anchor === "end" ? -1 : 1;
      if (event.key === "ArrowLeft") next = stepSplitValue(valueRef.current, arrowLeft, step, min, max);
      else if (event.key === "ArrowRight") next = stepSplitValue(valueRef.current, arrowRight, step, min, max);
      else if (event.key === "Home") next = min;
      else if (event.key === "End") next = max;
      if (next === null) return;
      event.preventDefault();
      setValue(next, true);
    },
    [step, min, max, anchor, setValue],
  );

  const onDoubleClick = useCallback(() => {
    setValue(defaultValue, true);
  }, [defaultValue, setValue]);

  const percent = splitAriaPercent(value, min, max);
  const containerStyle = {
    [cssVariable]: unit === "fraction" ? String(value) : `${value}px`,
  } as React.CSSProperties;

  return {
    value,
    isDragging,
    containerProps: { ref: containerRef, style: containerStyle },
    handleProps: {
      role: "separator",
      tabIndex: 0,
      "aria-orientation": "vertical",
      "aria-valuemin": 0,
      "aria-valuemax": 100,
      "aria-valuenow": percent,
      "aria-valuetext": `${label}: ${describeSplitValue(value, unit)}`,
      "aria-label": label,
      title: `${label} — drag or use the arrow keys; double-click to reset`,
      onPointerDown,
      onPointerMove,
      onPointerUp: finishDrag,
      onPointerCancel: finishDrag,
      onLostPointerCapture,
      onKeyDown,
      onDoubleClick,
    },
  };
}

/** The divider markup: one element, with the grip drawn from its CSS class. */
export function SplitterHandle({ split, className = "" }: { split: ResizableSplit; className?: string }) {
  const dragging = split.isDragging ? " is-dragging" : "";
  const extra = className === "" ? "" : ` ${className}`;
  return <div {...split.handleProps} className={`split-handle${dragging}${extra}`} />;
}

/** The split layout container (the single-turn Question surface uses this). */
export function SplitPane({ split, children }: { split: ResizableSplit; children: React.ReactNode }) {
  const dragging = split.isDragging ? " is-dragging" : "";
  return (
    <div {...split.containerProps} className={`split-pane${dragging}`}>
      {children}
    </div>
  );
}
