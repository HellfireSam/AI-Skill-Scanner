/** Production defaults for the injectable engine seams. */

import { runHarnessAgent } from "../harness";
import type { AgentRunner, ConversationAgentRunner } from "./ports";

/** The Agent Under Test runs through the provider adapter from the Harness Profile. */
export const defaultAgentRunner: AgentRunner = (args) =>
  runHarnessAgent({
    harness: args.material.harness,
    examineePrompt: args.prompt,
    testCaseInput: args.testCase.input,
  });

/**
 * The Conversation Agent Under Test: one model call per Turn, with the active
 * path replayed as chat history and the developer-owned system prompt. The first
 * Test Case's input is the Question's materials (case notes, brief, etc.).
 */
export const defaultConversationAgentRunner: ConversationAgentRunner = (args) => {
  const last = args.messages[args.messages.length - 1];
  const history = args.messages.slice(0, -1);
  const materials = args.material.manifest.testCases[0]?.input ?? "";
  return runHarnessAgent({
    harness: args.material.harness,
    // A Conversation harness always has its own system prompt; the examinee's
    // input is never the system role.
    examineePrompt: "",
    testCaseInput: last?.content ?? "",
    history,
    templateVariables: {
      questionContext: args.question.statement,
      materials,
    },
  });
};
