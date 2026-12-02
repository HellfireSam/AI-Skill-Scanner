/** Production defaults for the injectable engine seams. */

import { runHarnessAgent } from "../harness";
import type { AgentRunner } from "./ports";

/** The Agent Under Test runs through the provider adapter from the Harness Profile. */
export const defaultAgentRunner: AgentRunner = (args) =>
  runHarnessAgent({
    harness: args.material.harness,
    examineePrompt: args.prompt,
    testCaseInput: args.testCase.input,
  });
