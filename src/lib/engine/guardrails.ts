/**
 * Guardrail chain skeleton.
 *
 * Every model call and Turn passes a pre-call chain whose verdicts are recorded
 * as `guardrail_verdict` events (architecture doc §14). The pilot scope is caps —
 * turn/token/session limits — enforced engine-side, not in the UI. This module
 * provides the chain and the Turn-cap rule; token and rate limits arrive with
 * the tickets that need them, through the same seam.
 */

import type { QuestionRecord } from "../types";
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

export const defaultGuardrailChain: GuardrailRule[] = [sessionActiveGuardrail, turnCapGuardrail];

export function runGuardrailChain(rules: GuardrailRule[], context: GuardrailContext): GuardrailVerdict[] {
  return rules.map((rule) => rule.check(context));
}

export function firstBlockingVerdict(verdicts: GuardrailVerdict[]): GuardrailVerdict | null {
  return verdicts.find((verdict) => verdict.outcome === "block") ?? null;
}
