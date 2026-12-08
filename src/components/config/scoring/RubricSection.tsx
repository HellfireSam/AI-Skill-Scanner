"use client";

/**
 * Rubric Field authoring for Open-Ended and Conversation Questions.
 *
 * The fields are grouped by dimension — Deliverable and Conversation on a
 * Conversation Question (#126) — and read one group at a time through the shared
 * section switcher (#139), the same primitive the Session report and the replay
 * log use. Each group is a table of one-line summary rows with the full per-field
 * editor opening under the row, keeping every production setting editable; only
 * the active group's table, empty state and "Add blank field" action render, and
 * "Browse defaults" stays in the rubric section head for both groups.
 */

import { Fragment, useRef, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/icons";
import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";
import { type FieldDimension, type QuestionType } from "@/lib/types";
import { scoringTypeSummary, sourceRefText } from "@/lib/rubric-display";
import { RubricFieldEditor } from "@/components/config/RubricFieldEditor";
import { InstrumentLibrary } from "./InstrumentLibrary";
import { fieldDimensionLabel } from "./labels";
import { ScoringSectionHead } from "./ScoringSectionHead";
import type { RubricSectionProps } from "./types";

/** The two judged dimensions, in the order the groups render. */
const DIMENSION_GROUPS: readonly FieldDimension[] = ["output", "prompt"];

function addBlankLabel(type: QuestionType, dimension: FieldDimension): string {
  if (type === "conversation") return dimension === "output" ? "deliverable field" : "conversation field";
  return dimension === "output" ? "output field" : "prompt element";
}

export function RubricSection({
  type,
  fields,
  updateField,
  removeField,
  addField,
  libraryFields,
  librarySourceLabel,
  onAddLibraryFields,
}: RubricSectionProps) {
  const [expanded, setExpanded] = useState<number[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const libraryTriggerRef = useRef<HTMLButtonElement>(null);

  const isConversation = type === "conversation";
  // Every configured field is required (#164): the table carries no Applies-to
  // summary column and the editor offers no declaration control.
  const columns = isConversation ? 5 : 4;
  const includedKeys = new Set(fields.map((field) => field.key).filter((key): key is string => Boolean(key)));
  const libraryAvailable = libraryFields.filter((field) => field.key && !includedKeys.has(field.key)).length;

  const toggleExpanded = (index: number) => {
    setExpanded((current) =>
      current.includes(index) ? current.filter((item) => item !== index) : [...current, index],
    );
  };

  const addBlank = (dimension: FieldDimension) => {
    const index = fields.length;
    addField(dimension);
    setExpanded((current) => [...current, index]);
  };

  const remove = (index: number) => {
    removeField(index);
    setExpanded((current) => current.filter((item) => item !== index).map((item) => (item > index ? item - 1 : item)));
  };

  const closeLibrary = () => {
    setLibraryOpen(false);
    requestAnimationFrame(() => libraryTriggerRef.current?.focus());
  };

  const rowsFor = (dimension: FieldDimension) =>
    fields
      .map((field, index) => ({ field, index }))
      .filter(({ field }) => field.dimension === dimension);

  const renderGroup = (dimension: FieldDimension) => {
    const rows = rowsFor(dimension);
    return (
      <>
        {rows.length === 0 ? (
          <div className="rubric-empty">
            <p>
              {fields.length === 0
                ? isConversation
                  ? "No rubric fields yet. Without fields the Attempts are not scored; adding one enables scoring."
                  : "No rubric fields yet. Add one to start scoring."
                : `No ${fieldDimensionLabel(type, dimension)} fields. Add one to score this side of the instrument.`}
            </p>
            <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => addBlank(dimension)}>
              Add blank {addBlankLabel(type, dimension)}
            </button>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data table-stack rubric-table">
                <colgroup>
                  <col style={{ width: isConversation ? "42%" : "58%" }} />
                  <col style={{ width: "19%" }} />
                  <col style={{ width: isConversation ? "10%" : "8%" }} />
                  {isConversation ? <col style={{ width: "22%" }} /> : null}
                  <col style={{ width: "7%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col">Scoring type</th>
                    <th scope="col">Weight</th>
                    {isConversation ? <th scope="col">Source reference</th> : null}
                    <th scope="col" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ field, index }) => {
                    const isOpen = expanded.includes(index);
                    return (
                      <Fragment key={`${field.key ?? "new"}-${index}`}>
                        <tr className={isOpen ? "is-open" : undefined}>
                          <td data-label="">
                            <button
                              type="button"
                              className="rubric-field-toggle"
                              aria-expanded={isOpen}
                              aria-controls={`rubric-field-${index}`}
                              onClick={() => toggleExpanded(index)}
                            >
                              <span className="rubric-field-chevron" aria-hidden="true">
                                {isOpen ? (
                                  <ChevronDownIcon className="icon icon-sm" />
                                ) : (
                                  <ChevronRightIcon className="icon icon-sm" />
                                )}
                              </span>
                              <span>{field.label.trim() === "" ? "Untitled field" : field.label}</span>
                            </button>
                          </td>
                          <td data-label="Scoring type">
                            <div className="rubric-meta">{scoringTypeSummary(field.kind, field.target)}</div>
                          </td>
                          <td className="right num" data-label="Weight">
                            <span className="rubric-meta">{field.weight}</span>
                          </td>
                          {isConversation ? (
                            <td data-label="Source reference">
                              <div
                                className="rubric-source"
                                title={sourceRefText(field.sourceRef) || field.key || "generated on save"}
                              >
                                {sourceRefText(field.sourceRef) || field.key || "generated on save"}
                              </div>
                            </td>
                          ) : null}
                          <td className="right" data-label="">
                            <button type="button" className="rubric-remove" onClick={() => remove(index)}>
                              Remove
                            </button>
                          </td>
                        </tr>
                        {isOpen ? (
                          <tr className="rubric-editor-row">
                            <td colSpan={columns} data-label="" id={`rubric-field-${index}`}>
                              {/* The one shared Rubric Field editor (#181), used here
                                  and by the New Question form. */}
                              <RubricFieldEditor
                                field={field}
                                type={type}
                                ariaPrefix={`Rubric field ${index + 1}`}
                                showSourceRef={isConversation}
                                onChange={(patch) => updateField(index, patch)}
                              />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addBlank(dimension)}>
                Add blank {addBlankLabel(type, dimension)}
              </button>
            </div>
          </>
        )}
      </>
    );
  };

  // The two judged dimensions are the sections; each tab label carries the group's
  // field count, so the instrument's shape is readable before switching.
  const groupSections: SectionDefinition[] = DIMENSION_GROUPS.map((dimension) => ({
    id: dimension,
    label: `${fieldDimensionLabel(type, dimension)} ${rowsFor(dimension).length}`,
    content: renderGroup(dimension),
  }));

  return (
    <section className="plate scroll-mt-20" id="rubric">
      <ScoringSectionHead title="Rubric fields">
        {libraryFields.length > 0 ? (
          <button
            ref={libraryTriggerRef}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setLibraryOpen(true)}
          >
            Browse defaults{libraryAvailable > 0 ? ` (${libraryAvailable})` : ""}
          </button>
        ) : null}
      </ScoringSectionHead>

      <div className="plate-body">
        <SectionSwitcher
          sections={groupSections}
          ariaLabel="Rubric field groups"
          idPrefix="rubric-group"
          panelClassName="pt-4"
        />
      </div>

      {libraryOpen ? (
        <InstrumentLibrary
          type={type === "open_ended" ? "open_ended" : "conversation"}
          fields={libraryFields}
          includedKeys={includedKeys}
          instrumentVersion={librarySourceLabel}
          onClose={closeLibrary}
          onAdd={(incoming) => {
            if (incoming.length === 0) return;
            const firstIndex = fields.length;
            onAddLibraryFields(incoming);
            setExpanded((current) => [...current, ...incoming.map((_, offset) => firstIndex + offset)]);
            closeLibrary();
          }}
        />
      ) : null}
    </section>
  );
}
