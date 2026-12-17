/**
 * The one assessor-instruction builder shared by the Conversation and Single
 * prompt judge paths (#418).
 *
 * Per-field assessor context (ADR-0057) is the field's stored Assessment criteria
 * (its `description`) plus, when authored, the Question-specific guidance. The
 * guidance is appended in one fixed shape — the same heading and blank line for
 * both weighted Question Types — and template identifiers are resolved against
 * the pinned Question. A field with no guidance renders its criteria alone, so no
 * guidance block is ever fabricated.
 */

import { renderConversationTemplate } from "../conversation-template";
import type { RubricField } from "../types";

/** The exact heading the assessor receives before authored Question-specific guidance. */
export const QUESTION_SPECIFIC_GUIDANCE_HEADING = "Question-specific guidance for this question:";

type InstructionField = Pick<RubricField, "description" | "guidance">;

/**
 * Resolves one Rubric Field's assessor instructions: its Assessment criteria,
 * followed by the Question-specific guidance when authored, with template
 * identifiers expanded from the pinned Question. The authored guidance is trimmed
 * only to decide whether it exists; a present guidance is appended as authored.
 */
export function assessorFieldInstructions(
  field: InstructionField,
  templateValues: Readonly<Record<string, string>>,
): string {
  const guidance = (field.guidance ?? "").trim();
  const instructions =
    guidance === ""
      ? field.description
      : `${field.description}\n\n${QUESTION_SPECIFIC_GUIDANCE_HEADING}\n${guidance}`;
  return renderConversationTemplate(instructions, templateValues);
}

/**
 * The judge's field specs with each field's resolved assessor instructions. Both
 * the Conversation payload and the Single prompt judge request call this builder,
 * so one Question's guidance reaches either judge exactly the same way.
 */
export function fieldsWithAssessorInstructions<T extends InstructionField>(
  fields: readonly T[],
  templateValues: Readonly<Record<string, string>>,
): Array<Omit<T, "description"> & { description: string }> {
  return fields.map((field) => ({
    ...field,
    description: assessorFieldInstructions(field, templateValues),
  }));
}
