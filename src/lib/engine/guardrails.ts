/**
 * Guardrail chain.
 *
 * Every model call and Turn passes a pre-call chain whose verdicts are recorded
 * as `guardrail_verdict` events (architecture doc §14). The pilot scope is caps —
 * the one Session token limit, the output and file limits — enforced engine-side,
 * not in the UI. There is no authored Turn cap or per-Turn token cap (ADR-0043):
 * a Conversation runs until its Session token limit is spent. The post-call
 * output cap and the file caps are checked by the engine at the same seam (see
 * `outputCapVerdict` and the upload pipeline).
 */

import type { QuestionRecord } from "../types";
import { sessionTokenUsage } from "../session-limits";
import { totalSessionTokens } from "./conversation";
import type { GuardrailOutcome, SessionSnapshot, SubmitTurnInput, TurnSnapshot } from "./types";

export type { GuardrailOutcome } from "./types";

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
}

export interface GuardrailRule {
  name: string;
  check(context: GuardrailContext): GuardrailVerdict;
}

/**
 * Open-Ended Prompt and Multiple Choice are inherently single-Turn Question
 * Types; the cap is a property of the type, not an authored number. Conversation
 * has no Turn cap at all: it runs until the Session token limit is spent
 * (ADR-0043). The rule name and wording stay stable so stored evidence from the
 * other Question Types keeps its frozen shape.
 */
export const turnCapGuardrail: GuardrailRule = {
  name: "turn_cap",
  check: ({ turns }) => {
    if (turns.length >= 1) {
      return {
        rule: "turn_cap",
        outcome: "block",
        reason: `This Question accepts 1 turn; this Session already has ${turns.length}.`,
      };
    }
    return {
      rule: "turn_cap",
      outcome: "allow",
      reason: "Turn 1 of 1 is within the cap.",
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
 * Conversation Session-token cap: blocks the next Turn once the Session has
 * consumed its one token limit, and warns from 80% so the examinee can wrap up
 * instead of hitting a wall. Counting includes displaced branches because those
 * model calls were really paid for. It also blocks a Turn that would take the
 * Session past the limit after its model call, so the spend is recorded but the
 * cap is never silently exceeded.
 */
export const sessionTokenCapGuardrail: GuardrailRule = {
  name: "session_token_cap",
  check: ({ question, session, turns }) => {
    if (question.type !== "conversation") {
      return { rule: "session_token_cap", outcome: "allow", reason: "No Session token limit applies." };
    }
    const limit = session.tokenBudget ?? 0;
    if (limit <= 0) {
      return { rule: "session_token_cap", outcome: "allow", reason: "No Session token limit configured." };
    }
    const used = totalSessionTokens(turns).total;
    if (used >= limit) return sessionTokenExhaustedVerdict(limit, used);
    const warning = sessionTokenWarning(used, limit);
    if (warning) return warning;
    return {
      rule: "session_token_cap",
      outcome: "allow",
      reason: `${used.toLocaleString()} of ${limit.toLocaleString()} Session tokens used.`,
    };
  },
};

/** The 80%-of-limit warning, shared by the pre-call chain and the post-Turn check. */
export function sessionTokenWarning(used: number, limit: number): GuardrailVerdict | null {
  if (limit <= 0 || sessionTokenUsage(used, limit).status !== "warning") return null;
  return {
    rule: "session_token_cap",
    outcome: "warn",
    reason: `This Conversation has used ${used.toLocaleString()} of its ${limit.toLocaleString()} Session token limit; wrap up soon.`,
  };
}

/** The exhausted-limit block: the examinee is told to finish and submit what they have. */
export function sessionTokenExhaustedVerdict(limit: number, used: number): GuardrailVerdict {
  return {
    rule: "session_token_cap",
    outcome: "block",
    reason: `This Conversation has reached its ${limit.toLocaleString()}-token Session limit (${used.toLocaleString()} used). Finish the Session and submit what you have.`,
  };
}

/**
 * The post-call overflow block: the Turn's own model spend would carry the
 * Session past its limit. The Turn is discarded and refused, but the spend it
 * made is recorded so cost never vanishes from the usage report or evidence.
 */
export function sessionTokenOverflowVerdict(limit: number, usedAfter: number): GuardrailVerdict {
  return {
    rule: "session_token_cap",
    outcome: "block",
    reason: `This Turn would pass the Conversation's ${limit.toLocaleString()}-token Session limit (${usedAfter.toLocaleString()} used). Finish the Session and submit what you have.`,
  };
}

/**
 * The chain for a Question type. The Session-token cap is Conversation-only; the
 * single-Turn types keep the frozen `turn_cap` verdicts they emitted before
 * Conversation existed, and Conversation has no Turn cap at all (ADR-0043).
 */
export function guardrailChainFor(question: QuestionRecord): GuardrailRule[] {
  return question.type === "conversation"
    ? [sessionActiveGuardrail, sessionTokenCapGuardrail]
    : [sessionActiveGuardrail, turnCapGuardrail];
}

export function runGuardrailChain(rules: GuardrailRule[], context: GuardrailContext): GuardrailVerdict[] {
  return rules.map((rule) => rule.check(context));
}

export function firstBlockingVerdict(verdicts: GuardrailVerdict[]): GuardrailVerdict | null {
  return verdicts.find((verdict) => verdict.outcome === "block") ?? null;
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
