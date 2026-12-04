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
 * path replayed as chat history and the operator-configured system prompt. The
 * admin-authored Question materials are supplied, falling back to the developer
 * Test Case input for seeded/pre-#20 Questions.
 */
export const defaultConversationAgentRunner: ConversationAgentRunner = (args) => {
  const last = args.messages[args.messages.length - 1];
  const history = args.messages.slice(0, -1);
  // The configuration document's Materials are the live Question content; the
  // manifest's synthetic live case is the resolved fallback.
  const materials = args.material.manifest.testCases[0]?.input ?? args.question.materials;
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
    // Offline fixture replay injects the recorded provider; production reads config.
    provider: args.provider,
    ...(args.tools && args.tools.length > 0 ? { tools: args.tools } : {}),
    ...(args.executeTool ? { executeTool: args.executeTool } : {}),
    ...(args.maxSteps !== undefined ? { maxSteps: args.maxSteps } : {}),
  });
};
