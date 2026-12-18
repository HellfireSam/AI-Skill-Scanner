/**
 * The one token seam (ADR-0043, amended by ADR-0044).
 *
 * A Harness Profile authors two token numbers: the **Session token limit** and the
 * **Goal token usage**. The limit caps the whole Session — every Turn and every
 * model call, hidden reasoning included — and drives the examinee's ring, warning
 * and exhausted state. The goal is the Token Efficiency scoring target and never
 * blocks anything. Both are resolved here, so configuration, enforcement,
 * scoring, evidence and the examinee surface cannot disagree about which number
 * does what.
 *
 * The provider completion allowance is authored beside the Session limit
 * (ticket #363, amending ADR-0043), with recommended defaults when a document
 * omits it. Pure and framework-free: no database, provider or React imports.
 */

import { HARNESS_LIMIT_DEFAULTS, type HarnessLimits, type TokenUsage } from "./types";

/**
 * The default Session token limit for a new Harness Profile and for a stored
 * document that predates the single-limit shape. 100,000 was the old
 * `maxSessionTokens` default, so a legacy Conversation keeps its effective cap.
 */
export const DEFAULT_SESSION_TOKEN_LIMIT = 100_000;

/**
 * The recommended per-call completion allowance (ticket #363): the most tokens
 * one Agent model call may ask for when the Harness Profile does not author its
 * own. A provider request asks for the smaller of this and the Session tokens
 * that remain, so one call can never promise more than the Session has left.
 */
export const DEFAULT_COMPLETION_ALLOWANCE_TOKENS = HARNESS_LIMIT_DEFAULTS.completionAllowanceTokens;

/**
 * The recommended retry completion allowance (ticket #363): the larger cap one
 * bounded retry may use after a reasoning-only empty reply. The retry only takes
 * effect when this is greater than the first allowance.
 */
export const DEFAULT_RETRY_COMPLETION_ALLOWANCE_TOKENS = HARNESS_LIMIT_DEFAULTS.retryCompletionAllowanceTokens;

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

/**
 * The two resolved token numbers of one Harness Profile (ADR-0044). `goalRecorded`
 * distinguishes an authored goal from the legacy fallback, so a Question with no
 * recorded goal keeps its historic evidence wording as well as its old budget.
 */
export interface ResolvedTokenGoals {
  /** The hard cap: enforcement, the examinee surface and the Overview cell. */
  sessionTokenLimit: number;
  /** The Token Efficiency target. Equal to the limit when none was recorded. */
  goalSessionTokens: number;
  /** True when the Harness Profile records its own Goal token usage. */
  goalRecorded: boolean;
}

/**
 * The machine-readable refusal code for a goal larger than the Session token
 * limit (ADR-0044). Configuration save and the Ready check both use it, so the
 * form, the API and the readiness reason cannot drift apart.
 */
export const GOAL_EXCEEDS_SESSION_LIMIT = "GOAL_EXCEEDS_SESSION_LIMIT";

