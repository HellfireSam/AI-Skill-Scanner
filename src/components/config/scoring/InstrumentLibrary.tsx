"use client";

/**
 * The **Default rubric fields** library (#182).
 *
 * The dialog lists the constant documented catalogue grouped by the dimension each
 * field scores — Deliverable fields then Conversation fields (Output/Prompt on an
 * Open-Ended Prompt) — with each field's description and plain-word source
 * reference. Every row carries one `+` that immediately appends an **independent
 * custom field**: there is no linked default, no checked "already added" state and
 * no duplicate guard, so the same default can be added twice. The dialog keeps a
 * single **Done** action; the catalogue total is the Browse defaults count in the
 * section head.
 */

import { useRef } from "react";
import { Dialog } from "@/components/Dialog";
import { PlusIcon } from "@/components/icons";
import { groupLibraryFields } from "@/lib/scoring-editor";
import { fieldDimensionLabel } from "./labels";
import { SCORING_COPY } from "./scoring-copy";
import type { EditableField } from "./types";

type LibraryQuestionType = "open_ended" | "conversation";

export function InstrumentLibrary({
  type,
  fields,
  onClose,
  onAdd,
}: {
  type: LibraryQuestionType;
  fields: EditableField[];
  onClose: () => void;
  onAdd: (field: EditableField) => void;
}) {
  const addRef = useRef<HTMLButtonElement>(null);
  const groups = groupLibraryFields(fields);
  return (
    <Dialog labelledBy="library-title" onClose={onClose} initialFocus={addRef} panelClassName="library-dialog">
      <div className="library-head">
        <div className="min-w-0">
          <h2 className="library-title" id="library-title">
            {SCORING_COPY.library.title}
          </h2>
          <p className="library-sub">
            {type === "conversation" ? SCORING_COPY.library.subtitle : SCORING_COPY.library.openEndedSubtitle}
          </p>
        </div>
      </div>

      <div className="library-body">
        {groups.map((group) => (
          <div key={group.dimension}>
            <div className="library-group-heading">
              <strong>{fieldDimensionLabel(type, group.dimension)} fields</strong>
              <span>
                {group.fields.length} field{group.fields.length === 1 ? "" : "s"}
              </span>
            </div>
            {group.fields.map((field, index) => (
              <div className="library-row" key={`${field.key ?? field.label}-${index}`}>
                <div className="library-row-main">
                  <span className="library-row-label">{field.label}</span>
                  {field.description.trim() !== "" ? (
                    <span className="library-row-description">{field.description}</span>
                  ) : null}
                  {field.sourceRef.trim() !== "" ? (
                    <span className="library-row-source">{field.sourceRef}</span>
                  ) : null}
                </div>
                <div className="library-row-meta">
                  <button
                    ref={index === 0 && group.dimension === groups[0]?.dimension ? addRef : undefined}
                    type="button"
                    className="library-add"
                    aria-label={`Add ${field.label}`}
                    title="Add as a custom field"
                    onClick={() => onAdd(field)}
                  >
                    <PlusIcon className="icon-sm" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="library-foot">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          {SCORING_COPY.library.done}
        </button>
      </div>
    </Dialog>
  );
}
