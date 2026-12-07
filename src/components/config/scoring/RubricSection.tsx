"use client";

/**
 * Rubric Field authoring for Open-Ended and Conversation Questions. Extracted
 * from ConfigEditor unchanged in the prefactor; the table and field editor land
 * on top of this component.
 */

import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { SectionHeading } from "@/components/ui";
import { FIELD_KIND_LABELS, RUBRIC_ELICITATION_LABELS, type FieldDimension, type FieldKind, type RubricElicitation } from "@/lib/types";
import type { RubricSectionProps } from "./types";

export function RubricSection({ type, fields, updateField, removeField, addField }: RubricSectionProps) {
  return (
<section className="plate scroll-mt-20" id="rubric">
  <div className="plate-head">
    <SectionHeading
      title="Rubric fields"
      subtitle={
        type === "conversation"
          ? "The Conversation instrument (ADR-0036): a required field must be occasioned by every task; a conditional field is opt-in and skipped when not elicited."
          : "Output fields must be supported by the pipeline; prompt elements are judged generically."
      }
    />
    <div className="flex gap-2">
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => addField("output")}>
        Add output field
      </button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => addField("prompt")}>
        Add prompt element
      </button>
    </div>
  </div>
  <div className="space-y-2 p-4 sm:p-5">
    {fields.length === 0 ? (
      <p className="text-[12px] text-muted">
        {type === "conversation"
          ? "No rubric fields yet. Without fields the Question keeps the not-assessed behaviour (Attempts stay Not assessed); adding one enables scoring."
          : "No rubric fields yet. Add one to start scoring."}
      </p>
    ) : null}
    {fields.map((field, index) => (
      <div key={`${field.key ?? "new"}-${index}`} className="border border-rule bg-paper p-3">
        <div className="grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <label className="label">Label</label>
            <input
              className="input"
              aria-label={`Rubric field ${index + 1} label`}
              value={field.label}
              onChange={(event) => updateField(index, { label: event.target.value })}
            />
            <div className="mono-key mt-1 truncate">{field.key ?? "key generated on save"}</div>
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
              onChange={(event) => updateField(index, { dimension: event.target.value as FieldDimension })}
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
              onChange={(event) => updateField(index, { kind: event.target.value as FieldKind })}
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
              onChange={(event) => updateField(index, { target: Number(event.target.value) || 0 })}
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
              onChange={(event) => updateField(index, { weight: Number(event.target.value) || 1 })}
            />
          </div>
          <div className="flex items-end sm:col-span-1 sm:justify-end">
            <button type="button" className="btn btn-danger btn-sm" onClick={() => removeField(index)}>
              Remove
            </button>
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
                  updateField(index, { elicitation: event.target.value as RubricElicitation })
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
      </div>
    ))}
  </div>
</section>
  );
}
