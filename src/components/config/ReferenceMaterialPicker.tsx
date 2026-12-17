"use client";

/**
 * One **Attach material** picker per Reference prompt / Reference conversation
 * Turn (#419). Replaces the per-Material **Attach to prompt** buttons.
 *
 * The disclosure contract is the config Insert picker's: a trigger, a two-pane
 * list plus preview, Escape / outside-click close and focus return to the trigger.
 * The list is already restricted to eligible Materials by the caller (see
 * `src/lib/reference-material-picker.ts`); already-attached Materials stay checked
 * and disabled with **Attached**. **Attach** applies pending selections and
 * **Done** closes. The preview pane renders title, kind/meta, a truncated
 * extracted-text excerpt, an image thumbnail when a signed Asset URL exists, or an
 * honest empty state.
 */

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/icons";
import {
  referenceMaterialEmptyMessage,
  referenceMaterialPreview,
  type EligibleReferenceMaterial,
  type ReferenceMaterialTarget,
} from "@/lib/reference-material-picker";

interface Props {
  /** Eligible Materials, in authored order. */
  options: readonly EligibleReferenceMaterial[];
  /** Material Item ids already attached to this Reference prompt or Turn. */
  attachedIds: readonly string[];
  /** Signed Asset URLs from the draft, so an image Material can show a thumbnail. */
  assetUrls: Readonly<Record<number, string>>;
  /**
   * How many more files the target accepts. Omitted for a Reference conversation
   * Turn, which keeps its existing unbounded picker behaviour.
   */
  remainingFiles?: number;
  target: ReferenceMaterialTarget;
  /** Apply the pending Material Item ids; the picker stays open for more choices. */
  onAttach: (materialItemIds: string[]) => void;
}

export function ReferenceMaterialPicker({
  options,
  attachedIds,
  assetUrls,
  remainingFiles,
  target,
  onAttach,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const attached = new Set(attachedIds);
  const remaining = remainingFiles === undefined ? null : Math.max(0, remainingFiles);
  const selectable = new Set(
    options.filter(({ item }) => !attached.has(item.id)).map(({ item }) => item.id),
  );
  const pendingSelectable = pending.filter((id) => selectable.has(id));
  const atSelectionLimit = remaining !== null && pendingSelectable.length >= remaining;

  const reset = () => {
    setPending([]);
    setPreviewId(null);
  };

  const close = (returnFocus: boolean) => {
    setOpen(false);
    reset();
    if (returnFocus) triggerRef.current?.focus();
  };

  // The same disclosure contract the config Insert picker uses: Escape and an
  // outside click close the panel; Escape returns focus to the trigger.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent | TouchEvent): void {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
        setPending([]);
        setPreviewId(null);
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      setOpen(false);
      setPending([]);
      setPreviewId(null);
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

  const previewOption =
    previewId === null ? null : options.find(({ item }) => item.id === previewId) ?? null;
  const preview = previewOption
    ? referenceMaterialPreview({
        item: previewOption.item,
        asset: previewOption.asset,
        assetUrl: assetUrls[previewOption.asset.id],
      })
    : null;

  return (
    <div className="insert-picker material-picker" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-secondary btn-sm"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          if (open) {
            close(false);
          } else {
            reset();
            setOpen(true);
          }
        }}
      >
        Attach material
        <ChevronDownIcon className="icon icon-sm" aria-hidden="true" />
      </button>

      {open ? (
        <div className="insert-picker-panel material-picker-panel" id={panelId}>
          <div className="insert-picker-list" role="group" aria-label="Eligible Materials">
            {options.length === 0 ? (
              <p className="insert-picker-empty">{referenceMaterialEmptyMessage(target)}</p>
            ) : (
              options.map(({ item, asset }) => {
                const isAttached = attached.has(item.id);
                const checked = isAttached || pendingSelectable.includes(item.id);
                const disabled = isAttached || (!checked && atSelectionLimit);
                return (
                  <label
                    key={item.id}
                    className="material-picker-row"
                    data-attached={isAttached ? "true" : undefined}
                    onMouseEnter={() => setPreviewId(item.id)}
                    onFocus={() => setPreviewId(item.id)}
                  >
                    <input
                      type="checkbox"
                      className="checkbox material-picker-check"
                      checked={checked}
                      disabled={disabled}
                      aria-label={isAttached ? `${item.title} (Attached)` : item.title}
                      onChange={(event) => {
                        if (isAttached) return;
                        setPending((current) =>
                          event.target.checked
                            ? [...current.filter((id) => id !== item.id), item.id]
                            : current.filter((id) => id !== item.id),
                        );
                      }}
                    />
                    <span className="min-w-0">
                      <span className="insert-picker-row-title">{item.title}</span>
                      <span className="insert-picker-row-meta">
                        {isAttached ? "Attached" : `${asset.filename} · ${asset.mimeType}`}
                      </span>
                    </span>
                  </label>
                );
              })
            )}
          </div>

          <div className="insert-picker-preview" aria-live="polite">
            {preview === null ? (
              <p className="insert-picker-preview-empty">
                Hover or focus a Material to preview its file details and content
              </p>
            ) : (
              <>
                <p className="insert-picker-preview-title">{preview.title}</p>
                <p className="insert-picker-preview-meta">{preview.meta}</p>
                {preview.imageUrl === null ? null : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview.imageUrl}
                    alt={preview.filename}
                    className="material-picker-preview-image"
                  />
                )}
                {preview.excerpt === null ? null : (
                  <>
                    <pre className="insert-picker-preview-body">{preview.excerpt}</pre>
                    {preview.excerptTruncated ? (
                      <p className="insert-picker-preview-meta">Excerpt shortened</p>
                    ) : null}
                  </>
                )}
                {preview.emptyMessage === null ? null : (
                  <p className="insert-picker-preview-empty">{preview.emptyMessage}</p>
                )}
              </>
            )}
          </div>

          <div className="insert-picker-foot material-picker-foot">
            <span>
              Only Materials eligible to attach are listed. Select one or more, then choose Attach
            </span>
            <span className="material-picker-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={pendingSelectable.length === 0}
                onClick={() => {
                  if (pendingSelectable.length === 0) return;
                  onAttach(pendingSelectable);
                  setPending([]);
                }}
              >
                Attach
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => close(true)}
              >
                Done
              </button>
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
