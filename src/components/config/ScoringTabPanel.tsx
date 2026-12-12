"use client";

/**
 * The Scoring surfaces of the workbench (#181 split, #182 refresh; T-R1-273 #318).
 *
 * The shell owns the Index, so this component renders exactly one surface:
 * **Scoring dimensions** (the dimension ruler), **Rubric fields** (the rubric
 * groups, or the answer-key plate for Multiple Choice) or **Answer options**.
 * The Token Efficiency group reads the two authored token numbers through the
 * same draft seam the Agent tab uses, so the goal authored here is the number the
 * save path records.
 *
 * Interim state (#325): the per-Question dimension weights are still authored
 * here until the Assessment owns them.
 */

import { useMemo } from "react";
import { applicableDimensions } from "@/lib/scoring";
import { defaultWeights } from "@/lib/question-config";
import { sourceRefText } from "@/lib/rubric-display";
import { criteriaTemplateFor } from "@/components/config/scoring/criteria-template";
import { AnswerOptionsSection } from "@/components/config/scoring/AnswerOptionsSection";
import { RubricSection } from "@/components/config/scoring/RubricSection";
import { WeightsSection } from "@/components/config/scoring/WeightsSection";
import type { EditableField } from "@/components/config/scoring/types";
import type { ConfigSectionId } from "@/lib/question-config";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";

interface Props {
  draft: ConfigurationDraft;
  /** The one global 4D rubric-field library every Question Type offers (#188). */
  libraryFields: EditableField[];
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
}

export function ScoringSection({ draft, libraryFields, section }: Props) {
  const type = draft.question.type;
  const applicable = applicableDimensions(type);
  // One library for every rubric-authoring Question Type: the framework-derived
  // process fields, their provenance stored in plain words (#166, #188).
  const instrumentLibraryFields = useMemo<EditableField[]>(
    () => libraryFields.map((field) => ({ ...field, sourceRef: sourceRefText(field.sourceRef) })),
    [libraryFields],
  );
  // A Conversation's Assessment criteria may reference the same Material-title
  // identifiers the system prompt offers (#216); other Question Types have no
  // Materials, so they get no chips and no reference warning.
  const criteriaTemplate = criteriaTemplateFor(
    type,
    draft.templateChips,
    draft.templateValues,
    draft.materialContext,
  );

  if (section === "scoring-dimensions") {
    return (
      <WeightsSection
        type={type}
        applicable={applicable}
        weights={draft.weights}
        setWeights={draft.setWeights}
        onResetWeights={() => draft.setWeights(defaultWeights(type))}
      />
    );
  }

  if (section === "rubric-fields") {
    return (
      <RubricSection
        type={type}
        fields={draft.fields}
        updateField={draft.updateField}
        removeField={draft.removeField}
        addField={draft.addField}
        libraryFields={instrumentLibraryFields}
        onAddLibraryFields={draft.addLibraryFields}
        criteriaTemplate={criteriaTemplate}
        goalTokens={draft.resolvedGoalTokens}
        sessionTokenLimit={draft.limits.maxSessionTokens}
        onGoalChange={draft.onGoalEdited}
      />
    );
  }

  if (section === "answer-options") {
    return (
      <AnswerOptionsSection
        options={draft.options}
        correctCount={draft.options.filter((option) => option.isCorrect).length}
        updateOption={draft.updateOption}
        removeOption={draft.removeOption}
        addOption={draft.addOption}
      />
    );
  }

  return null;
}
