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

import { applicableDimensions } from "@/lib/scoring";
import { defaultWeights } from "@/lib/question-config";
import { criteriaTemplateFor } from "@/components/config/scoring/criteria-template";
import { AnswerOptionsSection } from "@/components/config/scoring/AnswerOptionsSection";
import { RubricSection } from "@/components/config/scoring/RubricSection";
import { WeightsSection } from "@/components/config/scoring/WeightsSection";
import type { ConfigSectionId } from "@/lib/question-config";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";

interface Props {
  draft: ConfigurationDraft;
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
}

export function ScoringSection({ draft, section }: Props) {
  const type = draft.question.type;
  const applicable = applicableDimensions(type);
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
        moveField={draft.moveField}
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
        rationale={draft.rationale}
        setRationale={draft.setRationale}
      />
    );
  }

  return null;
}
