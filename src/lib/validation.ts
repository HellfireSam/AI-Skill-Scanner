/**
 * Validation: the domain side of the queued Validation job (#14, ADR-0025).
 *
 * No request runs this module directly: the Config View enqueues a `validation.run`
 * job, the worker (or an in-process test) executes it, and the engine applies the
 * outcome to the stored run row. Validation replays every Test Case's Reference
 * Answer through the Agent Under Test (from the Harness Profile) and the Judging
 * Pipeline (protocol v2).
 *
 * **Ready is an execution certificate.** A settled Validation passes when the
 * replay completes and every Rubric Field returns a judgement without error. The
 * Reference Answer's score is recorded per Test Case as a suggestive baseline, not
 * as a pass line: a low score is a signal for the operator, while a missing
 * judgement or an execution error is the failure state. Any later change to the
 * fingerprint makes the certificate stale, so a Ready Question returns to Not
 * Ready with a reason (see readiness.ts).
 */

import { and, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import { validations } from "./db/schema";
import { insertValidation } from "./repository";
import { runOpenEndedTurn } from "./open-ended-runner";
import { evaluateConversationGoldenScript } from "./conversation-validation";
import {
  planReferencePromptAttachments,
  ReferenceAttachmentReplayError,
} from "./reference-attachments-replay";
import { modelDeclaresVision } from "./engine/runtime";
import { loadMaterialImages } from "./engine/material-images";
import { getObjectStorage } from "./storage";
import type { ObjectStorage } from "./storage/types";
import { defaultConversationAgentRunner } from "./engine/defaults";
import type { ConversationAgentRunner } from "./engine/ports";
import { materialGate } from "./readiness";
import { allFieldsJudged, fieldResultsFor, referenceScoreOf, tokenEfficiencyTarget } from "./scoring";
import { resolveTokenGoals } from "./session-limits";
import { buildValidationDimensionRollup } from "./validation-report";
import { resolveValidationEffectiveWeights } from "./validation-resolve";
import type { ConversationJudgeRequest, ConversationJudgeWorkerRun, JudgeWorkerRequest, JudgeWorkerRun } from "./judge";
import type { Provider } from "./provider";
import type {
  FieldResult,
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
  /** Conversation only: the Agent Under Test seam used to replay the Reference Conversation. */
  conversationRunner?: ConversationAgentRunner;
  /** Conversation only: the protocol v4 judge seam (production spawns the Python worker). */
  conversationJudgeRunner?: (request: ConversationJudgeRequest) => Promise<ConversationJudgeWorkerRun>;
  /** Object storage for in-context image Materials; defaults to the process adapter. */
  objectStorage?: ObjectStorage;
  /** The Admin (or seed) whose identity the certificate records. */
  actor?: { userId: number | null; name: string };
  /** The Organization scoping the owning-Assessment weight lookup (#428). */
  organizationId?: number | null;
  /** Test seam for the owning-Assessment weight lookup (#428). */
  lookupAssessment?: (
    assessmentId: number,
    organizationId?: number | null,
  ) => Promise<{ id: number; weights: import("./types").DimensionWeights } | null>;
}

export type ValidationOutcome = SettledValidationResult;

/** The labels of fields that returned no judgement; used for the failure message. */
function missingJudgementLabels(fields: FieldResult[]): string[] {
  return fields.filter((field) => field.value === null || field.score === null).map((field) => field.label);
}

/**
 * Replays every Test Case's Reference Answer through the harness and the judge.
 * This function does not touch the database; it returns the outcome for the
 * caller to settle onto the queued run row.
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
  // #428: resolve the owning Assessment's current dimension weights at replay
  // time. Both question types replay under the same resolved weights; a missing
  // or unresolvable Assessment falls back to the Question's recorded weights with
  // an explicit reason, and the result carries the weights and source so the
  // certificate explains itself.
  const resolvedAt = new Date().toISOString();
  const effectiveWeights = await resolveValidationEffectiveWeights({
    question,
    organizationId: options.organizationId,
    resolvedAt,
    ...(options.lookupAssessment ? { lookupAssessment: options.lookupAssessment } : {}),
  });
  if (question.type === "conversation") {
    // The Conversation ready check is a Reference Conversation replay, not a
    // Reference Answer judge run: same queue/job/fingerprint, different pipeline.
    // In-context image Materials are delivered natively, exactly as a Session
    // would send them (ticket #44): the certificate covers the same instrument a
    // real Turn runs, and a storage failure surfaces as a recorded failed
    // Validation instead of a silently different replay.
    const materialImages = await loadMaterialImages(
      question.materials,
      question.materialAssets,
      options.objectStorage ?? getObjectStorage(),
    );
    const outcome = await evaluateConversationGoldenScript(question, material, {
      conversationRunner: options.conversationRunner ?? defaultConversationAgentRunner,
      materialImages,
      conversationJudgeRunner: options.conversationJudgeRunner,
      objectStorage: options.objectStorage,
      organizationId: options.organizationId,
      effectiveWeights,
      resolvedAt,
    });
    return {
      passed: outcome.passed,
      results: outcome.results,
      configHash: outcome.configHash,
      materialHash: outcome.materialHash,
      harnessVersion: outcome.harnessVersion,
      modelId: outcome.modelId,
      configurationVersion: outcome.configurationVersion,
      harnessHash: outcome.harnessHash,
      error: outcome.error ?? null,
      expectations: outcome.expectations ?? null,
      effectiveWeights: outcome.effectiveWeights ?? effectiveWeights,
    };
  }
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  const promptFields = question.fields.filter((field) => field.dimension === "prompt");
  const results: ValidationCaseResult[] = [];
  const storage = options.objectStorage ?? getObjectStorage();
  const tokenGoals = resolveTokenGoals(material.harness.limits);
  const tokenTarget = tokenEfficiencyTarget(tokenGoals);
  const rollupWeights = effectiveWeights?.weights ?? question.dimensionWeights;
  for (const testCase of material.manifest.testCases) {
    let plannedEvidence: ValidationCaseResult["inputs"] | undefined;
    try {
      // Reference prompt attachments (#410): the Single prompt replays its
      // reference uploads and forwarded Materials through the same text / native
      // image input a live Forwarded Material would send. Planning refuses a
      // missing, unclean, ineligible or over-limit attachment before the Agent
      // runs; the evidence is frozen on the stored case result.
      const planned = await planReferencePromptAttachments({
        question,
        storage,
        maxFilesPerTurn: material.harness.limits.maxFilesPerTurn,
      });
      if (planned.plan !== null && planned.plan.imageParts.length > 0 && !modelDeclaresVision(material)) {
        throw new ReferenceAttachmentReplayError(
          `Image Reference prompt attachments require a vision-capable Model; "${material.harness.model.id}" does not declare vision.`,
        );
      }
      if (planned.evidence.length > 0) plannedEvidence = planned.evidence;
      const { response } = await runOpenEndedTurn({
        question,
        material,
        prompt: testCase.goldenAnswer,
        testCase,
        outputFields,
        promptFields,
        provider: options.provider,
        judgeRunner: options.judgeRunner,
        turnInputs: planned.plan,
      });
      const warnings: string[] = [...(response.warnings ?? [])];
      const fields = fieldResultsFor(outputFields, response.outputValues, warnings);
      const promptFieldResults = fieldResultsFor(promptFields, response.promptValues, warnings);
      // Execution gate: the replay completed and every Rubric Field is judged.
      // The score is recorded, not required to be full marks (ADR-0025).
      const referenceScore = referenceScoreOf(fields, promptFieldResults, effectiveWeights?.weights ?? null);
      // #428: the Single prompt dimension roll-up uses the same resolved weights
      // as the Reference Score; Token Efficiency is included here against the
      // resolved Goal token usage (ADR-0044), not in the Reference Score itself.
      const rollup = buildValidationDimensionRollup({
        type: question.type,
        weights: rollupWeights,
        fields,
        promptFields: promptFieldResults,
        tokens: response.tokens ?? null,
        tokenBudget: tokenGoals.goalSessionTokens,
        tokenTarget,
      });
      const missing = [...missingJudgementLabels(fields), ...missingJudgementLabels(promptFieldResults)];
      const passed = missing.length === 0 && allFieldsJudged(fields) && allFieldsJudged(promptFieldResults);
      results.push({
        testCaseId: testCase.id,
        label: testCase.label,
        passed,
        // Snapshot what this case actually replayed so the stored result explains
        // itself after the configuration changes (ticket #118).
        replayInput: { testCaseInput: testCase.input, referenceAnswer: testCase.goldenAnswer },
        ...(plannedEvidence !== undefined ? { inputs: plannedEvidence } : {}),
        agentOutput: response.agentOutput ?? null,
        fields,
        promptFields: promptFieldResults,
        tokens: response.tokens ?? null,
        model: response.model ?? null,
        error:
          missing.length === 0
            ? null
            : `No judgement returned for rubric field${missing.length === 1 ? "" : "s"} ${missing
                .map((label) => `"${label}"`)
                .join(", ")}.`,
        referenceScore,
        dimensionRollup: rollup.dimensions,
        weightedTotal: rollup.weightedTotal,
      });
    } catch (error) {
      results.push({
        testCaseId: testCase.id,
        label: testCase.label,
        passed: false,
        replayInput: { testCaseInput: testCase.input, referenceAnswer: testCase.goldenAnswer },
        ...(plannedEvidence !== undefined ? { inputs: plannedEvidence } : {}),
        agentOutput: null,
        fields: [],
        promptFields: [],
        tokens: null,
        model: null,
        error: (error as Error).message,
        referenceScore: null,
      });
    }
  }
  const passed = results.length > 0 && results.every((result) => result.passed);
  return {
    passed,
    results,
    configHash: question.configHash,
    materialHash: material.materialHash,
    harnessVersion: material.harness.version,
    modelId: material.harness.model.id,
    configurationVersion: question.configurationVersion,
    harnessHash: material.harnessHash,
    error: passed ? null : "The replay did not complete with a judgement for every Rubric Field.",
    effectiveWeights,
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
  const outcome = await evaluateQuestionPipeline(question, { ...options, organizationId });
  const now = new Date().toISOString();
  return insertValidation(organizationId, {
    questionId: question.id,
    actorUserId: options.actor?.userId ?? null,
    actorName: options.actor?.name ?? null,
    configHash: outcome.configHash,
    materialHash: outcome.materialHash,
    harnessVersion: outcome.harnessVersion,
    modelId: outcome.modelId,
    configurationVersion: outcome.configurationVersion,
    harnessHash: outcome.harnessHash,
    passed: outcome.passed,
    results: outcome.results,
    error: outcome.error ?? null,
    expectations: outcome.expectations ?? null,
    effectiveWeights: outcome.effectiveWeights ?? null,
    createdAt: now,
    completedAt: now,
  });
}

export async function clearValidationsForQuestion(organizationId: number, questionId: number): Promise<void> {
  await getDb()
    .delete(validations)
    .where(and(eq(validations.organizationId, organizationId), eq(validations.questionId, questionId)));
}
