/**
 * OpenAI-compatible chat-completions adapter.
 *
 * This is the one provider-specific component: it maps a provider-neutral
 * `ProviderRequest` to `/chat/completions`, normalises the streamed response into
 * token / tool-call / done / error events, runs the tool loop with a step cap and
 * applies retries, timeouts and rate-limit handling with structured logging.
 *
 * It never imports Next.js, React, the database or the repository, so the session
 * engine can run it in the worker and in tests. `fetchImpl`, `sleep` and `logger`
 * are injectable so contract tests can exercise failures without real waiting.
 */

import type { Logger } from "../logging";
import { cancelledError, errorMessage, isRecord } from "./shared";
import type {
  Provider,
  ProviderContentPart,
  ProviderErrorCode,
  ProviderEvent,
  ProviderMessage,
  ProviderRequest,
  ProviderRole,
  ProviderTool,
  ProviderUsage,
  ToolExecutor,
} from "./types";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface OpenAiCompatibleOptions {
  /** Base URL without `/chat/completions`, e.g. `https://api.deepseek.com`. */
  baseUrl: string;
  apiKey: string;
  /** Default model used when a request does not carry one. */
  model: string;
  /**
   * Default reasoning/thinking effort for requests that do not set one. The
   * Harness Profile overrides it per Question; DeepSeek's server-side default is
   * higher and can spend a whole Turn budget on hidden reasoning.
   */
  reasoningEffort?: string;
  /** Per HTTP attempt timeout. Defaults to 45s. */
  timeoutMs?: number;
  /** Retries after the first attempt. Defaults to 2. */
  maxRetries?: number;
  /** Base exponential-backoff delay. Defaults to 500ms. */
  retryDelayMs?: number;
  /** Default tool-loop step cap. Defaults to 8. */
  maxSteps?: number;
  /** Injected for tests; defaults to the global `fetch`. */
  fetchImpl?: FetchLike;
  /** Injected for tests; defaults to `setTimeout`. */
  sleep?: (ms: number) => Promise<void>;
  logger?: Logger;
  /** Enables the tool loop; without it, tool calls are relayed but cannot run. */
  executeTool?: ToolExecutor;
  /**
   * Extra headers a Provider needs on every request (e.g. OpenRouter's
   * attribution headers). They never replace `Content-Type` or `Authorization`:
   * the credential always comes from the resolved Provider connection.
   */
  extraHeaders?: Record<string, string>;
}

const DEFAULT_TIMEOUT_MS = 45_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 500;
const DEFAULT_MAX_STEPS = 8;
/** Hard ceiling on tool-loop model calls, regardless of request/config. */
const HARD_MAX_STEPS = 16;

interface ToolCallAccumulator {
  id: string;
  name: string;
  arguments: string;
  started: boolean;
}

interface StepState {
  text: string;
  toolCalls: Map<number, ToolCallAccumulator>;
  usage: ProviderUsage;
  model: string | null;
  finishReason: string | null;
  frames: number;
  sawChoice: boolean;
}

interface StepResult {
  text: string;
  toolCalls: ToolCallAccumulator[];
  usage: ProviderUsage;
  model: string | null;
  finishReason: string | null;
}

interface ProviderFailure {
  code: ProviderErrorCode;
  message: string;
  retryable: boolean;
  status?: number;
  retryAfter?: string | null;
}

class ProviderFailureError extends Error {
  readonly failure: ProviderFailure;

  constructor(failure: ProviderFailure) {
    super(failure.message);
    this.name = "ProviderFailureError";
    this.failure = failure;
  }
}

interface OpenAiToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface OpenAiMessage {
  role: ProviderRole;
  content: string | Array<Record<string, unknown>> | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: OpenAiToolCall[];
}

