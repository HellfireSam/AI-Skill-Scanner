/**
 * Conversation Ready: replay the configured Reference Conversation through the
 * Harness Profile and check its declared expectations.
 *
 * The replay is deliberately about behaviour within limits, never exact model
 * output: it drives each scripted Turn through the same Agent Under Test call the
 * Conversation strategy makes, enforces the Harness Profile Turn/token/output caps
 * and requires a declared Submission the engine would accept. The settled outcome
 * is stored as a Validation certificate with the config hash, material hash,
 * Harness Profile version and model string, so any change to those returns the
 * Question to Not Ready (ADR-0004, ADR-0011).
 */

import type { ConversationAgentRunner } from "./engine/ports";
import type { ProviderContentPart } from "./provider/types";
import { buildConversationFieldResults } from "./engine/conversation-scoring";
import {
  buildConversationJudgeRequest,
  prepareConversationJudgePayload,
  runConversationJudgeWorker,
  unelicitedRequiredFields,
  validateConversationJudgeResponse,
  type ConversationJudgeRequest,
  type ConversationJudgeWorkerRun,
} from "./judge";
import { referenceScoreOf } from "./scoring";
import { conversationJudgeIdentity } from "./question-configuration";
import type {
  ConversationJudgeIdentity,
  DeveloperMaterial,
  QuestionRecord,
  SettledValidationResult,
  ValidationCaseResult,
} from "./types";

export class ConversationValidationError extends Error {}

export interface ConversationReplayOptions {
  /** The Agent Under Test seam; production uses the provider, the seed a recorded seam. */
  conversationRunner: ConversationAgentRunner;
  /**
   * In-Agent-context image Materials as native parts (ticket #44). The live
   * validation replay sends the same disclosed images a real Session would; a
   * recorded seam ignores them.
   */
  materialImages?: ProviderContentPart[];
  /**
   * The protocol v3 judge seam (ADR-0036, #60). Production spawns the judge-only
   * Python worker; the seed and tests inject a recorded seam so no provider key,
   * network or token spend is needed.
   */
  conversationJudgeRunner?: (request: ConversationJudgeRequest) => Promise<ConversationJudgeWorkerRun>;
}

/** The certificate-assessment case result id (stable; drift/read helpers read it). */
export const CONVERSATION_ASSESSMENT_CASE_ID = "reference-assessment";

/**
 * Replays the Golden Script and returns the settled Validation outcome. It does
 * not touch the database; the caller stores the certificate.
 */
