/**
 * Shared Session Engine runtime helpers.
 *
 * Internal to the engine module family (not re-exported from the facade). These
 * are the small pure/dependency helpers the facade and the deep Turn/finish
 * modules all need: option resolution, Session/Question resolution at the pinned
 * configuration, the snapshot interaction rules, the Engine error helpers and the
 * screening-usage cost mapping. Keeping them here lets the Turn and finish
 * modules stay focused on their own logic.
 */

import { computeCostSnapshot, type CostSnapshot } from "../cost";
import { findCatalogModel, resolveProviderCatalog } from "../provider/catalog";
import { defaultJudgeDispatcher } from "../queue/judge-dispatch";
import {
  getQuestionAtConfigurationVersion,
  getQuestionByKey,
  type UsageRecordInsert,
} from "../repository";
import { normaliseEgressPolicy, normaliseGuardrailPolicy } from "../question-configuration";
import { clamp } from "../scoring";
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_EGRESS_POLICY,
  DEFAULT_GUARDRAIL_POLICY,
  isAnswerKeyQuestionType,
  type DeveloperMaterial,
  type EgressPolicy,
  type GuardrailPolicy,
  type QuestionRecord,
  type TokenUsage,
} from "../types";
import { defaultAgentRunner, defaultConversationAgentRunner } from "./defaults";
import type { AppendableEvent } from "./event-store";
import type { EngineOptions } from "./ports";
import {
  defaultClock,
  SessionEngineError,
  type Clock,
  type EventActor,
  type SessionEvent,
  type SessionSnapshot,
} from "./types";

export interface ResolvedOptions {
  clock: Clock;
  agentRunner: typeof defaultAgentRunner;
  conversationRunner: typeof defaultConversationAgentRunner;
  judgeDispatcher: typeof defaultJudgeDispatcher;
}

export function resolveOptions(options: EngineOptions): ResolvedOptions {
  return {
    clock: options.clock ?? defaultClock,
    agentRunner: options.agentRunner ?? defaultAgentRunner,
    conversationRunner: options.conversationAgentRunner ?? defaultConversationAgentRunner,
    judgeDispatcher: options.judgeDispatcher ?? defaultJudgeDispatcher,
  };
}

export function uniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

export function sessionActor(session: { origin: "examinee" | "preview" }): EventActor {
  return session.origin === "preview" ? "admin" : "employee";
}

/**
 * The Event sequences of the guardrail verdicts in one refusal append (#112). The
 * client groups these onto the one refused-attempt notice, so a block and its
 * warnings never stack as separate notices.
 */
export function verdictSeqsFromEvents(appended: SessionEvent[]): number[] {
  return appended.filter((event) => event.kind === "guardrail_verdict").map((event) => event.seq);
}

/** The provenance a Preview judge job carries; no Session-record id exists to key it. */
export function previewJudgeSource(sessionId: number): string {
  return `preview:${sessionId}`;
}

export function clampTimeSpent(
  startedAt: string,
  now: string,
  limitSeconds: number,
  requested?: number,
): number {
  const limitMs = limitSeconds * 1000;
  const elapsed = new Date(now).getTime() - new Date(startedAt).getTime();
  const candidate = typeof requested === "number" && Number.isFinite(requested) ? requested : elapsed;
  return Math.round(clamp(candidate, 0, limitMs));
}

export function inactiveSessionError(session: { status: string } | null): SessionEngineError {
  if (!session) return new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  return new SessionEngineError("SESSION_FINISHED", `The Session is already ${session.status}.`);
}

/**
 * Resolves the Question at the configuration version a Session pinned at start
 * (ADR-0028). Every Turn, finish, upload and evidence read uses this, so an edit
 * made while an employee is mid-conversation cannot change the Materials, Harness
 * Profile or Capabilities the Session runs against. A missing pinned version falls
 * back to the latest configuration (only possible for pre-pinning Sessions).
 */
export async function questionForSessionVersion(
  organizationId: number,
  key: string,
  configurationVersion: number | null | undefined,
): Promise<QuestionRecord | null> {
  if (configurationVersion !== null && configurationVersion !== undefined) {
    const pinned = await getQuestionAtConfigurationVersion(organizationId, key, configurationVersion);
    if (pinned) return pinned;
  }
  return getQuestionByKey(organizationId, key);
}

export async function questionForSessionRow(
  organizationId: number,
  sessionRow: { questionKey: string; session: { configurationVersion: number | null } },
): Promise<QuestionRecord | null> {
  return questionForSessionVersion(organizationId, sessionRow.questionKey, sessionRow.session.configurationVersion);
}

export function materialFor(question: QuestionRecord): DeveloperMaterial | null {
  // An answer-key Question has no agent and no configuration document.
  if (isAnswerKeyQuestionType(question.type)) return null;
  if (!question.material) {
    throw new SessionEngineError(
      "NOT_READY",
      `No configuration is available for this ${question.type === "conversation" ? "Conversation" : "Single prompt"} Question.`,
    );
  }
  return question.material;
}

/** True when the Question's catalog Model declares native vision support. */
export function modelDeclaresVision(material: DeveloperMaterial | null): boolean {
  if (!material) return false;
  try {
    const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
    return model?.capabilities.vision === true;
  } catch {
    return false;
  }
}

/**
 * Per-Session interaction rules snapshotted at start (ADR-0020): the capabilities
 * in force when the Session opened. Like the rubric snapshot, a later config
 * change does not retroactively alter an in-flight Session. There is no Turn cap
 * (ADR-0043): the Session token limit lives on the Session row itself.
 */
