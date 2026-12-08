"use client";

/**
 * The one Rubric Field editor (#181).
 *
 * Both surfaces that author a field use this component: the workbench's Scoring
 * tab (through RubricSection) and the New Question form. It owns only the editing
 * controls, never the surrounding row, so each caller keeps its own list, empty
 * state and add/remove actions while the field's shape is authored once.
 */

import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { type FieldDimension, type FieldKind, type QuestionType } from "@/lib/types";
import {
  SCORING_TYPES,
  normaliseFieldTarget,
} from "@/lib/rubric-display";
import { fieldDimensionLabel } from "@/components/config/scoring/labels";

/** The editable shape of one Rubric Field. `sourceRef` is Conversation-only. */
export interface RubricFieldValue {
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  sourceRef?: string;
}

interface Props {
  field: RubricFieldValue;
  onChange: (patch: Partial<RubricFieldValue>) => void;
  type: QuestionType;
  /** Accessible name prefix for the controls, e.g. "Rubric field 1". */
  ariaPrefix?: string;
  /** Render the Target input (count types only); default true. */
  showTarget?: boolean;
  /** Render the Weight input; default true. */
  showWeight?: boolean;
  /** Render the Source reference input; default false. */
  showSourceRef?: boolean;
}

export function RubricFieldEditor({
  field,
  onChange,
  type,
  ariaPrefix = "Rubric field",
  showTarget = true,
  showWeight = true,
  showSourceRef = false,
}: Props) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-12">
        <div className="sm:col-span-3">
          <label className="label">Label</label>
          <input
            className="input"
            aria-label={`${ariaPrefix} label`}
            value={field.label}
            onChange={(event) => onChange({ label: event.target.value })}
          />
        </div>
        <div className="sm:col-span-9">
          <label className="label">Judge instruction</label>
          <AutoGrowTextarea
            className="textarea min-h-[44px] resize-none"
            aria-label={`${ariaPrefix} judge instruction`}
            value={field.description}
            onValueChange={(value) => onChange({ description: value })}
          />
        </div>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-12">
        <div className="sm:col-span-3">
          <label className="label">Dimension</label>
          <select
            className="select"
            aria-label={`${ariaPrefix} dimension`}
            value={field.dimension}
            onChange={(event) => onChange({ dimension: event.target.value as FieldDimension })}
          >
            <option value="output">{fieldDimensionLabel(type, "output")}</option>
            <option value="prompt">{fieldDimensionLabel(type, "prompt")}</option>
          </select>
        </div>
        <div className={field.kind === "boolean" ? "sm:col-span-5" : "sm:col-span-3"}>
          <label className="label">Scoring type</label>
          <select
            className="select"
            aria-label={`${ariaPrefix} scoring type`}
            value={field.kind}
            onChange={(event) => {
              const kind = event.target.value as FieldKind;
              onChange({ kind, target: normaliseFieldTarget(kind, field.target) });
            }}
          >
            {SCORING_TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        {/* A Yes/No field has no meaningful target, so the input is hidden; the
            stored target stays normalised to 1. */}
        {showTarget && field.kind !== "boolean" ? (
          <div className="sm:col-span-2">
            <label className="label">Target</label>
            <input
              type="number"
              min={0}
              className="input"
              aria-label={`${ariaPrefix} target`}
              value={field.target}
              onChange={(event) => onChange({ target: Number(event.target.value) || 0 })}
            />
          </div>
        ) : null}
        {showWeight ? (
          <div className="sm:col-span-2">
            <label className="label">Weight</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              className="input"
              aria-label={`${ariaPrefix} weight`}
              value={field.weight}
              onChange={(event) => onChange({ weight: Number(event.target.value) || 1 })}
            />
          </div>
        ) : null}
      </div>
      {showSourceRef ? (
        <div className="mt-3">
          <label className="label">Source reference</label>
          <input
            className="input"
            aria-label={`${ariaPrefix} source reference`}
            placeholder="e.g. Anthropic's 4D Framework · Delegation #9, This case's brief, Self-designed"
            value={field.sourceRef ?? ""}
            onChange={(event) => onChange({ sourceRef: event.target.value })}
          />
        </div>
      ) : null}
    </>
  );
}
