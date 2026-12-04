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

import { renderConversationSystemPrompt } from "./conversation-template";
import { createProviderForModel } from "./provider";
import type { ConversationMessage, Provider, ProviderContentPart, ProviderTool, ToolExecutor } from "./provider";
import type { HarnessProfile, TokenUsage } from "./types";

export class AgentRunError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AgentRunError";
    this.code = code;
  }
}

/** One Tool call observed during an Agent run, with its result or failure. */
export interface AgentToolCall {
  id: string;
  name: string;
  arguments: string;
  ok: boolean;
  result?: string;
  error?: string;
}

export interface AgentRunResult {
  agentOutput: string;
  tokens: TokenUsage;
  agentDurationMs: number;
  model: string;
  /** Model calls the Tool loop used (1 when no Tool was offered). */
  steps?: number;
  /** Tool calls in call order; empty when the Turn used no tools. */
  toolCalls?: AgentToolCall[];
  /** True when the Tool loop hit the step cap without a final answer. */
  stepLimitReached?: boolean;
  /** Provider-reported cost for all model calls in the run, when returned (ADR-0034). */
  providerCost?: { amount: number; currency: string } | null;
}

export interface RunAgentArgs {
  harness: HarnessProfile;
  /** The examinee's prompt. Open-Ended only: becomes the system message. */
  examineePrompt: string;
  /**
   * Material the agent receives as its first user message (Open-Ended) or the
   * next user message (Conversation). A Conversation Turn with file inputs passes
   * provider content parts so images reach a vision-capable model natively.
   */
  testCaseInput: string | ProviderContentPart[];
  /**
   * Conversation only: the active-path history that precedes `testCaseInput`,
   * as `user`/`assistant` messages.
   */
  history?: ConversationMessage[];
  /** Template values for a Conversation harness system prompt. */
  templateVariables?: Record<string, string>;
  /**
   * Conversation only: in-Agent-context image Material parts (ticket #44). Sent as
   * one leading user message on every model call of this run, before the active
   * path, so a stateless provider always sees the same disclosed images.
   */
  materialImages?: ProviderContentPart[];
  /** Built-in Tools offered to the model for this run (Files Out, later Skills). */
  tools?: ProviderTool[];
  /** Executes a Tool call; required for the Tool loop to run. */
  executeTool?: ToolExecutor;
  /** Tool-loop step cap from the Harness Profile (`limits.maxSteps`). */
  maxSteps?: number;
  /** Injectable for contract tests; defaults to the configured adapter. */
  provider?: Provider;
}

/**
 * Renders a harness system prompt template through the one Conversation template
 * contract (#40): `{{name}}` placeholders are replaced and unsupported names are
 * left untouched (save and Ready refuse them before a Session runs).
 */
export function renderHarnessSystemPrompt(
  template: string,
  templateVariables: Record<string, string>,
): string {
  return renderConversationSystemPrompt(template, templateVariables);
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
  if (!args.provider) {
    resolved = createProviderForModel(harness.model.id, {
      ...(args.executeTool ? { executeTool: args.executeTool } : {}),
    });
  }
  const provider = args.provider ?? resolved!.provider;
  const systemPrompt =
    harness.systemPrompt === null
      ? args.examineePrompt
      : renderHarnessSystemPrompt(harness.systemPrompt, {
          ...args.templateVariables,
          questionContext: args.templateVariables?.questionContext ?? "",
          materials:
            args.templateVariables?.materials ??
            (typeof args.testCaseInput === "string" ? args.testCaseInput : ""),
        });

  const started = Date.now();
  // The image materials ride in one leading user message; an image-free Question
  // keeps the exact message list it had before, so recorded fixtures replay.
  const messages = [
    ...(args.materialImages && args.materialImages.length > 0
      ? [{ role: "user" as const, content: args.materialImages }]
      : []),
    ...(args.history ?? []),
    { role: "user" as const, content: args.testCaseInput },
  ];
  const events = provider.stream({
    systemPrompt,
    messages,
    model: resolved?.providerModelId ?? harness.model.id,
    temperature: harness.model.temperature,
    topP: harness.model.topP,
    maxTokens: Math.min(harness.model.maxTokens, harness.limits.maxTokensPerTurn),
    // Reasoning models count thinking tokens against `maxTokens`; without the
    // Harness Profile's declared effort the provider default can spend the whole
    // Turn budget on hidden reasoning and return no visible text.
    reasoningEffort: harness.model.reasoningEffort,
    // The Tool loop is the adapter's existing bounded loop; the Harness Profile
    // supplies the step cap and the engine supplies the executors.
    ...(args.tools && args.tools.length > 0 ? { tools: args.tools } : {}),
    ...(args.tools && args.tools.length > 0 && args.maxSteps !== undefined ? { maxSteps: args.maxSteps } : {}),
  });

  let output = "";
  let usage: TokenUsage = { input: 0, output: 0, total: 0 };
  let model = harness.model.id;
  let finishReason: string | null = null;
  let steps = 1;
  let providerCost: { amount: number; currency: string } | null = null;
  const toolCalls: AgentToolCall[] = [];
  const pendingCalls = new Map<string, AgentToolCall>();
  for await (const event of events) {
    if (event.type === "token") {
      output += event.text;
    } else if (event.type === "tool_call_start") {
      const call: AgentToolCall = { id: event.id, name: event.name, arguments: "", ok: true };
      pendingCalls.set(event.id, call);
      toolCalls.push(call);
    } else if (event.type === "tool_call_end") {
      const call = pendingCalls.get(event.id);
      if (call) call.arguments = event.arguments;
    } else if (event.type === "tool_result") {
      const call = pendingCalls.get(event.id);
      if (call) {
        call.ok = event.ok;
        if (event.result !== undefined) call.result = event.result;
        if (event.error !== undefined) call.error = event.error;
      }
    } else if (event.type === "done") {
      output = event.output.length > 0 ? event.output : output;
      usage = event.usage;
      providerCost = event.usage.cost ?? null;
      model = event.model;
      finishReason = event.finishReason;
      steps = event.steps;
    } else if (event.type === "error") {
      if (event.code === "step_limit") {
        throw new AgentRunError(
          "step_limit",
          `The Agent Under Test reached the Tool step limit (${args.maxSteps ?? "configured"}) without a final answer.`,
        );
      }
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
    steps,
    toolCalls,
    ...(providerCost !== null ? { providerCost } : {}),
  };
}