interface OpenAiTool {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

function invalidResponse(message: string): ProviderFailureError {
  return new ProviderFailureError({ code: "invalid_response", message, retryable: false });
}

function createStepState(): StepState {
  return {
    text: "",
    toolCalls: new Map(),
    usage: { input: 0, output: 0, total: 0 },
    model: null,
    finishReason: null,
    frames: 0,
    sawChoice: false,
  };
}

function toCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/**
 * Maps OpenAI usage to the internal shape; absent usage is zero. A
 * `usage.cost` number (OpenRouter-style Providers) is carried as the
 * provider-reported cost, which takes precedence over the catalog price
 * (ADR-0034).
 */
function mapUsage(raw: Record<string, unknown>): ProviderUsage {
  const input = toCount(raw.prompt_tokens);
  const output = toCount(raw.completion_tokens);
  const reportedTotal = toCount(raw.total_tokens);
  const usage: ProviderUsage = { input, output, total: reportedTotal > 0 ? reportedTotal : input + output };
  if (typeof raw.cost === "number" && Number.isFinite(raw.cost) && raw.cost >= 0) {
    usage.cost = {
      amount: raw.cost,
      currency: typeof raw.cost_currency === "string" && raw.cost_currency.trim() !== "" ? raw.cost_currency.trim() : "USD",
    };
  }
  return usage;
}

function addUsage(left: ProviderUsage, right: ProviderUsage): ProviderUsage {
  const merged: ProviderUsage = {
    input: left.input + right.input,
    output: left.output + right.output,
    total: left.total + right.total,
  };
  if (left.cost || right.cost) {
    merged.cost = {
      amount: (left.cost?.amount ?? 0) + (right.cost?.amount ?? 0),
      currency: left.cost?.currency ?? right.cost?.currency ?? "USD",
    };
  }
  return merged;
}

function extractText(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  let text = "";
  for (const part of value) {
    if (isRecord(part) && typeof part.text === "string") text += part.text;
  }
  return text;
}

function orderedToolCalls(state: StepState): ToolCallAccumulator[] {
  return [...state.toolCalls.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([, call]) => call);
}

/**
 * Ingests one streamed chunk. Emits token deltas immediately and a
 * `tool_call_start` the first time a call's name is known. Arguments accumulate
 * across deltas; `tool_call_end` is emitted by the caller when the stream ends.
 */
function ingestChunk(value: unknown, state: StepState): ProviderEvent[] {
  const events: ProviderEvent[] = [];
  if (!isRecord(value)) return events;

  if (typeof value.model === "string" && value.model.length > 0) state.model = value.model;
  if (isRecord(value.usage)) state.usage = addUsage(state.usage, mapUsage(value.usage));

  const choices = value.choices;
  if (!Array.isArray(choices) || choices.length === 0) return events;
  const choice = choices[0];
  if (!isRecord(choice)) return events;
  state.sawChoice = true;

  if (typeof choice.finish_reason === "string") state.finishReason = choice.finish_reason;
  const delta = choice.delta;
  if (!isRecord(delta)) return events;

  const text = extractText(delta.content);
  if (text.length > 0) {
    state.text += text;
    events.push({ type: "token", text });
  }

  const toolCalls = delta.tool_calls;
  if (!Array.isArray(toolCalls)) return events;
  for (const raw of toolCalls) {
    if (!isRecord(raw)) continue;
    const index = typeof raw.index === "number" && Number.isFinite(raw.index) ? raw.index : 0;
    let call = state.toolCalls.get(index);
    if (!call) {
      call = { id: "", name: "", arguments: "", started: false };
      state.toolCalls.set(index, call);
    }
    if (typeof raw.id === "string" && raw.id.length > 0) call.id = raw.id;
    const fn = raw.function;
    if (isRecord(fn)) {
      if (typeof fn.name === "string" && fn.name.length > 0) call.name = fn.name;
      if (typeof fn.arguments === "string") call.arguments += fn.arguments;
    }
    if (!call.started && call.name.length > 0) {
      if (call.id.length === 0) call.id = `call_${index}`;
      call.started = true;
      events.push({ type: "tool_call_start", id: call.id, name: call.name });
    }
  }
  return events;
}

/** Maps one non-streamed completion body into events; throws on a missing `choices[0]`. */
function readCompletion(value: unknown, state: StepState): ProviderEvent[] {
  const events: ProviderEvent[] = [];
  if (!isRecord(value)) throw invalidResponse("Provider returned a non-object JSON body.");

  if (typeof value.model === "string" && value.model.length > 0) state.model = value.model;
  if (isRecord(value.usage)) state.usage = addUsage(state.usage, mapUsage(value.usage));

  const choices = value.choices;
  if (!Array.isArray(choices) || choices.length === 0 || !isRecord(choices[0])) {
    throw invalidResponse("Provider response did not include choices[0].");
  }
  const choice = choices[0];
  state.sawChoice = true;
  if (typeof choice.finish_reason === "string") state.finishReason = choice.finish_reason;

  const message = isRecord(choice.message) ? choice.message : {};
  const text = extractText(message.content);
  if (text.length > 0) {
    state.text += text;
    events.push({ type: "token", text });
  }

  const toolCalls = message.tool_calls;
  if (Array.isArray(toolCalls)) {
    toolCalls.forEach((raw, index) => {
      if (!isRecord(raw)) return;
      const fn = isRecord(raw.function) ? raw.function : {};
      const name = typeof fn.name === "string" ? fn.name : "";
      if (name.length === 0) return;
      const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : `call_${index}`;
      const args = typeof fn.arguments === "string" ? fn.arguments : "";
      state.toolCalls.set(index, { id, name, arguments: args, started: true });
      events.push({ type: "tool_call_start", id, name });
    });
  }
  return events;
}

function toolEndEvents(state: StepState): ProviderEvent[] {
  const events: ProviderEvent[] = [];
  for (const call of orderedToolCalls(state)) {
    if (!call.started) continue;
    events.push({ type: "tool_call_end", id: call.id, name: call.name, arguments: call.arguments });
  }
  return events;
}

function isCompleteJson(text: string): boolean {
  if (text.length === 0) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads an SSE or JSON response body. SSE frames are framed by blank lines, but
 * a complete `data:` payload is also flushed when the next frame arrives without
 * a blank separator, so a sloppy server does not deadlock the loop. Malformed
 * keep-alive payloads are ignored.
 */
async function* readResponse(response: Response, state: StepState): AsyncGenerator<ProviderEvent> {
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("application/json")) {
    const text = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw invalidResponse("Provider returned malformed JSON.");
    }
    for (const event of readCompletion(parsed, state)) yield event;
    for (const event of toolEndEvents(state)) yield event;
    return;
  }

