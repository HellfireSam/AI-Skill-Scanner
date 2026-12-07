"use client";

/**
 * Rubric Field authoring for Open-Ended and Conversation Questions.
 *
 * The fields are a dense table: one summary row per field, filtered by the
 * Output/Prompt view, with the full per-field editor opening under the row. This
 * keeps every production setting editable while making a long instrument
 * scannable at a glance.
 */

import { Fragment, useState } from "react";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import {
  FIELD_KIND_LABELS,
  RUBRIC_ELICITATION_LABELS,
  type FieldDimension,
  type FieldKind,
  type RubricElicitation,
} from "@/lib/types";
import { InstrumentLibrary } from "./InstrumentLibrary";
import { ScoringSectionHead } from "./ScoringSectionHead";
import type { EditableField, RubricSectionProps } from "./types";

const COLUMN_COUNT = 6;

function kindSummary(field: EditableField): string {
  if (field.kind === "boolean") return "Yes / no";
  return field.kind === "count_at_least" ? `Count ≥ ${field.target}` : `Count ≤ ${field.target}`;
}

function editInstruction(field: EditableField): string {
  return field.description.trim() === "" ? "No judge instruction yet — expand to write one." : field.description;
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
  const [view, setView] = useState<FieldDimension>("prompt");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);

  const includedKeys = new Set(fields.map((field) => field.key).filter((key): key is string => Boolean(key)));
  const libraryAvailable = libraryFields.filter((field) => field.key && !includedKeys.has(field.key)).length;

  const counts = {
    output: fields.filter((field) => field.dimension === "output").length,
    prompt: fields.filter((field) => field.dimension === "prompt").length,
  };
  const rows = fields
    .map((field, index) => ({ field, index }))
    .filter(({ field }) => field.dimension === view);

  const addBlank = () => {
    addField(view);
    setExpanded(fields.length);
  };

  const remove = (index: number) => {
    removeField(index);
    setExpanded(null);
  };

  return (
    <section className="plate scroll-mt-20" id="rubric">
      <ScoringSectionHead
        title="Rubric fields"
        note={`${fields.length} in scoring · ${counts.output} output / ${counts.prompt} prompt`}
      >
        <div className="segmented" role="group" aria-label="Rubric field view">
          <button
            type="button"
            aria-pressed={view === "output"}
            onClick={() => {
              setView("output");
              setExpanded(null);
            }}
          >
            Output <span className="segmented-count">{counts.output}</span>
          </button>
          <button
            type="button"
            aria-pressed={view === "prompt"}
            onClick={() => {
              setView("prompt");
              setExpanded(null);
            }}
          >
            Prompt <span className="segmented-count">{counts.prompt}</span>
          </button>
        </div>
        {libraryFields.length > 0 ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLibraryOpen(true)}>
            Browse defaults{libraryAvailable > 0 ? ` (${libraryAvailable})` : ""}
          </button>
        ) : null}
      </ScoringSectionHead>

      <div className="plate-body">
        {rows.length === 0 ? (
          <div className="rubric-empty">
            <p>
              {fields.length === 0
                ? type === "conversation"
                  ? "No rubric fields yet. Without fields the Question keeps the not-assessed behaviour (Attempts stay Not assessed); adding one enables scoring."
                  : "No rubric fields yet. Add one to start scoring."
                : `No ${view} fields. Add one to score this side of the instrument.`}
            </p>
            <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={addBlank}>
              Add blank {view === "output" ? "output field" : "prompt element"}
            </button>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data rubric-table">
              <colgroup>
                <col style={{ width: "40%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "15%" }} />
                <col style={{ width: "9%" }} />
                <col style={{ width: "19%" }} />
                <col style={{ width: "7%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Elicitation</th>
                  <th scope="col">Kind · target</th>
                  <th scope="col" className="right">
                    Weight
                  </th>
                  <th scope="col">Source reference</th>
                  <th scope="col" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ field, index }) => {
                  const isOpen = expanded === index;
                  return (
                    <Fragment key={`${field.key ?? "new"}-${index}`}>
                      <tr className={isOpen ? "is-open" : undefined}>
                        <td>
                          <button
                            type="button"
                            className="rubric-field-toggle"
                            aria-expanded={isOpen}
                            aria-controls={`rubric-field-${index}`}
                            onClick={() => setExpanded(isOpen ? null : index)}
                          >
                            <span className="rubric-field-chevron" aria-hidden="true">
                              {isOpen ? "▾" : "▸"}
                            </span>
                            <span>{field.label.trim() === "" ? "Untitled field" : field.label}</span>
                          </button>
                          <div className="rubric-field-preview">{editInstruction(field)}</div>
                        </td>
                        <td>
                          <span className="rubric-meta">
                            {type === "conversation"
                              ? field.elicitation === "conditional"
                                ? "Conditional"
                                : "Required"
                              : "—"}
                          </span>
                        </td>
                        <td>
                          <div className="rubric-meta">{kindSummary(field)}</div>
                          {field.kind === "boolean" ? null : (
                            <div className="rubric-meta-sub">{FIELD_KIND_LABELS[field.kind]}</div>
                          )}
                        </td>
                        <td className="right">
                          <span className="rubric-meta">{field.weight}</span>
                        </td>
                        <td>
                          <div className="rubric-source" title={field.sourceRef || field.key || "generated on save"}>
                            {field.sourceRef.trim() === "" ? field.key ?? "generated on save" : field.sourceRef}
                          </div>
                        </td>
                        <td className="right">
                          <button type="button" className="rubric-remove" onClick={() => remove(index)}>
                            Remove
                          </button>
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr className="rubric-editor-row">
                          <td colSpan={COLUMN_COUNT} id={`rubric-field-${index}`}>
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
                                  <option value="output">Output</option>
                                  <option value="prompt">Prompt</option>
                                </select>
                              </div>
                              <div className="sm:col-span-4">
                                <label className="label">Kind</label>
                                <select
                                  className="select"
                                  aria-label={`Rubric field ${index + 1} kind`}
                                  value={field.kind}
                                  onChange={(event) =>
                                    updateField(index, { kind: event.target.value as FieldKind })
                                  }
                                >
                                  {Object.entries(FIELD_KIND_LABELS).map(([value, label]) => (
                                    <option key={value} value={value}>
                                      {label}
                                    </option>
                                  ))}
                                </select>
                              </div>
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
                            </div>
                            {type === "conversation" ? (
                              <div className="mt-3 grid gap-3 sm:grid-cols-12">
                                <div className="sm:col-span-3">
                                  <label className="label">Elicitation</label>
                                  <select
                                    className="select"
                                    aria-label={`Rubric field ${index + 1} elicitation`}
                                    value={field.elicitation}
                                    onChange={(event) =>
                                      updateField(index, {
                                        elicitation: event.target.value as RubricElicitation,
                                      })
                                    }
                                  >
                                    {Object.entries(RUBRIC_ELICITATION_LABELS).map(([value, label]) => (
                                      <option key={value} value={value}>
                                        {label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="sm:col-span-9">
                                  <label className="label">Source reference</label>
                                  <input
                                    className="input"
                                    aria-label={`Rubric field ${index + 1} source reference`}
                                    placeholder="e.g. 4d-indicators@2025#9, case-specific, self-designed"
                                    value={field.sourceRef}
                                    onChange={(event) => updateField(index, { sourceRef: event.target.value })}
                                  />
                                </div>
                              </div>
                            ) : null}
                            <div className="rubric-editor-foot">
                              <p className="margin-note">
                                Key <span className="mono-key">{field.key ?? "generated on save"}</span> — the key is
                                immutable once an Attempt is scored under it; add a new field for a new behaviour.
                              </p>
                              <span className="text-[11.5px] text-faint">
                                {type === "conversation"
                                  ? "Elicitation is the Conversation instrument's required/conditional declaration."
                                  : "Open-Ended Prompt fields are judged generically; no Elicitation column."}
                              </span>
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
        )}

        {rows.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button type="button" className="btn btn-secondary btn-sm" onClick={addBlank}>
              Add blank {view === "output" ? "output field" : "prompt element"}
            </button>
            <span className="text-[11.5px] text-muted">
              Expand a row to edit its label, judge instruction, Dimension, Kind, target, weight
              {type === "conversation" ? ", Elicitation and source reference" : ""}.
            </span>
          </div>
        ) : null}
      </div>

      {libraryOpen ? (
        <InstrumentLibrary
          type={type === "open_ended" ? "open_ended" : "conversation"}
          fields={libraryFields}
          includedKeys={includedKeys}
          instrumentVersion={librarySourceLabel}
          onClose={() => setLibraryOpen(false)}
          onAdd={(incoming) => {
            if (incoming.length === 0) return;
            onAddLibraryFields(incoming);
            setView(incoming[0].dimension);
            setExpanded(fields.length);
            setLibraryOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}