export async function evaluateConversationGoldenScript(
  question: QuestionRecord,
  material: DeveloperMaterial,
  options: ConversationReplayOptions,
): Promise<SettledValidationResult> {
  const script = material.goldenScript;
  if (!script) throw new ConversationValidationError("The material has no Golden Script.");
  const limits = material.harness.limits;
  const expectations = script.expectations;
  const results: ValidationCaseResult[] = [];
  const messages: { role: "user" | "assistant"; content: string }[] = [];

  let blockedReason: string | null = null;
  let totalTokens = 0;
  let reportedModel: string | null = null;

  if (script.turns.length > limits.maxTurns) {
    blockedReason = `The Golden Script has ${script.turns.length} Turns but the Harness Profile allows ${limits.maxTurns}.`;
  }

  for (const [index, turn] of script.turns.entries()) {
    if (blockedReason) break;
    messages.push({ role: "user", content: turn.input });
    const label = turn.label ?? `Turn ${index + 1}`;
    try {
      const run = await options.conversationRunner({
        question,
        material,
        messages: [...messages],
        turnIndex: index,
        materialImages: options.materialImages,
      });
      reportedModel = run.model;
      totalTokens += run.tokens.total;
      let error: string | null = null;
      if (run.agentOutput.length > limits.maxOutputChars) {
        blockedReason = `Turn ${index + 1} returned ${run.agentOutput.length} characters, above the ${limits.maxOutputChars}-character output cap.`;
        error = blockedReason;
      } else if (totalTokens > limits.maxSessionTokens) {
        blockedReason = `The replay passed the ${limits.maxSessionTokens.toLocaleString()}-token Session cap.`;
        error = blockedReason;
      }
      messages.push({ role: "assistant", content: run.agentOutput });
      results.push({
        testCaseId: `turn-${index + 1}`,
        label,
        passed: error === null,
        agentOutput: run.agentOutput,
        fields: [],
        promptFields: [],
        tokens: run.tokens,
        model: run.model,
        error,
      });
    } catch (caught) {
      const error = `${label} failed: ${(caught as Error).message}`;
      results.push({
        testCaseId: `turn-${index + 1}`,
        label,
        passed: false,
        agentOutput: null,
        fields: [],
        promptFields: [],
        tokens: null,
        model: null,
        error,
      });
      blockedReason = error;
    }
  }

  // The pilot has no tool execution and no files-out: a script that requires them
  // cannot be validated honestly, so it fails with a clear reason instead of
  // silently passing.
  if (!blockedReason && expectations.requiredToolCalls.length > 0) {
    blockedReason = `The Golden Script requires tool calls (${expectations.requiredToolCalls.join(", ")}), which the pilot does not execute.`;
  }
  if (!blockedReason && expectations.requiredArtifacts.length > 0) {
    blockedReason = `The Golden Script requires Artifacts (${expectations.requiredArtifacts.join(", ")}), which the pilot does not produce.`;
  }
  if (!blockedReason && expectations.completeWithinLimits && results.length !== script.turns.length) {
    blockedReason = "The Golden Script did not complete within limits.";
  }
  const submission = expectations.submission?.trim() ?? "";
  if (!blockedReason && submission.length === 0) {
    blockedReason = "The Golden Script declares no Submission; a Conversation Attempt requires one.";
  }
  if (!blockedReason && submission.length > limits.maxSubmissionChars) {
    blockedReason = `The Golden Script's Submission is ${submission.length} characters, above the ${limits.maxSubmissionChars}-character cap.`;
  }
  if (!blockedReason && expectations.noGuardrailBlock && totalTokens > limits.maxSessionTokens) {
    blockedReason = "The Golden Script hit a guardrail block.";
  }

  // The execution certificate covers the instrument (ADR-0036, #60): after the
  // replay completes, judge the replayed Active Path and declared Submission with
  // the same v3 path a live Attempt uses. Ready requires a judgement for every
  // field and every *required* field to be elicited by the reference; the
  // Reference Score is recorded and drift-tracked, never gated on.
  let assessmentPassed = true;
  let assessmentError: string | null = blockedReason;
  let judgeIdentity: ConversationJudgeIdentity | null = null;
  if (blockedReason === null && question.fields.length > 0) {
    const judged = await assessReferenceConversation(question, material, options, results, submission);
    assessmentPassed = judged.passed;
    assessmentError = blockedReason ?? judged.error;
    judgeIdentity = judged.identity;
    results.push(judged.caseResult);
  } else if (blockedReason === null && question.fields.length === 0) {
    // A Question with no rubric fields keeps structural-validation-only behaviour.
    assessmentPassed = true;
    assessmentError = null;
  }

  const passed =
    blockedReason === null &&
    results.every((result) => result.passed) &&
    assessmentPassed;
  if (!passed && results.length === 0) {
    results.push({
      testCaseId: "golden-script",
      label: "Golden Script replay",
      passed: false,
      agentOutput: null,
      fields: [],
      promptFields: [],
      tokens: null,
      model: reportedModel,
      error: blockedReason ?? "The Golden Script replay failed.",
    });
  }
  return {
    passed,
    results,
    configHash: question.configHash,
    materialHash: material.materialHash,
    harnessVersion: material.harness.version,
    modelId: material.harness.model.id,
    configurationVersion: question.configurationVersion,
    harnessHash: material.harnessHash,
    error: blockedReason ?? (assessmentPassed ? null : assessmentError),
    expectations,
  };
}

/**
 * Judges the replayed Reference Conversation and returns the certificate's
 * assessment case result. The Reference Score is recorded, never a Ready
 * threshold; the elicitation proof is the gate (ADR-0036).
 */
