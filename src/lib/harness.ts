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
import { resolveCompletionAllowances, resolveCompletionBudgets } from "./session-limits";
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
  /** Cancels the pending run for the examinee's Stop control (#108). */
  signal?: AbortSignal;
  /**
   * The Session's one token limit and what it has spent so far (ADR-0043). Each
   * call asks for the smaller of the authored completion allowance and what
   * remains; a caller that omits both (a contract test) gets the resolved
   * allowances alone.
   */
  sessionTokenLimit?: number;
  sessionTokensUsed?: number;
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

/** One model call's normalised outcome, before the visible-reply check. */
interface HarnessRunAttempt {
  output: string;
  usage: TokenUsage;
  model: string;
  finishReason: string | null;
  steps: number;
  toolCalls: AgentToolCall[];
  providerCost: { amount: number; currency: string } | null;
}

/**
 * The failure text for a run that produced no visible text. When the provider
 * reports `length`, the completion allowance was consumed before any content was
 * written — a reasoning model can spend all of it on hidden thinking — so the
 * message names the configured allowance (and the Session token limit it was
 * clamped against) and the levers the operator has left.
 */
function missingReplyMessage(args: {
  attempt: HarnessRunAttempt | null;
  attempts: number;
  firstBudget: number;
  retryBudget: number | null;
  configuredAllowance: number;
  configuredRetryAllowance: number;
  sessionLimit: number | null;
  budgetExhausted: boolean;
  reasoningDeclared: boolean;
}): string {
  const {
    attempt,
    attempts,
    firstBudget,
    retryBudget,
    configuredAllowance,
    configuredRetryAllowance,
    sessionLimit,
    budgetExhausted,
    reasoningDeclared,
  } = args;
  if (!budgetExhausted) return "The Agent Under Test returned an empty response.";
  const clampedClause =
    configuredAllowance !== firstBudget
      ? ` (configured allowance ${configuredAllowance.toLocaleString()}, clamped to the ${firstBudget.toLocaleString()} tokens remaining)`
      : "";
  const limitPhrase =
    sessionLimit !== null ? ` The Session token limit is ${sessionLimit.toLocaleString()}.` : "";
  if (attempt !== null && attempt.toolCalls.length > 0) {
    return (
      "The Agent Under Test's reply was cut off after a Tool call with no final answer. " +
      `The completion allowance is ${firstBudget.toLocaleString()} tokens${clampedClause};` +
      limitPhrase +
      " Lower the reasoning effort or reduce the Tool output."
    );
  }
  const retried = attempts > 1;
  const firstClause = reasoningDeclared
    ? `hidden reasoning consumed the ${firstBudget.toLocaleString()}-token completion allowance${clampedClause} before writing any content`
    : `the ${firstBudget.toLocaleString()}-token completion allowance${clampedClause} was exhausted before any visible text was written`;
  const retryClause =
    retried && retryBudget !== null
      ? ` (a retry with the ${retryBudget.toLocaleString()}-token retry allowance${
          retryBudget !== configuredRetryAllowance
            ? ` (configured retry allowance ${configuredRetryAllowance.toLocaleString()})`
            : ""
        } also produced no visible text)`
      : "";
  return (
    "The Agent Under Test returned no visible reply: " +
    firstClause +
    retryClause +
    "." +
    limitPhrase +
    " Lower the reasoning effort, or raise the Session token limit if the trace shows room."
  );
}

