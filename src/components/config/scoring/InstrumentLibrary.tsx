"use client";

/**
 * The documented default instrument library for Rubric Fields.
 *
 * Conversation Questions offer the pinned catalogue (the Question's own
 * catalogue when it has one, otherwise the committed default), grouped by the
 * 4D indicator behind each field's source reference. Open-Ended Prompts offer
 * the built-in default prompt elements. Fields already in scoring are marked and
 * cannot be selected twice; the immutable field key is what prevents it.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, CloseIcon } from "@/components/icons";
import { appliesToText, sourceRefText } from "@/lib/rubric-display";
import { groupInstrumentFields, type InstrumentGroup } from "@/lib/scoring-editor";
import { fieldDimensionLabel } from "./labels";
import type { EditableField } from "./types";

type LibraryQuestionType = "open_ended" | "conversation";

export function InstrumentLibrary({
  type,
  fields,
  includedKeys,
  instrumentVersion,
  onClose,
  onAdd,
}: {
  type: LibraryQuestionType;
  fields: EditableField[];
  includedKeys: ReadonlySet<string>;
  instrumentVersion: string;
  onClose: () => void;
  onAdd: (fields: EditableField[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<InstrumentGroup | "All">("All");
  const [selected, setSelected] = useState<string[]>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // The dialog owns the keyboard while open: focus starts on the filter, Tab is
  // contained, and Escape closes it. Focus is returned to the trigger by the
  // parent after the dialog unmounts.
  useEffect(() => {
    searchRef.current?.focus();
    const dialog = dialogRef.current;
    if (!dialog) return;
    const root: HTMLDivElement = dialog;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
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
    root.addEventListener("keydown", onKeyDown);
    return () => root.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const groups = useMemo(() => groupInstrumentFields(fields, type), [fields, type]);
  const term = query.trim().toLowerCase();
  const visibleGroups = useMemo(
    () =>
      groups
        .filter((entry) => group === "All" || entry.key === group)
        .map((entry) => ({
          ...entry,
          fields: entry.fields.filter(
            (field) =>
              !term ||
              `${field.label} ${field.description} ${field.sourceRef ?? ""}`.toLowerCase().includes(term),
          ),
        }))
        .filter((entry) => entry.fields.length > 0),
    [groups, group, term],
  );

  const toggle = (key: string | undefined) => {
    if (!key) return;
    setSelected((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  };

  const chosen = fields.filter((field) => field.key && selected.includes(field.key));
  const addable = fields.filter((field) => field.key && !includedKeys.has(field.key)).length;

  return (
    <div
      className="library-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="library-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="library-title"
        ref={dialogRef}
      >
        <div className="library-head">
          <div className="min-w-0">
            <h2 className="library-title" id="library-title">
              Default scoring options
            </h2>
            <p className="library-sub">
              {type === "conversation" ? (
                <>
                  The fields of the pinned Conversation instrument <code>{instrumentVersion}</code>, grouped by the 4D
                  indicator each source reference cites. Conditional fields are opt-in; adding one makes the Reference
                  Conversation elicit it at validation.
                </>
              ) : (
                <>
                  The built-in Open-Ended Prompt elements. The pipeline judges each one generically; every added field
                  stays editable.
                </>
              )}
            </p>
          </div>
          <button type="button" className="library-close" onClick={onClose} aria-label="Close the default scoring options">
            <CloseIcon className="icon icon-sm" />
          </button>
        </div>

        <div className="library-tools">
          <input
            ref={searchRef}
            type="search"
            className="input"
            placeholder="Filter fields, descriptions or source references"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Filter default scoring options"
          />
          <div className="library-tabs" role="group" aria-label="Filter by group">
            <button type="button" aria-pressed={group === "All"} onClick={() => setGroup("All")}>
              All <span className="segmented-count">{fields.length}</span>
            </button>
            {groups.map((entry) => (
              <button
                key={entry.key}
                type="button"
                aria-pressed={group === entry.key}
                onClick={() => setGroup(entry.key)}
              >
                {entry.key} <span className="segmented-count">{entry.fields.length}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="library-body">
          {visibleGroups.length === 0 ? (
            <p className="library-empty">No documented field matches that filter.</p>
          ) : null}
          {visibleGroups.map((entry) => (
            <div key={entry.key}>
              <div className="library-group-heading">
                <strong>{entry.key}</strong>
                <span>{entry.blurb}</span>
              </div>
              {entry.fields.map((field) => {
                const isIncluded = Boolean(field.key && includedKeys.has(field.key));
                const isSelected = Boolean(field.key && selected.includes(field.key));
                return (
                  <label
                    key={field.key ?? field.label}
                    className={`library-row ${isIncluded ? "is-included" : ""}`}
                    title={field.description}
                  >
                    {isIncluded ? (
                      <span className="library-check-included" aria-hidden="true">
                        <CheckIcon className="icon icon-sm" />
                      </span>
                    ) : (
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={isSelected}
                        onChange={() => toggle(field.key)}
                      />
                    )}
                    <span className="library-row-main">
                      <span className="library-row-label">{field.label}</span>
                      <span className="library-row-description">{field.description}</span>
                    </span>
                    <span className="library-row-meta">
                      <span className="weight-chip-label">{fieldDimensionLabel(type, field.dimension)}</span>
                      {type === "conversation" ? (
                        <span className="weight-chip-label">{appliesToText(field.elicitation)}</span>
                      ) : null}
                      {field.sourceRef ? (
                        <span className="weight-chip-label" title={field.sourceRef}>
                          {sourceRefText(field.sourceRef)}
                        </span>
                      ) : null}
                      {isIncluded ? <span className="library-included">In scoring</span> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
        </div>

        <div className="library-foot">
          <span className="margin-note">
            {selected.length} selected · {addable} documented field{addable === 1 ? "" : "s"} not in scoring
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onAdd(chosen)}
              disabled={chosen.length === 0}
            >
              Add {chosen.length || ""} field{chosen.length === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
