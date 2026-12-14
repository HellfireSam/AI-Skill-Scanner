"use client";

/**
 * The shared drag-to-reorder interaction (ticket T-20261214-001, motion B).
 *
 * One pointer-only engine for every reorderable surface in the product: the
 * configuration Materials list, rubric fields, Reference conversation turns,
 * Multiple choice Answer options and the Assessment-builder Questions.
 *
 * - A drag can start **only** from the visible grip (`data-reorder-grip`); the row
 *   body keeps all its own interactions.
 * - The other rows animate to their new places with FLIP (measure → move → invert
 *   → play at 170 ms) while a lifted ghost follows the pointer.
 * - Keyboard fallback: focus a grip and press Alt / Ctrl / Cmd + Arrow (Home / End
 *   jump to the ends). Focus stays on the grip and the move is announced through a
 *   polite live region.
 * - `prefers-reduced-motion`: the FLIP and ghost transitions are skipped, the
 *   reorder still works.
 *
 * The hook owns the container listener and returns the live-region text the
 * surface renders. The surface owns the authored state and passes `onMove`, which
 * must apply the move synchronously (the hook calls it inside `flushSync` so the
 * FLIP can measure the new DOM).
 */

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

const ITEM_SELECTOR = "[data-reorder-item]";
const GRIP_SELECTOR = "[data-reorder-grip]";
const MOVE_MS = 170;
const EASING = "cubic-bezier(.2,0,.2,1)";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

function duration(): number {
  return prefersReducedMotion() ? 0 : MOVE_MS;
}

/** The direct reorderable children of the container, in DOM order. */
function itemsOf(container: HTMLElement): HTMLElement[] {
  return Array.from(container.children).filter(
    (element): element is HTMLElement => element instanceof HTMLElement && element.matches(ITEM_SELECTOR),
  );
}

function midpointOf(element: HTMLElement): number {
  const rect = element.getBoundingClientRect();
  return rect.top + rect.height / 2;
}

export interface ReorderOptions {
  /**
   * Apply a move from one list position to another. It runs inside `flushSync`, so
   * the DOM the hook measures afterwards is already the moved list.
   */
  onMove: (from: number, to: number) => void;
  /** The accessible label of the item at a position, for the move announcement. */
  itemLabel: (index: number) => string;
}

interface DragState {
  item: HTMLElement;
  grip: HTMLElement;
  ghost: HTMLElement;
  pointerId: number;
  offsetY: number;
  currentIndex: number;
}

