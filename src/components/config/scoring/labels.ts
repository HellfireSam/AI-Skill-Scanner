import type { FieldDimension, QuestionType } from "@/lib/types";

/**
 * The judged Dimension's reader-facing name. On a Conversation Question the
 * `output` dimension scores the **confirmed final response** (the composed
 * Submission) as Deliverable and `prompt` scores the examinee's Active-Path Turns
 * (Conversation) — CONTEXT.md's domain vocabulary, also carried by
 * CONVERSATION_DIMENSION_LABELS for the result surfaces.
 */
export function fieldDimensionLabel(type: QuestionType, dimension: FieldDimension): string {
  if (type === "conversation") return dimension === "output" ? "Deliverable" : "Conversation";
  return dimension === "output" ? "Output" : "Prompt";
}
