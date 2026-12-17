/**
 * Open-Ended Prompt: one Turn, N Agent Under Test runs from the Harness Profile,
 * and asynchronous judging.
 *
 * The examinee's prompt stays in the system role (score parity). The engine
 * executes the Agent Under Test through the provider adapter and records every
 * run; finalize returns a protocol v2 judge request that the engine enqueues in
 * the same transaction as `session_finished`. No request path runs Python.
 */

import { buildJudgeRequest } from "../../judge";
import { conversationTemplateValues } from "../../material-items";
import { renderConversationSystemPrompt } from "../../conversation-template";
import { clampRepeatCount } from "../../repeat-count";
import type { AgentRunEvidence } from "../types";
import { totalSessionTokens } from "../conversation";
import { decodeAgentRuns } from "../turn-evidence";
import { SessionEngineError } from "../types";
import type { DeveloperMaterial } from "../../types";
import type { RecordedToolCall } from "../types";
import type { QuestionStrategy } from "./types";

/** The Test Case the operator marked as the live run (falls back to the first). */
function liveTestCaseOf(material: DeveloperMaterial) {
  const live = material.liveTestCaseId;
  return material.manifest.testCases.find((testCase) => testCase.id === live) ?? material.manifest.testCases[0];
}

export const openEndedStrategy: QuestionStrategy = {
  type: "open_ended",
  async start({ material }) {
    if (!material) {
      throw new SessionEngineError("NOT_READY", "Single prompt requires a Harness Profile.");
    }
    return { harnessVersion: material.harness.version, modelId: material.harness.model.id };
  },
  async handleUserTurn({
    question,
    material,
    input,
    timeSpentMs,
    agentRunner,
    turns,
    tools,
    executeTool,
    maxSteps,
    turnInputs,
  }) {
    if (!material) {
      throw new SessionEngineError("NOT_READY", "Single prompt requires a Harness Profile.");
    }
    const prompt = (input.examineeInput ?? "").trim();
    if (prompt.length < 10) {
      throw new SessionEngineError("INVALID_INPUT", "Write a prompt of at least 10 characters before submitting.");
    }
    const testCase = liveTestCaseOf(material);
    if (!testCase) {
      throw new SessionEngineError("NOT_READY", "The configuration has no Test Case for this Single prompt.");
    }
    const runs: AgentRunEvidence[] = [];
    const recordedToolCalls: RecordedToolCall[] = [];
    let toolSteps = 0;
    // Forwarded Materials (#409) are sent on every Repeat Count run alongside
    // the Question's existing agent input, never inside the examinee's prompt.
    // No forwarded input means the argument is omitted and the request is
    // byte-identical to before.
    const forwardedInputs =
      turnInputs !== undefined &&
      (turnInputs.textBlocks.length > 0 || turnInputs.imageParts.length > 0)
        ? turnInputs
        : undefined;
    // One Turn may make Repeat Count model calls; every call is bounded by the
    // Session token limit and what the earlier calls in this Session really spent.
    const sessionTokensUsed = totalSessionTokens(turns).total;
    let runTokensUsed = 0;
    try {
      for (let run = 0; run < clampRepeatCount(question.nRuns); run += 1) {
        const agent = await agentRunner({
          question,
          material,
          prompt,
          testCase,
          run,
          sessionTokenLimit: material.harness.limits.maxSessionTokens,
          sessionTokensUsed: sessionTokensUsed + runTokensUsed,
          ...(forwardedInputs !== undefined ? { turnInputs: forwardedInputs } : {}),
          ...(tools && tools.length > 0 ? { tools } : {}),
          ...(executeTool ? { executeTool } : {}),
          ...(maxSteps !== undefined ? { maxSteps } : {}),
        });
        toolSteps += agent.steps ?? 1;
        for (const call of agent.toolCalls ?? []) {
          recordedToolCalls.push({
            id: call.id,
            name: call.name,
            arguments: call.arguments,
            ok: call.ok,
            ...(call.result !== undefined ? { result: call.result } : {}),
            ...(call.error !== undefined ? { error: call.error } : {}),
          });
        }
        runTokensUsed += agent.tokens.total;
        runs.push({
          run,
          agentOutput: agent.agentOutput,
          tokens: agent.tokens,
          agentDurationMs: agent.agentDurationMs,
          model: agent.model,
          ...(agent.providerCost !== undefined ? { providerCost: agent.providerCost } : {}),
        });
      }
    } catch (error) {
      throw new SessionEngineError("AGENT_FAILED", `The Agent Under Test failed: ${(error as Error).message}`);
    }
    return {
      examineeInput: prompt,
      selectedOptionIds: null,
      runs,
      ...(recordedToolCalls.length > 0 ? { toolCalls: recordedToolCalls } : {}),
      ...(recordedToolCalls.length > 0 ? { steps: toolSteps } : {}),
      // Turn evidence records the forwarded inputs so the admin Single prompt
      // Session transcript can display them (#409).
      ...(turnInputs && turnInputs.inputs.length > 0 ? { inputs: turnInputs.inputs } : {}),
    };
  },
  async finalize(context) {
    const { question, material, turns, session } = context;
    const turn = turns[0];
    if (!turn) throw new SessionEngineError("INVALID_INPUT", "Write a prompt before finishing.");
    if (!material) {
      throw new SessionEngineError("NOT_READY", "Single prompt requires a Harness Profile.");
    }
    const testCase = liveTestCaseOf(material);
    if (!testCase) {
      throw new SessionEngineError("NOT_READY", "The configuration has no Test Case for this Single prompt.");
    }
    const runs = decodeAgentRuns(turn).sort((a, b) => a.run - b.run);
    if (runs.length === 0) {
      throw new SessionEngineError("INVALID_INPUT", "The Turn recorded no Agent Under Test runs.");
    }
    // Rubric criteria may reference the same Material identifiers the optional
    // system prompt does (#216/#321): resolve each field's instructions before the
    // judge reads them, exactly as the runtime resolves the prompt.
    const templateValues = conversationTemplateValues(
      question.statement,
      question.materials ?? [],
      question.materialAssets ?? [],
    );
    const judgedFields = question.fields.map((field) => ({
      ...field,
      description: renderConversationSystemPrompt(field.description, templateValues),
    }));
    // Files the agent created are part of the deliverable (#324): the v2 judge
    // receives each file's extracted text under a file header, appended once to
    // the first run's output so a Repeat Count comparison stays fair.
    const generatedDeliverable = (context.artifacts ?? [])
      .filter(
        (artifact) =>
          artifact.kind === "generated" &&
          artifact.turnId === turn.id &&
          artifact.scanStatus === "clean" &&
          (artifact.extractedText ?? "").trim() !== "",
      )
      .map(
        (artifact) =>
          `\n\n--- File: ${artifact.filename} (${artifact.mimeType}) ---\n${artifact.extractedText}`,
      )
      .join("");
    const request = buildJudgeRequest({
      questionKey: question.key,
      prompt: turn.examineeInput ?? "",
      testCase: { id: testCase.id, label: testCase.label, input: testCase.input },
      agentOutputs: runs.map((run, index) => ({
        run: run.run,
        agentOutput:
          index === 0 && generatedDeliverable !== "" ? `${run.agentOutput}${generatedDeliverable}` : run.agentOutput,
        tokens: run.tokens,
        agentDurationMs: run.agentDurationMs,
        model: run.model,
      })),
      outputFields: judgedFields,
      promptFields: judgedFields,
      includeApiKey: false,
    });
    return { kind: "deferred", request };
  },
};
