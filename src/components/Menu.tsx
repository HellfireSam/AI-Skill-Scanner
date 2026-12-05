"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A disclosure popover used by the header's Settings and account controls.
 *
 * It is a plain disclosure, not an ARIA menu: the popover holds ordinary links,
 * identity text and a sign-out form, so it advertises no menu semantics it does
 * not implement. Escape closes it and returns focus to the trigger; clicking
 * outside closes it; opening moves focus to the first control.
 */
export function Menu({
  label,
  triggerLabel,
  trigger,
  triggerClassName = "menu-trigger",
  children,
}: {
  /** Human name for the panel (used as the trigger's default accessible name). */
  label: string;
  /** Accessible name for the trigger button; defaults to the popover label. */
  triggerLabel?: string;
  trigger: React.ReactNode;
  triggerClassName?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // Move focus into the panel so keyboard users can act without tabbing back.
    popoverRef.current?.querySelector<HTMLElement>("a, button, input, select")?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent | TouchEvent): void {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={triggerClassName}
        aria-label={triggerLabel ?? label}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {trigger}
      </button>
      {open ? (
        <div className="popover" ref={popoverRef}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
