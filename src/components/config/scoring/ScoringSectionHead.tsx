"use client";

/**
 * The Config View Scoring sections are single-row heads: title, an inline helper
 * sentence, then the section controls. No second title/subtitle line and no
 * redundant group heading above it.
 */

import type { ReactNode } from "react";

export function ScoringSectionHead({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="plate-head plate-head-inline">
      <div className="plate-head-main">
        <h2 className="section-title">{title}</h2>
        {note ? (
          <p className="plate-note" title={note}>
            {note}
          </p>
        ) : null}
      </div>
      {children ? <div className="plate-actions">{children}</div> : null}
    </div>
  );
}
