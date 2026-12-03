/**
 * Conversation: N Turns forming a tree, branching when the Question enables it,
 * and an unscored Attempt with the frozen evidence contract.
 *
 * The engine owns the tree (parent links, active path, displaced branches) and
 * the Submission; the strategy owns the Agent Under Test call: it replays the
 * active path as chat history and asks the provider for the next reply. The
 * pilot has no tools or files-in, so a Turn is exactly one model call.
 */

import { SessionEngineError } from "../types";
import type { QuestionStrategy } from "./types";

/** The active path as provider-neutral chat history, ending with the new input. */
export function conversationMessages(
  activePath: { examineeInput: string | null; agentOutput: string | null }[],
  nextInput: string,
): { role: "user" | "assistant"; content: string }[] {
  const messages: { role: "user" | "assistant"; content: string }[] = [];
  for (const turn of activePath) {
    if (turn.examineeInput !== null && turn.examineeInput.trim() !== "") {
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
  maxTurns({ material }) {
    return material?.harness.limits.maxTurns ?? 1;
  },
  async start({ material }) {
    if (!material) {
      throw new SessionEngineError("NOT_READY", "Conversation requires a configured Harness Profile and Reference Conversation.");
    }
    if (!material.harness.systemPrompt) {
      throw new SessionEngineError("NOT_READY", "Conversation requires a Harness Profile system prompt.");
    }
    if (!material.goldenScript) {
      throw new SessionEngineError("NOT_READY", "Conversation requires a Reference Conversation for Validation.");
    }
    return { harnessVersion: material.harness.version, modelId: material.harness.model.id };
  },
  async handleUserTurn({ question, material, input, activePath, turns, conversationRunner }) {
    if (!material) {
      throw new SessionEngineError("NOT_READY", "Conversation requires a configured Harness Profile and Reference Conversation.");
    }
    const maxTurnInputChars = material.harness.limits.maxTurnInputChars;
    const text = (input.examineeInput ?? "").trim();
    if (text.length === 0) {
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
        messages: conversationMessages(activePath, text),
        turnIndex: turns.length,
      });
    } catch (error) {
      if (error instanceof SessionEngineError) throw error;
      throw new SessionEngineError("AGENT_FAILED", `The Agent Under Test failed: ${(error as Error).message}`);
    }
    return {
      examineeInput: text,
      selectedOptionIds: null,
      runs: [
        {
          run: 0,
          agentOutput: run.agentOutput,
          tokens: run.tokens,
          agentDurationMs: run.agentDurationMs,
          model: run.model,
        },
      ],
    };
  },
  async finalize({ activePath }) {
    if (activePath.length === 0) {
      throw new SessionEngineError("INVALID_INPUT", "Send at least one Turn before finishing.");
    }
    return { kind: "unscored" };
  },
};
