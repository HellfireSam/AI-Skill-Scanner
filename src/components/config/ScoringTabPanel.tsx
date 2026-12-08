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
import { type QuestionType } from "@/lib/types";
import { defaultPromptFields, defaultWeights } from "@/lib/question-config";
import { sourceRefText } from "@/lib/rubric-display";
import { ScoringTab } from "@/components/config/scoring/ScoringTab";
import type { EditableField } from "@/components/config/scoring/types";
import type { ConfigurationDraft } from "@/components/config/useConfigurationDraft";

interface Props {
  draft: ConfigurationDraft;
  /** Every field of the constant Conversation catalogue, for the Scoring default library. */
  defaultConversationLibraryFields: EditableField[];
  /** The constant catalogue's provenance label, shown in the default library. */
  conversationInstrumentVersion: string;
}

/**
 * The library a Question Type offers. Conversation Questions use the constant
 * documented 21-field catalogue; Open-Ended Prompts use the built-in prompt
 * elements; Multiple Choice has no rubric.
 */
function instrumentLibraryFor(
  type: QuestionType,
  defaultConversationLibraryFields: EditableField[],
): EditableField[] {
  if (type === "conversation") {
    // The library is the constant documented catalogue (#165); its provenance is
    // recommended for storage in plain words (#166).
    return defaultConversationLibraryFields.map((field) => ({ ...field, sourceRef: sourceRefText(field.sourceRef) }));
  }
  if (type === "open_ended") {
    return defaultPromptFields().map((field) => ({ ...field, sourceRef: "" }));
  }
  return [];
}

export function ScoringTabPanel({ draft, defaultConversationLibraryFields }: Props) {
  const type = draft.question.type;
  const applicable = applicableDimensions(type);
  const instrumentLibraryFields = useMemo<EditableField[]>(
    () => instrumentLibraryFor(type, defaultConversationLibraryFields),
    [type, defaultConversationLibraryFields],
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
