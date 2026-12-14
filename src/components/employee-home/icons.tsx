/**
 * Proposal-local icon set for the Employee home dashboard (ticket
 * T-20261211-001). Drawn in the product's icon style — 24px grid, 1.75 stroke,
 * round joins — as the agreed proposal specifies. These icons are local to this
 * surface; promoting the set into `src/components/icons.tsx` is a kit step, not
 * part of this ticket.
 *
 * The sprite is rendered once per page and every icon is decorative: each is
 * either accompanied by a visible label or sits inside a control that carries an
 * accessible name, so all of them are `aria-hidden`.
 */

import type { ReactNode } from "react";

export type IconName =
  | "alert"
  | "book"
  | "bulb"
  | "calendar"
  | "cap"
  | "checkCircle"
  | "chevronDown"
  | "chevronRight"
  | "clock"
  | "info"
  | "lock"
  | "next"
  | "play"
  | "refresh"
  | "trophy"
  | "up";

const PATHS: Record<IconName, ReactNode> = {
  calendar: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 11h18" />
    </g>
  ),
  chevronRight: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 6l6 6-6 6" />
    </g>
  ),
  chevronDown: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9l6 6 6-6" />
    </g>
  ),
  book: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </g>
  ),
  info: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8v.01" />
    </g>
  ),
  refresh: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.5 12a8.5 8.5 0 1 1-2.5-6" />
      <path d="M20.5 4v5h-5" />
    </g>
  ),
  trophy: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 21h8M12 17v4" />
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />
    </g>
  ),
  checkCircle: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.4l2.4 2.4 4.6-5" />
    </g>
  ),
  cap: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 10L12 5 2 10l10 5 10-5z" />
      <path d="M6 12.2V16c0 1.6 2.7 3 6 3s6-1.4 6-3v-3.8" />
    </g>
  ),
  clock: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </g>
  ),
  play: <path d="M9 6.2l9 5.8-9 5.8z" fill="currentColor" />,
  lock: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
    </g>
  ),
  bulb: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.5 18h5M10.5 21h3" />
      <path d="M12 3a6 6 0 0 0-3.7 10.7c.8.7 1.2 1.5 1.2 2.3h5c0-.8.4-1.6 1.2-2.3A6 6 0 0 0 12 3z" />
    </g>
  ),
  alert: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5v.01" />
    </g>
  ),
  next: (
    <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 14.5l5-5M9.5 9.5H14V14" />
    </g>
  ),
  up: <path d="M12 6.6l5.2 9.4H6.8z" fill="currentColor" />,
};

/** The one hidden sprite the `Icon` component references. Render once per page. */
export function IconSprite() {
  return (
    <svg aria-hidden="true" focusable="false" style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
      {Object.entries(PATHS).map(([name, paths]) => (
        <symbol key={name} id={`eh-i-${name}`} viewBox="0 0 24 24">
          {paths}
        </symbol>
      ))}
    </svg>
  );
}

/** A decorative icon from the local sprite; sizing comes from the caller's class. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className} aria-hidden="true" focusable="false">
      <use href={`#eh-i-${name}`} />
    </svg>
  );
}
