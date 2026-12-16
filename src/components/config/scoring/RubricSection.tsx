"use client";

/**
 * Rubric Field authoring for Open-Ended and Conversation Questions (#182, #213).
 *
 * The fields are grouped by dimension — Deliverable and Conversation on a
 * Conversation Question, Output and Prompt on an Open-Ended one — and read one
 * group at a time through the shared section switcher (#139). Each group is a
 * stacked list of full-width rule blocks: the title line carries the field Title
 * on the left and the rule's **Scoring rule** (with its Target Value where the
 * rule uses one) and **Weight** on the right, with the pencil and cross pinned to
 * the top-right corner; the Assessment criteria renders multi-line underneath at
 * the full panel width. The pencil opens the editor card beneath the rule at full
 * width. The Token Efficiency group is the third section: it has no rubric fields
 * and instead authors the Goal token usage beside the read-only Session token
 * limit.
 *
 * An icon-only `+` (accessible name and title **Add field**) sits to the right of
 * Browse defaults in the section head and appends a blank field to the active
 * rubric group's dimension; the mounted group reports which section is active, so
 * the head action cannot drift from what is read.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloseIcon, EditIcon, PlusIcon } from "@/components/icons";
import { ReorderGrip } from "@/components/reorder/ReorderGrip";
import { useReorder } from "@/components/reorder/useReorder";
import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";
import { type FieldDimension, type QuestionType } from "@/lib/types";
import { JUDGED_DIMENSIONS } from "@/lib/scoring-editor";
import { SCORING_RULES } from "@/lib/scoring-rules";
import { SCORING_TYPE_LABELS } from "@/lib/rubric-display";
import { RubricFieldEditor } from "@/components/config/RubricFieldEditor";
import { TokenEfficiencyPanel } from "./TokenEfficiencyPanel";
import { fieldDimensionLabel, rubricGroupLabel } from "./labels";
import { SCORING_COPY } from "./scoring-copy";
import { ScoringSectionHead } from "./ScoringSectionHead";
import type { EditableField, RubricSectionProps } from "./types";

/** The section id of the third group; not a judged dimension. */
const TOKEN_EFFICIENCY_SECTION = "token_efficiency";

/**
 * One labelled value in a rule block's title line (#213): the muted label and its
 * bold value, with an optional quiet suffix (a counted rule's Target Value). It
 * carries the label/value shape once instead of repeating it for each item.
 */
function RuleMeta({ label, value, suffix }: { label: string; value: ReactNode; suffix?: string }) {
  return (
    <span className="rubric-meta-item micro muted min-w-0">
      {/* One hairline separates the groups (rule / target / weight); the values
          are normal weight and the labels stay quiet (T-20261214-001 round 6). */}
      <span className="whitespace-nowrap">
        <span className="faint">{label}</span> <span className="rubric-meta-value">{value}</span>
      </span>
      {suffix === undefined ? null : <span className="faint whitespace-nowrap"> {suffix}</span>}
    </span>
  );
}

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

