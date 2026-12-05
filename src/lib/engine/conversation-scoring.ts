/**
 * Conversation scoring (ADR-0036, #58): the judged Active Path plus the declared
 * Submission, scored through the product's existing arithmetic.
 *
 * Pure and framework-free: the engine supplies the verdicts, the pinned
 * instrument and the computed measurements; this module turns them into the same
 * `EvaluationResult` every other Question Type stores, so analytics, the Evidence
 * Plate and the Employee View read one shape. It never calls a model.
 *
 * A field the task did not occasion is **not elicited**: it carries no score and
 * is excluded from its dimension aggregate (never scored zero). The five
 * dimensions reuse the existing curves, so no new score scheme is introduced.
 */

import {
  aggregateFields,
  bandOf,
  dimensionEntry,
  executionTimeScore,
  fieldScore,
  timeSpentScore,
  tokenEfficiencyScore,
  weightedTotalFrom,
} from "../scoring";
import {
  CONVERSATION_DIMENSION_LABELS,
  type ConversationJudgeIdentity,
  type EvaluationResult,
  type FieldJudgement,
  type FieldResult,
  type QuestionRecord,
  type TokenUsage,
} from "../types";
import type { SessionSnapshot, TurnSnapshot } from "./types";

export interface ConversationVerdict extends Omit<FieldJudgement, "evidence"> {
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
  question: QuestionRecord,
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
    evidence: verdict?.quote ?? verdict?.elicitReason ?? verdict?.evidence ?? "No evidence returned.",
    score: null,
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
  // The judge sees field wording; the stored result keeps the pinned description.
  void question;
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
    const result = conversationFieldResult(question, field, verdicts[field.key], warnings);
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
  /** Session wall-clock duration in milliseconds. */
  timeSpentMs: number;
  tokenBudget: number;
  executionBudgetMs: number;
  now: string;
  /** The judge identity that judged this Attempt (ADR-0036, #57). */
  judge?: ConversationJudgeIdentity | null;
}

function averageAgreement(fields: FieldResult[]): number | null {
  const judged = fields.filter((field) => field.agreement !== undefined);
  if (judged.length === 0) return null;
  return (
    Math.round((judged.reduce((sum, field) => sum + (field.agreement ?? 0), 0) / judged.length) * 100) / 100
  );
}

/**
 * Builds the stored `EvaluationResult` for a scored Conversation Attempt: the two
 * judged dimensions (Deliverable from the Submission, Conversation from the
 * Active Path) plus the three engine-computed dimensions, the Weighted Total and
 * the Band.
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
  const tokenAggregate = tokenEfficiencyScore(tokens, args.tokenBudget);
  const timeAggregate = timeSpentScore(args.timeSpentMs, question.timeLimitSeconds);
  const executionAggregate = executionTimeScore(agentDurationMs, args.executionBudgetMs);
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
    dimensionEntry("time_spent", weights.time_spent, timeAggregate.score, timeAggregate.basis, CONVERSATION_DIMENSION_LABELS.time_spent),
    dimensionEntry(
      "execution_time",
      weights.execution_time,
      executionAggregate.score,
      executionAggregate.basis,
      CONVERSATION_DIMENSION_LABELS.execution_time,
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
    band: bandOf(weightedTotal),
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
