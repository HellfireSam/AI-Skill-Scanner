/**
 * The five fixed Conversation rubrics (confirmed review ticket T-20261210-002,
 * implementation #281).
 *
 * These are the one documented default for the Conversation dimension: exactly
 * five Yes/No rubrics, weight 1 each, in this order, with locked titles and
 * descriptions. They live here as data (not per-Question rows authored from
 * scratch) and are mirrored by `data/instruments/conversation-default.json` so
 * the seed path and the lock on the save path agree. A future centralised
 * defaults portal edits the catalogue record; a Question can only add an
 * optional per-rubric question-specific guidance note.
 */
import type { RubricField } from "./types";

export interface FixedConversationRubric {
  key: string;
  label: string;
  description: string;
  sourceRef: string;
}

export const FIXED_CONVERSATION_RUBRICS: readonly FixedConversationRubric[] = [
  {
    key: "conv_goal_before_work",
    label: "Clarifies the goal before asking for work",
    description:
      "The examinee states the goal and the intended use of the result in the first Turn that asks the agent to produce or analyse work. A goal stated only after work has begun does not satisfy this field.",
    sourceRef: "Anthropic's 4D Framework · Delegation #9",
  },
  {
    key: "conv_audience_format",
    label: "Defines the audience and required format",
    description:
      "The examinee names who will read or use the deliverable, or the decision it must support, and specifies the deliverable's required format, sections, length or layout. Naming the topic without a format does not satisfy this field.",
    sourceRef: "Anthropic's 4D Framework · Description #1 + #2",
  },
  {
    key: "conv_iterates",
    label: "Iterates and refines on a previous reply",
    description:
      "At least one examinee Turn after the first builds on the agent's previous reply with a specific refinement or correction request, rather than starting an unrelated request. Count distinct Turns; quote each counted Turn.",
    sourceRef: "Anthropic's 4D Framework · Description #5",
  },
  {
    key: "conv_verifies_claim",
    label: "Questions or verifies a load-bearing claim",
    description:
      "The examinee challenges a claim, premise or inference that the reply or context relies on, or asks the agent to check, source or verify a figure the deliverable depends on, and states why it matters. A generic 'are you sure?' does not satisfy this field.",
    sourceRef: "Anthropic's 4D Framework · Discernment #16 + #17",
  },
  {
    key: "conv_corrects_error",
    label: "Corrects an error using the provided context",
    description:
      "The examinee identifies a claim in the task or the agent's reply that the provided question context contradicts and states the correction or the evidence that contradicts it. With no question context shared, this field is judged from the conversation alone.",
    sourceRef: "Anthropic's 4D Framework · Discernment #13 + #17",
  },
] as const;

export const FIXED_CONVERSATION_KEYS: readonly string[] = FIXED_CONVERSATION_RUBRICS.map((rubric) => rubric.key);

export function isFixedConversationRubric(key: string): boolean {
  return FIXED_CONVERSATION_KEYS.includes(key);
}

/** The locked prompt rows a Conversation Question must carry, in order. */
export function fixedConversationFields(): RubricField[] {
  return FIXED_CONVERSATION_RUBRICS.map((rubric, index) => ({
    key: rubric.key,
    label: rubric.label,
    description: rubric.description,
    kind: "boolean" as const,
    target: 1,
    weight: 1,
    dimension: "prompt" as const,
    sourceRef: rubric.sourceRef,
    sortOrder: index,
    guidance: null,
  }));
}