function RubricGroup({
  dimension,
  rows,
  type,
  expanded,
  toggleExpanded,
  remove,
  updateField,
  moveField,
  criteriaTemplate,
  promptingCustomisationEnabled,
}: {
  dimension: FieldDimension;
  rows: { field: EditableField; index: number }[];
  type: QuestionType;
  expanded: number[];
  toggleExpanded: (index: number) => void;
  remove: (index: number) => void;
  updateField: (index: number, patch: Partial<EditableField>) => void;
  moveField: (from: number, to: number) => void;
  criteriaTemplate?: RubricSectionProps["criteriaTemplate"];
  promptingCustomisationEnabled: boolean;
}) {
  const { containerRef, liveMessage } = useReorder({
    onMove: (from, to) => {
      const source = rows[from]?.index;
      const target = rows[to]?.index;
      if (source === undefined || target === undefined) return;
      moveField(source, target);
    },
    itemLabel: (index) => rows[index]?.field.label.trim() || "Untitled field",
  });
  return (
    <div ref={containerRef} className="border border-rule bg-paper" data-reorder-list>
      {rows.map(({ field, index }, rowIndex) => {
        const isOpen = expanded.includes(index);
        // With Prompting customisation off the five Conversation rubrics are
        // locked: only their optional question-specific guidance is authored.
        // With it on (the default, #390) Prompting rows are authored like
        // Deliverable rows.
        const locked =
          type === "conversation" && field.dimension === "prompt" && !promptingCustomisationEnabled;
        const rowTitle = field.label.trim() === "" ? "Untitled field" : field.label.trim();
        const rule = SCORING_RULES[field.kind];
        const rowLabel = field.label.trim() || "Untitled field";
        return (
          <div
            key={field.clientId ?? field.key ?? `new-${index}`}
            className={rowIndex === 0 ? undefined : "border-t border-rule"}
            data-reorder-item={locked ? undefined : ""}
            data-item-label={rowLabel}
          >
            <div className="px-3.5 pb-3.5 pt-3.5">
              <div className="flex items-start gap-3">
                {locked ? null : <ReorderGrip label={rowLabel} />}
                {/* The title line (#213): Title on the left, the rule's metadata
                    on the right. The two wrap together at narrow widths while
                    the actions stay pinned to the block's top-right corner. */}
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="row-title min-w-0 break-words">{rowTitle}</h3>
                  {locked ? null : (
                    <div className="rubric-meta-block">
                      <RuleMeta
                        label={SCORING_COPY.rubric.ruleLabel}
                        value={SCORING_TYPE_LABELS[field.kind]}
                      />
                      {rule.authorsTarget ? (
                        <RuleMeta label="Target" value={<span className="num">{field.target}</span>} />
                      ) : null}
                      <RuleMeta
                        label={SCORING_COPY.rubric.weightLabel}
                        value={<span className="num">{field.weight}</span>}
                      />
                      <RuleMeta
                        label="Behaviour"
                        value={(field.behaviour ?? "").trim() === "" ? "Default" : field.behaviour}
                      />
                    </div>
                  )}
                </div>
                <div className="rubric-actions-group flex-none">
                  <button
                    type="button"
                    className="pen-btn"
                    aria-label={locked ? `Edit question-specific guidance for ${rowTitle}` : `Edit ${rowTitle}`}
                    aria-expanded={isOpen}
                    aria-controls={`rubric-field-${index}`}
                    onClick={() => toggleExpanded(index)}
                  >
                    <EditIcon className="icon-sm" />
                  </button>
                  {locked ? null : (
                    <button
                      type="button"
                      className="remove-icon"
                      aria-label="Remove rubric field"
                      title="Remove rubric field"
                      onClick={() => remove(index)}
                    >
                      <CloseIcon className="icon-sm" />
                    </button>
                  )}
                </div>
              </div>
              {locked ? (
                <>
                  <div className="mt-2">
                    <span className="rubric-locked-label">Criteria</span>
                    {field.description.trim() === "" ? null : (
                      <p className="hint mt-1 whitespace-pre-line break-words">{field.description}</p>
                    )}
                  </div>
                  <div className="mt-2 border-t border-rule pt-2">
                    <span className="rubric-locked-label">Question-specific guidance</span>
                    {(field.guidance ?? "").trim() !== "" ? (
                      <p className="hint mt-1 whitespace-pre-line break-words">{field.guidance}</p>
                    ) : (
                      <p className="hint mt-1 faint">
                        No question-specific guidance — the assessor sees only this description and the conversation.
                      </p>
                    )}
                  </div>
                </>
              ) : field.description.trim() !== "" ? (
                <p className="hint mt-1 whitespace-pre-line break-words">{field.description}</p>
              ) : null}
            </div>
            {isOpen ? (
              <div id={`rubric-field-${index}`} className="border-t border-rule bg-band px-3.5 py-3.5">
                <div className="rubric-editor-card">
                  <div className="rubric-editor-head">
                    <h3 className="sub-title">{SCORING_COPY.editor.title}</h3>
                  </div>
                  {/* The one shared Rubric Field editor (#181), used here and by
                      the New Question form. */}
                  <RubricFieldEditor
                    field={field}
                    ariaPrefix={`Rubric field ${index + 1}`}
                    onChange={(patch) => updateField(index, patch)}
                    criteriaTemplate={criteriaTemplate}
                    mode={locked ? "guidance" : "full"}
                  />
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
      <span className="sr-only" role="status" aria-live="polite">
        {liveMessage}
      </span>
    </div>
  );
};


export function RubricSection({
  type,
  fields,
  updateField,
  removeField,
  moveField,
  addField,
  criteriaTemplate,
  goalTokens,
  sessionTokenLimit,
  onGoalChange,
  promptingCustomisationEnabled = true,
  addDefaultRubrics,
}: RubricSectionProps) {
  const [activeDimension, setActiveDimension] = useState<FieldDimension | null>("output");
  const [expanded, setExpanded] = useState<number[]>([]);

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
      <RubricGroup
        dimension={dimension}
        rows={rows}
        type={type}
        expanded={expanded}
        toggleExpanded={toggleExpanded}
        remove={remove}
        updateField={updateField}
        moveField={moveField}
        criteriaTemplate={criteriaTemplate}
        promptingCustomisationEnabled={promptingCustomisationEnabled}
      />
    );
  };

  // Each tab label carries its group's field count in parentheses, so the
  // instrument's shape is readable before switching (#210). The Token Efficiency
  // tab carries no count.
  const groupSections: SectionDefinition[] = [
    ...JUDGED_DIMENSIONS.map((dimension) => ({
      id: dimension,
      label: rubricGroupLabel(type, dimension, rowsFor(dimension).length),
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
        {/* Icon-only + (#198): Browse defaults is retired from this view (#320).
            Prompting customisation (#390): when on, Prompting rows add like
            Deliverable rows and Add default rubrics restores missing defaults;
            when off the five stay locked with guidance-only editing. */}
        {activeDimension !== null && !(type === "conversation" && activeDimension === "prompt" && !promptingCustomisationEnabled) ? (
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
        {type === "conversation" && activeDimension === "prompt" && promptingCustomisationEnabled && addDefaultRubrics ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={addDefaultRubrics}
          >
            Add default rubrics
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
    </section>
  );
}