export function useReorder<T extends HTMLElement = HTMLDivElement>(options: ReorderOptions): {
  containerRef: React.RefObject<T | null>;
  liveMessage: string;
} {
  const containerRef = useRef<T | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const dragRef = useRef<DragState | null>(null);
  const [liveMessage, setLiveMessage] = useState("");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const announce = (message: string) => setLiveMessage(message);

    /** Move one row and FLIP every row that changed place. */
    const moveWithFlip = (from: number, to: number) => {
      const before = itemsOf(container).map((element) => element.getBoundingClientRect());
      const count = before.length;
      const order = Array.from({ length: count }, (_, index) => index);
      const [moved] = order.splice(from, 1);
      order.splice(to, 0, moved);
      // The surface applies the authored move synchronously so the DOM is final
      // before the invert/play steps run.
      flushSync(() => optionsRef.current.onMove(from, to));
      const after = itemsOf(container);
      const ms = duration();
      after.forEach((element, newIndex) => {
        const oldIndex = order[newIndex];
        const first = before[oldIndex];
        if (!first) return;
        const last = element.getBoundingClientRect();
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if ((dx === 0 && dy === 0) || ms === 0) return;
        element.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)` },
            { transform: "translate(0, 0)" },
          ],
          { duration: ms, easing: EASING },
        );
      });
    };

    const labelAt = (index: number) => {
      const items = itemsOf(container);
      const item = items[index];
      return (item?.dataset.itemLabel && item.dataset.itemLabel.trim()) || optionsRef.current.itemLabel(index);
    };

    const teardownDrag = () => {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      drag.ghost.remove();
      drag.item.removeAttribute("data-reorder-lifted");
      drag.item.classList.remove("reorder-lifted");
      document.body.classList.remove("is-reordering");
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("keydown", onKeyDown, true);
    };

    /** A ghost clone keeps the typed values the live DOM has but the markup does not. */
    const buildGhost = (item: HTMLElement): HTMLElement => {
      const rect = item.getBoundingClientRect();
      const ghost = item.cloneNode(true) as HTMLElement;
      ghost.classList.add("reorder-ghost");
      ghost.classList.remove("reorder-lifted");
      ghost.removeAttribute("data-reorder-lifted");
      ghost.removeAttribute("data-reorder-item");
      ghost.querySelectorAll(`[id]`).forEach((node) => node.removeAttribute("id"));
      ghost.querySelectorAll<HTMLElement>("[data-reorder-grip]").forEach((node) => {
        node.removeAttribute("data-reorder-grip");
        node.setAttribute("tabindex", "-1");
      });
      // Mirror live form values into the clone, which only copies attributes.
      const live = item.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
      const copy = ghost.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
      live.forEach((node, index) => {
        const target = copy[index];
        if (!target) return;
        target.value = node.value;
        if (node instanceof HTMLInputElement && node.checked) target.setAttribute("checked", "checked");
      });
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      return ghost;
    };

    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      drag.ghost.style.top = `${event.clientY - drag.offsetY}px`;
      const items = itemsOf(container);
      const others = items.filter((element) => element !== drag.item);
      // The insertion position among the other rows; equals the moved row's final
      // index in the full list for both up and down moves.
      let target = 0;
      for (const element of others) {
        if (midpointOf(element) < event.clientY) target += 1;
        else break;
      }
      if (target !== drag.currentIndex) {
        const from = drag.currentIndex;
        drag.currentIndex = target;
        moveWithFlip(from, target);
        // A re-render replaces the row's className from its props, so the lifted
        // state rides on a data attribute the engine owns.
        drag.item.setAttribute("data-reorder-lifted", "");
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const count = itemsOf(container).length;
      announce(`Moved ${labelAt(drag.currentIndex)} to position ${drag.currentIndex + 1} of ${count}`);
      teardownDrag();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.isPrimary === false || dragRef.current) return;
      const target = event.target as HTMLElement | null;
      const grip = target?.closest?.(GRIP_SELECTOR) as HTMLElement | null;
      if (!grip || !container.contains(grip)) return;
      const item = grip.closest(ITEM_SELECTOR) as HTMLElement | null;
      if (!item || item.parentElement !== container) return;
      event.preventDefault();
      const rect = item.getBoundingClientRect();
      const ghost = buildGhost(item);
      document.body.appendChild(ghost);
      item.classList.add("reorder-lifted");
      item.setAttribute("data-reorder-lifted", "");
      document.body.classList.add("is-reordering");
      dragRef.current = {
        item,
        grip,
        ghost,
        pointerId: event.pointerId,
        offsetY: event.clientY - rect.top,
        currentIndex: itemsOf(container).indexOf(item),
      };
      window.addEventListener("pointermove", onPointerMove, { passive: false });
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);
      // Escape closes any open menu elsewhere; during a drag it is not needed.
      window.addEventListener("keydown", onKeyDown, true);
    };

    /** Keyboard reorder: grip focus + Alt / Ctrl / Cmd + Arrow (Home / End to ends). */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dragRef.current) {
        teardownDrag();
        return;
      }
      if (!(event.altKey || event.ctrlKey || event.metaKey)) return;
      const target = event.target as HTMLElement | null;
      const grip = target?.closest?.(GRIP_SELECTOR) as HTMLElement | null;
      if (!grip || !container.contains(grip)) return;
      const item = grip.closest(ITEM_SELECTOR) as HTMLElement | null;
      if (!item || item.parentElement !== container) return;
      const items = itemsOf(container);
      const from = items.indexOf(item);
      if (from < 0) return;
      let to: number | null = null;
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") to = Math.max(0, from - 1);
      else if (event.key === "ArrowDown" || event.key === "ArrowRight") to = Math.min(items.length - 1, from + 1);
      else if (event.key === "Home") to = 0;
      else if (event.key === "End") to = items.length - 1;
      if (to === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (to === from) return;
      moveWithFlip(from, to);
      announce(`Moved ${labelAt(to)} to position ${to + 1} of ${items.length}`);
      requestAnimationFrame(() => {
        const next = itemsOf(container)[to];
        next?.querySelector<HTMLElement>(GRIP_SELECTOR)?.focus();
      });
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("keydown", onKeyDown, true);
    return () => {
      teardownDrag();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  return { containerRef, liveMessage };
}
