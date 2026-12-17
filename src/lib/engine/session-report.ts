/**
 * The Session report model for stored Attempts and Preview Sessions (ticket #22).
 *
 * The Session report is a read-only view over what the engine already froze:
 * a Conversation Attempt keeps its `ConversationEvidence` JSON, a scored Attempt
 * keeps its `EvaluationResult`, and a Preview Session keeps the same projections
 * plus the Session result. This module holds the client-safe types and the pure
 * decode/assemble logic so the database read model in `session-report-read.ts`
 * (#359) and the server-rendered report share one shape.
 */

import type { EvaluationResult, MaterialItem, QuestionAssetRecord, QuestionType, TokenUsage } from "../types";
import type {
  ConversationEvidence,
  InterruptedAttemptState,
  RecordedGuardrailVerdict,
  RefusedAttemptState,
  SessionArtifactState,
  SessionAttemptState,
  SessionEvent,
  SessionOrigin,
  SessionState,
  SessionStatus,
  TurnInputEvidence,
  TurnSnapshot,
} from "./types";
import { decodeGuardrailVerdict, guardrailVerdictsFromEvents } from "./conversation";
import { refusedAttemptsFromEvents } from "./refused-attempts";
import { interruptedAttemptsFromEvents } from "./interrupted-attempts";
import { decodeAgentRuns, decodeTurnInputs, parseSkillInvocations, parseTurnInputs } from "./turn-evidence";

export interface ReportExaminee {
  id: number;
  name: string;
  /** The employee's authored job title (#234); null on a legacy identity. */
  jobTitle: string | null;
}

/**
 * One in-Agent-context image Material the Agent received natively (ticket #44).
 * The delivery is rebuilt from the pinned configuration, so the report can always
 * print what every model call carried without storing per-call copies.
 */
export interface DeliveredMaterialImageEvidence {
  materialItemId: string;
  questionAssetId: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  /** App-signed short-lived download URL, or null when signing is unavailable. */
  downloadUrl: string | null;
}

/** One recorded Agent Under Test run of a Single prompt Turn (#411). */
export interface SinglePromptAgentRunEvidence {
  /** The zero-based Repeat Count run index recorded by the engine. */
  run: number;
  agentOutput: string;
  /** The run's recorded token usage; null when none was stored (never invented). */
  tokens: TokenUsage | null;
  /** The run's recorded Agent latency in milliseconds; null when not stored. */
  latencyMs: number | null;
  /** The model that produced the run; null when not stored. */
  modelId: string | null;
}

/** One recorded Single prompt Turn's transcript evidence (#411). */
export interface SinglePromptTranscriptTurn {
  turnId: number;
  examineeInput: string | null;
  /** Every recorded Agent Under Test run, in run order; empty when per-run evidence is unavailable. */
  runs: SinglePromptAgentRunEvidence[];
  /** The stored aggregate reply shown only when per-run evidence is unavailable (never invented). */
  aggregatedReply: string | null;
  /** File inputs attached or forwarded on the Turn (ADR-0031). */
  inputs: TurnInputEvidence[];
  /** Agent-generated Artifacts produced on this Turn. */
  artifactIds: number[];
}

/**
 * Frozen transcript evidence for a Single prompt Session (#411). It is derived
 * from the Session's raw Turn rows and stored result; it never fabricates a
 * Conversation evidence record or run/token/latency/model evidence.
 */
export interface SinglePromptTranscript {
  /** The recorded Turn evidence, in Turn order; empty when no Turn row was kept. */
  turns: SinglePromptTranscriptTurn[];
  /** The result-level prompt, used only when no Turn row was stored (historical fallback). */
  resultPrompt: string | null;
  /** The result-level Agent output, used only when no Turn row was stored (historical fallback). */
  resultAgentOutput: string | null;
  /** Generated Artifacts not linked to a recorded Turn (historical fallback). */
  artifactIds: number[];
}

/**
 * Everything the Session report prints for one stored Session:
 * - provenance shared by every Question Type;
 * - the frozen Conversation evidence or the scored EvaluationResult;
 * - the Single prompt transcript evidence (never a fabricated Conversation record);
 * - the Session's Artifacts (Submission attachments in the pilot);
 * - the guardrail verdicts, which are also part of the Conversation contract.
 */
