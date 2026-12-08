"use client";

/**
 * The Scoring tab module (#181 placeholder wiring).
 *
 * Structural only in #181: the workbench split renders the existing ScoringTab
 * from one per-tab module, and carries the per-Question state into it. The
 * Scoring refresh (#182) owns this module and its scoring/ children.
 */

import { useMemo } from "react";
import { applicableDimensions } from "@/lib/scoring";
import { weightTotal } from "@/lib/scoring-editor";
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

export function ScoringTabPanel({
  draft,
  defaultConversationLibraryFields,
  conversationInstrumentVersion,
}: Props) {
  const type = draft.question.type;
  const applicable = applicableDimensions(type);
  const weightSum = useMemo(() => weightTotal(draft.weights, applicable), [applicable, draft.weights]);
  // The default library is the documented instrument for this Question Type:
  // the constant Conversation catalogue (#165) or the built-in Open-Ended prompt
  // elements. Multiple Choice has no rubric.
  const instrumentLibraryFields = useMemo<EditableField[]>(() => {
    if (type === "conversation") {
      // The library is the constant documented catalogue (#165); its provenance
      // is recommended for storage in plain words (#166).
      return defaultConversationLibraryFields.map((field) => ({ ...field, sourceRef: sourceRefText(field.sourceRef) }));
    }
    if (type === "open_ended") {
      return defaultPromptFields().map((field) => ({
        ...field,
        sourceRef: "",
      }));
    }
    return [];
  }, [type, defaultConversationLibraryFields]);
  const instrumentLibraryLabel =
    type === "conversation" ? conversationInstrumentVersion : "Built-in default prompt elements";

  return (
    <ScoringTab
      type={type}
      applicable={applicable}
      weights={draft.weights}
      weightSum={weightSum}
      setWeights={draft.setWeights}
      onResetWeights={() => draft.setWeights(defaultWeights(type))}
      fields={draft.fields}
      libraryFields={instrumentLibraryFields}
      librarySourceLabel={instrumentLibraryLabel}
      onAddLibraryFields={draft.addLibraryFields}
      updateField={draft.updateField}
      removeField={draft.removeField}
      addField={draft.addField}
      options={draft.options}
      correctCount={draft.options.filter((option) => option.isCorrect).length}
      updateOption={draft.updateOption}
      removeOption={draft.removeOption}
      addOption={draft.addOption}
    />
  );
}
