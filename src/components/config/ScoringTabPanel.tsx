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
import { RubricSection } from "@/components/config/scoring/RubricSection";
import type { ConfigSectionId } from "@/lib/question-config";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";

interface Props {
  draft: ConfigurationDraft;
  /** The section the workbench Index has open (T-R1-273 #318). */
  section: ConfigSectionId;
}

export function ScoringSection({ draft, section }: Props) {
  const type = draft.question.type;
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
        <p className="hint mb-2.5" id="assessment-owned-scoring-hint">
          Deliverable / Prompting weights and the Attempt policy are set on the Assessment.
        </p>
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
      </>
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