async function assessReferenceConversation(
  question: QuestionRecord,
  material: DeveloperMaterial,
  options: ConversationReplayOptions,
  replayResults: ValidationCaseResult[],
  submission: string,
): Promise<{
  passed: boolean;
  error: string | null;
  identity: ConversationJudgeIdentity | null;
  caseResult: ValidationCaseResult;
}> {
  const identity = { ...conversationJudgeIdentity(), passes: 1 };
  const base: ValidationCaseResult = {
    testCaseId: CONVERSATION_ASSESSMENT_CASE_ID,
    label: "Reference Conversation assessment",
    passed: false,
    agentOutput: null,
    fields: [],
    promptFields: [],
    tokens: null,
    model: null,
    error: null,
    referenceScore: null,
    judge: identity,
  };
  // The replay is linear: every scripted Turn is on the Active Path. The Turn ids
  // here are replay-local (1..N) and match the certificate's per-case Turn
  // results; they are not Session Turn ids, because Validation replays a reference
  // conversation rather than reading a stored Session.
  const replayTurns = replayResults
    .filter((result) => result.testCaseId.startsWith("turn-"))
    .map((result, index) => ({
      id: index + 1,
      examineeInput: material.goldenScript?.turns[index]?.input ?? "",
      agentOutput: result.agentOutput,
      tokensTotal: result.tokens?.total ?? 0,
      agentDurationMs: null,
    }));
  const payload = prepareConversationJudgePayload({
    question,
    turns: replayTurns,
    activePathTurnIds: replayTurns.map((turn) => turn.id),
    submission: { text: submission, artifactIds: [] },
    artifacts: [],
    attachmentTexts: {},
    startedAt: new Date().toISOString(),
    endedAt: new Date().toISOString(),
    timeSpentMs: 0,
    tokenBudget: material.manifest.tokenBudget,
    executionBudgetMs: material.manifest.executionBudgetMs,
  });
  if (!payload) {
    return {
      passed: false,
      error: "The Conversation instrument could not be assembled from the pinned configuration.",
      identity,
      caseResult: { ...base, error: "The Conversation instrument could not be assembled." },
    };
  }
  const request = buildConversationJudgeRequest({ ...payload, passes: 1 });
  let run: ConversationJudgeWorkerRun;
  try {
    const runner = options.conversationJudgeRunner ?? ((judgeRequest: ConversationJudgeRequest) => runConversationJudgeWorker(judgeRequest));
    run = await runner(request);
  } catch (error) {
    const message = `The Reference Conversation could not be judged: ${(error as Error).message}`;
    return {
      passed: false,
      error: message,
      identity,
      caseResult: { ...base, error: message },
    };
  }
  let verdicts: ReturnType<typeof validateConversationJudgeResponse>["verdicts"];
  try {
    verdicts = validateConversationJudgeResponse(request, run.response).verdicts;
  } catch (error) {
    const message = `The Reference Conversation judgement is invalid: ${(error as Error).message}`;
    return {
      passed: false,
      error: message,
      identity,
      caseResult: { ...base, error: message },
    };
  }
  const warnings: string[] = [...run.warnings];
  const fieldResults = buildConversationFieldResults(question, verdicts, warnings);
  const missing = question.fields.filter((field) => verdicts[field.key] === undefined);
  const unelicited = unelicitedRequiredFields(question.fields.map((field) => ({
    key: field.key,
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    dimension: field.dimension,
    elicitation: field.elicitation ?? "required",
    sourceRef: field.sourceRef ?? null,
  })), verdicts);
  const agreements = fieldResults.prompt
    .concat(fieldResults.output)
    .filter((field) => field.agreement !== undefined);
  const identityWithModel: ConversationJudgeIdentity = {
    ...identity,
    model: run.response.judgeModel ?? null,
    passes: run.response.passes ?? request.passes,
    agreement:
      agreements.length === 0
        ? null
        : Math.round(
            (agreements.reduce((sum, field) => sum + (field.agreement ?? 0), 0) / agreements.length) * 100,
          ) / 100,
  };
  const referenceScore = referenceScoreOf(fieldResults.output, fieldResults.prompt);
  const missingLabels = missing.map((field) => `"${field.label}"`);
  const unelicitedLabels = unelicited.map((field) => `"${field.label}" (${field.key})`);
  const reasons: string[] = [];
  if (missingLabels.length > 0) {
    reasons.push(
      `No judgement returned for Conversation field${missingLabels.length === 1 ? "" : "s"} ${missingLabels.join(", ")}.`,
    );
  }
  if (unelicitedLabels.length > 0) {
    reasons.push(
      `The Reference Conversation does not elicit required field${unelicitedLabels.length === 1 ? "" : "s"} ${unelicitedLabels.join(", ")}.`,
    );
  }
  const passed = reasons.length === 0;
  return {
    passed,
    error: passed ? null : reasons.join(" "),
    identity: identityWithModel,
    caseResult: {
      testCaseId: CONVERSATION_ASSESSMENT_CASE_ID,
      label: "Reference Conversation assessment",
      passed,
      agentOutput: null,
      fields: fieldResults.output,
      promptFields: fieldResults.prompt,
      tokens: run.response.judgeTokens ?? null,
      model: run.response.judgeModel ?? null,
      error: passed ? null : reasons.join(" "),
      referenceScore,
      judge: identityWithModel,
    },
  };
}
