"use client";

/**
 * The shared modal dialog primitive (#131).
 *
 * Extracted from the two dialogs that had grown their own copies of the same
 * behaviour — the default scoring library and the Validation replay log. It owns
 * the one contract both need: a dimmed backdrop, a flat hairline panel, focus
 * moving inside on open, Tab contained, Escape / backdrop click closing, and the
 * page scroll locked while it is open. The caller owns the content and returns
 * focus to its trigger after unmount, exactly as the two callers already do.
 *
 * The panel's size and the replay surface's own sections stay with the caller
 * through `panelClassName`; this primitive draws no content of its own.
 */

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function Dialog({
  ariaLabel,
  labelledBy,
  onClose,
  children,
  initialFocus,
  panelClassName = "dialog-panel",
}: {
  /** The dialog's accessible name when its title is not already an element. */
  ariaLabel?: string;
  /** The id of the heading that labels the dialog, preferred over ariaLabel. */
  labelledBy?: string;
  onClose: () => void;
  children: ReactNode;
  /** The control to focus on open; defaults to the first focusable in the panel. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Panel-only classes for width or surface variants. */
  panelClassName?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  // The backdrop is a fixed overlay, so it is portaled to the document body: a
  // caller's layout container must not be able to shift it (a `space-y-*` parent
  // was adding a top margin to this fixed element, leaving the page header above
  // the backdrop) or form a stacking context around it (#143).
  const [mounted, setMounted] = useState(false);
  // The caller may pass a fresh onClose each render; keep the mount effect from
  // re-running (which would steal focus on every keystroke in an open dialog).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const panel = panelRef.current;
    if (!panel) return;
    const target =
      initialFocus?.current ??
      panel.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus();
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        // A modal is the topmost layer: an Escape that closes it must not also
        // close a sheet underneath it (the mobile case-file rail, #143).
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(panel!.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.offsetParent !== null,
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    panel.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      panel.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [initialFocus, mounted]);

  if (!mounted) return null;

  return createPortal(
    <div
      className="dialog-backdrop"
      // Above the mobile case-file rail sheet (z-index 95): a dialog opened from
      // the rail must sit on top of it, not behind it (#143).
      style={{ zIndex: 100 }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={panelClassName}
        role="dialog"
        aria-modal="true"
        {...(labelledBy ? { "aria-labelledby": labelledBy } : { "aria-label": ariaLabel })}
        ref={panelRef}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
