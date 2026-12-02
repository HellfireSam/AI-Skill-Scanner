/**
 * Golden-answer validation: the domain side of the queued Validation job (#14).
 *
 * No request runs this module directly: the Config View enqueues a `validation.run`
 * job, the worker (or an in-process test) executes it, and the engine applies the
 * outcome to the stored run row. Validation replays every Test Case's Golden
 * Answer through the Agent Under Test (from the Harness Profile) and the Judging
 * Pipeline (protocol v2), requiring full marks on every field, and records the
 * config hash, material hash, Harness Profile version and model string it
 * covered. Any later change to one of those makes the certificate stale, so a
 * Ready Question returns to Not Ready with a reason (see readiness.ts).
 */

import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import { validations } from "./db/schema";
import { computeConfigHash, insertValidation } from "./repository";
import { runOpenEndedTurn } from "./open-ended-runner";
import { evaluateConversationGoldenScript } from "./conversation-validation";
import { defaultConversationAgentRunner } from "./engine/defaults";
import type { ConversationAgentRunner } from "./engine/ports";
import { materialGate } from "./readiness";
import { aggregateFields, fieldResultsFor } from "./scoring";
import { allFieldsFullMarks } from "./scoring";
import type { JudgeWorkerRequest, JudgeWorkerRun } from "./judge";
import type { Provider } from "./provider";
import type {
  QuestionRecord,
  SettledValidationResult,
  ValidationCaseResult,
  ValidationRecord,
} from "./types";

export class ValidationError extends Error {}

/** Injectable seams so the queued job and its tests run without network or Python. */
export interface ValidationRunOptions {
  provider?: Provider;
  judgeRunner?: (request: JudgeWorkerRequest) => Promise<JudgeWorkerRun>;
  /** Conversation only: the Agent Under Test seam used to replay the Golden Script. */
  conversationRunner?: ConversationAgentRunner;
}

export type ValidationOutcome = SettledValidationResult;

/**
 * Replays every Test Case's Golden Answer through the harness and the judge. This
 * function does not touch the database; it returns the outcome for the caller to
 * settle onto the queued run row.
 */
export async function evaluateQuestionPipeline(
  question: QuestionRecord,
  options: ValidationRunOptions = {},
): Promise<ValidationOutcome> {
  const gate = materialGate(question);
  if (!gate.ok || !gate.material) {
    throw new ValidationError(gate.reason);
  }
  const material = gate.material;
  if (question.type === "conversation") {
    // The Conversation ready check is a Golden Script replay, not a Golden Answer
    // judge run: same queue/job/fingerprints, different pipeline (ADR-0011).
    const outcome = await evaluateConversationGoldenScript(question, material, {
      conversationRunner: options.conversationRunner ?? defaultConversationAgentRunner,
    });
    return {
      passed: outcome.passed,
      results: outcome.results,
      configHash: outcome.configHash,
      materialHash: outcome.materialHash,
      harnessVersion: outcome.harnessVersion,
      modelId: outcome.modelId,
      error: outcome.error ?? null,
      expectations: outcome.expectations ?? null,
    };
  }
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
        provider: options.provider,
        judgeRunner: options.judgeRunner,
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
        model: response.model ?? null,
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
        model: null,
        error: (error as Error).message,
      });
    }
  }
  const passed = results.every((result) => result.passed);
  return {
    passed,
    results,
    configHash: computeConfigHash(question),
    materialHash: material.materialHash,
    harnessVersion: material.harness.version,
    modelId: material.harness.model.id,
  };
}

/**
 * Runs validation and appends the settled certificate. Used by the seeded demo
 * data and the fixture-refresh script; the Config View goes through the queue.
 */
export async function validateQuestionPipeline(
  organizationId: number,
  question: QuestionRecord,
  options: ValidationRunOptions = {},
): Promise<ValidationRecord> {
  const outcome = await evaluateQuestionPipeline(question, options);
  const now = new Date().toISOString();
  return insertValidation(organizationId, {
    questionId: question.id,
    configHash: outcome.configHash,
    materialHash: outcome.materialHash,
    harnessVersion: outcome.harnessVersion,
    modelId: outcome.modelId,
    passed: outcome.passed,
    results: outcome.results,
    createdAt: now,
    completedAt: now,
  });
}

export async function clearValidationsForQuestion(organizationId: number, questionId: number): Promise<void> {
  await getDb()
    .delete(validations)
    .where(and(eq(validations.organizationId, organizationId), eq(validations.questionId, questionId)));
}
