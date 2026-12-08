"use client";

/**
 * The Config View Scoring sections' head (#182): the section title, an optional
 * subtitle line and the section controls. A titled section with a subtitle stacks
 * the two (the approved comp); the legacy single-line note stays beside the title
 * for the Answer options plate. No second group heading and no status stamp.
 */

import type { ReactNode } from "react";

export function ScoringSectionHead({
  title,
  subtitle,
  note,
  children,
}: {
  title: string;
  subtitle?: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`plate-head ${subtitle ? "plate-head-stacked" : "plate-head-inline"}`}>
      <div className="plate-head-main">
        <h2 className="section-title">{title}</h2>
        {subtitle ? <p className="section-sub">{subtitle}</p> : null}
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
