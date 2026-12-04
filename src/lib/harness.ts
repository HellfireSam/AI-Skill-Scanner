/**
 * Agent Under Test execution from the configured Harness Profile.
 *
 * Agent execution moved out of Python: the provider adapter (ADR-0019) runs the
 * Agent Under Test from `questions/<key>/harness.json`, and only judging remains
 * in Python. The engine owns Sessions and Turns; this helper is the narrow seam
 * an agent run uses ('Open-Ended Turn', Validation and the offline demo replay).
 *
 * For Open-Ended Prompt the examinee's prompt stays in the system role (score
 * parity), and the Harness Profile contributes model, sampling and limits only.
 */

import { createProviderForModel } from "./provider";
import type { Provider } from "./provider";
import type { HarnessProfile, TokenUsage } from "./types";

export class AgentRunError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AgentRunError";
    this.code = code;
  }
}

export interface AgentRunResult {
  agentOutput: string;
  tokens: TokenUsage;
  agentDurationMs: number;
  model: string;
}

export interface RunAgentArgs {
  harness: HarnessProfile;
  /** The examinee's prompt. Open-Ended only: becomes the system message. */
  examineePrompt: string;
  /** Material the agent receives as its first user message (Open-Ended) or the next user message (Conversation). */
  testCaseInput: string;
  /**
   * Conversation only: the active-path history that precedes `testCaseInput`,
   * as `user`/`assistant` messages.
   */
  history?: { role: "user" | "assistant"; content: string }[];
  /** Template values for a Conversation harness system prompt. */
  templateVariables?: Record<string, string>;
  /** Injectable for contract tests; defaults to the configured adapter. */
  provider?: Provider;
}

/** Renders a harness system prompt template; `{{name}}` placeholders are replaced. */
export function renderHarnessSystemPrompt(
  template: string,
  templateVariables: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, name: string) => {
    const value = templateVariables[name];
    return value === undefined ? match : value;
  });
}

/**
 * Runs the Agent Under Test once. Retries/timeouts belong to the provider
 * adapter; a terminal provider error is surfaced as `AgentRunError`.
 */
export async function runHarnessAgent(args: RunAgentArgs): Promise<AgentRunResult> {
  const { harness } = args;
  // One call selects fixture replay or builds the live adapter and resolves the
  // stored catalog Model to the wire model id. An injected Provider (tests, demo
  // replay) keeps the harness id so fixtures and evidence stay byte-identical.
  let resolved: ReturnType<typeof createProviderForModel> | null = null;
  if (!args.provider) resolved = createProviderForModel(harness.model.id);
  const provider = args.provider ?? resolved!.provider;
  const systemPrompt =
    harness.systemPrompt === null
      ? args.examineePrompt
      : renderHarnessSystemPrompt(harness.systemPrompt, {
          ...args.templateVariables,
          questionContext: args.templateVariables?.questionContext ?? "",
          materials: args.templateVariables?.materials ?? args.testCaseInput,
        });

  const started = Date.now();
  const events = provider.stream({
    systemPrompt,
    messages: [...(args.history ?? []), { role: "user", content: args.testCaseInput }],
    model: resolved?.providerModelId ?? harness.model.id,
    temperature: harness.model.temperature,
    topP: harness.model.topP,
    maxTokens: Math.min(harness.model.maxTokens, harness.limits.maxTokensPerTurn),
    // Reasoning models count thinking tokens against `maxTokens`; without the
    // Harness Profile's declared effort the provider default can spend the whole
    // Turn budget on hidden reasoning and return no visible text.
    reasoningEffort: harness.model.reasoningEffort,
  });

  let output = "";
  let usage: TokenUsage = { input: 0, output: 0, total: 0 };
  let model = harness.model.id;
  let finishReason: string | null = null;
  for await (const event of events) {
    if (event.type === "token") {
      output += event.text;
    } else if (event.type === "done") {
      output = event.output.length > 0 ? event.output : output;
      usage = event.usage;
      model = event.model;
      finishReason = event.finishReason;
    } else if (event.type === "error") {
      throw new AgentRunError(event.code, event.message);
    }
  }
  if (!output.trim()) {
    // A `length` finish with no content is the reasoning-model failure mode: the
    // token cap was spent on hidden thinking, so the raw "empty response" message
    // would send an operator looking for a provider outage instead of a budget.
    const message =
      finishReason === "length"
        ? "The Agent Under Test returned no visible reply: it hit the output token cap before writing any content (hidden reasoning can consume the whole budget). Lower the reasoning effort or raise the Turn token budget."
        : "The Agent Under Test returned an empty response.";
    throw new AgentRunError("invalid_response", message);
  }
  return {
    agentOutput: output,
    tokens: usage,
    agentDurationMs: Math.max(Date.now() - started, 1),
    model,
  };
}
