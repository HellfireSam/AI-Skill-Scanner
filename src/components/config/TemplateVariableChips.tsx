"use client";

/**
 * The one click-to-insert template-identifier chip row (#109, #159, #215, #216).
 *
 * Extracted from the Agent tab's system-prompt editor so the Scoring tab's
 * Assessment-criteria editor offers the identical interaction instead of a second
 * copy: each chip inserts its snippet at the field's last caret, and hovering or
 * keyboard-focusing it opens a scrollable preview of exactly the text the
 * identifier would insert. The chips list is supplied by the shared template
 * contract — reserved variables plus Material titles — so the hidden legacy
 * `{{material_N}}` alias can never appear here.
 *
 * The caller owns the text field and the insertion (its caret tracking differs
 * between a plain textarea and the growing criteria editor); this component owns
 * only the chips and the preview pop-up.
 */

import { useEffect, useId, useRef, useState } from "react";
import { templateVariablePreview, templateVariableSnippet } from "@/lib/conversation-template";

export function TemplateVariableChips({
  names,
  values,
  onInsert,
  label = "insert",
  ariaLabel = "Insert a template identifier",
}: {
  /** The variables to offer, in reading order (never the hidden legacy aliases). */
  names: readonly string[];
  /** The resolved values a preview renders, exactly as the runtime would insert. */
  values: Readonly<Record<string, string>>;
  /** Insert one identifier at the caller's caret. */
  onInsert: (name: string) => void;
  /** The quiet word before the chips. */
  label?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [align, setAlign] = useState<"left" | "right">("left");
  const previewId = useId();
  const wrappers = useRef<Record<string, HTMLSpanElement | null>>({});

  // Escape closes the open preview from anywhere, and a keyboard reader may have
  // moved focus into the scrollable preview, so focus returns to the chip that
  // opened it (#159).
  useEffect(() => {
    if (open === null) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const wrapper = wrappers.current[open];
      if (wrapper?.contains(document.activeElement)) {
        wrapper.querySelector("button")?.focus();
      }
      setOpen(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  if (names.length === 0) return null;

  const wrapperContainsFocus = (name: string, child: EventTarget | null): boolean => {
    const wrapper = wrappers.current[name];
    return wrapper !== null && wrapper !== undefined && child instanceof Node && wrapper.contains(child);
  };

  const openPreview = (name: string) => {
    const wrapper = wrappers.current[name];
    if (wrapper !== null && wrapper !== undefined) {
      setAlign(wrapper.getBoundingClientRect().left > window.innerWidth / 2 ? "right" : "left");
    }
    setOpen(name);
  };

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={ariaLabel}>
      <span className="text-helper text-faint">{label}</span>
      {names.map((name) => {
        const preview = templateVariablePreview(values, name);
        const isOpen = open === name;
        return (
          <span
            key={name}
            ref={(element) => {
              wrappers.current[name] = element;
            }}
            className="relative inline-flex"
            // Hover/focus opens the preview; the pop-up is a child of this wrapper,
            // so crossing into it keeps the preview open and a long value can be
            // scrolled (#159).
            onMouseEnter={() => openPreview(name)}
            onMouseLeave={() => {
              if (wrapperContainsFocus(name, document.activeElement)) return;
              setOpen(null);
            }}
          >
            <button
              type="button"
              className="btn btn-secondary btn-sm text-helper"
              // Keep focus (and therefore the caret) in the text field when the
              // chip is clicked (#109).
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onInsert(name)}
              onFocus={() => openPreview(name)}
              onBlur={(event) => {
                if (wrapperContainsFocus(name, event.relatedTarget)) return;
                setOpen(null);
              }}
              aria-describedby={isOpen ? previewId : undefined}
            >
              {templateVariableSnippet(name)}
            </button>
            {isOpen ? (
              <div
                className={`absolute top-full z-30 w-[min(520px,calc(100vw-3rem))] pt-1.5 ${
                  align === "right" ? "right-0" : "left-0"
                }`}
              >
                <div
                  id={previewId}
                  role="group"
                  aria-label={`Preview of ${templateVariableSnippet(name)}`}
                  onBlur={(event) => {
                    if (wrapperContainsFocus(name, event.relatedTarget)) return;
                    setOpen(null);
                  }}
                  className="border border-rule bg-paper p-2 text-left"
                >
                  <p className="micro font-medium text-graphite">{templateVariableSnippet(name)}</p>
                  {preview.empty ? (
                    <p
                      tabIndex={0}
                      aria-label={`Content inserted by ${templateVariableSnippet(name)}`}
                      className="mt-1 micro leading-relaxed text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      {preview.content}
                    </p>
                  ) : (
                    <div
                      tabIndex={0}
                      aria-label={`Content inserted by ${templateVariableSnippet(name)}`}
                      className="scroll-thin mt-1 max-h-64 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    >
                      <pre className="mono-block whitespace-pre-wrap break-words micro">
                        {preview.content}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}
