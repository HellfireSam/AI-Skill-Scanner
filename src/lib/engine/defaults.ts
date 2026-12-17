/** Production defaults for the injectable engine seams. */

import { runHarnessAgent } from "../harness";
import { conversationTemplateValues } from "../material-items";
import { singlePromptAgentInput } from "./turn-inputs";
import type { AgentRunner, ConversationAgentRunner } from "./ports";

/**
 * The Agent Under Test runs through the provider adapter from the Harness Profile.
 *
 * A Single prompt may now author an optional system prompt (#323). When it does,
 * the examinee's prompt becomes the first user message instead of the system role
 * and the same Material identifiers the prompt offers resolve from the pinned
 * Question. The Test Case input stays the run's user content; the resolved
 * `{{materials}}` value is the Question's Material items, not the Test Case text.
 */
export const defaultAgentRunner: AgentRunner = (args) => {
  const templateVariables = conversationTemplateValues(
    args.question.statement,
    args.question.materials,
    args.question.materialAssets,
  );
  // Forwarded Materials (#409) ride alongside the Question's existing agent
  // input: a plain string for documents, provider content parts when the Turn
  // carries an image. A Turn with no forwarded input keeps `testCase.input`
  // untouched so recorded fixtures replay byte-identically.
  const testCaseInput = singlePromptAgentInput(args.testCase.input, args.turnInputs);
  return runHarnessAgent({
    harness: args.material.harness,
    examineePrompt: args.prompt,
    testCaseInput,
    templateVariables,
    sessionTokenLimit: args.sessionTokenLimit,
    sessionTokensUsed: args.sessionTokensUsed,
    ...(args.tools && args.tools.length > 0 ? { tools: args.tools } : {}),
    ...(args.executeTool ? { executeTool: args.executeTool } : {}),
    ...(args.maxSteps !== undefined ? { maxSteps: args.maxSteps } : {}),
  });
};

/**
 * The Conversation Agent Under Test: one model call per Turn, with the active
 * path replayed as chat history and the operator-configured system prompt.
 *
 * The per-Material values come from the Session's pinned Question record (#41):
 * one `{{material_N}}` per item disclosed in the Agent's context. The combined
 * `{{materials}}` value keeps its existing source — the resolved live Test Case
 * when there is one, otherwise the pinned items — so committed fixtures replay
 * byte-identically while the identifiers stay available.
 */
export const defaultConversationAgentRunner: ConversationAgentRunner = (args) => {
  const last = args.messages[args.messages.length - 1];
  const history = args.messages.slice(0, -1);
  const materialValues = conversationTemplateValues(
    args.question.statement,
    args.question.materials,
    args.question.materialAssets,
  );
  // The manifest's live Test Case is the resolved render for configured/seeded
  // Questions (it is derived from the same Material Items), so it keeps winning
  // as before; the pinned items are the fallback when there is no live case.
  const fixtureMaterials = args.material.manifest.testCases[0]?.input;
  const materials =
    fixtureMaterials !== undefined && fixtureMaterials !== "" ? fixtureMaterials : materialValues.materials;
  return runHarnessAgent({
    harness: args.material.harness,
    // The examinee's input is never the system role in a Conversation; a missing
    // authored system prompt simply sends no system message (#323).
    examineePrompt: "",
    testCaseInput: last?.content ?? "",
    history,
    templateVariables: {
      ...materialValues,
      materials,
    },
    ...(args.signal ? { signal: args.signal } : {}),
    ...(args.sessionTokenLimit !== undefined ? { sessionTokenLimit: args.sessionTokenLimit } : {}),
    ...(args.sessionTokensUsed !== undefined ? { sessionTokensUsed: args.sessionTokensUsed } : {}),
    // Offline fixture replay injects the recorded provider; production reads config.
    provider: args.provider,
    ...(args.tools && args.tools.length > 0 ? { tools: args.tools } : {}),
    ...(args.executeTool ? { executeTool: args.executeTool } : {}),
    ...(args.maxSteps !== undefined ? { maxSteps: args.maxSteps } : {}),
    materialImages: args.materialImages,
  });
};
