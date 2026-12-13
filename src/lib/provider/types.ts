/**
 * Provider-neutral types for the session engine's model adapter.
 *
 * The engine builds a `ProviderRequest` (system prompt, turn path, attachments,
 * tools, settings) and consumes a normalized `ProviderEvent` stream. Nothing in
 * this module knows about a specific vendor, Next.js or the database.
 */

import type { TokenUsage } from "../types";

export type ProviderRole = "system" | "user" | "assistant" | "tool";

export type ProviderContentPart =
  | { type: "text"; text: string }
  // Images map to the provider format now as the Phase 4 files-in seam; the
  // `imagesIn` capability stays off for the pilot.
  | { type: "image_url"; imageUrl: string };

export type ProviderMessageContent = string | ProviderContentPart[];

export interface ProviderMessage {
  role: ProviderRole;
  content: ProviderMessageContent;
  /** Correlates a `tool` message with the assistant tool call it answers. */
  toolCallId?: string;
  name?: string;
}

/** One user/assistant chat-history message (no system or tool roles). */
export interface ConversationMessage {
  role: "user" | "assistant";
  content: ProviderMessageContent;
}

export interface ProviderTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ProviderRequest {
  /**
   * Prepended as the first `system` message on every model call, or `null` when
   * the Question authors no system prompt (the agent runs with its own default
   * behaviour — no empty system message is sent; T-R1-273 #323).
   */
  systemPrompt: string | null;
  messages: ProviderMessage[];
  /** Overrides the adapter's configured default model. */
  model?: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  /**
   * Reasoning/thinking effort for models that expose one (DeepSeek's
   * `reasoning_effort`). Reasoning tokens count against `maxTokens`, so leaving
   * this unset on a reasoning model can let hidden reasoning consume the whole
   * budget before any visible reply is written. The Harness Profile supplies it.
   */
  reasoningEffort?: string;
  tools?: ProviderTool[];
  /** Maximum model calls when the tool loop is active. Clamped by the adapter. */
  maxSteps?: number;
  /**
   * Cancels the pending model run (#108). The examinee's Stop control fires it;
   * the adapter surfaces one non-retryable `cancelled` error and closes the stream.
   */
  signal?: AbortSignal;
}

/** Sampling settings a harness profile can carry for a provider. */
export interface ProviderSettings {
  model: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
}

/**
 * Token accounting plus the Provider-reported cost when the Provider returns one
 * (ADR-0034). Most Providers report tokens only; OpenRouter-style Providers can
 * return a cost, which takes precedence over the catalog price.
 */
export interface ProviderUsage extends TokenUsage {
  cost?: { amount: number; currency: string };
}

export type ProviderErrorCode =
  | "timeout"
  | "rate_limited"
  | "http_error"
  | "network"
  | "invalid_response"
  | "tool_failed"
  | "fixture_missing"
  | "step_limit"
  | "cancelled";

export type ProviderEvent =
  /** A streamed assistant text delta. */
  | { type: "token"; text: string }
  /** A tool call has started; `id`/`name` are known. */
  | { type: "tool_call_start"; id: string; name: string }
  /** Arguments are complete; `arguments` is the raw JSON text as received. */
  | { type: "tool_call_end"; id: string; name: string; arguments: string }
  /** The adapter executed a tool call and is feeding the result back to the model. */
  | { type: "tool_result"; id: string; name: string; ok: boolean; result?: string; error?: string }
  | {
      type: "done";
      output: string;
      usage: ProviderUsage;
      model: string;
      steps: number;
      finishReason: string | null;
    }
  | { type: "error"; message: string; code: ProviderErrorCode; retryable: boolean };

export interface Provider {
  stream(request: ProviderRequest): AsyncIterable<ProviderEvent>;
}

/** Executes one tool call; the returned string is fed back to the model. */
export type ToolExecutor = (call: { id: string; name: string; arguments: string }) => Promise<string>;
