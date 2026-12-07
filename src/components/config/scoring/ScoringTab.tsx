"use client";

/**
 * The Config View Scoring tab: Dimension weights plus, depending on the
 * Question Type, Rubric Fields or the answer key. It owns no state; the editor
 * passes the same state and handlers as before the prefactor.
 */

import { GroupHeading } from "@/components/config/GroupHeading";
import { AnswerOptionsSection } from "./AnswerOptionsSection";
import { RubricSection } from "./RubricSection";
import { WeightsSection } from "./WeightsSection";
import type { ScoringTabProps } from "./types";

export function ScoringTab(props: ScoringTabProps) {
  const { type, applicable, weights, weightSum, setWeights, fields, updateField, removeField, addField } = props;
  return (
    <>
      <GroupHeading show={applicable.length > 0}>Scoring</GroupHeading>
      {applicable.length > 0 ? (
        <WeightsSection
          applicable={applicable}
          weights={weights}
          weightSum={weightSum}
          setWeights={setWeights}
        />
      ) : null}

      <GroupHeading show={type === "open_ended" || type === "conversation" || type === "multiple_choice"}>
        Rubric
      </GroupHeading>
      {type === "open_ended" || type === "conversation" ? (
        <RubricSection
          type={type}
          fields={fields}
          updateField={updateField}
          removeField={removeField}
          addField={addField}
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
