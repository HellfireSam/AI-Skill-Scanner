"use client";

/**
 * The Config View Scoring tab: Dimension weights plus, depending on the
 * Question Type, Rubric Fields or the answer key. It owns no state; the editor
 * passes the same state and handlers as before the prefactor.
 */

import { AnswerOptionsSection } from "./AnswerOptionsSection";
import { RubricSection } from "./RubricSection";
import { WeightsSection } from "./WeightsSection";
import type { ScoringTabProps } from "./types";

export function ScoringTab(props: ScoringTabProps) {
  const {
    type,
    applicable,
    weights,
    weightSum,
    setWeights,
    onResetWeights,
    fields,
    updateField,
    removeField,
    addField,
    libraryFields,
    librarySourceLabel,
    onAddLibraryFields,
  } = props;
  return (
    <>
      {applicable.length > 0 ? (
        <WeightsSection
          type={type}
          applicable={applicable}
          weights={weights}
          weightSum={weightSum}
          setWeights={setWeights}
          onResetWeights={onResetWeights}
        />
      ) : null}

      {type === "open_ended" || type === "conversation" ? (
        <RubricSection
          type={type}
          fields={fields}
          updateField={updateField}
          removeField={removeField}
          addField={addField}
          libraryFields={libraryFields}
          librarySourceLabel={librarySourceLabel}
          onAddLibraryFields={onAddLibraryFields}
        />
      ) : (
        <AnswerOptionsSection
          options={props.options}
          correctCount={props.correctCount}
          updateOption={props.updateOption}
          removeOption={props.removeOption}
          addOption={props.addOption}
        />
      )}
    </>
  );
}