export interface SessionReport {
  sessionId: number;
  organizationId: number;
  questionKey: string;
  questionTitle: string;
  questionType: QuestionType;
  /** The published Assessment this Session ran under; null for a direct Session or Preview Run. */
  assessmentName: string | null;
  /** The pinned published Assessment version number; null when the Session is not delivered. */
  assessmentVersion: number | null;
  /** The one-based Assessment-level Attempt number; null outside an Assessment Attempt. */
  assessmentAttemptNumber: number | null;
  /**
   * The pinned Rubric Fields' stored Question-specific guidance, keyed by field
   * key (#418). Authored text is kept verbatim (template identifiers are not
   * resolved on the report); a field with no authored guidance is null.
   */
  fieldGuidance: Record<string, string | null>;
  /**
   * The Examinee's Department. A delivered Session resolves it from the live
   * Employee record; a Preview Session or a Session whose Employee row is gone
   * falls back to the delivering Assessment's frozen Function (the pre-Department
   * resolution) so the row is never blank.
   */
  departmentName: string;
  origin: SessionOrigin;
  status: SessionStatus;
  /** The Session's judging state, so a pending/failed score is never invented. */
  judgeStatus: SessionState["judgeStatus"];
  judgeError: string | null;
  preview: boolean;
  employee: ReportExaminee | null;
  harnessVersion: number | null;
  configHash: string;
  materialHash: string | null;
  modelId: string | null;
  configurationVersion: number | null;
  harnessHash: string | null;
  /** The one Session token limit the Session was pinned with (ADR-0043). */
  tokenLimit: number | null;
  /**
   * The Goal token usage pinned at Session start (ADR-0044): the Token Efficiency
   * target. Read from the frozen rubric snapshot, never the live configuration.
   * Null for a Question with no harness; on a legacy snapshot it is the pinned
   * Session token limit, which was the old scoring budget.
   */
  tokenGoal: number | null;
  /** The Material Items the Session's pinned configuration version saw (ADR-0028). */
  materials: MaterialItem[];
  /** The immutable Question Assets those Material Items reference. */
  materialAssets: QuestionAssetRecord[];
  /** Image Materials delivered natively to the Agent on every model call (#44). */
  deliveredImages: DeliveredMaterialImageEvidence[];
  effectivePrompt: string | null;
  liveTestCaseId: string | null;
  startedAt: string;
  endedAt: string | null;
  attempt: SessionAttemptState | null;
  result: EvaluationResult | null;
  conversation: ConversationEvidence | null;
  /** Single prompt transcript evidence (#411); null for every other Question Type. */
  singlePromptTranscript: SinglePromptTranscript | null;
  artifacts: SessionArtifactState[];
  guardrailVerdicts: RecordedGuardrailVerdict[];
  /** Turn inputs refused before recording, in Event order (#112). */
  refusedAttempts: RefusedAttemptState[];
  /** Turn attempts the examinee stopped mid-reply, in Event order (#108). */
  interruptedAttempts: InterruptedAttemptState[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === "number" && Number.isInteger(entry)) : [];
}

/**
 * Parses the frozen Conversation evidence stored on an Attempt. Corrupt or
 * malformed JSON returns null so the loader can fall back to deriving the same
 * shape from the Session projection rather than throwing from a read model.
 */
