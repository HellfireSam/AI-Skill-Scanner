"use client";

/**
 * Rubric Field authoring for Open-Ended and Conversation Questions (#182).
 *
 * The fields are grouped by dimension — Deliverable and Conversation on a
 * Conversation Question, Output and Prompt on an Open-Ended one — and read one
 * group at a time through the shared section switcher (#139). Each group is a flat
 * table: **Title** (with the Assessment criteria as its second line), **Scoring
 * rule**, **Weight** and **Actions**, where every row carries a pencil that opens
 * the editor card beneath the row and a cross that removes it. The Token
 * Efficiency group is the third section: it has no rubric fields and instead
 * authors the Goal token usage beside the read-only Session token limit.
 *
 * An icon-only `+` (accessible name and title **Add field**) sits to the right of
 * Browse defaults in the section head and appends a blank field to the active
 * rubric group's dimension; the mounted group reports which section is active, so
 * the head action cannot drift from what is read.
 */

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { CloseIcon, EditIcon, PlusIcon } from "@/components/icons";
import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";
import { type FieldDimension, type QuestionType } from "@/lib/types";
import { JUDGED_DIMENSIONS, customFieldFromLibrary } from "@/lib/scoring-editor";
import { SCORING_TYPE_LABELS } from "@/lib/rubric-display";
import { RubricFieldEditor } from "@/components/config/RubricFieldEditor";
import { InstrumentLibrary } from "./InstrumentLibrary";
import { TokenEfficiencyPanel } from "./TokenEfficiencyPanel";
import { fieldDimensionLabel } from "./labels";
import { SCORING_COPY } from "./scoring-copy";
import { ScoringSectionHead } from "./ScoringSectionHead";
import type { RubricSectionProps } from "./types";

/** The section id of the third group; not a judged dimension. */
const TOKEN_EFFICIENCY_SECTION = "token_efficiency";

/**
 * The section switcher mounts only the active section, so the mounted section is
 * exactly the one Add field must target. This reporter turns that mount into the
 * head action's dimension, and reports `null` for the Token Efficiency group
 * (which authors no rubric fields, so Add field is not offered there).
 */
function ActiveSectionReporter({
  dimension,
  onActive,
  children,
}: {
  dimension: FieldDimension | null;
  onActive: (dimension: FieldDimension | null) => void;
  children: ReactNode;
}) {
  useEffect(() => {
    onActive(dimension);
  }, [dimension, onActive]);
  return <>{children}</>;
}

export function RubricSection({
  type,
  fields,
  updateField,
  removeField,
  addField,
  libraryFields,
  onAddLibraryFields,
  goalTokens,
  sessionTokenLimit,
  onGoalChange,
}: RubricSectionProps) {
  const [activeDimension, setActiveDimension] = useState<FieldDimension | null>("output");
  const [expanded, setExpanded] = useState<number[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const libraryTriggerRef = useRef<HTMLButtonElement>(null);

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

  /** One `+` on a default appends an independent keyless custom copy. */
  const addFromLibrary = (field: (typeof libraryFields)[number]) => {
    onAddLibraryFields([customFieldFromLibrary(field)]);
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
    if (rows.length === 0) {
      return <p className="rubric-empty">{SCORING_COPY.rubric.empty(fieldDimensionLabel(type, dimension))}</p>;
    }
    return (
      <div className="table-wrap">
        <table className="data table-stack rubric-table">
          <colgroup>
            <col style={{ width: "64%" }} />
            <col style={{ width: "16%" }} />
            <col style={{ width: "9%" }} />
            <col style={{ width: "11%" }} />
          </colgroup>
          <thead>
            <tr>
              {SCORING_COPY.rubric.columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ field, index }) => {
              const isOpen = expanded.includes(index);
              const rowTitle = field.label.trim() === "" ? "Untitled field" : field.label.trim();
              return (
                <Fragment key={`${field.key ?? "new"}-${index}`}>
                  <tr className={isOpen ? "is-open" : undefined}>
                    <td data-label="Title">
                      <span className="rubric-field-title row-title">{rowTitle}</span>
                      {field.description.trim() !== "" ? (
                        <span className="rubric-field-criteria">{field.description}</span>
                      ) : null}
                    </td>
                    <td data-label="Scoring rule">{SCORING_TYPE_LABELS[field.kind]}</td>
                    <td className="right num" data-label="Weight">
                      {field.weight}
                    </td>
                    <td className="rubric-actions" data-label="Actions">
                      <div className="rubric-actions-group">
                        <button
                          type="button"
                          className="pen-btn"
                          aria-label={`Edit ${rowTitle}`}
                          aria-expanded={isOpen}
                          aria-controls={`rubric-field-${index}`}
                          onClick={() => toggleExpanded(index)}
                        >
                          <EditIcon className="icon-sm" />
                        </button>
                        <button
                          type="button"
                          className="remove-icon"
                          aria-label="Remove rubric field"
                          title="Remove rubric field"
                          onClick={() => remove(index)}
                        >
                          <CloseIcon className="icon-sm" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="rubric-editor-row">
                      <td colSpan={4} className="rubric-editor-cell" data-label="" id={`rubric-field-${index}`}>
                        <div className="rubric-editor-card">
                          <div className="rubric-editor-head">
                            <h3 className="sub-title">{SCORING_COPY.editor.title}</h3>
                          </div>
                          {/* The one shared Rubric Field editor (#181), used here
                              and by the New Question form. */}
                          <RubricFieldEditor
                            field={field}
                            ariaPrefix={`Rubric field ${index + 1}`}
                            onChange={(patch) => updateField(index, patch)}
                          />
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  // Each tab label carries its group's field count, so the instrument's shape is
  // readable before switching. The Token Efficiency tab carries no count.
  const groupSections: SectionDefinition[] = [
    ...JUDGED_DIMENSIONS.map((dimension) => ({
      id: dimension,
      label: `${fieldDimensionLabel(type, dimension)} ${rowsFor(dimension).length}`,
      content: (
        <ActiveSectionReporter dimension={dimension} onActive={setActiveDimension}>
          {renderGroup(dimension)}
        </ActiveSectionReporter>
      ),
    })),
    {
      id: TOKEN_EFFICIENCY_SECTION,
      label: "Token Efficiency",
      content: (
        <ActiveSectionReporter dimension={null} onActive={setActiveDimension}>
          <TokenEfficiencyPanel
            goalTokens={goalTokens}
            sessionTokenLimit={sessionTokenLimit}
            onGoalChange={onGoalChange}
          />
        </ActiveSectionReporter>
      ),
    },
  ];

  return (
    <section className="plate scroll-mt-20" id="rubric">
      <ScoringSectionHead title={SCORING_COPY.rubric.title} subtitle={SCORING_COPY.rubric.subtitle}>
        {libraryFields.length > 0 ? (
          <button
            ref={libraryTriggerRef}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setLibraryOpen(true)}
          >
            {SCORING_COPY.rubric.browseDefaults(libraryFields.length)}
          </button>
        ) : null}
        {/* Icon-only + (#198) to the right of Browse defaults; still offered when
            the Question has no default catalogue. */}
        {activeDimension !== null ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-label={SCORING_COPY.rubric.addField}
            title={SCORING_COPY.rubric.addField}
            onClick={() => addBlank(activeDimension)}
          >
            <PlusIcon className="icon-sm" />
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
        <InstrumentLibrary fields={libraryFields} onClose={closeLibrary} onAdd={addFromLibrary} />
      ) : null}
    </section>
  );
}
