/**
 * Conversation scoring (ADR-0036, #58): the judged Active Path plus the declared
 * Submission, scored through the product's existing arithmetic.
 *
 * Pure and framework-free: the engine supplies the verdicts, the pinned
 * instrument and the computed measurements; this module turns them into the same
 * `EvaluationResult` every other Question Type stores, so analytics, the Session
 * report and the Employee View read one shape. It never calls a model.
 *
 * A field the task did not occasion is **not elicited**: it carries no score and
 * is excluded from its dimension aggregate (never scored zero). The three
 * dimensions reuse the existing curves (ADR-0041), so no new score scheme is
 * introduced; session duration and agent latency stay operational evidence.
 */

import {
  aggregateFields,
  dimensionEntry,
  fieldScore,
  NO_EVIDENCE_TEXT,
  tokenEfficiencyScore,
  weightedTotalFrom,
} from "../scoring";
import type { TokenEfficiencyTarget } from "../scoring";
import {
  copyFieldCommentary,
  CONVERSATION_DIMENSION_LABELS,
  type ConversationJudgeIdentity,
  type EvaluationResult,
  type FieldCommentary,
  type FieldJudgement,
  type FieldResult,
  type QuestionRecord,
  type TokenUsage,
} from "../types";
import type { SessionSnapshot, TurnSnapshot } from "./types";

export interface ConversationVerdict extends Omit<FieldJudgement, "evidence">, FieldCommentary {
  /** Free-text evidence when the judge supplied it (quote/reason preferred). */
  evidence?: string;
  elicited: boolean;
  elicitReason?: string;
  turnId?: number;
  quote?: string;
  agreement?: number;
}

export interface ConversationScoringTurn {
  id: number;
  tokensTotal: number;
  agentDurationMs: number | null;
}

/** One configured field's stored evidence; a missing verdict is a warning, not a zero. */
export function conversationFieldResult(
  field: QuestionRecord["fields"][number],
  verdict: ConversationVerdict | undefined,
  warnings: string[],
): FieldResult {
  const base: FieldResult = {
    key: field.key,
    label: field.label,
    description: field.description,
    dimension: field.dimension,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    value: verdict?.value ?? null,
    // Prompt verdicts are anchored to the examinee's verbatim words; Deliverable
    // verdicts carry the judge's Submission evidence note instead (ticket #88).
    evidence: verdict?.quote ?? verdict?.evidence ?? verdict?.elicitReason ?? NO_EVIDENCE_TEXT,
    score: null,
    ...(field.behaviour ? { behaviour: field.behaviour } : {}),
  };
  if (!verdict) {
    warnings.push(`No judgement returned for Conversation field "${field.label}" (${field.key}).`);
    return { ...base, value: null, score: null };
  }
  const elicited = verdict.elicited === true;
  const result: FieldResult = {
    ...base,
    value: verdict.value,
    elicited,
    score: elicited ? fieldScore(field, verdict.value) : null,
  };
  if (!elicited) {
    result.elicitReason = verdict.elicitReason ?? "The task did not occasion this behaviour.";
  }
  if (verdict.turnId !== undefined) result.turnId = verdict.turnId;
  if (verdict.quote !== undefined) result.quote = verdict.quote;
  if (verdict.agreement !== undefined) result.agreement = verdict.agreement;
  // v4 per-field commentary (#176) is stored verbatim so the Session report can
  // render it; a historical verdict simply has none, and nothing is invented.
  copyFieldCommentary(verdict, result);
  return result;
}

export function buildConversationFieldResults(
  question: QuestionRecord,
  verdicts: Record<string, ConversationVerdict>,
  warnings: string[],
): { output: FieldResult[]; prompt: FieldResult[] } {
  const output: FieldResult[] = [];
  const prompt: FieldResult[] = [];
  for (const field of question.fields) {
    const result = conversationFieldResult(field, verdicts[field.key], warnings);
    if (field.dimension === "output") output.push(result);
    else prompt.push(result);
  }
  return { output, prompt };
}

