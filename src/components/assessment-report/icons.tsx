/**
 * Local icon set for the Assessment report body and its page frames (#358).
 *
 * Drawn in the product's icon style — 24px grid, 1.75 stroke, round joins —
 * matching the icon shapes the T-20261214-002 proposal hydrated from the review
 * kit. The set is local to this surface, like the Employee home's icon set.
 *
 * Every icon here is decorative: each sits beside a visible label or inside a
 * control that carries an accessible name, so all are `aria-hidden`.
 */

import type { ReactNode } from "react";

export type ResultIconName =
  | "chevronRight"
  | "checkCircle"
  | "chat"
  | "grid"
  | "info"
  | "lines"
  | "list"
  | "alert";

const SHAPES: Record<ResultIconName, ReactNode> = {
  chevronRight: <path d="M9 6l6 6-6 6" />,
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M7.8 12.2l2.7 2.7 5.7-6" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5" />
      <path d="M12 16.4v.2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 7.6v.9" />
    </>
  ),
  list: <path d="M5 6h14M5 12h14M5 18h14" />,
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" />
      <rect x="13" y="4" width="7" height="7" />
      <rect x="4" y="13" width="7" height="7" />
      <rect x="13" y="13" width="7" height="7" />
    </>
  ),
  lines: <path d="M4 7h16M4 12h10M4 17h7" />,
  chat: <path d="M4 5h16v11H9l-5 4z" />,
};

/** One decorative icon; sizing and colour come from the caller's class. */
export function ResultIcon({
  name,
  className,
}: {
  name: ResultIconName;
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {SHAPES[name]}
    </svg>
  );
}