/** A goal/limit violation: the stable code plus the copy the surfaces print. */
export interface TokenGoalViolation {
  code: typeof GOAL_EXCEEDS_SESSION_LIMIT;
  goalSessionTokens: number;
  sessionTokenLimit: number;
  message: string;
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

/**
 * Resolves the effective Goal token usage in precedence order (ADR-0044): the
 * recorded goal, then the Session token limit, then the safe default. A legacy
 * document or a seeded Question with no goal therefore scores against exactly the
 * number the old single-limit rule used.
 */
export function resolveGoalSessionTokens(recordedGoal: unknown, ...fallbacks: unknown[]): number {
  const recorded = positiveWhole(recordedGoal);
  if (recorded !== null) return recorded;
  for (const fallback of fallbacks) {
    const value = positiveWhole(fallback);
    if (value !== null) return value;
  }
  return DEFAULT_SESSION_TOKEN_LIMIT;
}

/**
 * Resolves both authored token numbers of one Harness Profile. This is the one
 * resolution API every surface reads: the engine snapshots it, scoring consumes
 * it, the Configuration Register prints it and #144's Config View restores it.
 */
export function resolveTokenGoals(
  limits: Pick<HarnessLimits, "maxSessionTokens" | "goalSessionTokens"> | null | undefined,
): ResolvedTokenGoals {
  const sessionTokenLimit = resolveSessionTokenLimit(limits?.maxSessionTokens);
  const recorded = positiveWhole(limits?.goalSessionTokens);
  return {
    sessionTokenLimit,
    goalSessionTokens: resolveGoalSessionTokens(limits?.goalSessionTokens, limits?.maxSessionTokens),
    goalRecorded: recorded !== null,
  };
}

/**
 * True when a recorded goal exceeds the Session token limit. An unreachable
 * target can never be met before the Session is blocked, so both the save path
 * and the Ready check refuse it. Absent/invalid goals never violate: they resolve
 * to the limit.
 */
export function goalTokenLimitViolation(
  goalSessionTokens: unknown,
  sessionTokenLimit: unknown,
): TokenGoalViolation | null {
  const goal = positiveWhole(goalSessionTokens);
  const limit = positiveWhole(sessionTokenLimit);
  if (goal === null || limit === null || goal <= limit) return null;
  return {
    code: GOAL_EXCEEDS_SESSION_LIMIT,
    goalSessionTokens: goal,
    sessionTokenLimit: limit,
    message: `Target token usage (${goal.toLocaleString()}) must not exceed the Session token limit (${limit.toLocaleString()}).`,
  };
}

/** The refusal code for a stored goal larger than the stored limit, or null. */
export function tokenGoalViolationOf(limits: Pick<HarnessLimits, "maxSessionTokens" | "goalSessionTokens">): TokenGoalViolation | null {
  return goalTokenLimitViolation(limits.goalSessionTokens, limits.maxSessionTokens);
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
 * The two resolved completion allowances of one Harness Profile (ticket #363).
 * Authored values win; an absent or invalid value falls back to the recommended
 * default, so a pre-change document resolves to 4,000 / 8,000 without gaining a
 * fingerprint or a configuration version.
 */
export interface ResolvedCompletionAllowances {
  completionAllowanceTokens: number;
  retryCompletionAllowanceTokens: number;
}

/** Resolves the authored completion allowances, falling back to the recommended defaults. */
export function resolveCompletionAllowances(
  limits?: Pick<HarnessLimits, "completionAllowanceTokens" | "retryCompletionAllowanceTokens"> | null,
): ResolvedCompletionAllowances {
  return {
    completionAllowanceTokens:
      positiveWhole(limits?.completionAllowanceTokens) ?? DEFAULT_COMPLETION_ALLOWANCE_TOKENS,
    retryCompletionAllowanceTokens:
      positiveWhole(limits?.retryCompletionAllowanceTokens) ?? DEFAULT_RETRY_COMPLETION_ALLOWANCE_TOKENS,
  };
}

/**
 * The completion budgets for one model call (ticket #363, amending ADR-0043).
 * `initial` is the smaller of the authored completion allowance and the Session
 * tokens that remain; `retry` is the smaller of the authored retry allowance and
 * the remaining Session budget — or null when there is no headroom above
 * `initial` (including when the retry allowance is not greater than the first
 * allowance).
 *
 * With no configured limit (a Multiple Choice Question never runs the harness, and
 * a direct harness call in a contract test may omit it) the allowances stand alone.
 */
export function resolveCompletionBudgets(
  limit: number | null | undefined,
  used: number,
  limits?: Pick<HarnessLimits, "completionAllowanceTokens" | "retryCompletionAllowanceTokens"> | null,
): { initial: number; retry: number | null } {
  const allowances = resolveCompletionAllowances(limits);
  const safeLimit = positiveWhole(limit);
  if (safeLimit === null) {
    return {
      initial: allowances.completionAllowanceTokens,
      retry:
        allowances.retryCompletionAllowanceTokens > allowances.completionAllowanceTokens
          ? allowances.retryCompletionAllowanceTokens
          : null,
    };
  }
  const safeUsed = Number.isFinite(used) && used > 0 ? Math.round(used) : 0;
  const remaining = Math.max(0, safeLimit - safeUsed);
  const initial = Math.max(1, Math.min(allowances.completionAllowanceTokens, remaining));
  if (remaining <= initial) return { initial, retry: null };
  const retry = Math.max(initial, Math.min(allowances.retryCompletionAllowanceTokens, remaining));
  return { initial, retry: retry > initial ? retry : null };
}