  if (!response.body) throw invalidResponse("Provider response had no body.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let dataLines: string[] = [];
  let finished = false;

  const flushData = (): ProviderEvent[] => {
    if (dataLines.length === 0) return [];
    const payload = dataLines.join("\n");
    dataLines = [];
    const trimmed = payload.trim();
    if (trimmed.length === 0 || trimmed === "[DONE]") return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return []; // keep-alive / comment noise; not fatal
    }
    state.frames += 1;
    return ingestChunk(parsed, state);
  };

  const handleLine = (line: string): ProviderEvent[] => {
    if (line.length === 0) return flushData();
    if (line.startsWith(":")) return [];
    if (!line.startsWith("data:")) return [];
    let value = line.slice(5);
    if (value.startsWith(" ")) value = value.slice(1);

    const events: ProviderEvent[] = [];
    if (dataLines.length > 0) {
      const buffered = dataLines.join("\n").trim();
      if (buffered === "[DONE]" || isCompleteJson(buffered)) events.push(...flushData());
    }
    dataLines.push(value);
    return events;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        for (const event of handleLine(raw.replace(/\r$/, ""))) yield event;
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) {
      for (const event of handleLine(buffer.replace(/\r$/, ""))) yield event;
      buffer = "";
    }
    for (const event of flushData()) yield event;
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
  }

  if (state.frames === 0) throw invalidResponse("Provider stream carried no data frames.");
  if (!state.sawChoice) throw invalidResponse("Provider stream ended without choices[0].");
  for (const event of toolEndEvents(state)) yield event;
}

function finishStep(state: StepState): StepResult {
  return {
    text: state.text,
    toolCalls: orderedToolCalls(state).filter((call) => call.started),
    usage: state.usage,
    model: state.model,
    finishReason: state.finishReason,
  };
}

function mapContentPart(part: ProviderContentPart): Record<string, unknown> {
  if (part.type === "text") return { type: "text", text: part.text };
  return { type: "image_url", image_url: { url: part.imageUrl } };
}

function mapMessage(message: ProviderMessage): OpenAiMessage {
  const content =
    typeof message.content === "string" ? message.content : message.content.map(mapContentPart);
  const mapped: OpenAiMessage = { role: message.role, content };
  if (message.toolCallId !== undefined) mapped.tool_call_id = message.toolCallId;
  if (message.name !== undefined && message.role !== "tool") mapped.name = message.name;
  return mapped;
}

function mapTool(tool: ProviderTool): OpenAiTool {
  return {
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  };
}

function buildMessages(request: ProviderRequest): OpenAiMessage[] {
  // A Question with no authored system prompt sends no system message rather than
  // an empty one (#323).
  const messages: OpenAiMessage[] = [];
  if (request.systemPrompt !== null && request.systemPrompt.trim() !== "") {
    messages.push({ role: "system", content: request.systemPrompt });
  }
  for (const message of request.messages) messages.push(mapMessage(message));
  return messages;
}

