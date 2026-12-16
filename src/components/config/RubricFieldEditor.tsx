"use client";

/**
 * The one Rubric Field editor (#181, refreshed by #182; info hints #191).
 *
 * Both surfaces that author a field use this component: the workbench's Scoring
 * tab (through RubricSection) and the New Question form. It owns only the editing
 * controls, never the surrounding row, so each caller keeps its own list, empty
 * state and add/remove actions while the field's shape is authored once.
 *
 * The card authors **Title**, **Assessment criteria**, **Scoring rule**, **Target
 * Value** (count types only) and **Weight**. The Scoring rule and Weight guidance
 * sits behind a small info affordance that reveals its one-line hint on hover and
 * keyboard focus, so the card reads as fields rather than a wall of helpers; the
 * Scoring rule's hint is the selected rule's own (#205 — what its Target Value
 * means), while the Target Value has no hint of its own. Dimension is the group
 * the field sits in, so it is not authored here. The retired provenance no
 * longer exists (#182/#387).
 *
 * A Conversation field's Assessment criteria may reference the same Material-title
 * identifiers the system prompt offers (#216): the workbench passes the shared
 * chips and the Material identifier context, the criteria editor inserts at its
 * caret, and an unresolvable reference warns inline before Save.
 */

import { useId, useRef } from "react";
import { AutoGrowTextarea } from "@/components/AutoGrowTextarea";
import { FieldInfo } from "@/components/config/FieldInfo";
import { TemplateVariablePicker } from "@/components/config/TemplateVariablePicker";
import { conversationTemplateContract, conversationTemplateError } from "@/lib/conversation-template";
import { AUTHORED_FIELD_BEHAVIOURS } from "@/lib/classification-taxonomy";
import { captureCaret, insertTemplateVariableIntoTextarea } from "@/components/config/template-caret";
import type { CriteriaTemplateAssist } from "@/components/config/scoring/types";
import { type FieldDimension, type FieldKind } from "@/lib/types";
import { normaliseFieldTarget } from "@/lib/rubric-display";
import {
  defaultFieldTarget,
  fieldTargetError,
  isAuthorableFieldKind,
  SCORING_RULES,
  SCORING_TYPES,
  scoringRuleHint,
} from "@/lib/scoring-rules";
import { SCORING_COPY } from "@/components/config/scoring/scoring-copy";

/** The editable shape of one Rubric Field. */
export interface RubricFieldValue {
  label: string;
  /** Optional per-Question guidance the assessor receives with the field. */
  guidance?: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  /** Authored Behaviour tag on a field; blank uses the field mapping. */
  behaviour?: string;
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
  /** The Material-title identifier assist for the Assessment criteria (#216). */
  criteriaTemplate?: CriteriaTemplateAssist;
  /**
   * "guidance" renders only the optional question-specific guidance editor (the
   * five fixed Conversation rubrics cannot be renamed or rescored); "full" is the
   * normal editor. Defaults to "full".
   */
  mode?: "full" | "guidance";
}

