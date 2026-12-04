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
import type {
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
}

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

  const passed = blockedReason === null && results.every((result) => result.passed);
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
    error: blockedReason,
    expectations,
  };
}
