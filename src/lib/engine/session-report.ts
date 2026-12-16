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

import type { EvaluationResult, MaterialItem, QuestionAssetRecord, QuestionType } from "../types";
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
} from "./types";
import { decodeGuardrailVerdict, guardrailVerdictsFromEvents } from "./conversation";
import { refusedAttemptsFromEvents } from "./refused-attempts";
import { interruptedAttemptsFromEvents } from "./interrupted-attempts";
import { parseSkillInvocations, parseTurnInputs } from "./turn-evidence";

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

/**
 * Everything the Session report prints for one stored Session:
 * - provenance shared by every Question Type;
 * - the frozen Conversation evidence or the scored EvaluationResult;
 * - the Session's Artifacts (Submission attachments in the pilot);
 * - the guardrail verdicts, which are also part of the Conversation contract.
 */
export interface SessionReport {
  sessionId: number;
  organizationId: number;
  questionKey: string;
  questionTitle: string;
  questionType: QuestionType;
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
}): SessionReport {
  const { session, events, departmentName, employee, conversation } = args;
  const preview = session.origin === "preview";
  return {
    sessionId: session.id,
    organizationId: session.organizationId,
    questionKey: session.questionKey,
    questionTitle: session.questionTitle,
    questionType: session.questionType,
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
    artifacts: session.artifacts,
    guardrailVerdicts: guardrailVerdictsFromEvents(events),
    refusedAttempts: refusedAttemptsFromEvents(events),
    interruptedAttempts: interruptedAttemptsFromEvents(events),
  };
}