export function RubricFieldEditor({
  field,
  onChange,
  ariaPrefix = "Rubric field",
  showTarget = true,
  showWeight = true,
  criteriaTemplate,
  mode = "full",
}: Props) {
  // Unique per mounted editor: the New Question form's editor and every expanded
  // workbench row can coexist, so the hint ids must not collide.
  const hintBaseId = useId();
  const targetError = showTarget && field.kind !== "boolean" ? fieldTargetError(field.kind, field.target) : null;
  const targetErrorId = `${hintBaseId}-target-error`;
  const criteriaErrorId = `${hintBaseId}-criteria-error`;
  // The criteria' own caret, so a chip click inserts exactly where the author was
  // writing (the checksum of the system-prompt interaction, #216).
  const criteriaRef = useRef<HTMLTextAreaElement>(null);
  const guidanceRef = useRef<HTMLTextAreaElement>(null);
  const guidanceSelection = useRef<{ start: number; end: number } | null>(null);
  const rememberGuidanceSelection = () => {
    guidanceSelection.current = captureCaret(guidanceRef.current);
  };
  const insertGuidanceIdentifier = (name: string) => {
    insertTemplateVariableIntoTextarea({
      textarea: guidanceRef.current,
      selection: guidanceSelection.current,
      value: field.guidance ?? "",
      name,
      onChange: (value) => onChange({ guidance: value }),
      onCaret: (selection) => {
        guidanceSelection.current = selection;
      },
    });
  };
  const criteriaSelection = useRef<{ start: number; end: number } | null>(null);
  const rememberCriteriaSelection = () => {
    criteriaSelection.current = captureCaret(criteriaRef.current);
  };
  const insertCriteriaIdentifier = (name: string) => {
    insertTemplateVariableIntoTextarea({
      textarea: criteriaRef.current,
      selection: criteriaSelection.current,
      value: field.description,
      name,
      onChange: (value) => onChange({ description: value }),
      onCaret: (selection) => {
        criteriaSelection.current = selection;
      },
    });
  };
  // The same shared template contract save and Ready enforce: a title that has
  // been renamed or hidden warns here before Save is pressed (#216).
  const criteriaError =
    criteriaTemplate === undefined
      ? null
      : conversationTemplateError(conversationTemplateContract(field.description, criteriaTemplate.context));
  if (mode === "guidance") {
    return (
      <div className="rubric-editor-fields">
        <div className="field">
          <label className="label">Question-specific guidance</label>
          {criteriaTemplate === undefined ? null : (
            <TemplateVariablePicker
              names={criteriaTemplate.chips}
              values={criteriaTemplate.values}
              onInsert={insertGuidanceIdentifier}
              ariaLabel={`Insert a template identifier into ${ariaPrefix} question-specific guidance`}
            />
          )}
          <AutoGrowTextarea
            ref={guidanceRef}
            className="textarea mt-2 min-h-[96px] resize-none"
            aria-label={`${ariaPrefix} question-specific guidance`}
            value={field.guidance ?? ""}
            onValueChange={(value) => {
              onChange({ guidance: value });
              rememberGuidanceSelection();
            }}
            onSelect={rememberGuidanceSelection}
            onFocus={rememberGuidanceSelection}
            onKeyUp={rememberGuidanceSelection}
            onClick={rememberGuidanceSelection}
          />
          <p className="field-note">
            Leave empty to judge from the conversation alone. Insert a material identifier to share exactly
            that context with the assessor for this rubric.
          </p>
        </div>
      </div>
    );
  }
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
        {criteriaTemplate === undefined ? null : (
          <TemplateVariablePicker
            names={criteriaTemplate.chips}
            values={criteriaTemplate.values}
            onInsert={insertCriteriaIdentifier}
            ariaLabel={`Insert a template identifier into ${ariaPrefix} assessment criteria`}
          />
        )}
        <AutoGrowTextarea
          ref={criteriaRef}
          className="textarea mt-2 min-h-[96px] resize-none"
          aria-label={`${ariaPrefix} assessment criteria`}
          aria-invalid={criteriaError !== null}
          aria-describedby={criteriaError === null ? undefined : criteriaErrorId}
          value={field.description}
          onValueChange={(value) => {
            onChange({ description: value });
            rememberCriteriaSelection();
          }}
          onSelect={rememberCriteriaSelection}
          onFocus={rememberCriteriaSelection}
          onKeyUp={rememberCriteriaSelection}
          onClick={rememberCriteriaSelection}
        />
        {criteriaError === null ? null : (
          <p className="field-note" id={criteriaErrorId} role="alert">
            {criteriaError}
          </p>
        )}
      </div>
      <div className="field">
        <label className="label">Question-specific guidance</label>
        {criteriaTemplate === undefined ? null : (
          <TemplateVariablePicker
            names={criteriaTemplate.chips}
            values={criteriaTemplate.values}
            onInsert={insertGuidanceIdentifier}
            ariaLabel={`Insert a template identifier into ${ariaPrefix} question-specific guidance`}
          />
        )}
        <AutoGrowTextarea
          ref={guidanceRef}
          className="textarea mt-2 min-h-[96px] resize-none"
          aria-label={`${ariaPrefix} question-specific guidance`}
          value={field.guidance ?? ""}
          onValueChange={(value) => {
            onChange({ guidance: value });
            rememberGuidanceSelection();
          }}
          onSelect={rememberGuidanceSelection}
          onFocus={rememberGuidanceSelection}
          onKeyUp={rememberGuidanceSelection}
          onClick={rememberGuidanceSelection}
        />
        <p className="field-note">
          Optional per-Question guidance appended to the Assessment criteria for the assessor. Leave empty to
          judge from the criteria alone; insert a Material identifier to share exactly that context.
        </p>
      </div>
      {/* Behaviour tag (#385/#390): classifies a shortfall for Next steps on any
          Rubric Field. Blank keeps the explicit field mapping; Unclassified
          recommends no course. Locked Conversation Prompting rows never show this. */}
      {true ? (
        <div className="field">
          <label className="label">Behaviour</label>
          <select
            className="select"
            aria-label={`${ariaPrefix} behaviour`}
            value={field.behaviour ?? ""}
            onChange={(event) => onChange({ behaviour: event.target.value })}
          >
            <option value="">Default (use the field mapping)</option>
            {AUTHORED_FIELD_BEHAVIOURS.map((behaviour) => (
              <option key={behaviour} value={behaviour}>
                {behaviour}
              </option>
            ))}
          </select>
          <p className="field-note">
            Used only to classify a shortfall for Next steps. Default uses the field mapping; Unclassified
            recommends no course.
          </p>
        </div>
      ) : null}
      <div className={showTarget && field.kind !== "boolean" ? "rubric-editor-row3" : "rubric-editor-row3 is-two"}>
        <div className="field">
          <span className="label-row">
            <label className="label">{SCORING_COPY.editor.ruleLabel}</label>
            <FieldInfo
              hintId={`${hintBaseId}-rule`}
              label={SCORING_COPY.editor.ruleLabel}
              hint={
                <span className="field-info-list">
                  {SCORING_COPY.editor.ruleHints.map((rule) => {
                    const current = rule.label === SCORING_RULES[field.kind].label;
                    return (
                      <span key={rule.label} className={`field-info-item${current ? " is-current" : ""}`}>
                        <strong>{rule.label}</strong>
                        {current ? SCORING_COPY.editor.currentRuleSuffix : ""} — {rule.hint}
                      </span>
                    );
                  })}
                  {/* A stored, now-retired rule keeps its own historical wording
                      in the list, marked like any other current rule (#222). */}
                  {isAuthorableFieldKind(field.kind) ? null : (
                    <span className="field-info-item is-current">
                      <strong>{SCORING_RULES[field.kind].label}</strong>
                      {SCORING_COPY.editor.currentRuleSuffix} — {scoringRuleHint(field.kind)}
                    </span>
                  )}
                </span>
              }
            />
          </span>
          <select
            className="select"
            aria-label={`${ariaPrefix} scoring rule`}
            value={field.kind}
            onChange={(event) => {
              const kind = event.target.value as FieldKind;
              const kept = normaliseFieldTarget(kind, field.target);
              // A rule can carry a stricter Target Value contract than the old one:
              // switching to Zero at target from a zero target starts at its
              // minimum instead of silently saving an invalid pair.
              onChange({ kind, target: fieldTargetError(kind, kept) === null ? kept : defaultFieldTarget(kind) });
            }}
          >
            {/* A stored field may carry a rule that is no longer authorable
                (#207): keep its historical label selectable only as the current
                value so the field opens truthfully, and never offer it anew. */}
            {isAuthorableFieldKind(field.kind) ? null : (
              <option value={field.kind} disabled>
                {SCORING_RULES[field.kind].label}
              </option>
            )}
            {SCORING_TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {isAuthorableFieldKind(field.kind) ? null : (
            <p className="field-note" role="note">
              {SCORING_COPY.editor.retiredRuleNote(SCORING_RULES[field.kind].label)}
            </p>
          )}
        </div>
        {/* A Yes/No field has no meaningful target, so the input is hidden; the
            stored target stays normalised to 1. */}
        {showTarget && field.kind !== "boolean" ? (
          <div className="field">
            <label className="label">{SCORING_COPY.editor.targetLabel}</label>
            <input
              type="number"
              min={SCORING_RULES[field.kind].allowsZeroTarget ? 0 : 1}
              step={1}
              className="input"
              aria-label={`${ariaPrefix} target value`}
              aria-invalid={targetError !== null}
              aria-describedby={targetError === null ? undefined : targetErrorId}
              value={field.target}
              onChange={(event) =>
                onChange({
                  target: Math.max(
                    SCORING_RULES[field.kind].allowsZeroTarget ? 0 : 1,
                    Math.round(Number(event.target.value) || 0),
                  ),
                })
              }
            />
            {targetError === null ? null : (
              <p className="field-note" id={targetErrorId} role="alert">
                {targetError}
              </p>
            )}
          </div>
        ) : null}
        {showWeight ? (
          <div className="field">
            <span className="label-row">
              <label className="label">{SCORING_COPY.editor.weightLabel}</label>
              <FieldInfo
                hintId={`${hintBaseId}-weight`}
                label={SCORING_COPY.editor.weightLabel}
                hint={SCORING_COPY.editor.weightHint}
              />
            </span>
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
    </div>
  );
}