export interface ScoreConversationAttemptArgs {
  question: QuestionRecord;
  session: Pick<SessionSnapshot, "startedAt" | "modelId" | "origin">;
  turns: ConversationScoringTurn[];
  verdicts: Record<string, ConversationVerdict>;
  /** Judge-client warnings (missing fields, ignored extras) to store with the result. */
  judgeWarnings?: string[];
  judgeDurationMs?: number;
  /** Session wall-clock duration in milliseconds (operational evidence, not scored). */
  timeSpentMs: number;
  /** The resolved Goal token usage: the Token Efficiency scoring budget (ADR-0044). */
  tokenBudget: number;
  /** The two-number target, so the stored basis names the goal when one was authored. */
  tokenTarget?: TokenEfficiencyTarget;
  now: string;
  /** The judge identity that judged this Attempt (ADR-0036, #57). */
  judge?: ConversationJudgeIdentity | null;
}

/**
 * Builds the stored `EvaluationResult` for a scored Conversation Attempt: the two
 * judged dimensions (Deliverable from the Submission, Conversation from the
 * Active Path) plus Token Efficiency and the Weighted Total (ADR-0041).
 */
export function scoreConversationAttempt(args: ScoreConversationAttemptArgs): EvaluationResult {
  const { question, session, turns, verdicts, now } = args;
  const warnings = [...(args.judgeWarnings ?? [])];
  const fields = buildConversationFieldResults(question, verdicts, warnings);
  const weights = question.dimensionWeights;
  const tokens: TokenUsage = {
    input: 0,
    output: 0,
    total: turns.reduce((sum, turn) => sum + (turn.tokensTotal ?? 0), 0),
  };
  const agentDurationMs = turns.reduce((sum, turn) => sum + (turn.agentDurationMs ?? 0), 0);
  const outputAggregate = aggregateFields(fields.output, "output");
  const promptAggregate = aggregateFields(fields.prompt, "prompt");
  const tokenAggregate = tokenEfficiencyScore(tokens, args.tokenBudget, args.tokenTarget);
  const dimensions = [
    dimensionEntry("output", weights.output, outputAggregate.score, outputAggregate.basis, CONVERSATION_DIMENSION_LABELS.output),
    dimensionEntry("prompt", weights.prompt, promptAggregate.score, promptAggregate.basis, CONVERSATION_DIMENSION_LABELS.prompt),
    dimensionEntry(
      "token_efficiency",
      weights.token_efficiency,
      tokenAggregate.score,
      tokenAggregate.basis,
      CONVERSATION_DIMENSION_LABELS.token_efficiency,
    ),
  ];
  const weightedTotal = weightedTotalFrom(dimensions);
  const judgedAgreements = Object.values(verdicts)
    .map((verdict) => verdict.agreement)
    .filter((agreement): agreement is number => typeof agreement === "number");
  const judge = args.judge
    ? {
        ...args.judge,
        agreement:
          args.judge.agreement ??
          (judgedAgreements.length === 0
            ? null
            : Math.round((judgedAgreements.reduce((sum, value) => sum + value, 0) / judgedAgreements.length) * 100) / 100),
      }
    : null;
  return {
    questionKey: question.key,
    questionTitle: question.title,
    type: "conversation",
    prompt: null,
    agentOutput: null,
    model: session.modelId,
    tokens,
    agentDurationMs,
    judgeDurationMs: args.judgeDurationMs ?? null,
    timeSpentMs: args.timeSpentMs,
    timeLimitSeconds: question.timeLimitSeconds,
    dimensions,
    weightedTotal,
    fieldResults: fields.output,
    promptFieldResults: fields.prompt,
    mc: null,
    warnings,
    preview: session.origin === "preview",
    evaluatedAt: now,
    judge,
  };
}

/** The Session wall-clock duration, clamped at zero. */
export function conversationTimeSpentMs(startedAt: string, endedAt: string): number {
  const started = new Date(startedAt).getTime();
  const ended = new Date(endedAt).getTime();
  if (!Number.isFinite(started) || !Number.isFinite(ended)) return 0;
  return Math.max(0, ended - started);
}

/** Turns shaped for scoring: every recorded Turn (tokens/latency include displaced branches). */
export function conversationScoringTurns(turns: TurnSnapshot[]): ConversationScoringTurn[] {
  return turns.map((turn) => ({
    id: turn.id,
    tokensTotal: turn.tokensTotal,
    agentDurationMs: turn.agentDurationMs,
  }));
}
