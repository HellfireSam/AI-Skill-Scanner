"use client";

/**
 * The Scoring tab module (#181 split, #182 refresh).
 *
 * Carries the per-Question draft state into the refreshed Scoring surfaces: the
 * dimension ruler, the rubric groups (Deliverable / Conversation / Token
 * Efficiency) and the answer key for Multiple Choice. The Token Efficiency group
 * reads the two authored token numbers through the same draft seam the Agent tab
 * uses, so the goal authored here is the number the save path records.
 */

import { useMemo } from "react";
import { applicableDimensions } from "@/lib/scoring";
import { defaultWeights } from "@/lib/question-config";
import { sourceRefText } from "@/lib/rubric-display";
import { ScoringTab } from "@/components/config/scoring/ScoringTab";
import type { EditableField } from "@/components/config/scoring/types";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";

interface Props {
  draft: ConfigurationDraft;
  /** The one global 4D rubric-field library every Question Type offers (#188). */
  libraryFields: EditableField[];
}

export function ScoringTabPanel({ draft, libraryFields }: Props) {
  const type = draft.question.type;
  const applicable = applicableDimensions(type);
  // One library for every rubric-authoring Question Type: the framework-derived
  // process fields, their provenance stored in plain words (#166, #188).
  const instrumentLibraryFields = useMemo<EditableField[]>(
    () => libraryFields.map((field) => ({ ...field, sourceRef: sourceRefText(field.sourceRef) })),
    [libraryFields],
  );
  return (
    <ScoringTab
      type={type}
      applicable={applicable}
      weights={draft.weights}
      setWeights={draft.setWeights}
      onResetWeights={() => draft.setWeights(defaultWeights(type))}
      fields={draft.fields}
      libraryFields={instrumentLibraryFields}
      onAddLibraryFields={draft.addLibraryFields}
      updateField={draft.updateField}
      removeField={draft.removeField}
      addField={draft.addField}
      goalTokens={draft.resolvedGoalTokens}
      sessionTokenLimit={draft.limits.maxSessionTokens}
      onGoalChange={draft.onGoalEdited}
      options={draft.options}
      correctCount={draft.options.filter((option) => option.isCorrect).length}
      updateOption={draft.updateOption}
      removeOption={draft.removeOption}
      addOption={draft.addOption}
    />
  );
}
