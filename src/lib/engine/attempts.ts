/**
 * Attempt projection values built from a finalized Session.
 *
 * Kept out of the lifecycle facade so the engine owns *when* an Attempt is
 * created while this module owns *what an Attempt stores*: the frozen rubric
 * snapshot, the answer-key selection and the eight stored score columns.
 */

import type { attempts } from "../db/schema";
import { orderingAnswerKeyIds } from "../ordering";
import { DEFAULT_EGRESS_POLICY, DEFAULT_GUARDRAIL_POLICY, isAnswerKeyQuestionType } from "../types";
import type { UsageTotals } from "../cost";
import type { Dimension, EgressPolicy, EvaluationResult, QuestionRecord, RubricField } from "../types";
import type { SessionSnapshot, TurnSnapshot } from "./types";

/** The Session's pinned governed-egress enablement (ADR-0037 decision 6). */
export interface NetworkEgressPin {
  enabled: boolean;
  credentialConfigured: boolean;
}

/**
 * The two authored token numbers a Session pins at start (ADR-0044). The goal is
 * the Token Efficiency budget; `goalRecorded` preserves the difference between an
 * authored target and the legacy Session-limit fallback so evidence wording is
 * truthful and a seeded Question behaves exactly as before.
 */
export interface PinnedTokenGoals {
  goalSessionTokens: number;
  goalRecorded: boolean;
}

/** The single rubric/config snapshot shape for a Session version (invariant 8). */
export function buildRubricSnapshot(
  question: QuestionRecord,
  session: Pick<SessionSnapshot, "materialHash" | "harnessVersion" | "modelId">,
  extras: {
    skillExecutionEnabled?: boolean;
    networkEgress?: NetworkEgressPin;
    egressPolicy?: EgressPolicy;
    /** The resolved Goal token usage, snapshotted so evidence never reads the live configuration. */
    tokenGoals?: PinnedTokenGoals | null;
  } = {},
): string {
  return JSON.stringify({
    configHash: question.configHash,
    materialHash: session.materialHash,
    harnessVersion: session.harnessVersion,
    modelId: session.modelId,
    dimensionWeights: question.dimensionWeights,
    fields: question.fields,
    // The answer key frozen with the Session: Multiple choice's correct option
    // ids, or Ordering's authored item order — the top-to-bottom order is the key.
    answerKey: isAnswerKeyQuestionType(question.type)
      ? question.type === "ordering"
        ? orderingAnswerKeyIds(question.options)
        : question.options.filter((option) => option.isCorrect).map((option) => option.id)
      : [],
    questionType: question.type,
    // Question capabilities are snapshotted so a later admin edit cannot change
    // how this Session is read or enforced. There is no Turn cap (ADR-0043).
    capabilities: question.capabilities,
    // The two authored token numbers are pinned with the rubric snapshot
    // (ADR-0044): Token Efficiency is scored against this goal even if the admin
    // edits the configuration or the limit after the Session started. Absent on a
    // snapshot written before the two-number model.
    tokenGoals: extras.tokenGoals ?? null,
    // The Skills deployment flag is snapshotted like the capabilities: flipping it
    // affects new saves and starts, never an in-flight Session (ADR-0035).
    skillExecutionEnabled: extras.skillExecutionEnabled ?? false,
    // Network egress enablement and credential presence are snapshotted exactly
    // like the Skills flag (ADR-0037): flipping the deployment flag changes new
    // saves and starts, never an in-flight Session.
    networkEgress: extras.networkEgress ?? { enabled: false, credentialConfigured: false },
    // The screening policy is mutable per Question policy (ADR-0033), so the
    // Session pins the policy it started under like the Attempt Policy.
    guardrails: question.material?.guardrails ?? DEFAULT_GUARDRAIL_POLICY,
    // The egress relevance policy is mutable per Question and excluded from the
    // hashes (ADR-0037, #54); the Session pins the policy it started under.
    egressPolicy: extras.egressPolicy ?? question.material?.egress ?? DEFAULT_EGRESS_POLICY,
  });
}

/**
 * Reads the pinned Rubric Fields from a frozen rubric snapshot (#418). The
 * snapshot carries the fields the Session was scored against, including each
 * field's authored guidance, so the Session report and CSV export can show them
 * without reading a later configuration. Empty when the snapshot predates the
 * field list or cannot be parsed; callers then use their pinned-Question rule.
 */
