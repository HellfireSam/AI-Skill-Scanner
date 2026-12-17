import type { Dispatch, SetStateAction } from "react";
import type { Dimension, DimensionWeights, FieldDimension, FieldKind, QuestionType } from "@/lib/types";
import type { MaterialIdentifierContext } from "@/lib/conversation-template";

import type { EditableField, EditableOption, EditableOrderingItem } from "@/lib/question-draft";

export type { EditableField, EditableOption, EditableOrderingItem };

/** The Assessment-criteria identifier assist one Conversation field receives (#216). */
export interface CriteriaTemplateAssist {
  chips: string[];
  values: Record<string, string>;
  context: MaterialIdentifierContext;
}

/** The two authored token numbers the Token Efficiency group reads (#182). */
export interface TokenEfficiencyProps {
  /** The resolved Goal token usage, in tokens. */
  goalTokens: number;
  /** The read-only Session token limit, in tokens. */
  sessionTokenLimit: number;
  /** Author one goal edit; the resolved number comes back through `goalTokens`. */
  onGoalChange: (value: string) => void;
}

export interface RubricSectionProps extends TokenEfficiencyProps {
  type: QuestionType;
  fields: EditableField[];
  updateField: (index: number, patch: Partial<EditableField>) => void;
  removeField: (index: number) => void;
  /** Reorder one authored field to another position (Deliverable drag, #320). */
  moveField: (from: number, to: number) => void;
  addField: (dimension: FieldDimension) => void;
  /** The Material-title identifier assist for Assessment criteria (#216). */
  criteriaTemplate?: CriteriaTemplateAssist;
  /** Deployment kill switch for Conversation Prompting customisation (#390). */
  promptingCustomisationEnabled?: boolean;
  /** Add the missing default Conversation Prompting rubrics (#390). */
  addDefaultRubrics?: () => void;
}

export interface AnswerOptionsSectionProps {
  options: EditableOption[];
  correctCount: number;
  updateOption: (index: number, patch: Partial<EditableOption>) => void;
  removeOption: (index: number) => void;
  addOption: () => void;
  /** Reorder one option to another position; the list re-letters A, B, C… */
  moveOption: (from: number, to: number) => void;
  /** The optional examinee-facing rationale shown after answering (#326). */
  rationale: string;
  setRationale: (value: string) => void;
}

export interface OrderingItemsSectionProps {
  items: EditableOrderingItem[];
  updateItem: (index: number, text: string) => void;
  removeItem: (index: number) => void;
  addItem: () => void;
  /** Reorder one item to another position; the new order is the answer key. */
  moveItem: (from: number, to: number) => void;
  /** The optional examinee-facing rationale shown after answering (#326). */
  rationale: string;
  setRationale: (value: string) => void;
}

export interface ScoringTabProps extends RubricSectionProps, AnswerOptionsSectionProps {}
