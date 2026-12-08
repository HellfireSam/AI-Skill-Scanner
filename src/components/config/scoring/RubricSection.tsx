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
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/icons";
import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";
import { type FieldDimension, type FieldKind, type QuestionType, type RubricElicitation } from "@/lib/types";
import {
  RUBRIC_APPLIES_TO_LABELS,
  SCORING_TYPES,
  appliesToText,
  normaliseFieldTarget,
  scoringTypeSummary,
  sourceRefText,
} from "@/lib/rubric-display";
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
  // Applies-to exists on the Conversation instrument only; it is a summary column
  // (Every task / When the task calls for it) as well as an expanded-editor control.
  const columns = isConversation ? 6 : 4;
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
                  ? "No rubric fields yet. Without fields the Question keeps the not-assessed behaviour (Attempts stay Not assessed); adding one enables scoring."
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
                  <col style={{ width: isConversation ? "34%" : "58%" }} />
                  {isConversation ? <col style={{ width: "13%" }} /> : null}
                  <col style={{ width: isConversation ? "15%" : "19%" }} />
                  <col style={{ width: "8%" }} />
                  {isConversation ? <col style={{ width: "23%" }} /> : null}
                  <col style={{ width: "7%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    {isConversation ? <th scope="col">Applies to</th> : null}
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
                          {isConversation ? (
                            <td data-label="Applies to">
                              <span className="rubric-meta">{appliesToText(field.elicitation)}</span>
                            </td>
                          ) : null}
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
                                title={field.sourceRef || field.key || "generated on save"}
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
                              <div className="grid gap-3 sm:grid-cols-12">
                                <div className="sm:col-span-3">
                                  <label className="label">Label</label>
                                  <input
                                    className="input"
                                    aria-label={`Rubric field ${index + 1} label`}
                                    value={field.label}
                                    onChange={(event) => updateField(index, { label: event.target.value })}
                                  />
                                </div>
                                <div className="sm:col-span-9">
                                  <label className="label">Judge instruction</label>
                                  <AutoGrowTextarea
                                    className="textarea min-h-[44px] resize-none"
                                    aria-label={`Rubric field ${index + 1} judge instruction`}
                                    value={field.description}
                                    onValueChange={(value) => updateField(index, { description: value })}
                                  />
                                </div>
                              </div>
                              <div className="mt-3 grid gap-3 sm:grid-cols-12">
                                <div className="sm:col-span-3">
                                  <label className="label">Dimension</label>
                                  <select
                                    className="select"
                                    aria-label={`Rubric field ${index + 1} dimension`}
                                    value={field.dimension}
                                    onChange={(event) =>
                                      updateField(index, { dimension: event.target.value as FieldDimension })
                                    }
                                  >
                                    <option value="output">{fieldDimensionLabel(type, "output")}</option>
                                    <option value="prompt">{fieldDimensionLabel(type, "prompt")}</option>
                                  </select>
                                </div>
                                <div className={field.kind === "boolean" ? "sm:col-span-5" : "sm:col-span-3"}>
                                  <label className="label">Scoring type</label>
                                  <select
                                    className="select"
                                    aria-label={`Rubric field ${index + 1} scoring type`}
                                    value={field.kind}
                                    onChange={(event) => {
                                      const kind = event.target.value as FieldKind;
                                      updateField(index, {
                                        kind,
                                        target: normaliseFieldTarget(kind, field.target),
                                      });
                                    }}
                                  >
                                    {SCORING_TYPES.map((option) => (
                                      <option key={option.value} value={option.value}>
                                        {option.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                {/* A Yes/No field has no meaningful target, so the input
                                    is hidden; the stored target stays normalised to 1. */}
                                {field.kind === "boolean" ? null : (
                                  <div className="sm:col-span-2">
                                    <label className="label">Target</label>
                                    <input
                                      type="number"
                                      min={0}
                                      className="input"
                                      aria-label={`Rubric field ${index + 1} target`}
                                      value={field.target}
                                      onChange={(event) =>
                                        updateField(index, { target: Number(event.target.value) || 0 })
                                      }
                                    />
                                  </div>
                                )}
                                <div className="sm:col-span-2">
                                  <label className="label">Weight</label>
                                  <input
                                    type="number"
                                    min={0.1}
                                    step={0.1}
                                    className="input"
                                    aria-label={`Rubric field ${index + 1} weight`}
                                    value={field.weight}
                                    onChange={(event) =>
                                      updateField(index, { weight: Number(event.target.value) || 1 })
                                    }
                                  />
                                </div>
                                {isConversation ? (
                                  <div className="sm:col-span-2">
                                    <label className="label">Applies to</label>
                                    <select
                                      className="select"
                                      aria-label={`Rubric field ${index + 1} applies to`}
                                      value={field.elicitation}
                                      onChange={(event) =>
                                        updateField(index, {
                                          elicitation: event.target.value as RubricElicitation,
                                        })
                                      }
                                    >
                                      {Object.entries(RUBRIC_APPLIES_TO_LABELS).map(([value, label]) => (
                                        <option key={value} value={value}>
                                          {label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : null}
                              </div>
                              {isConversation ? (
                                <div className="mt-3">
                                  <label className="label">Source reference</label>
                                  <input
                                    className="input"
                                    aria-label={`Rubric field ${index + 1} source reference`}
                                    placeholder="e.g. 4d-indicators@2025#9, case-specific, self-designed"
                                    value={field.sourceRef}
                                    onChange={(event) => updateField(index, { sourceRef: event.target.value })}
                                  />
                                </div>
                              ) : null}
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