export function rubricFieldsFromRubricSnapshot(
  rubricSnapshot: string | null | undefined,
): RubricField[] {
  if (!rubricSnapshot) return [];
  try {
    const parsed = JSON.parse(rubricSnapshot) as { fields?: unknown };
    if (!Array.isArray(parsed.fields)) return [];
    return parsed.fields.filter(
      (field): field is RubricField =>
        typeof field === "object" &&
        field !== null &&
        typeof (field as { key?: unknown }).key === "string" &&
        typeof (field as { label?: unknown }).label === "string" &&
        typeof (field as { description?: unknown }).description === "string",
    );
  } catch {
    return [];
  }
}

/**
 * Reads the pinned Goal token usage from a frozen rubric snapshot. Null when the
 * snapshot predates the two-number model, in which case the caller falls back to
 * the Session token limit (exactly the old scoring budget).
 */
export function tokenGoalsFromRubricSnapshot(rubricSnapshot: string | null | undefined): PinnedTokenGoals | null {
  if (!rubricSnapshot) return null;
  try {
    const parsed = JSON.parse(rubricSnapshot) as { tokenGoals?: unknown };
    const raw = parsed.tokenGoals;
    if (typeof raw !== "object" || raw === null) return null;
    const record = raw as { goalSessionTokens?: unknown; goalRecorded?: unknown };
    if (
      typeof record.goalSessionTokens !== "number" ||
      !Number.isFinite(record.goalSessionTokens) ||
      record.goalSessionTokens <= 0
    ) {
      return null;
    }
    return {
      goalSessionTokens: Math.round(record.goalSessionTokens),
      goalRecorded: record.goalRecorded === true,
    };
  } catch {
    return null;
  }
}
import { SessionEngineError } from "./types";

/**
 * Answer-key answers are stored as a JSON array of item/option ids. The decoder
 * preserves the stored order; Multiple Choice encoding collapses a selection to a
 * set, while Ordering encoding keeps the submitted arrangement's order (#402).
 */
export function decodeSelectedOptionIds(selectedOptions: string | null): number[] {
  if (!selectedOptions) return [];
  try {
    const parsed = JSON.parse(selectedOptions) as unknown;
    return Array.isArray(parsed) ? parsed.filter((value): value is number => typeof value === "number") : [];
  } catch {
    return [];
  }
}

export function encodeSelectedOptionIds(ids: number[]): string {
  return JSON.stringify([...new Set(ids)]);
}

/** Ordering arrangements are stored as an ordered JSON array; order is the answer. */
export function encodeOrderedOptionIds(ids: number[]): string {
  return JSON.stringify(ids);
}

/**
 * The stored answer channel for a scored result: a Multiple choice selection is a
 * set, an Ordering arrangement is the ordered sequence.
 */
export function encodeAnswerForResult(result: EvaluationResult): string | null {
  if (result.mc) return encodeSelectedOptionIds(result.mc.selectedOptionIds);
  if (result.ordering) return encodeOrderedOptionIds(result.ordering.submittedOrder);
  return null;
}

function dimensionScore(result: EvaluationResult, dimension: Dimension): number | null {
  return result.dimensions.find((entry) => entry.dimension === dimension)?.score ?? null;
}

/** The four stored score columns for a scored Attempt (ADR-0041). */
export function scoringColumns(result: EvaluationResult): {
  weightedTotal: number;
  outputScore: number | null;
  promptScore: number | null;
  tokenScore: number | null;
} {
  return {
    weightedTotal: result.weightedTotal ?? 0,
    outputScore: dimensionScore(result, "output"),
    promptScore: dimensionScore(result, "prompt"),
    tokenScore: dimensionScore(result, "token_efficiency"),
  };
}

/**
 * The Attempt row created at finish for asynchronously judged types: it exists in
 * `scoring` with no result (the result is never fabricated before judging lands).
 */
