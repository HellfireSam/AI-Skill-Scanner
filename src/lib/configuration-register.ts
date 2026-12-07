/**
 * Read-only configuration register (ADR-0027, ticket #27, Phase 1).
 *
 * The cross-Question view of the instrument: one row per Question with its
 * effective agent configuration, Session token limit, Test Case count, readiness, certificate
 * state and Reference Score/drift. It is read-only by design — the per-Question
 * workbench is where anything is edited — and every read is Organization-scoped.
 *
 * Phase 1 reads the effective configuration from the developer material that the
 * runtime uses; the register keeps this one seam so Phase 3 can swap it to the
 * database-backed configuration service without touching the page.
 */

import {
  getLatestQuestionConfiguration,
  getLatestValidation,
  getLatestValidationRun,
  getPreviousValidationAtFingerprint,
  listFunctions,
  listQuestions,
} from "./repository";
import { checkReadiness } from "./readiness";
import { resolveTokenGoals } from "./session-limits";
import { driftNote, referenceDrift, referenceScoreOfValidation, type ReferenceDrift } from "./validation-report";
import {
  CONVERSATION_INSTRUMENT_LABEL,
  CONVERSATION_INSTRUMENT_STATUS,
  type HarnessProfile,
  type QuestionRecord,
  type QuestionType,
} from "./types";

export interface ConfigurationRegisterFilters {
  /** Function slug; null/undefined means every Function. */
  functionSlug?: string | null;
  /** Narrow to one readiness state; null/undefined means both. */
  readiness?: "ready" | "not_ready" | null;
}

export interface ConfigurationRegisterRow {
  key: string;
  title: string;
  type: QuestionType;
  functionSlug: string;
  functionName: string;
  archived: boolean;
  readiness: { status: "ready" | "not_ready"; reason: string };
  agent: {
    model: string | null;
    harnessVersion: number | null;
    /** One-line harness summary: model, sampling and the Turn-level caps. */
    summary: string | null;
  };
  budgets: {
    /** The Harness Profile's Session token limit: the hard cap (ADR-0043). */
    sessionTokenLimit: number | null;
    /** The resolved Goal token usage: the Token Efficiency target (ADR-0044). */
    goalSessionTokens: number | null;
  };
  testCases: {
    count: number;
    /** The Test Case the live run replays, when the material names one. */
    liveLabel: string | null;
    referenceAnswerCount: number;
  };
  /** Conversation only: Turns in the Reference Conversation (Conversations have no Test Cases). */
  referenceConversation: { turnCount: number } | null;
  /**
   * Conversation only: the assessment instrument's authoring state and status
   * label (ADR-0036). A Question with no fields keeps the pilot's unscored
   * behaviour, so `instrumented` is false and no score will ever appear.
   */
  instrument: {
    instrumented: boolean;
    status: string;
    label: string;
    fieldCount: number;
    requiredCount: number;
    conditionalCount: number;
  } | null;
  certificate: {
    /** Lifecycle of the latest run of any status (`queued`/`running`/`passed`/`failed`). */
    status: string | null;
    completedAt: string | null;
    error: string | null;
    referenceScore: number | null;
    drift: ReferenceDrift | null;
    driftNote: string | null;
  };
  configuration: {
    /** Immutable configuration version; null until Phase 3 migrates material into versions. */
    version: number | null;
    actor: string | null;
    updatedAt: string;
  };
}

export interface ConfigurationRegister {
  rows: ConfigurationRegisterRow[];
  functions: { slug: string; name: string }[];
  counts: { total: number; ready: number; notReady: number; archived: number };
}

interface AgentDescription {
  model: string | null;
  harnessVersion: number | null;
  summary: string | null;
  maxSessionTokens: number | null;
  /** The resolved Goal token usage; null for a Question with no harness. */
  goalSessionTokens: number | null;
  testCaseCount: number;
  /** Conversation only: the Reference Conversation's Turn count (not Test Cases). */
  referenceTurnCount: number;
  liveLabel: string | null;
  referenceAnswerCount: number;
}

function describeHarness(harness: HarnessProfile): AgentDescription {
  // Both authored token numbers are shown (ADR-0044): the cap and the Token
  // Efficiency goal, which resolves to the cap when the Question records none.
  const goals = resolveTokenGoals(harness.limits);
  return {
    model: harness.model.id,
    harnessVersion: harness.version,
    summary: `${harness.model.id} · temp ${harness.model.temperature} · ${goals.sessionTokenLimit.toLocaleString()} Session tokens · ${goals.goalSessionTokens.toLocaleString()} goal tokens`,
    maxSessionTokens: goals.sessionTokenLimit,
    goalSessionTokens: goals.goalSessionTokens,
    testCaseCount: 0,
    referenceTurnCount: 0,
    liveLabel: null,
    referenceAnswerCount: 0,
  };
}

