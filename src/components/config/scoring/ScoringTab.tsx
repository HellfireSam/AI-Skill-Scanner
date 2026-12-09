"use client";

/**
 * The Config View Scoring tab: the Scoring dimensions plate plus, depending on the
 * Question Type, the Rubric Fields (with the Token Efficiency group) or the answer
 * key. It owns no state; the editor passes the same state and handlers as before
 * the prefactor.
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
    setWeights,
    onResetWeights,
    fields,
    updateField,
    removeField,
    addField,
    libraryFields,
    onAddLibraryFields,
    criteriaTemplate,
    goalTokens,
    sessionTokenLimit,
    onGoalChange,
  } = props;
  return (
    <>
      {applicable.length > 0 ? (
        <WeightsSection
          type={type}
          applicable={applicable}
          weights={weights}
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
          onAddLibraryFields={onAddLibraryFields}
          criteriaTemplate={criteriaTemplate}
          goalTokens={goalTokens}
          sessionTokenLimit={sessionTokenLimit}
          onGoalChange={onGoalChange}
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