export function scoringAttemptInsertValues(args: {
  question: QuestionRecord;
  session: SessionSnapshot;
  turn: TurnSnapshot;
  now: string;
  usage?: UsageTotals;
}): typeof attempts.$inferInsert {
  const { question, session, turn, now } = args;
  const usage = args.usage ?? {
    tokensTotal: turn.tokensTotal,
    costAmount: turn.costAmount,
    costCurrency: turn.costCurrency,
  };
  if (session.employeeId === null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session cannot create an Attempt.");
  }
  return {
    organizationId: session.organizationId,
    questionId: question.id,
    // The Attempt inherits the Assessment context the Session was delivered under (#334).
    assessmentId: session.assessmentId ?? null,
    assessmentVersionId: session.assessmentVersionId ?? null,
    employeeId: session.employeeId,
    sessionId: session.id,
    status: "scoring",
    tokensTotal: usage.tokensTotal,
    costAmount: usage.costAmount,
    costCurrency: usage.costCurrency,
    scoredAt: null,
    promptText: turn.examineeInput,
    selectedOptions: null,
    agentOutput: null,
    resultJson: null,
    error: null,
    configurationVersion: session.configurationVersion,
    harnessHash: session.harnessHash,
    effectivePrompt: session.effectivePrompt,
    liveTestCaseId: session.liveTestCaseId,
    rubricSnapshot: session.rubricSnapshot,
    maxAttempts: question.maxAttempts,
    // The Unlimited attempts policy value is snapshotted with the Attempt (#128).
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    weightedTotal: null,
    outputScore: null,
    promptScore: null,
    tokenScore: null,
    createdAt: now,
  };
}

/**
 * The Session record created at Question finish inside an employee Assessment
 * Attempt (#366). It records the answer/transcript/deliverable fields and the
 * frozen Conversation evidence, but persists no score, no answer-key result, no
 * `resultJson` and no judge job: Submit assessment (or the deadline auto-submit)
 * scores every pending record in the Attempt exactly once.
 */
export function pendingAttemptInsertValues(args: {
  question: QuestionRecord;
  session: SessionSnapshot;
  turn: TurnSnapshot | null;
  evidenceJson?: string | null;
  now: string;
  usage?: UsageTotals;
}): typeof attempts.$inferInsert {
  const { question, session, turn, now } = args;
  const usage = args.usage ?? {
    tokensTotal: turn?.tokensTotal ?? 0,
    costAmount: turn?.costAmount ?? 0,
    costCurrency: turn?.costCurrency ?? "USD",
  };
  if (session.employeeId === null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session cannot create an Attempt.");
  }
  return {
    organizationId: session.organizationId,
    questionId: question.id,
    // The Session record inherits the Assessment context the Session was delivered under (#334).
    assessmentId: session.assessmentId ?? null,
    assessmentVersionId: session.assessmentVersionId ?? null,
    employeeId: session.employeeId,
    sessionId: session.id,
    status: "pending",
    tokensTotal: usage.tokensTotal,
    costAmount: usage.costAmount,
    costCurrency: usage.costCurrency,
    scoredAt: null,
    // The answer fields are stored at finish so Submit scoring never needs to
    // re-read a live Question; a Conversation stores its transcript/evidence in
    // `evidenceJson` (and its composed Submission on the Session row).
    promptText: question.type === "open_ended" ? (turn?.examineeInput ?? null) : null,
    selectedOptions:
      isAnswerKeyQuestionType(question.type) && turn !== null
        ? question.type === "ordering"
          ? encodeOrderedOptionIds(decodeSelectedOptionIds(turn.selectedOptions))
          : encodeSelectedOptionIds(decodeSelectedOptionIds(turn.selectedOptions))
        : null,
    agentOutput: null,
    resultJson: null,
    evidenceJson: args.evidenceJson ?? null,
    error: null,
    configurationVersion: session.configurationVersion,
    harnessHash: session.harnessHash,
    effectivePrompt: session.effectivePrompt,
    liveTestCaseId: session.liveTestCaseId,
    rubricSnapshot: session.rubricSnapshot,
    maxAttempts: question.maxAttempts,
    // The Unlimited attempts policy value is snapshotted with the Attempt (#128).
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    weightedTotal: null,
    outputScore: null,
    promptScore: null,
    tokenScore: null,
    createdAt: now,
  };
}

/** The complete Attempt row for a finished examinee Session. */
export function attemptInsertValues(args: {
  question: QuestionRecord;
  session: SessionSnapshot;
  result: EvaluationResult;
  now: string;
}): typeof attempts.$inferInsert {
  const { question, session, result, now } = args;
  if (session.employeeId === null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session cannot create an Attempt.");
  }
  return {
    organizationId: session.organizationId,
    questionId: question.id,
    // The Attempt inherits the Assessment context the Session was delivered under (#334).
    assessmentId: session.assessmentId ?? null,
    assessmentVersionId: session.assessmentVersionId ?? null,
    employeeId: session.employeeId,
    sessionId: session.id,
    status: "scored",
    scoredAt: now,
    promptText: result.prompt,
    selectedOptions: encodeAnswerForResult(result),
    agentOutput: result.agentOutput,
    resultJson: JSON.stringify(result),
    configurationVersion: session.configurationVersion,
    harnessHash: session.harnessHash,
    effectivePrompt: session.effectivePrompt,
    liveTestCaseId: session.liveTestCaseId,
    rubricSnapshot: session.rubricSnapshot,
    maxAttempts: question.maxAttempts,
    // The Unlimited attempts policy value is snapshotted with the Attempt (#128).
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    // A scored synchronous Attempt (an answer-key Question) makes no model call; an
    // Open-Ended Attempt is created in `scoring` before judging (ADR-0034).
    tokensTotal: result.tokens?.total ?? 0,
    costAmount: 0,
    costCurrency: "USD",
    ...scoringColumns(result),
    createdAt: now,
  };
}