function buildRequestBody(
  request: ProviderRequest,
  messages: OpenAiMessage[],
  model: string,
  defaultReasoningEffort: string | undefined,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.topP !== undefined) body.top_p = request.topP;
  if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
  const reasoningEffort = request.reasoningEffort ?? defaultReasoningEffort;
  if (reasoningEffort !== undefined && reasoningEffort.trim().length > 0) {
    body.reasoning_effort = reasoningEffort;
  }
  if (request.tools && request.tools.length > 0) body.tools = request.tools.map(mapTool);
  return body;
}

function clampSteps(requested: number | undefined, configured: number | undefined): number {
  const value = requested ?? configured ?? DEFAULT_MAX_STEPS;
  const finite = Number.isFinite(value) ? Math.floor(value) : DEFAULT_MAX_STEPS;
  return Math.min(Math.max(finite, 1), HARD_MAX_STEPS);
}

function stepLimitError(maxSteps: number): ProviderEvent {
  return {
    type: "error",
    message: `Tool loop reached the maximum of ${maxSteps} model step(s) without a final answer.`,
    code: "step_limit",
    retryable: false,
  };
}

function httpFailure(status: number, detail: string, retryAfter: string | null): ProviderFailure {
  const trimmed = detail.trim();
  const suffix = trimmed.length > 0 ? `: ${trimmed.slice(0, 300)}` : "";
  if (status === 429) {
    return {
      code: "rate_limited",
      message: `Provider rate-limited the request (HTTP 429)${suffix}`,
      retryable: true,
      status,
      retryAfter,
    };
  }
  return {
    code: "http_error",
    message: `Provider returned HTTP ${status}${suffix}`,
    retryable: status >= 500,
    status,
    retryAfter,
  };
}

function classifyTransportError(
  error: unknown,
  aborted: boolean,
  timeoutMs: number,
  phase: "request" | "stream",
): ProviderFailure {
  if (aborted || isAbortError(error)) {
    return {
      code: "timeout",
      message: `Provider ${phase} timed out after ${timeoutMs}ms.`,
      retryable: true,
    };
  }
  if (error instanceof ProviderFailureError) return error.failure;
  return {
    code: "network",
    message:
      phase === "request"
        ? `Provider request failed before a response: ${errorMessage(error)}`
        : `Provider stream failed: ${errorMessage(error)}`,
    retryable: true,
  };
}

/**
 * Builds an OpenAI-compatible provider.
 *
 * Normal behaviour: streams `token`/`tool_call_*`/`tool_result` events and ends
 * with exactly one `done`. Failures end with exactly one `error`: retryable
 * failures are retried up to `maxRetries` with exponential backoff and logged,
 * but only before any output for that model step has been relayed, so a retry
 * never duplicates text. The tool loop stops deterministically at `maxSteps`
 * (default 8, hard cap 16) with `step_limit`, and a thrown executor becomes a
 * failed `tool_result` fed back to the model instead of crashing the stream.
 */
