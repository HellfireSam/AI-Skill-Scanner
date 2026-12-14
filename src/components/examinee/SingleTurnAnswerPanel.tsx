"use client";

import type { ReactNode } from "react";

/**
 * The right column of a single-turn Session (T-R1-271): the answer place.
 *
 * It is the Conversation workspace's chat column reused as a reading frame — one
 * pane head naming the answer with its single constraint marker, a body that
 * scrolls, and an optional fixed footer. The footer is where the Single prompt's
 * character count lives; Multiple choice has none. Nothing here counts what is
 * selected or explains when the Session ends: the header's one primary action and
 * its stated reason are the only guidance on the surface.
 */
export function SingleTurnAnswerPanel({
  title,
  meta = null,
  footer = null,
  children,
}: {
  title: string;
  /** The one constraint marker beside the pane head; omitted when there is none. */
  meta?: string | null;
  /** A fixed footer under the scrolling body (the prompt's character count). */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-baseline justify-between gap-3 border-b border-rule px-5 pb-3 pt-3.5">
        <h2 className="m-0 text-[15px] font-bold leading-[1.3] text-ink">{title}</h2>
        {meta ? <span className="micro muted flex-none">{meta}</span> : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5 pt-4">{children}</div>
      {footer ? <div className="flex-none px-5 pb-[18px]">{footer}</div> : null}
    </div>
  );
}