export function decodeConversationEvidence(json: string | null | undefined): ConversationEvidence | null {
  if (!json) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.variant !== "conversation") return null;
  const turns = Array.isArray(parsed.turns) ? parsed.turns : [];
  const submissionRaw = parsed.submission;
  const submission = isRecord(submissionRaw)
    ? {
        text: typeof submissionRaw.text === "string" ? submissionRaw.text : "",
        artifactIds: numberArray(submissionRaw.artifactIds),
        updatedAt: typeof submissionRaw.updatedAt === "string" ? submissionRaw.updatedAt : "",
      }
    : null;
  const tokensRaw = isRecord(parsed.tokens) ? parsed.tokens : {};
  const readToken = (key: string): number => {
    const value = tokensRaw[key];
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  };
  return {
    variant: "conversation",
    activePathTurnIds: numberArray(parsed.activePathTurnIds),
    displacedTurnIds: numberArray(parsed.displacedTurnIds),
    turns: turns.filter(isRecord).flatMap((turn) => {
      if (typeof turn.turnId !== "number") return [];
      return [
        {
          turnId: turn.turnId,
          parentTurnId: typeof turn.parentTurnId === "number" ? turn.parentTurnId : null,
          seq: typeof turn.seq === "number" ? turn.seq : 0,
          examineeInput: typeof turn.examineeInput === "string" ? turn.examineeInput : null,
          agentOutput: typeof turn.agentOutput === "string" ? turn.agentOutput : null,
          tokens: isRecord(turn.tokens)
            ? {
                input: typeof turn.tokens.input === "number" ? turn.tokens.input : 0,
                output: typeof turn.tokens.output === "number" ? turn.tokens.output : 0,
                total: typeof turn.tokens.total === "number" ? turn.tokens.total : 0,
              }
            : null,
          latencyMs: typeof turn.latencyMs === "number" ? turn.latencyMs : null,
          modelId: typeof turn.modelId === "string" ? turn.modelId : null,
          toolCalls: Array.isArray(turn.toolCalls)
            ? turn.toolCalls.filter(isRecord).flatMap((call) =>
                typeof call.name === "string"
                  ? [{ ...(typeof call.id === "string" ? { id: call.id } : {}), name: call.name }]
                  : [],
              )
            : [],
          artifactIds: numberArray(turn.artifactIds),
          skillInvocations: parseSkillInvocations(turn.skillInvocations),
          inputs: parseTurnInputs(turn.inputs),
        },
      ];
    }),
    artifactIds: numberArray(parsed.artifactIds),
    submission,
    guardrailVerdicts: Array.isArray(parsed.guardrailVerdicts)
      ? parsed.guardrailVerdicts.flatMap((verdict) => {
          if (!isRecord(verdict)) return [];
          const decoded = decodeGuardrailVerdict(typeof verdict.seq === "number" ? verdict.seq : 0, verdict);
          return decoded === null ? [] : [decoded];
        })
      : [],
    tokens: { input: readToken("input"), output: readToken("output"), total: readToken("total") },
    harnessVersion: typeof parsed.harnessVersion === "number" ? parsed.harnessVersion : null,
    configHash: typeof parsed.configHash === "string" ? parsed.configHash : "",
    materialHash: typeof parsed.materialHash === "string" ? parsed.materialHash : null,
    modelId: typeof parsed.modelId === "string" ? parsed.modelId : null,
    startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
    endedAt: typeof parsed.endedAt === "string" ? parsed.endedAt : "",
  };
}

function tokenUsageOrNull(value: unknown): TokenUsage | null {
  if (!isRecord(value)) return null;
  const total = value.total;
  if (typeof total !== "number" || !Number.isFinite(total)) return null;
  return {
    input: typeof value.input === "number" && Number.isFinite(value.input) ? value.input : 0,
    output: typeof value.output === "number" && Number.isFinite(value.output) ? value.output : 0,
    total,
  };
}

/** Decodes a Single prompt Turn's recorded runs, degrading malformed data to no evidence. */
function singlePromptRuns(turn: TurnSnapshot): SinglePromptAgentRunEvidence[] {
  const decoded: unknown = decodeAgentRuns(turn);
  if (!Array.isArray(decoded)) return [];
  return decoded
    .flatMap((entry, index) => {
      if (!isRecord(entry)) return [];
      const run = typeof entry.run === "number" && Number.isFinite(entry.run) ? entry.run : index;
      return [
        {
          run,
          agentOutput: typeof entry.agentOutput === "string" ? entry.agentOutput : "",
          tokens: tokenUsageOrNull(entry.tokens),
          latencyMs:
            typeof entry.agentDurationMs === "number" && Number.isFinite(entry.agentDurationMs)
              ? entry.agentDurationMs
              : null,
          modelId: typeof entry.model === "string" && entry.model.length > 0 ? entry.model : null,
        },
      ];
    })
    .sort((left, right) => left.run - right.run);
}

/**
 * Builds the Single prompt transcript from the frozen Turn rows and the stored
 * result (#411). A Turn with per-run evidence prints every run; a Turn without it
 * falls back to its stored reply (or the result-level reply) and invents no run,
 * token, latency or model evidence. A historical Session with no Turn row keeps
 * its result-level prompt/output as the fallback; a record that stored neither
 * yields no turns and no fallback so the report prints the honest no-transcript note.
 */
