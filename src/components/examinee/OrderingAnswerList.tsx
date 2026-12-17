"use client";

/**
 * The examinee's Ordering arrangement (#402).
 *
 * The items are shown in the arrangement's current order, numbered 1..N by
 * position; the rows carry no item labels from the answer key and are not
 * editable text. Reordering uses the shared grip-only drag and the keyboard
 * fallback (focus a grip, Alt / Ctrl / Cmd + Arrow, Home / End), the same
 * interaction as every other reorderable list. The surface owns the arrangement
 * state and passes `onMove`, which must apply the move synchronously (the shared
 * hook measures the DOM after the move).
 */

import { ReorderGrip } from "@/components/reorder/ReorderGrip";
import { useReorder } from "@/components/reorder/useReorder";

export interface OrderingAnswerItem {
  id: number;
  text: string;
}

export function OrderingAnswerList({
  items,
  onMove,
}: {
  /** The current arrangement, top to bottom. */
  items: readonly OrderingAnswerItem[];
  /** Move one item from one position to another. */
  onMove: (from: number, to: number) => void;
}) {
  const { containerRef, liveMessage } = useReorder<HTMLOListElement>({
    onMove,
    itemLabel: (index) => `Item ${index + 1}`,
  });
  return (
    <>
      <ol
        ref={containerRef}
        className="space-y-2"
        aria-label="Ordering answer, top to bottom"
        data-reorder-list
      >
        {items.map((item, index) => (
          <li
            key={item.id}
            className="flex items-start gap-3 border border-rule bg-paper px-3 py-2.5"
            data-reorder-item
            data-item-label={`Item ${index + 1}`}
          >
            <ReorderGrip label={`Item ${index + 1}`} />
            <span
              className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center border border-rule-strong bg-white text-[13px] font-bold text-graphite tabular-nums"
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <span className="body-copy flex-1 pt-1">{item.text}</span>
          </li>
        ))}
      </ol>
      <span className="sr-only" role="status" aria-live="polite">
        {liveMessage}
      </span>
    </>
  );
}
