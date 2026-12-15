/**
 * Conversation: N Turns forming a tree, branching when the Question enables it,
 * and an unscored Attempt with the frozen evidence contract.
 *
 * The engine owns the tree (parent links, active path, displaced branches) and
 * the Submission; the strategy owns the Agent Under Test call: it replays the
 * active path as chat history and asks the provider for the next reply. When the
 * Files Out Capability is enabled and the Model declares tools, one Turn may make
 * several bounded model calls through the adapter's Tool loop (ADR-0032).
 */

import { AgentRunError } from "../../harness";
import type { ConversationMessage } from "../../provider/types";
import { totalSessionTokens } from "../conversation";
import { SessionEngineError } from "../types";
import { turnUserMessageContent } from "../turn-inputs";
import type { QuestionStrategy } from "./types";

/** The active path as provider-neutral chat history, ending with the new input. */
export function conversationMessages(
  activePath: { id?: number; examineeInput: string | null; agentOutput: string | null }[],
  nextInput: ConversationMessage["content"],
  historyInputContents?: ReadonlyMap<number, ConversationMessage["content"]>,
): ConversationMessage[] {
  const messages: ConversationMessage[] = [];
  for (const turn of activePath) {
    // A completed Turn that carried file inputs sends the same content again: the
    // provider is stateless, so a document attached or Material forwarded earlier
    // must stay visible in the following Turns (ADR-0031).
    const withInputs = turn.id !== undefined ? historyInputContents?.get(turn.id) : undefined;
    const inputPresent =
      withInputs !== undefined &&
      (typeof withInputs === "string" ? withInputs.trim() !== "" : withInputs.length > 0);
    if (inputPresent) {
      messages.push({ role: "user", content: withInputs });
    } else if (turn.examineeInput !== null && turn.examineeInput.trim() !== "") {
      messages.push({ role: "user", content: turn.examineeInput });
    }
    if (turn.agentOutput !== null && turn.agentOutput !== "") {
      messages.push({ role: "assistant", content: turn.agentOutput });
    }
  }
  messages.push({ role: "user", content: nextInput });
  return messages;
}

export const conversationStrategy: QuestionStrategy = {
  type: "conversation",
  async start({ material }) {
    if (!material) {
      throw new SessionEngineError("NOT_READY", "Conversation requires a configured Harness Profile and Reference Conversation.");
    }
    // The system prompt is optional (#323): with none, the agent runs with its own
    // default behaviour and the provider sends no system message.
    if (!material.goldenScript) {
      throw new SessionEngineError("NOT_READY", "Conversation requires a Reference Conversation for Validation.");
    }
    return { harnessVersion: material.harness.version, modelId: material.harness.model.id };
  },
  async handleUserTurn({
    question,
    material,
    input,
    activePath,
    turns,
    conversationRunner,
    tools,
    executeTool,
    maxSteps,
    turnInputs,
    historyInputContents,
    materialImages,
    signal,
  }) {
    if (!material) {
      throw new SessionEngineError("NOT_READY", "Conversation requires a configured Harness Profile and Reference Conversation.");
    }
    const maxTurnInputChars = material.harness.limits.maxTurnInputChars;
    const text = (input.examineeInput ?? "").trim();
    const hasInputs = (turnInputs?.inputs.length ?? 0) > 0;
    if (text.length === 0 && !hasInputs) {
      throw new SessionEngineError("INVALID_INPUT", "Write your Turn input before sending it.");
    }
    if (text.length > maxTurnInputChars) {
      throw new SessionEngineError(
        "INVALID_INPUT",
        `Keep each Turn input under ${maxTurnInputChars.toLocaleString()} characters.`,
      );
    }
    let run;
    try {
      run = await conversationRunner({
        question,
        material,
        messages: conversationMessages(
          activePath,
          turnUserMessageContent(text, turnInputs ?? null),
          historyInputContents,
        ),
        turnIndex: turns.length,
        // The one Session token limit and what the Session has really spent: the
        // harness derives its internal provider cap from the remaining budget
        // (ADR-0043), so a Turn can never promise more than the Session has left.
        sessionTokenLimit: material.harness.limits.maxSessionTokens,
        sessionTokensUsed: totalSessionTokens(turns).total,
        ...(tools && tools.length > 0 ? { tools } : {}),
        ...(executeTool ? { executeTool } : {}),
        ...(maxSteps !== undefined ? { maxSteps } : {}),
        ...(signal ? { signal } : {}),
        materialImages,
      });
    } catch (error) {
      if (error instanceof SessionEngineError) throw error;
      if (error instanceof AgentRunError && error.code === "step_limit") {
        throw new SessionEngineError("GUARDRAIL_BLOCKED", error.message, { rule: "tool_step_limit" });
      }
      throw new SessionEngineError("AGENT_FAILED", `The Agent Under Test failed: ${(error as Error).message}`);
    }
    return {
      examineeInput: text.length > 0 ? text : null,
      selectedOptionIds: null,
      runs: [
        {
          run: 0,
          agentOutput: run.agentOutput,
          tokens: run.tokens,
          agentDurationMs: run.agentDurationMs,
          model: run.model,
          ...(run.providerCost !== undefined ? { providerCost: run.providerCost } : {}),
        },
      ],
      ...(run.toolCalls && run.toolCalls.length > 0 ? { toolCalls: run.toolCalls } : {}),
      ...(run.steps !== undefined ? { steps: run.steps } : {}),
      ...(turnInputs && turnInputs.inputs.length > 0 ? { inputs: turnInputs.inputs } : {}),
    };
  },
  async finalize({ activePath }) {
    if (activePath.length === 0) {
      throw new SessionEngineError("INVALID_INPUT", "Send at least one Turn before finishing.");
    }
    return { kind: "unscored" };
  },
};
