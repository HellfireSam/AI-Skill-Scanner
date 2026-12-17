"use client";

/**
 * Ordering items for an Ordering Question (#401).
 *
 * The authored top-to-bottom order **is** the answer key, so the UI says so in the
 * plate subtitle and the rows carry only a position and item text — no
 * correct/incorrect toggle and no selectable-answer affordance. Adding, removing
 * and reordering use the app-wide grip drag with the shared Alt / Ctrl / Cmd +
 * Arrow keyboard fallback. An incomplete key (fewer than two items, an empty item
 * or duplicate text) is saveable and displays the same specific Ready reason the
 * server gate uses. The optional Rationale sits under the list, is never scored
 * and is shown to the examinee only after they answer.
 */

import { CloseIcon, PlusIcon } from "@/components/icons";
import { ReorderGrip } from "@/components/reorder/ReorderGrip";
import { useReorder } from "@/components/reorder/useReorder";
import { CONFIG_COPY } from "@/components/config/config-copy";
import { orderingItemsReadinessError } from "@/lib/ordering";
import { RATIONALE_MAX_LENGTH } from "@/lib/types";
import { SectionHeading, Stamp } from "@/components/ui";
import type { OrderingItemsSectionProps } from "./types";

export function OrderingItemsSection({
  items,
  updateItem,
  removeItem,
  addItem,
  moveItem,
  rationale,
  setRationale,
}: OrderingItemsSectionProps) {
  const { containerRef, liveMessage } = useReorder<HTMLOListElement>({
    onMove: moveItem,
    itemLabel: (index) => `Item ${index + 1}`,
  });
  const readinessError = orderingItemsReadinessError(items);
  return (
    <div className="space-y-6">
      <section className="plate scroll-mt-20" id="ordering-items" aria-label="Ordering items">
        <div className="plate-head">
          <SectionHeading
            title={CONFIG_COPY.orderingItems.title}
            subtitle={CONFIG_COPY.orderingItems.subtitle}
            aside={
              <div className="flex flex-wrap items-center gap-2">
                <Stamp tone="neutral">
                  {items.length} {items.length === 1 ? "item" : "items"}
                </Stamp>
                <button type="button" className="btn btn-secondary btn-sm" onClick={addItem}>
                  <PlusIcon className="icon-sm" aria-hidden="true" />
                  Add item
                </button>
              </div>
            }
          />
        </div>
        <div className="plate-body">
          {items.length === 0 ? (
            <p className="text-[13px] text-muted">{CONFIG_COPY.orderingItems.empty}</p>
          ) : (
            <ol
              ref={containerRef}
              className="border border-rule bg-paper"
              aria-label="Ordering items in answer-key order"
              data-reorder-list
            >
              {items.map((item, index) => (
                <li
                  key={item.clientId ?? `item-${index}`}
                  className={`flex items-start gap-3 px-3 py-2.5 ${index === 0 ? "" : "border-t border-rule"}`}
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
                  <div className="min-w-0 flex-1">
                    <label className="sr-only" htmlFor={`ordering-item-${index}`}>
                      Item {index + 1} text
                    </label>
                    <textarea
                      id={`ordering-item-${index}`}
                      className="textarea min-h-[64px] w-full"
                      placeholder={`Item ${index + 1}`}
                      value={item.text}
                      onChange={(event) => updateItem(index, event.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-quiet mt-2 p-1 text-signal"
                    aria-label={`Remove item ${index + 1}`}
                    title="Remove item"
                    onClick={() => removeItem(index)}
                  >
                    <CloseIcon aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ol>
          )}
          <span className="sr-only" role="status" aria-live="polite">
            {liveMessage}
          </span>
          {readinessError === null ? (
            <p className="hint mt-3">{CONFIG_COPY.orderingItems.readyHint}</p>
          ) : (
            <p className="mt-3 text-[13px] font-medium text-signal" role="status">
              {readinessError} {CONFIG_COPY.orderingItems.readinessHint}
            </p>
          )}
        </div>
      </section>

      <section className="plate" id="rationale" aria-label="Rationale">
        <div className="plate-head">
          <SectionHeading title={CONFIG_COPY.rationale.title} subtitle={CONFIG_COPY.rationale.hint} />
        </div>
        <div className="plate-body">
          <label className="sr-only" htmlFor="ordering-rationale">
            Rationale
          </label>
          <textarea
            id="ordering-rationale"
            className="textarea min-h-[120px]"
            placeholder={CONFIG_COPY.rationale.placeholder}
            maxLength={RATIONALE_MAX_LENGTH}
            value={rationale}
            onChange={(event) => setRationale(event.target.value)}
          />
          <p className="hint mt-1.5">{CONFIG_COPY.rationale.empty}</p>
        </div>
      </section>
    </div>
  );
}
