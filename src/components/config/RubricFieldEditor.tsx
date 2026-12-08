"use client";

/**
 * The one Rubric Field editor (#181, refreshed by #182).
 *
 * Both surfaces that author a field use this component: the workbench's Scoring
 * tab (through RubricSection) and the New Question form. It owns only the editing
 * controls, never the surrounding row, so each caller keeps its own list, empty
 * state and add/remove actions while the field's shape is authored once.
 *
 * The card authors **Title**, **Assessment criteria**, **Scoring rule** (with its
 * one-line hint), **Target Value** (count types only, Integer hint) and **Weight**
 * (the proportion hint). Dimension is the group the field sits in, so it is not
 * authored here; a field's stored provenance survives for display and legacy rows
 * but is not authored here either (#182).
 */

import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { type FieldDimension, type FieldKind } from "@/lib/types";
import { SCORING_TYPES, normaliseFieldTarget } from "@/lib/rubric-display";
import { SCORING_COPY } from "@/components/config/scoring/scoring-copy";

/** The editable shape of one Rubric Field. `sourceRef` is display/legacy only. */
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
  /** Accessible name prefix for the controls, e.g. "Rubric field 1". */
  ariaPrefix?: string;
  /** Render the Target input (count types only); default true. */
  showTarget?: boolean;
  /** Render the Weight input; default true. */
  showWeight?: boolean;
}

export function RubricFieldEditor({
  field,
  onChange,
  ariaPrefix = "Rubric field",
  showTarget = true,
  showWeight = true,
}: Props) {
  return (
    <div className="rubric-editor-fields">
      <div className="field">
        <label className="label">{SCORING_COPY.editor.titleLabel}</label>
        <input
          className="input"
          aria-label={`${ariaPrefix} title`}
          value={field.label}
          onChange={(event) => onChange({ label: event.target.value })}
        />
      </div>
      <div className="field">
        <label className="label">{SCORING_COPY.editor.criteriaLabel}</label>
        <AutoGrowTextarea
          className="textarea min-h-[96px] resize-none"
          aria-label={`${ariaPrefix} assessment criteria`}
          value={field.description}
          onValueChange={(value) => onChange({ description: value })}
        />
      </div>
      <div className={showTarget && field.kind !== "boolean" ? "rubric-editor-row3" : "rubric-editor-row3 is-two"}>
        <div className="field">
          <label className="label">{SCORING_COPY.editor.ruleLabel}</label>
          <select
            className="select"
            aria-label={`${ariaPrefix} scoring rule`}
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
          <p className="hint">{SCORING_COPY.editor.ruleHint}</p>
        </div>
        {/* A Yes/No field has no meaningful target, so the input is hidden; the
            stored target stays normalised to 1. */}
        {showTarget && field.kind !== "boolean" ? (
          <div className="field">
            <label className="label">{SCORING_COPY.editor.targetLabel}</label>
            <input
              type="number"
              min={0}
              step={1}
              className="input"
              aria-label={`${ariaPrefix} target value`}
              value={field.target}
              onChange={(event) => onChange({ target: Math.max(0, Math.round(Number(event.target.value) || 0)) })}
            />
            <p className="hint">{SCORING_COPY.editor.targetHint}</p>
          </div>
        ) : null}
        {showWeight ? (
          <div className="field">
            <label className="label">{SCORING_COPY.editor.weightLabel}</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              className="input"
              aria-label={`${ariaPrefix} weight`}
              value={field.weight}
              onChange={(event) => onChange({ weight: Number(event.target.value) || 1 })}
            />
            <p className="hint">{SCORING_COPY.editor.weightHint}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