/**
 * Runs the Agent Under Test for one Turn or Validation replay.
 *
 * Transport retries/timeouts belong to the provider adapter (ADR-0019); this seam
 * adds one bounded, semantic retry: a reasoning-only empty reply that hit a
 * model-bound completion cap is retried once at the larger Turn budget (ADR-0038).
 * A terminal provider error is surfaced as `AgentRunError`.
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
  // The authored template wins when present; otherwise a Single prompt's examinee
  // input is the system role (score parity) and a Conversation with no authored
  // prompt sends no system message at all (#323).
  const hasAuthoredSystemPrompt = harness.systemPrompt !== null && harness.systemPrompt.trim() !== "";
  const renderedSystemPrompt = hasAuthoredSystemPrompt
    ? renderHarnessSystemPrompt(harness.systemPrompt as string, {
        ...args.templateVariables,
        problemStatement:
          args.templateVariables?.problemStatement ?? args.templateVariables?.questionContext ?? "",
        questionContext: args.templateVariables?.questionContext ?? args.templateVariables?.problemStatement ?? "",
        materials:
          args.templateVariables?.materials ??
          (typeof args.testCaseInput === "string" ? args.testCaseInput : ""),
      })
    : "";
  const systemPrompt =
    hasAuthoredSystemPrompt
      ? renderedSystemPrompt.trim() === ""
        ? null
        : renderedSystemPrompt
      : args.examineePrompt.trim() === ""
        ? null
        : args.examineePrompt;

  const started = Date.now();
  // The image materials ride in one leading user message; an image-free Question
  // keeps the exact message list it had before, so recorded fixtures replay.
  const messages = [
    ...(args.materialImages && args.materialImages.length > 0
      ? [{ role: "user" as const, content: args.materialImages }]
      : []),
    // When the Question authors a system prompt, an examinee prompt (Single
    // prompt) is the first user message; a Conversation passes none.
    ...(hasAuthoredSystemPrompt && args.examineePrompt.trim() !== ""
      ? [{ role: "user" as const, content: args.examineePrompt }]
      : []),
    ...(args.history ?? []),
    { role: "user" as const, content: args.testCaseInput },
  ];

  // The completion allowances are authored harness limits (ticket #363, amending
  // ADR-0043): each call asks for the smaller of the completion allowance and what
  // the Session has left, so a call can never promise more than the Session can
  // pay for. Reasoning models count hidden thinking against `maxTokens`, so a
  // reasoning-only empty reply at the first allowance is retried once at the
  // retry allowance (ADR-0038) when that allowance is greater, before failing.
  const sessionLimit = typeof args.sessionTokenLimit === "number" ? args.sessionTokenLimit : null;
  const allowances = resolveCompletionAllowances(harness.limits);
  const budgetsPlan = resolveCompletionBudgets(sessionLimit, args.sessionTokensUsed ?? 0, harness.limits);
  const budgets = [budgetsPlan.initial];
  if (budgetsPlan.retry !== null) budgets.push(budgetsPlan.retry);

  const runOnce = async (maxTokens: number): Promise<HarnessRunAttempt> => {
    const events = provider.stream({
      systemPrompt,
      messages,
      model: resolved?.providerModelId ?? harness.model.id,
      temperature: harness.model.temperature,
      topP: harness.model.topP,
      maxTokens,
      // Reasoning models count thinking tokens against `maxTokens`; without the
      // Harness Profile's declared effort the provider default can spend the whole
      // Turn budget on hidden reasoning and return no visible text.
      reasoningEffort: harness.model.reasoningEffort,
      // The Tool loop is the adapter's existing bounded loop; the Harness Profile
      // supplies the step cap and the engine supplies the executors.
      ...(args.signal ? { signal: args.signal } : {}),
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
    return { output, usage, model, finishReason, steps, toolCalls, providerCost };
  };

  // The returned usage is the final attempt's: a reasoning-only first attempt is
  // retried rather than counted, so the Turn guardrail and evidence do not
  // double-count a call that produced no answer. The retry is bounded to one.
  let attempt: HarnessRunAttempt | null = null;
  let attempts = 0;
  let budgetExhausted = false;
  for (const budget of budgets) {
    attempts += 1;
    attempt = await runOnce(budget);
    if (attempt.output.trim() !== "") break;
    if (attempt.finishReason === "length") budgetExhausted = true;
    const reasoningOnly = attempt.finishReason === "length" && attempt.toolCalls.length === 0;
    if (!reasoningOnly || attempts >= budgets.length) break;
  }
  if (!attempt || attempt.output.trim() === "") {
    throw new AgentRunError(
      "invalid_response",
      missingReplyMessage({
        attempt,
        attempts,
        firstBudget: budgets[0],
        retryBudget: budgets[1] ?? null,
        configuredAllowance: allowances.completionAllowanceTokens,
        configuredRetryAllowance: allowances.retryCompletionAllowanceTokens,
        sessionLimit,
        budgetExhausted,
        reasoningDeclared: (harness.model.reasoningEffort ?? "").trim() !== "",
      }),
    );
  }
  return {
    agentOutput: attempt.output,
    tokens: attempt.usage,
    agentDurationMs: Math.max(Date.now() - started, 1),
    model: attempt.model,
    steps: attempt.steps,
    toolCalls: attempt.toolCalls,
    ...(attempt.providerCost !== null ? { providerCost: attempt.providerCost } : {}),
  };
}
