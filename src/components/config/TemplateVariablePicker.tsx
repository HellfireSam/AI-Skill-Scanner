"use client";

/**
 * The one Insert picker for template identifiers (T-R1-273 #274).
 *
 * Both token-bearing Conversation fields — the optional system prompt and a
 * Rubric Field's Assessment criteria / guidance — use this component instead of a
 * permanent chip row. The **Insert** button opens one picker with two groups:
 * Materials shared with the agent (their exact titles) and Question variables
 * (`{{problemStatement}}`, `{{materials}}`). Selecting a row inserts the snippet
 * at the field's caret; hovering or focusing a row shows a scrollable preview of
 * exactly what that identifier inserts. The hidden legacy aliases are never
 * offered because the caller passes the same derived template contract the save
 * path validates.
 */

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/icons";
import { templateVariablePreview, templateVariableSnippet } from "@/lib/conversation-template";

/** The reserved runtime variables, in the picker's product words (#322). */
const QUESTION_VARIABLES: { name: string; title: string; meta: string }[] = [
  {
    name: "problemStatement",
    title: "Problem statement",
    meta: "Question variable · inserts the Problem statement text",
  },
  {
    name: "materials",
    title: "Materials",
    meta: "Question variable · the extracted text of every shared Material",
  },
];

function isReserved(name: string): boolean {
  return QUESTION_VARIABLES.some((variable) => variable.name === name);
}

export function TemplateVariablePicker({
  names,
  values,
  onInsert,
  ariaLabel = "Insert a template identifier",
}: {
  /** Every identifier the field may reference (reserved variables + Material titles). */
  names: readonly string[];
  /** The resolved values the preview renders, exactly as the runtime would insert. */
  values: Readonly<Record<string, string>>;
  /** Insert one identifier at the caller's caret. */
  onInsert: (name: string) => void;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [previewName, setPreviewName] = useState<string | null>(null);
  const panelId = useId();
  const previewId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // The same disclosure contract the header menus use: Escape and an outside
  // click close the panel and focus returns to the trigger.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent | TouchEvent): void {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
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

  const materialNames = names.filter((name) => !isReserved(name));
  const offeredVariables = QUESTION_VARIABLES.filter((variable) => names.includes(variable.name));
  if (names.length === 0) return null;

  const preview = previewName === null ? null : templateVariablePreview(values, previewName);
  const previewOffered = previewName !== null && names.includes(previewName);
  const materialCount = materialNames.length;

  const choose = (name: string) => {
    onInsert(name);
    setOpen(false);
    setPreviewName(null);
  };

  return (
    <div className="insert-picker" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-secondary btn-sm"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={ariaLabel}
        // Keep focus (and therefore the caret) in the text field where possible.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
      >
        Insert
        <ChevronDownIcon className="icon icon-sm" aria-hidden="true" />
      </button>

      {open ? (
        <div className="insert-picker-panel" id={panelId}>
          <div className="insert-picker-list" role="group" aria-label="Insertable identifiers">
            <div className="insert-picker-group">Materials</div>
            {materialCount === 0 ? (
              <p className="insert-picker-empty">
                <b>No Material is shared with the agent.</b> Share one in Question design → Materials and it appears
                here. The question variables below stay insertable.
              </p>
            ) : (
              materialNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="insert-picker-row"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setPreviewName(name)}
                  onFocus={() => setPreviewName(name)}
                  onClick={() => choose(name)}
                >
                  <span className="insert-picker-row-title">{name}</span>
                  <span className="insert-picker-row-meta">Material · inserts this Material&apos;s content</span>
                </button>
              ))
            )}

            <div className="insert-picker-group">Question variables</div>
            {offeredVariables.map((variable) => (
              <button
                key={variable.name}
                type="button"
                className="insert-picker-row"
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setPreviewName(variable.name)}
                onFocus={() => setPreviewName(variable.name)}
                onClick={() => choose(variable.name)}
              >
                <span className="insert-picker-row-title">{variable.title}</span>
                <span className="insert-picker-row-meta">{variable.meta}</span>
              </button>
            ))}
          </div>

          <div className="insert-picker-preview" aria-live="polite">
            {previewOffered && previewName !== null && preview !== null ? (
              <>
                <p className="insert-picker-preview-title">{templateVariableSnippet(previewName)}</p>
                <p className="insert-picker-preview-meta">
                  {materialNames.includes(previewName)
                    ? "Material · the title header plus the Material's content"
                    : "Question variable · inserted before the agent sees the prompt"}
                </p>
                <pre id={previewId} className="insert-picker-preview-body">
                  {preview.content}
                </pre>
              </>
            ) : (
              <p className="insert-picker-preview-empty">
                Hover or focus an identifier to preview exactly what it inserts.
              </p>
            )}
          </div>

          <p className="insert-picker-foot">
            Only Materials shared with the agent can be inserted. Click a row to insert the identifier at the caret.
          </p>
        </div>
      ) : null}
    </div>
  );
}
