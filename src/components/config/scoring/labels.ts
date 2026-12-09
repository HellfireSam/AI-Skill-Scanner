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

/**
 * One reader-facing count suffix: the label followed by the count in parentheses
 * (#210). **Browse defaults (N)** and the rubric group tabs share the shape.
 */
export function withCount(label: string, count: number): string {
  return `${label} (${count})`;
}

/**
 * The rubric group tab label: the judged Dimension's name with its live field
 * count, matching **Browse defaults (N)** (#210). The count is the number of
 * fields currently in the group, so adding or removing a field updates the tab
 * without a save.
 */
export function rubricGroupLabel(type: QuestionType, dimension: FieldDimension, count: number): string {
  return withCount(fieldDimensionLabel(type, dimension), count);
}
