"use client";

/**
 * The visible drag affordance for a reorderable row (ticket T-20261214-001).
 *
 * The grip is the **only** drag origin: the row itself is not draggable, so
 * clicking a field or action inside it still works. It is a real button, so the
 * keyboard fallback is reachable: focus it and press Alt / Ctrl / Cmd + Arrow
 * (Home / End jump to the ends). `useReorder` owns the behaviour.
 */

export function ReorderGrip({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="reorder-grip"
      data-reorder-grip
      aria-label={`Drag to reorder ${label}`}
      title={`Drag to reorder ${label} — or press Alt / Ctrl / Cmd + ↑ ↓`}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Control+ArrowUp Control+ArrowDown Meta+ArrowUp Meta+ArrowDown"
    >
      <span aria-hidden="true">⋮⋮</span>
    </button>
  );
}
