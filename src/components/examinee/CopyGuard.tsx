"use client";

import type { ReactNode } from "react";

/**
 * The **Allow copying** guard for one Examinee View region (#389).
 *
 * When the Question's setting is on (the default) the region renders unchanged.
 * When it is off the shared Examinee View disables text selection and blocks
 * copy, cut and the context menu for that region, for both an employee taking
 * the Question and an admin Preview Run. This is client-side deterrence only:
 * it does not prevent screenshots or developer tools, and admin Question config
 * surfaces remain copyable because they do not render inside this guard.
 */
export function CopyGuard({
  allowed,
  children,
  className,
  label,
}: {
  allowed: boolean;
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  if (allowed) {
    return (
      <div className={className} data-copy-allowed="true" aria-label={label}>
        {children}
      </div>
    );
  }
  const block = (event: { preventDefault: () => void }) => {
    event.preventDefault();
  };
  return (
    <div
      className={className}
      data-copy-allowed="false"
      aria-label={label}
      style={{ userSelect: "none", WebkitUserSelect: "none" }}
      onCopy={block}
      onCut={block}
      onContextMenu={block}
    >
      {children}
    </div>
  );
}