/**
 * The effective agent configuration for one Question. Multiple Choice has no
 * agent; an unconfigured Question returns null.
 */
function describeAgent(question: QuestionRecord): AgentDescription | null {
  if (question.type === "multiple_choice") {
    return {
      model: null,
      harnessVersion: null,
      summary: "Deterministic answer key · no Agent Under Test",
      maxSessionTokens: null,
      goalSessionTokens: null,
      testCaseCount: 0,
      referenceTurnCount: 0,
      liveLabel: null,
      referenceAnswerCount: 0,
    };
  }
  const material = question.material;
  if (!material) return null;
  const description = describeHarness(material.harness);
  if (question.type === "conversation") {
    return {
      ...description,
      // A Conversation has no Test Cases: this is the Reference Conversation.
      // There is no authored Reference Answer either (#145): the replay's own
      // final reply is the judged deliverable.
      testCaseCount: 0,
      referenceTurnCount: material.goldenScript?.turns.length ?? 0,
      liveLabel: "Reference Conversation",
      referenceAnswerCount: 0,
    };
  }
  return {
    ...description,
    testCaseCount: material.manifest.testCases.length,
    liveLabel: material.manifest.testCases[0]?.label ?? null,
    referenceAnswerCount: material.manifest.testCases.filter((testCase) => testCase.goldenAnswer.trim() !== "").length,
  };
}

async function buildRow(organizationId: number, question: QuestionRecord): Promise<ConfigurationRegisterRow> {
  const [settled, run, configuration] = await Promise.all([
    getLatestValidation(organizationId, question.id),
    getLatestValidationRun(organizationId, question.id),
    getLatestQuestionConfiguration(organizationId, question.id),
  ]);
  const previous = settled ? await getPreviousValidationAtFingerprint(organizationId, settled) : null;
  const readiness = checkReadiness(question, settled);
  const agent = describeAgent(question);
  const drift = settled ? referenceDrift(settled, previous) : null;
  return {
    key: question.key,
    title: question.title,
    type: question.type,
    functionSlug: question.functionSlug,
    functionName: question.functionName,
    archived: question.archived,
    readiness: { status: readiness.status, reason: readiness.reason },
    agent: {
      model: agent?.model ?? null,
      harnessVersion: agent?.harnessVersion ?? null,
      summary: agent?.summary ?? null,
    },
    budgets: {
      sessionTokenLimit: agent?.maxSessionTokens ?? null,
      goalSessionTokens: agent?.goalSessionTokens ?? null,
    },
    testCases: {
      count: agent?.testCaseCount ?? 0,
      liveLabel: agent?.liveLabel ?? null,
      referenceAnswerCount: agent?.referenceAnswerCount ?? 0,
    },
    referenceConversation: agent?.referenceTurnCount
      ? { turnCount: agent.referenceTurnCount }
      : null,
    instrument:
      question.type === "conversation"
        ? {
            instrumented: question.fields.length > 0,
            status: CONVERSATION_INSTRUMENT_STATUS,
            label: CONVERSATION_INSTRUMENT_LABEL,
            fieldCount: question.fields.length,
            requiredCount: question.fields.filter((field) => field.elicitation === "required").length,
            conditionalCount: question.fields.filter((field) => field.elicitation === "conditional").length,
          }
        : null,
    certificate: {
      status: run?.status ?? null,
      completedAt: settled?.completedAt ?? null,
      error: settled?.error ?? null,
      referenceScore: referenceScoreOfValidation(settled),
      drift,
      driftNote: drift ? driftNote(drift) : null,
    },
    configuration: {
      version: configuration?.version ?? question.configurationVersion,
      actor: configuration?.actorName ?? null,
      updatedAt: configuration?.createdAt ?? question.updatedAt,
    },
  };
}

/**
 * Builds the register. Every row carries the exact readiness reason, so an
 * operator can act on "what needs attention" without opening each Question.
 */
export async function buildConfigurationRegister(
  organizationId: number,
  filters: ConfigurationRegisterFilters = {},
): Promise<ConfigurationRegister> {
  const [questions, functions] = await Promise.all([listQuestions(organizationId), listFunctions(organizationId)]);
  const rows = (await Promise.all(questions.map((question) => buildRow(organizationId, question)))).filter((row) => {
    if (filters.functionSlug && row.functionSlug !== filters.functionSlug) return false;
    if (filters.readiness && row.readiness.status !== filters.readiness) return false;
    return true;
  });
  return {
    rows,
    functions: functions.map((fn) => ({ slug: fn.slug, name: fn.name })),
    counts: {
      total: rows.length,
      ready: rows.filter((row) => row.readiness.status === "ready").length,
      notReady: rows.filter((row) => row.readiness.status === "not_ready").length,
      archived: rows.filter((row) => row.archived).length,
    },
  };
}
