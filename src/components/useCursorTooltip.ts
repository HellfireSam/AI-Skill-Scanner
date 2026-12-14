"use client";

/**
 * Cursor-aligned tooltips (#140 follow-up).
 *
 * A tooltip that renders in one fixed spot next to its trigger stops making
 * sense the moment the pointer is somewhere else on the trigger: the issuer's
 * report was exactly that — "the tooltip popup floating window is not aligned
 * with my cursor placement". This module is the one dependency-free seam that
 * makes a tooltip follow the pointer, so the next tooltip gets the same
 * behaviour instead of inventing its own offsets.
 *
 * `placeCursorTooltip` is the pure geometry (pointer + tooltip size + viewport
 * in, coordinates out) and `useCursorTooltip` wires it to pointer and focus
 * events. Both are SSR-safe because nothing runs until an event fires.
 *
 * The visual layer stays in the stylesheet. The tooltip keeps its static
 * `position: absolute` anchoring and its `:hover` / `:focus-within` visibility;
 * the hook writes only `position: fixed` plus `left` / `top` (and `right` /
 * `bottom: auto`) on the tooltip element. So a page without JavaScript still
 * shows the popover in its old anchored spot, and hydration never compares
 * server/client styles because React never renders this positioning.
 */

import { useCallback, useRef } from "react";
import type { FocusEvent as ReactFocusEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";

/** Gap between the cursor and the tooltip's box on each axis. */
export const CURSOR_TOOLTIP_OFFSET_X = 12;
export const CURSOR_TOOLTIP_OFFSET_Y = 16;
/** Smallest distance the tooltip may keep from any viewport edge. */
export const CURSOR_TOOLTIP_MARGIN = 8;

export type TooltipPlacement = "below" | "above";

export interface TooltipPoint {
  x: number;
  y: number;
}

export interface TooltipSize {
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface TooltipPosition {
  left: number;
  top: number;
  /** Whether the tooltip ended up under or over the cursor. */
  placement: TooltipPlacement;
}

/** The trigger's viewport rect, used when the tooltip is opened by keyboard. */
export interface TooltipAnchor {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Put the tooltip just under and right of the pointer: `x + 12`, `y + 16`.
 *
 * Near the right edge it flips to the cursor's left and clamps, so the box
 * never leaves the viewport; near the bottom edge it flips above the cursor and
 * clamps the same way. The offset always keeps the cursor itself outside the
 * box, so the tooltip cannot steal the hover that opened it.
 */
export function placeCursorTooltip(
  point: TooltipPoint,
  size: TooltipSize,
  viewport: ViewportSize,
): TooltipPosition {
  const leftLimit = Math.max(CURSOR_TOOLTIP_MARGIN, viewport.width - size.width - CURSOR_TOOLTIP_MARGIN);
  const topLimit = Math.max(CURSOR_TOOLTIP_MARGIN, viewport.height - size.height - CURSOR_TOOLTIP_MARGIN);

  let left = point.x + CURSOR_TOOLTIP_OFFSET_X;
  if (left > leftLimit) {
    // Near the right edge: sit to the left of the cursor rather than hang off
    // the viewport, then clamp for the case where the tooltip is wider still.
    left = point.x - size.width - CURSOR_TOOLTIP_OFFSET_X;
  }
  left = clamp(left, CURSOR_TOOLTIP_MARGIN, leftLimit);

  let top = point.y + CURSOR_TOOLTIP_OFFSET_Y;
  let placement: TooltipPlacement = "below";
  if (top > topLimit) {
    const above = point.y - size.height - CURSOR_TOOLTIP_OFFSET_Y;
    // Flip above the cursor; if the tooltip is taller than the space above it,
    // clamp to the viewport instead of drifting off the top edge.
    top = above >= CURSOR_TOOLTIP_MARGIN ? above : topLimit;
    placement = "above";
  }
  top = clamp(top, CURSOR_TOOLTIP_MARGIN, topLimit);

  return { left: Math.round(left), top: Math.round(top), placement };
}

/**
 * Keyboard focus has no cursor to follow, so anchor the tooltip to the
 * trigger's own box — just under it — and clamp that placement as well.
 */
export function placeAnchorTooltip(
  anchor: TooltipAnchor,
  size: TooltipSize,
  viewport: ViewportSize,
): TooltipPosition {
  return placeCursorTooltip({ x: anchor.left, y: anchor.bottom }, size, viewport);
}

export interface CursorTooltipHandlers {
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onFocus: (event: ReactFocusEvent<HTMLElement>) => void;
}

export interface CursorTooltip {
  /** Attach to the tooltip element. */
  tooltipRef: RefObject<HTMLDivElement | null>;
  /** Spread on the trigger (the element the pointer hovers and keyboard focus lands on). */
  triggerProps: CursorTooltipHandlers;
}

/**
 * Follow the pointer inside the trigger, keep the tooltip in the viewport, and
 * fall back to trigger-anchored placement when focus arrives without a pointer
 * (Tab, or a programmatic focus).
 *
 * Visibility is deliberately not managed here: the stylesheet keeps opening the
 * tooltip on `:hover` / `:focus-within` and closing it when that ends, so the
 * hide-on-leave and hide-on-blur contract is unchanged.
 */
export function useCursorTooltip(): CursorTooltip {
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  /** Set while the pointer is over the trigger; null for keyboard-only focus. */
  const pointer = useRef<TooltipPoint | null>(null);

  const place = useCallback((position: TooltipPosition) => {
    const tooltip = tooltipRef.current;
    if (!tooltip) return;
    // Inline so the stylesheet's static anchor stays as the no-JavaScript
    // fallback while the live tooltip is viewport-positioned.
    tooltip.style.position = "fixed";
    tooltip.style.left = `${position.left}px`;
    tooltip.style.top = `${position.top}px`;
    tooltip.style.right = "auto";
    tooltip.style.bottom = "auto";
  }, []);

  const placeAtPoint = useCallback(
    (point: TooltipPoint) => {
      const tooltip = tooltipRef.current;
      if (!tooltip || typeof window === "undefined") return;
      const box = tooltip.getBoundingClientRect();
      place(
        placeCursorTooltip(
          point,
          { width: box.width, height: box.height },
          { width: window.innerWidth, height: window.innerHeight },
        ),
      );
    },
    [place],
  );

  const placeAtAnchor = useCallback(
    (anchor: TooltipAnchor) => {
      const tooltip = tooltipRef.current;
      if (!tooltip || typeof window === "undefined") return;
      const box = tooltip.getBoundingClientRect();
      place(
        placeAnchorTooltip(
          anchor,
          { width: box.width, height: box.height },
          { width: window.innerWidth, height: window.innerHeight },
        ),
      );
    },
    [place],
  );

  const onPointerEnter = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const point = { x: event.clientX, y: event.clientY };
      pointer.current = point;
      placeAtPoint(point);
    },
    [placeAtPoint],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const point = { x: event.clientX, y: event.clientY };
      pointer.current = point;
      placeAtPoint(point);
    },
    [placeAtPoint],
  );

  const onPointerLeave = useCallback(() => {
    // The stylesheet hides the tooltip; forget the cursor so a later keyboard
    // focus anchors to the trigger instead of a stale pointer position.
    pointer.current = null;
  }, []);

  const onFocus = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      // A click that focuses the trigger already has the pointer inside: keep
      // the cursor alignment rather than snapping to the trigger's box.
      if (pointer.current) return;
      const rect = event.currentTarget.getBoundingClientRect();
      placeAtAnchor({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
    },
    [placeAtAnchor],
  );

  return {
    tooltipRef,
    triggerProps: { onPointerEnter, onPointerMove, onPointerLeave, onFocus },
  };
}