export function buildSinglePromptTranscript(args: {
  turns: readonly TurnSnapshot[];
  result: EvaluationResult | null;
  artifacts: readonly SessionArtifactState[];
}): SinglePromptTranscript {
  const orderedTurns = [...args.turns].sort((left, right) => left.seq - right.seq);
  const turnIds = new Set(orderedTurns.map((turn) => turn.id));
  const generatedByTurn = new Map<number, number[]>();
  const unlinkedArtifactIds: number[] = [];
  for (const artifact of args.artifacts) {
    if (artifact.kind !== "generated") continue;
    if (artifact.turnId !== null && turnIds.has(artifact.turnId)) {
      const list = generatedByTurn.get(artifact.turnId) ?? [];
      list.push(artifact.id);
      generatedByTurn.set(artifact.turnId, list);
    } else {
      unlinkedArtifactIds.push(artifact.id);
    }
  }
  const turns: SinglePromptTranscriptTurn[] = orderedTurns.map((turn) => {
    const runs = singlePromptRuns(turn);
    return {
      turnId: turn.id,
      examineeInput: turn.examineeInput,
      runs,
      aggregatedReply: runs.length > 0 ? null : (turn.agentOutput ?? args.result?.agentOutput ?? null),
      inputs: decodeTurnInputs(turn.inputsJson),
      artifactIds: generatedByTurn.get(turn.id) ?? [],
    };
  });
  return {
    turns,
    resultPrompt: turns.length > 0 ? null : (args.result?.prompt ?? null),
    resultAgentOutput: turns.length > 0 ? null : (args.result?.agentOutput ?? null),
    artifactIds: unlinkedArtifactIds,
  };
}

/**
 * Assembles the report's view model from the Session read model, its Event log and
 * the Attempt's frozen conversation evidence (or a derived Preview equivalent).
 */
export function buildSessionReport(args: {
  session: SessionState;
  events: SessionEvent[];
  departmentName: string;
  employee: ReportExaminee | null;
  /** Decoded once by the loader: frozen Attempt evidence or the Preview derivation. */
  conversation: ConversationEvidence | null;
  /** The raw projected Turn rows (runsJson/inputsJson), for Single prompt transcript evidence (#411). */
  turns?: TurnSnapshot[];
  /** The pinned configuration version's Materials, resolved by the loader. */
  materials?: MaterialItem[];
  materialAssets?: QuestionAssetRecord[];
  /** The in-Agent-context image Materials the loader resolved for delivery (#44). */
  deliveredImages?: DeliveredMaterialImageEvidence[];
  /**
   * The resolved Goal token usage pinned at start (ADR-0044). The loader reads it
   * from the frozen rubric snapshot; absent for a legacy Session, where it falls
   * back to the pinned Session token limit.
   */
  tokenGoal?: number | null;
  /** The published Assessment this Session ran under, when any (#418 CSV metadata). */
  assessmentName?: string | null;
  assessmentVersion?: number | null;
  assessmentAttemptNumber?: number | null;
  /** Pinned per-field Question-specific guidance, kept verbatim (#418). */
  fieldGuidance?: Record<string, string | null>;
}): SessionReport {
  const { session, events, departmentName, employee, conversation } = args;
  const preview = session.origin === "preview";
  return {
    sessionId: session.id,
    organizationId: session.organizationId,
    questionKey: session.questionKey,
    questionTitle: session.questionTitle,
    questionType: session.questionType,
    assessmentName: args.assessmentName ?? null,
    assessmentVersion: args.assessmentVersion ?? null,
    assessmentAttemptNumber: args.assessmentAttemptNumber ?? null,
    fieldGuidance: args.fieldGuidance ?? {},
    departmentName,
    origin: session.origin,
    status: session.status,
    judgeStatus: session.judgeStatus,
    judgeError: session.judgeError,
    preview,
    employee,
    harnessVersion: session.harnessVersion,
    configHash: session.configHash,
    materialHash: session.materialHash,
    modelId: session.modelId,
    configurationVersion: session.configurationVersion,
    harnessHash: session.harnessHash,
    tokenLimit: session.tokenUsage.limit,
    tokenGoal: args.tokenGoal ?? session.tokenUsage.limit,
    materials: args.materials ?? [],
    materialAssets: args.materialAssets ?? [],
    deliveredImages: args.deliveredImages ?? [],
    effectivePrompt: session.effectivePrompt,
    liveTestCaseId: session.liveTestCaseId,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    attempt: session.attempt,
    result: session.result,
    conversation,
    singlePromptTranscript:
      session.questionType === "open_ended"
        ? buildSinglePromptTranscript({
            turns: args.turns ?? [],
            result: session.result,
            artifacts: session.artifacts,
          })
        : null,
    artifacts: session.artifacts,
    guardrailVerdicts: guardrailVerdictsFromEvents(events),
    refusedAttempts: refusedAttemptsFromEvents(events),
    interruptedAttempts: interruptedAttemptsFromEvents(events),
  };
}
