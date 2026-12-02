/**
 * Golden-answer validation logic kept for the queued Validation job (#14).
 *
 * No request calls this module: ticket #12 removed the synchronous validation
 * route so Python never runs in-request. #14 turns this into a pg-boss producer
 * plus worker application, exactly like live judging.
 */

import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import { validations } from "./db/schema";
import { insertValidation, refreshConfigHash } from "./repository";
import { runOpenEndedTurn } from "./open-ended-runner";
import { materialGate } from "./readiness";
import { aggregateFields, fieldResultsFor } from "./scoring";
import { allFieldsFullMarks } from "./evaluation";
import type { QuestionRecord, ValidationCaseResult, ValidationRecord } from "./types";

export class ValidationError extends Error {}

/**
 * Runs every Test Case's Golden Answer through the Agent Under Test (from the
 * Harness Profile) and the Judging Pipeline (protocol v2 worker), requiring full
 * marks on every field. Stores the outcome with both hashes.
 */
export async function validateQuestionPipeline(
  organizationId: number,
  question: QuestionRecord,
): Promise<ValidationRecord> {
  const gate = materialGate(question);
  if (!gate.ok || !gate.material) {
    throw new ValidationError(gate.reason);
  }
  const material = gate.material;
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  const promptFields = question.fields.filter((field) => field.dimension === "prompt");
  const results: ValidationCaseResult[] = [];
  for (const testCase of material.manifest.testCases) {
    try {
      const { response } = await runOpenEndedTurn({
        question,
        material,
        prompt: testCase.goldenAnswer,
        testCase,
        outputFields,
        promptFields,
      });
      const warnings: string[] = [...(response.warnings ?? [])];
      const fields = fieldResultsFor(outputFields, response.outputValues, warnings);
      const promptFieldResults = fieldResultsFor(promptFields, response.promptValues, warnings);
      // Full marks required for every field. Aggregate is reported for context.
      aggregateFields(fields, "output");
      aggregateFields(promptFieldResults, "prompt");
      const passed = allFieldsFullMarks(fields) && allFieldsFullMarks(promptFieldResults);
      results.push({
        testCaseId: testCase.id,
        label: testCase.label,
        passed,
        agentOutput: response.agentOutput ?? null,
        fields,
        promptFields: promptFieldResults,
        tokens: response.tokens ?? null,
        error: null,
      });
    } catch (error) {
      results.push({
        testCaseId: testCase.id,
        label: testCase.label,
        passed: false,
        agentOutput: null,
        fields: [],
        promptFields: [],
        tokens: null,
        error: (error as Error).message,
      });
    }
  }
  const passed = results.every((result) => result.passed);
  const configHash = await refreshConfigHash(organizationId, question.id);
  return insertValidation(organizationId, {
    questionId: question.id,
    configHash,
    materialHash: material.materialHash,
    passed,
    results,
  });
}

export async function clearValidationsForQuestion(organizationId: number, questionId: number): Promise<void> {
  await getDb()
    .delete(validations)
    .where(and(eq(validations.organizationId, organizationId), eq(validations.questionId, questionId)));
}