export function createOpenAiCompatibleProvider(options: OpenAiCompatibleOptions): Provider {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const url = `${baseUrl}/chat/completions`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const logger = options.logger;
  const executeTool = options.executeTool;

  async function* streamResponse(request: ProviderRequest): AsyncGenerator<ProviderEvent> {
    const model = request.model !== undefined && request.model.trim().length > 0
      ? request.model
      : options.model;
    const maxSteps = clampSteps(request.maxSteps, options.maxSteps);
    const messages = buildMessages(request);
    const totalUsage: ProviderUsage = { input: 0, output: 0, total: 0 };
    let output = "";
    let steps = 0;
    let reportedModel: string | null = null;
    let finishReason: string | null = null;

    for (;;) {
      if (request.signal?.aborted) {
        yield cancelledError();
        return;
      }
      if (steps >= maxSteps) {
        yield stepLimitError(maxSteps);
        return;
      }
      steps += 1;

      let state: StepState | null = null;
      let terminal: ProviderFailure | null = null;
      let triesUsed = 0;

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        triesUsed = attempt + 1;
        const controller = new AbortController();
        const external = request.signal;
        const onExternalAbort = (): void => controller.abort();
        external?.addEventListener("abort", onExternalAbort, { once: true });
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let failure: ProviderFailure | null = null;
        let relayed = false;
        let response: Response | null = null;

        try {
          try {
            response = await fetchImpl(url, {
              method: "POST",
              headers: {
                ...(options.extraHeaders ?? {}),
                "Content-Type": "application/json",
                Authorization: `Bearer ${options.apiKey}`,
              },
              body: JSON.stringify(
                buildRequestBody(request, messages, model, options.reasoningEffort),
              ),
              signal: controller.signal,
            });
          } catch (error) {
            failure = classifyTransportError(error, controller.signal.aborted, timeoutMs, "request");
          }

          if (response !== null && !response.ok) {
            const detail = await response.text().catch(() => "");
            failure = httpFailure(response.status, detail, response.headers.get("retry-after"));
          } else if (response !== null) {
            const candidate = createStepState();
            try {
              for await (const event of readResponse(response, candidate)) {
                relayed = true;
                yield event;
              }
              state = candidate;
            } catch (error) {
              failure = classifyTransportError(error, controller.signal.aborted, timeoutMs, "stream");
            }
          }
        } finally {
          clearTimeout(timer);
          external?.removeEventListener("abort", onExternalAbort);
        }

        // An examinee Stop wins over every transport outcome: yield one cancelled
        // error and close, never retry and never store a partial reply (#108).
        if (external?.aborted) {
          yield cancelledError();
          return;
        }

        if (state !== null) break;
        if (failure === null) {
          failure = {
            code: "invalid_response",
            message: "Provider request failed without a response or an error.",
            retryable: false,
          };
        }

        if (relayed) {
          yield {
            type: "error",
            message: `${failure.message} Output was already relayed, so the step was not retried.`,
            code: failure.code,
            retryable: false,
          };
          return;
        }

        if (failure.retryable && attempt < maxRetries) {
          // Honour a numeric Retry-After (seconds) when the provider sends one;
          // it is a floor under the exponential backoff, capped so a hostile or
          // mistaken header cannot stall a worker indefinitely.
          const retryAfterSeconds = Number(failure.retryAfter ?? "");
          const retryAfterMs =
            Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
              ? Math.min(retryAfterSeconds * 1_000, 30_000)
              : 0;
          const delayMs = Math.max(retryDelayMs * 2 ** attempt, retryAfterMs);
          logger?.warn("provider request retry", {
            attempt: triesUsed,
            maxRetries,
            delayMs,
            code: failure.code,
            status: failure.status,
            retryAfter: failure.retryAfter ?? undefined,
          });
          await sleep(delayMs);
          continue;
        }

        terminal = failure;
        break;
      }

      if (state === null) {
        const failure: ProviderFailure =
          terminal ?? {
            code: "network",
            message: "Provider request failed.",
            retryable: true,
          };
        logger?.error("provider request failed", {
          code: failure.code,
          retryable: failure.retryable,
          attempts: triesUsed,
          status: failure.status,
        });
        yield {
          type: "error",
          message: failure.message,
          code: failure.code,
          retryable: failure.retryable,
        };
        return;
      }

      const step = finishStep(state);
      output += step.text;
      totalUsage.input += step.usage.input;
      totalUsage.output += step.usage.output;
      totalUsage.total += step.usage.total;
      if (step.model !== null) reportedModel = step.model;
      if (step.finishReason !== null) finishReason = step.finishReason;

      logger?.debug("provider step complete", {
        step: steps,
        toolCalls: step.toolCalls.length,
        textLength: step.text.length,
      });

      if (step.toolCalls.length === 0) {
        yield {
          type: "done",
          output,
          usage: totalUsage,
          model: reportedModel ?? model,
          steps,
          finishReason,
        };
        return;
      }

      if (!executeTool) {
        yield {
          type: "error",
          message: "The model requested tool calls but no tool executor is configured.",
          code: "tool_failed",
          retryable: false,
        };
        return;
      }

      if (steps >= maxSteps) {
        yield stepLimitError(maxSteps);
        return;
      }

      messages.push({
        role: "assistant",
        content: step.text.length > 0 ? step.text : null,
        tool_calls: step.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.arguments },
        })),
      });

      for (const call of step.toolCalls) {
        try {
          const rawResult = await executeTool({
            id: call.id,
            name: call.name,
            arguments: call.arguments,
          });
          const result = typeof rawResult === "string" ? rawResult : String(rawResult);
          yield { type: "tool_result", id: call.id, name: call.name, ok: true, result };
          messages.push({ role: "tool", content: result, tool_call_id: call.id });
        } catch (error) {
          const failedMessage = errorMessage(error);
          yield {
            type: "tool_result",
            id: call.id,
            name: call.name,
            ok: false,
            error: failedMessage,
          };
          logger?.warn("provider tool call failed", {
            tool: call.name,
            toolCallId: call.id,
            message: failedMessage,
          });
          messages.push({
            role: "tool",
            content: JSON.stringify({ error: failedMessage }),
            tool_call_id: call.id,
          });
        }
      }
    }
  }

  return { stream: streamResponse };
}
