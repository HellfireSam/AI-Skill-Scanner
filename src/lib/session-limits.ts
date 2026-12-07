/**
 * The one token seam (ADR-0043).
 *
 * A Harness Profile authors exactly one token number: the **Session token limit**.
 * It caps the whole Session — every Turn and every model call, hidden reasoning
 * included — and it is also the Token Efficiency scoring budget. The provider
 * completion cap is an internal detail derived here, never authored, and the
 * examinee surface derives its used/limit state here too, so configuration,
 * enforcement, scoring, evidence and the chat header cannot disagree.
 *
 * Pure and framework-free: no database, provider or React imports.
 */

import type { TokenUsage } from "./types";

/**
 * The default Session token limit for a new Harness Profile and for a stored
 * document that predates the single-limit shape. 100,000 was the old
 * `maxSessionTokens` default, so a legacy Conversation keeps its effective cap.
 */
export const DEFAULT_SESSION_TOKEN_LIMIT = 100_000;

/**
 * The internal per-call completion allowance. It is not authored: a provider
 * request asks for the smaller of this allowance and the Session tokens that
 * remain, so one call can never promise more than the Session has left. 4,000
 * matches the ADR-0038 default completion budget (headroom for hidden reasoning
 * plus a visible reply), so recorded provider fixtures keep their request shape.
 */
export const PROVIDER_COMPLETION_ALLOWANCE = 4_000;

/**
 * The bounded empty-reply retry's internal allowance (ADR-0038). A reasoning-only
 * empty reply that exhausted the first allowance is retried once at the larger of
 * this and the remaining Session budget. 8,000 is DeepSeek's maximum output value,
 * so the retry never asks the provider for more than it accepts.
 */
export const PROVIDER_RETRY_ALLOWANCE = 8_000;

/** Fraction of the limit at which the examinee is warned to wrap up. */
export const SESSION_TOKEN_WARNING_RATIO = 0.8;

export type SessionTokenStatus = "ok" | "warning" | "exhausted";

/** The resolved token state of one Session, for the header, details and guardrails. */
export interface SessionTokenUsage {
  used: number;
  /** Null when the Question has no Harness Profile (Multiple Choice). */
  limit: number | null;
  remaining: number | null;
  /** Used / limit, 0 when unconfigured. */
  ratio: number;
  status: SessionTokenStatus;
}

/** Coerces one candidate into a positive whole number, or null. */
function positiveWhole(value: unknown): number | null {
  const numeric = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return Math.round(numeric);
}

/**
 * Resolves the effective Session token limit from the candidate values in
 * precedence order. A missing or invalid value falls through to the next
 * candidate; the last candidate is the default. Legacy documents therefore keep
 * parsing — a pre-change document that only carried a separate scoring "Token
 * budget" still resolves to a real limit instead of a silent NaN.
 */
export function resolveSessionTokenLimit(...candidates: unknown[]): number {
  for (const candidate of candidates) {
    const value = positiveWhole(candidate);
    if (value !== null) return value;
  }
  return DEFAULT_SESSION_TOKEN_LIMIT;
}

/** Token usage of one Session: recorded Turn tokens against the effective limit. */
export function sessionTokenUsage(used: number, limit: number | null | undefined): SessionTokenUsage {
  const safeUsed = Number.isFinite(used) && used > 0 ? Math.round(used) : 0;
  const safeLimit = positiveWhole(limit);
  if (safeLimit === null) {
    return { used: safeUsed, limit: null, remaining: null, ratio: 0, status: "ok" };
  }
  const remaining = Math.max(0, safeLimit - safeUsed);
  const ratio = safeUsed / safeLimit;
  const status: SessionTokenStatus = remaining === 0 ? "exhausted" : ratio >= SESSION_TOKEN_WARNING_RATIO ? "warning" : "ok";
  return { used: safeUsed, limit: safeLimit, remaining, ratio, status };
}

/** Sums recorded Turn token usage (Callers pass the Session's Turn rows/read model). */
export function addTokenUsage(total: TokenUsage, tokens: TokenUsage | null | undefined): TokenUsage {
  if (!tokens) return total;
  return {
    input: total.input + (Number.isFinite(tokens.input) ? tokens.input : 0),
    output: total.output + (Number.isFinite(tokens.output) ? tokens.output : 0),
    total: total.total + (Number.isFinite(tokens.total) ? tokens.total : 0),
  };
}

/**
 * The internal completion budgets for one model call. `initial` is the smaller of
 * the internal allowance and the Session tokens that remain; `retry` is the larger
 * bounded allowance the harness may use once for a reasoning-only empty reply
 * (ADR-0038), or null when there is no headroom above `initial`.
 *
 * With no configured limit (a Multiple Choice Question never runs the harness, and
 * a direct harness call in a contract test may omit it) the allowance stands alone.
 */
export function resolveCompletionBudgets(
  limit: number | null | undefined,
  used: number,
): { initial: number; retry: number | null } {
  const safeLimit = positiveWhole(limit);
  if (safeLimit === null) {
    return { initial: PROVIDER_COMPLETION_ALLOWANCE, retry: PROVIDER_RETRY_ALLOWANCE };
  }
  const safeUsed = Number.isFinite(used) && used > 0 ? Math.round(used) : 0;
  const remaining = Math.max(0, safeLimit - safeUsed);
  const initial = Math.max(1, Math.min(PROVIDER_COMPLETION_ALLOWANCE, remaining));
  if (remaining <= initial) return { initial, retry: null };
  const retry = Math.max(initial, Math.min(PROVIDER_RETRY_ALLOWANCE, remaining));
  return { initial, retry: retry > initial ? retry : null };
}
