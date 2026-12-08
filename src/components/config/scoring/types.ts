import type { Dispatch, SetStateAction } from "react";
import type { Dimension, DimensionWeights, FieldDimension, FieldKind, QuestionType } from "@/lib/types";

/** The editable shape of one Rubric Field in the workbench. */
export interface EditableField {
  key?: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  /**
   * The field's provenance in plain words (#166), e.g. "Anthropic's 4D Framework ·
   * Delegation #9", "This case's brief" or "Self-designed"; blank when the
   * author has none to record. A legacy stored machine tag is resolved to words
   * when the editor loads it, so saving migrates it.
   */
  sourceRef: string;
}

/** The editable shape of one Multiple Choice answer option. */
export interface EditableOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

export interface WeightsSectionProps {
  type: QuestionType;
  applicable: Dimension[];
  weights: DimensionWeights;
  weightSum: number;
  setWeights: Dispatch<SetStateAction<DimensionWeights>>;
  onResetWeights: () => void;
}

export interface RubricSectionProps {
  type: QuestionType;
  fields: EditableField[];
  updateField: (index: number, patch: Partial<EditableField>) => void;
  removeField: (index: number) => void;
  addField: (dimension: FieldDimension) => void;
  /** The documented default instrument fields for this Question Type. */
  libraryFields: EditableField[];
  /** Provenance label for the library (catalogue version or built-in element set). */
  librarySourceLabel: string;
  /** Appends the selected documented fields, preserving their authored defaults. */
  onAddLibraryFields: (fields: EditableField[]) => void;
}

export interface AnswerOptionsSectionProps {
  options: EditableOption[];
  correctCount: number;
  updateOption: (index: number, patch: Partial<EditableOption>) => void;
  removeOption: (index: number) => void;
  addOption: () => void;
}

export interface ScoringTabProps extends WeightsSectionProps, RubricSectionProps, AnswerOptionsSectionProps {}
