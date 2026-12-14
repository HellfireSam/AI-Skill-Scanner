import type { Dispatch, SetStateAction } from "react";
import type { Dimension, DimensionWeights, FieldDimension, FieldKind, QuestionType } from "@/lib/types";
import type { MaterialIdentifierContext } from "@/lib/conversation-template";

/** The editable shape of one Rubric Field in the workbench. */
export interface EditableField {
  key?: string;
  /** Client-only stable identity for keyed reorder rows (T-20261214-001). */
  clientId?: string;
  label: string;
  description: string;
  kind: FieldKind;
  target: number;
  weight: number;
  dimension: FieldDimension;
  /**
   * The field's provenance in plain words (#166), e.g. "Anthropic's 4D Framework ·
   * Delegation #9", "This case's brief" or "Self-designed"; blank when the
   * author has none to record. It is display/legacy data now: the editor does not
   * author it (#182).
   */
  sourceRef: string;
  /** Optional per-Question guidance the assessor receives with the field. */
  guidance?: string;
}

/** The editable shape of one Multiple Choice answer option. */
export interface EditableOption {
  /** Client-only stable identity for keyed reorder rows (T-20261214-001). */
  clientId?: string;
  label: string;
  text: string;
  isCorrect: boolean;
}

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

export interface ScoringTabProps extends RubricSectionProps, AnswerOptionsSectionProps {}
