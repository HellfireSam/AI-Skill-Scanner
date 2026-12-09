"use client";

/**
 * The **Default rubric fields** library (#182, global 4D list #188).
 *
 * The dialog reads the one global library one 4D competency at a time through the
 * shared section switcher — Delegation, Description, Discernment, Diligence — so
 * the framework's four dimensions are tabs rather than one long scroll. Each row
 * carries one `+` that immediately appends an **independent custom field**: there
 * is no linked default, no checked "already added" state and no duplicate guard,
 * so the same default can be added twice. The dialog keeps a single **Done**
 * action; the catalogue total is the Browse defaults count in the section head.
 */

import { useRef } from "react";
import { Dialog } from "@/components/Dialog";
import { PlusIcon } from "@/components/icons";
import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";
import { groupFourDLibraryFields } from "@/lib/rubric-library";
import { SCORING_COPY } from "./scoring-copy";
import type { EditableField } from "./types";

export function InstrumentLibrary({
  fields,
  onClose,
  onAdd,
}: {
  fields: EditableField[];
  onClose: () => void;
  onAdd: (field: EditableField) => void;
}) {
  const addRef = useRef<HTMLButtonElement>(null);
  const groups = groupFourDLibraryFields(fields);

  const sections: SectionDefinition[] = groups.map((group) => ({
    id: group.competency.toLowerCase(),
    label: `${group.competency} ${group.fields.length}`,
    content: (
      <div className="library-field-list">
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
                ref={group === groups[0] && index === 0 ? addRef : undefined}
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
    ),
  }));

  return (
    <Dialog labelledBy="library-title" onClose={onClose} initialFocus={addRef} panelClassName="library-dialog">
      <div className="library-head">
        <div className="min-w-0">
          <h2 className="library-title" id="library-title">
            {SCORING_COPY.library.title}
          </h2>
          <p className="library-sub">{SCORING_COPY.library.subtitle}</p>
        </div>
      </div>

      <SectionSwitcher
        sections={sections}
        ariaLabel="4D competencies"
        idPrefix="library"
        className="library-switcher"
        panelClassName="library-panel"
      />

      <div className="library-foot">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
          {SCORING_COPY.library.done}
        </button>
      </div>
    </Dialog>
  );
}
