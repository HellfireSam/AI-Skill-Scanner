/**
 * Derivations shared by the two Examinee View hosts (ticket #24/#22).
 *
 * The employee's take page and the admin's Examinee View render the same runners
 * over the same Question, so the two presentation inputs that require a domain
 * rule — which materials the Agent Under Test receives, and whether Multiple
 * Choice is multi-select — live here rather than being copied into each page.
 * The readiness read model is the single source for the effective configuration.
 */

import type { DeveloperMaterial, QuestionRecord } from "./types";

/**
 * The materials the Agent Under Test receives. Admin-authored Question Materials
 * win; the live Test Case input is the fallback for seeded and older
 * Questions (CONTEXT.md: Materials are the admin-authored content supplied to the
 * harness).
 */
export function agentMaterials(
  question: Pick<QuestionRecord, "materials">,
  material: DeveloperMaterial | null,
): string | null {
  if (material && material.liveTestCaseId) {
    const liveCase = material.manifest.testCases.find((testCase) => testCase.id === material.liveTestCaseId);
    if (liveCase) return liveCase.input;
  }
  if (question.materials.trim()) return question.materials;
  return material?.manifest.testCases[0]?.input ?? null;
}

/** Multiple Choice is multi-select (and negatively marked) when more than one option is correct. */
export function isMultiSelect(question: Pick<QuestionRecord, "options">): boolean {
  return question.options.filter((option) => option.isCorrect).length > 1;
}
