/**
 * Guardrail chain.
 *
 * Every model call and Turn passes a pre-call chain whose verdicts are recorded
 * as `guardrail_verdict` events (architecture doc §14). The pilot scope is caps —
 * turn, token, output and file limits — enforced engine-side, not in the UI.
 * The post-call output cap and the file caps are checked by the engine at the
 * same seam (see `outputCapVerdict` and the upload pipeline).
 */

import type { QuestionRecord } from "../types";
import { totalSessionTokens } from "./conversation";
import type { SessionSnapshot, SubmitTurnInput, TurnSnapshot } from "./types";

export type GuardrailOutcome = "allow" | "warn" | "throttle" | "block";

export interface GuardrailVerdict {
  rule: string;
  outcome: GuardrailOutcome;
  reason: string;
}

export interface GuardrailContext {
  question: QuestionRecord;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  input: SubmitTurnInput;
  maxTurns: number;
}

export interface GuardrailRule {
  name: string;
  check(context: GuardrailContext): GuardrailVerdict;
}

export const turnCapGuardrail: GuardrailRule = {
  name: "turn_cap",
  check: ({ turns, maxTurns }) => {
    if (turns.length >= maxTurns) {
      return {
        rule: "turn_cap",
        outcome: "block",
        reason: `This Question accepts ${maxTurns} turn${maxTurns === 1 ? "" : "s"}; this Session already has ${turns.length}.`,
      };
    }
    return {
      rule: "turn_cap",
      outcome: "allow",
      reason: `Turn ${turns.length + 1} of ${maxTurns} is within the cap.`,
    };
  },
};

export const sessionActiveGuardrail: GuardrailRule = {
  name: "session_active",
  check: ({ session }) =>
    session.status === "active"
      ? { rule: "session_active", outcome: "allow", reason: "The Session is active." }
      : { rule: "session_active", outcome: "block", reason: `The Session is ${session.status}.` },
};

/**
 * Conversation session-token cap: blocks the next Turn once the Session has
 * consumed its Harness Profile budget, and warns from 80% so the examinee can
 * wrap up instead of hitting a wall. Counting includes displaced branches
 * because those model calls were really paid for.
 */
export const sessionTokenCapGuardrail: GuardrailRule = {
  name: "session_token_cap",
  check: ({ question, session, turns }) => {
    if (question.type !== "conversation") {
      return { rule: "session_token_cap", outcome: "allow", reason: "No Session token cap applies." };
    }
    const budget = session.tokenBudget ?? 0;
    if (budget <= 0) {
      return { rule: "session_token_cap", outcome: "allow", reason: "No Session token budget configured." };
    }
    const used = totalSessionTokens(turns).total;
    if (used >= budget) {
      return {
        rule: "session_token_cap",
        outcome: "block",
        reason: `This Conversation has reached its ${budget.toLocaleString()} token limit. Finish the Session and submit what you have.`,
      };
    }
    const warning = sessionTokenWarning(used, budget);
    if (warning) return warning;
    return {
      rule: "session_token_cap",
      outcome: "allow",
      reason: `${used.toLocaleString()} of ${budget.toLocaleString()} tokens used.`,
    };
  },
};

/**
 * The 80%-of-budget warning, shared by the pre-call chain and the post-Turn
 * check so the threshold and wording cannot diverge.
 */
export function sessionTokenWarning(used: number, budget: number): GuardrailVerdict | null {
  if (budget <= 0 || used < budget * 0.8 || used >= budget) return null;
  return {
    rule: "session_token_cap",
    outcome: "warn",
    reason: `This Conversation has used ${used.toLocaleString()} of its ${budget.toLocaleString()} token budget; wrap up soon.`,
  };
}

/**
 * The chain for a Question type. The session-token cap is Conversation-only, so
 * Multiple Choice and Open-Ended Prompt Sessions keep exactly the verdicts they
 * emitted before Conversation existed (their Event logs are part of the frozen
 * evidence contract).
 */
export function guardrailChainFor(question: QuestionRecord): GuardrailRule[] {
  const base = [sessionActiveGuardrail, turnCapGuardrail];
  return question.type === "conversation" ? [...base, sessionTokenCapGuardrail] : base;
}

export function runGuardrailChain(rules: GuardrailRule[], context: GuardrailContext): GuardrailVerdict[] {
  return rules.map((rule) => rule.check(context));
}

export function firstBlockingVerdict(verdicts: GuardrailVerdict[]): GuardrailVerdict | null {
  return verdicts.find((verdict) => verdict.outcome === "block") ?? null;
}

/** Post-call per-Turn output-token cap (Conversation only). */
export function turnTokenCapVerdict(maxTokensPerTurn: number, tokens: { output: number; total: number }): GuardrailVerdict {
  if (tokens.output > maxTokensPerTurn) {
    return {
      rule: "token_per_turn",
      outcome: "block",
      reason: `The Agent Under Test produced ${tokens.output.toLocaleString()} output tokens, above the ${maxTokensPerTurn.toLocaleString()}-token per-Turn limit. Try a narrower request.`,
    };
  }
  return {
    rule: "token_per_turn",
    outcome: "allow",
    reason: `${tokens.output.toLocaleString()} of ${maxTokensPerTurn.toLocaleString()} per-Turn output tokens used.`,
  };
}

/** Post-call per-Turn output cap (Conversation only). */
export function outputCapVerdict(maxOutputChars: number, output: string): GuardrailVerdict {
  if (output.length > maxOutputChars) {
    return {
      rule: "output_cap",
      outcome: "block",
      reason: `The Agent Under Test returned ${output.length.toLocaleString()} characters, above the ${maxOutputChars.toLocaleString()}-character limit for one Turn. Try a narrower request.`,
    };
  }
  return {
    rule: "output_cap",
    outcome: "allow",
    reason: `${output.length.toLocaleString()} of ${maxOutputChars.toLocaleString()} output characters used.`,
  };
}