/**
 * The Attempt row for a finished Conversation: no score, and the frozen
 * evidence contract stored as JSON for the deferred assessment framework.
 */
export function unscoredAttemptInsertValues(args: {
  question: QuestionRecord;
  session: SessionSnapshot;
  evidenceJson: string;
  now: string;
  usage?: UsageTotals;
}): typeof attempts.$inferInsert {
  const { question, session, evidenceJson, now } = args;
  const usage = args.usage ?? { tokensTotal: 0, costAmount: 0, costCurrency: "USD" };
  if (session.employeeId === null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session cannot create an Attempt.");
  }
  return {
    organizationId: session.organizationId,
    questionId: question.id,
    // The Attempt inherits the Assessment context the Session was delivered under (#334).
    assessmentId: session.assessmentId ?? null,
    assessmentVersionId: session.assessmentVersionId ?? null,
    employeeId: session.employeeId,
    sessionId: session.id,
    status: "unscored",
    tokensTotal: usage.tokensTotal,
    costAmount: usage.costAmount,
    costCurrency: usage.costCurrency,
    scoredAt: null,
    promptText: null,
    selectedOptions: null,
    agentOutput: null,
    resultJson: null,
    evidenceJson,
    configurationVersion: session.configurationVersion,
    harnessHash: session.harnessHash,
    effectivePrompt: session.effectivePrompt,
    liveTestCaseId: session.liveTestCaseId,
    rubricSnapshot: session.rubricSnapshot,
    maxAttempts: question.maxAttempts,
    // The Unlimited attempts policy value is snapshotted with the Attempt (#128).
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    weightedTotal: null,
    outputScore: null,
    promptScore: null,
    tokenScore: null,
    createdAt: now,
  };
}

/**
 * The Attempt row for a finished Conversation whose pinned instrument has rubric
 * fields (ADR-0036, #58): it exists in `scoring` with the frozen evidence and the
 * rubric snapshot, and no result is fabricated before the queued v4 judge lands.
 * A Conversation with no rubric fields keeps `unscoredAttemptInsertValues`.
 */
export function scoringConversationAttemptInsertValues(args: {
  question: QuestionRecord;
  session: SessionSnapshot;
  evidenceJson: string;
  now: string;
  usage?: UsageTotals;
}): typeof attempts.$inferInsert {
  const { question, session, evidenceJson, now } = args;
  const usage = args.usage ?? { tokensTotal: 0, costAmount: 0, costCurrency: "USD" };
  if (session.employeeId === null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session cannot create an Attempt.");
  }
  return {
    organizationId: session.organizationId,
    questionId: question.id,
    // The Attempt inherits the Assessment context the Session was delivered under (#334).
    assessmentId: session.assessmentId ?? null,
    assessmentVersionId: session.assessmentVersionId ?? null,
    employeeId: session.employeeId,
    sessionId: session.id,
    status: "scoring",
    tokensTotal: usage.tokensTotal,
    costAmount: usage.costAmount,
    costCurrency: usage.costCurrency,
    scoredAt: null,
    promptText: null,
    selectedOptions: null,
    agentOutput: null,
    resultJson: null,
    evidenceJson,
    configurationVersion: session.configurationVersion,
    harnessHash: session.harnessHash,
    effectivePrompt: session.effectivePrompt,
    liveTestCaseId: session.liveTestCaseId,
    rubricSnapshot: session.rubricSnapshot,
    maxAttempts: question.maxAttempts,
    // The Unlimited attempts policy value is snapshotted with the Attempt (#128).
    unlimitedAttempts: question.unlimitedAttempts === true,
    attemptAggregation: question.attemptAggregation,
    weightedTotal: null,
    outputScore: null,
    promptScore: null,
    tokenScore: null,
    createdAt: now,
  };
}
