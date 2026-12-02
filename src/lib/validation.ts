import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import { validations } from "./db/schema";
import { insertValidation, refreshConfigHash } from "./repository";
import { runPipeline } from "./pipeline-runner";
import { pipelineGate } from "./readiness";
import { aggregateFields, fieldResultsFor } from "./scoring";
import { allFieldsFullMarks } from "./evaluation";
import type { QuestionRecord, ValidationCaseResult, ValidationRecord } from "./types";

export class ValidationError extends Error {}

export async function validateQuestionPipeline(
  organizationId: number,
  question: QuestionRecord,
): Promise<ValidationRecord> {
  const gate = pipelineGate(question);
  if (!gate.ok || !gate.entry) {
    throw new ValidationError(gate.reason);
  }
  const entry = gate.entry;
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  const promptFields = question.fields.filter((field) => field.dimension === "prompt");
  const results: ValidationCaseResult[] = [];
  for (const testCase of entry.manifest.testCases) {
    try {
      const { response } = await runPipeline({
        entry,
        prompt: testCase.goldenAnswer,
        runs: question.nRuns,
        testCase: { id: testCase.id, label: testCase.label, input: testCase.input },
        outputFields,
        promptFields,
      });
      const warnings: string[] = [];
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
    pipelineHash: entry.hash,
    passed,
    results,
  });
}

export async function clearValidationsForQuestion(organizationId: number, questionId: number): Promise<void> {
  await getDb()
    .delete(validations)
    .where(and(eq(validations.organizationId, organizationId), eq(validations.questionId, questionId)));
}
