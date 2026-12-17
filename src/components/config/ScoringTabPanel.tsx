"use client";

/**
 * The Scoring surfaces of the workbench (#181 split, #182 refresh; T-R1-273 #318).
 *
 * The shell owns the Index, so this component renders exactly one surface:
 * **Rubric fields** (the rubric groups, or the answer-key plate for Multiple
 * Choice) or **Answer options**. The Token Efficiency group reads the two authored
 * token numbers through the same draft seam the Agent tab uses, so the goal
 * authored here is the number the save path records.
 *
 * The dimension weights and Attempt policy are Assessment-owned (#325, ADR-0059):
 * this surface no longer authors them, and the stored legacy values stay readable
 * for historical Attempts.
 */

import { criteriaTemplateFor } from "@/components/config/scoring/criteria-template";
import { AnswerOptionsSection } from "@/components/config/scoring/AnswerOptionsSection";
import { OrderingItemsSection } from "@/components/config/scoring/OrderingItemsSection";
import { RubricSection } from "@/components/config/scoring/RubricSection";
import type { ConfigSectionId } from "@/lib/question-config";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";
import {
  addDefaultConversationRubrics,
  addEditableField,
  addEditableOption,
  addEditableOrderingItem,
  moveEditableField,
  moveEditableOption,
  moveEditableOrderingItem,
  removeEditableField,
  removeEditableOption,
  removeEditableOrderingItem,
  updateEditableField,
  updateEditableOption,
  updateEditableOrderingItem,
} from "@/lib/question-draft";

interface Props {
  draft: ConfigurationDraft;
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
  /** Deployment kill switch for Conversation Prompting customisation (#390). */
  promptingCustomisationEnabled: boolean;
}

export function ScoringSection({ draft, section, promptingCustomisationEnabled }: Props) {
  const type = draft.question.type;
  const updateField = (index: number, patch: Parameters<typeof updateEditableField>[2]) =>
    draft.updateDraft((current) => updateEditableField(current, index, patch));
  const removeField = (index: number) => draft.updateDraft((current) => removeEditableField(current, index));
  const addField = (dimension: Parameters<typeof addEditableField>[1]) =>
    draft.updateDraft((current) => addEditableField(current, dimension));
  const moveField = (from: number, to: number) =>
    draft.updateDraft((current) => moveEditableField(current, from, to));
  const addDefaultRubrics = () =>
    draft.updateDraft((current) => addDefaultConversationRubrics(current));
  const updateOption = (index: number, patch: Parameters<typeof updateEditableOption>[2]) =>
    draft.updateDraft((current) => updateEditableOption(current, index, patch));
  const removeOption = (index: number) => draft.updateDraft((current) => removeEditableOption(current, index));
  const addOption = () => draft.updateDraft((current) => addEditableOption(current));
  const moveOption = (from: number, to: number) =>
    draft.updateDraft((current) => moveEditableOption(current, from, to));
  const updateOrderingItem = (index: number, text: string) =>
    draft.updateDraft((current) => updateEditableOrderingItem(current, index, text));
  const removeOrderingItem = (index: number) =>
    draft.updateDraft((current) => removeEditableOrderingItem(current, index));
  const addOrderingItem = () => draft.updateDraft((current) => addEditableOrderingItem(current));
  const moveOrderingItem = (from: number, to: number) =>
    draft.updateDraft((current) => moveEditableOrderingItem(current, from, to));
  // A Conversation's Assessment criteria may reference the same Material-title
  // identifiers the system prompt offers (#216); other Question Types have no
  // Materials, so they get no chips and no reference warning.
  const criteriaTemplate = criteriaTemplateFor(
    type,
    draft.templateChips,
    draft.templateValues,
    draft.materialContext,
  );

  if (section === "rubric-fields") {
    return (
      <>
        <RubricSection
        type={type}
        fields={draft.fields}
        updateField={updateField}
        removeField={removeField}
        addField={addField}
        moveField={moveField}
        criteriaTemplate={criteriaTemplate}
        goalTokens={draft.resolvedGoalTokens}
        sessionTokenLimit={draft.limits.maxSessionTokens}
        onGoalChange={draft.onGoalEdited}
        promptingCustomisationEnabled={promptingCustomisationEnabled}
        addDefaultRubrics={addDefaultRubrics}
        />
      </>
    );
  }

  if (section === "answer-options") {
    return (
      <AnswerOptionsSection
        options={draft.options}
        correctCount={draft.options.filter((option) => option.isCorrect).length}
        updateOption={updateOption}
        removeOption={removeOption}
        addOption={addOption}
        moveOption={moveOption}
        rationale={draft.rationale}
        setRationale={(value) => draft.updateDraft((current) => ({ ...current, rationale: value }))}
      />
    );
  }

  if (section === "ordering-items") {
    return (
      <OrderingItemsSection
        items={draft.orderingItems}
        updateItem={updateOrderingItem}
        removeItem={removeOrderingItem}
        addItem={addOrderingItem}
        moveItem={moveOrderingItem}
        rationale={draft.rationale}
        setRationale={(value) => draft.updateDraft((current) => ({ ...current, rationale: value }))}
      />
    );
  }

  return null;
}