export interface SessionInteractionRules {
  capabilities: QuestionRecord["capabilities"];
  /** The Skills deployment flag in force when the Session started (ADR-0035). */
  skillExecutionEnabled: boolean;
  /** Governed network egress enablement and credential presence at start (ADR-0037). */
  networkEgress: { enabled: boolean; credentialConfigured: boolean };
  /** The screening policy in force when the Session started (ADR-0033). */
  guardrails: GuardrailPolicy;
  /** The egress relevance policy in force when the Session started (ADR-0037, #54). */
  egress: EgressPolicy;
}

export function interactionRulesFor(session: SessionSnapshot): SessionInteractionRules {
  // Fail closed: a Session with an unreadable snapshot gets no optional
  // interaction features. There is no Turn cap to fall back to (ADR-0043); the
  // Session token limit is snapshotted on the Session row, not in this snapshot.
  const fallback: SessionInteractionRules = {
    capabilities: DEFAULT_CAPABILITIES,
    skillExecutionEnabled: false,
    networkEgress: { enabled: false, credentialConfigured: false },
    guardrails: { ...DEFAULT_GUARDRAIL_POLICY },
    egress: { ...DEFAULT_EGRESS_POLICY },
  };
  if (!session.rubricSnapshot) return fallback;
  try {
    const parsed = JSON.parse(session.rubricSnapshot) as {
      capabilities?: QuestionRecord["capabilities"];
      /**
       * Retired (ADR-0043): a legacy Session snapshot may still carry `maxTurns`.
       * It is read and ignored so old Sessions keep loading; no Turn cap is
       * enforced, only the Session token limit.
       */
      maxTurns?: number | null;
      skillExecutionEnabled?: boolean;
      networkEgress?: { enabled?: unknown; credentialConfigured?: unknown } | null;
      guardrails?: unknown;
      /** The retired single screening policy: normalised through the one migration path (ADR-0042). */
      screening?: unknown;
      egressPolicy?: unknown;
    };
    return {
      capabilities: parsed.capabilities ?? fallback.capabilities,
      skillExecutionEnabled: parsed.skillExecutionEnabled === true,
      networkEgress: {
        enabled: parsed.networkEgress?.enabled === true,
        credentialConfigured: parsed.networkEgress?.credentialConfigured === true,
      },
      guardrails:
        parsed.guardrails !== undefined
          ? normaliseGuardrailPolicy(parsed.guardrails, "conversation")
          : parsed.screening !== undefined
            ? normaliseGuardrailPolicy(parsed.screening, "conversation")
            : { ...fallback.guardrails },
      egress:
        parsed.egressPolicy === undefined
          ? fallback.egress
          : normaliseEgressPolicy(parsed.egressPolicy, "conversation"),
    };
  } catch {
    return fallback;
  }
}

/** One priced usage entry (Agent, screening or egress) ready for a usage row. */
export interface CostedUsageEntry {
  activity: "agent" | "screening" | "egress";
  modelId: string;
  tokens: { input: number; output: number; total: number };
  durationMs: number | null;
  cost: CostSnapshot;
}

export interface UsageRowTarget {
  organizationId: number;
  sessionId: number;
  questionId: number;
  employeeId: number | null;
  turnId: number | null;
  createdAt: string;
}

/** Builds the immutable usage rows for one target (no Session-record link on a Turn). */
export function usageRows(
  target: UsageRowTarget,
  entries: readonly CostedUsageEntry[],
): UsageRecordInsert[] {
  return entries.map((entry) => ({
    organizationId: target.organizationId,
    sessionId: target.sessionId,
    questionId: target.questionId,
    employeeId: target.employeeId,
    turnId: target.turnId,
    attemptId: null,
    activity: entry.activity,
    modelId: entry.modelId,
    tokens: entry.tokens,
    cost: entry.cost,
    durationMs: entry.durationMs,
    createdAt: target.createdAt,
  }));
}

/** The screening-activity `usage` Events (one per priced classifier call). */
export function screeningUsageEvents(
  entries: readonly Pick<CostedUsageEntry, "modelId" | "tokens" | "durationMs" | "cost">[],
): AppendableEvent[] {
  return entries.map((usage) => ({
    kind: "usage",
    payload: {
      activity: "screening",
      run: null,
      tokens: usage.tokens,
      durationMs: usage.durationMs,
      model: usage.modelId,
      cost: { amount: usage.cost.amount, currency: usage.cost.currency, source: usage.cost.source },
    },
  }));
}

/** One classifier call's screening usage, priced for the cost report (ADR-0034). */
export interface ScreeningUsageEntry {
  activity: "screening";
  modelId: string;
  tokens: TokenUsage;
  durationMs: number;
  cost: CostSnapshot;
}

/** Maps one classifier usage record to its immutable screening cost snapshot. */
export function screeningUsageEntry(args: {
  modelId: string;
  tokens: TokenUsage;
  durationMs: number;
  providerReported?: { amount: number; currency: string } | null;
}): ScreeningUsageEntry {
  return {
    activity: "screening",
    modelId: args.modelId,
    tokens: args.tokens,
    durationMs: args.durationMs,
    cost: computeCostSnapshot({
      modelId: args.modelId,
      tokens: args.tokens,
      providerReported: args.providerReported ?? null,
    }),
  };
}
