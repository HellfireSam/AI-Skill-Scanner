/**
 * Session Engine vocabulary: the lifecycle types shared by the event store,
 * projections, strategies and the HTTP boundary.
 *
 * The Event log is authoritative (ADR-0008). Every mutation appends events and
 * writes the `sessions`/`turns`/`attempts` projections in the same transaction;
 * those rows are rebuildable from the log. Preview Sessions are real Sessions
 * with `origin = 'preview'` and never become Attempts (ADR-0014).
 */

import type {
  AttemptAggregation,
  EvaluationResult,
  MaterialView,
  QuestionAssetExtraction,
  QuestionCapabilities,
  QuestionType,
  ScreeningCategory,
  ScreeningCategoryConfidence,
  TokenUsage,
} from "../types";
import type { JudgeWorkerRequest } from "../judge/protocol";
import type { SessionTokenUsage } from "../session-limits";
import type { RecordedSkillInvocation } from "../skills/types";

export type SessionOrigin = "examinee" | "preview";

/** active → finished | expired; expired with zero Turns → abandoned. */
export type SessionStatus = "active" | "finished" | "expired" | "abandoned";

/** Asynchronous judging state for Open-Ended Prompt. */
export type JudgeStatus = "pending" | "completed" | "failed";

/**
 * The stored per-Question Session record (`attempts` row) states:
 * - `pending`: a finished Question inside an in-progress employee Assessment
 *   Attempt, awaiting Submit assessment to apply its score or judge job (#366);
 * - `scored` / `scoring` / `failed`: the scored or judged outcomes;
 * - `unscored`: a Conversation with no instrument, which has no score and never
 *   will (kept for direct and Preview Sessions and the Assessment Submit outcome).
 */
export type AttemptStatus = "pending" | "scored" | "scoring" | "failed" | "unscored";

export type GuardrailOutcome = "allow" | "warn" | "throttle" | "block";

export function isGuardrailOutcome(value: unknown): value is GuardrailOutcome {
  return value === "allow" || value === "warn" || value === "throttle" || value === "block";
}

/** One guardrail decision as recorded in the Event log and frozen evidence. */
export interface RecordedGuardrailVerdict {
  seq: number;
  rule: string;
  outcome: GuardrailOutcome;
  reason: string;
  /**
   * Screening verdict detail (ADR-0033): the categories, confidence, producing
   * layer and classifier Model are recorded so an operator can review the
   * decision without re-running the classifier. Absent for cap verdicts.
   */
  categories?: ScreeningCategory[];
  categoryConfidence?: ScreeningCategoryConfidence[];
  confidence?: number;
  layer?: "rule" | "classifier" | "classifier_error" | "advisory";
  modelId?: string | null;
  unavailable?: boolean;
  source?: { id: string; label: string };
  /** Classifier token usage and duration, for the screening activity's cost. */
  tokens?: TokenUsage | null;
  durationMs?: number | null;
}

export type EventActor = "employee" | "admin" | "engine" | "system";

export type TurnStatus = "pending" | "complete" | "failed";

/**
 * Frozen event contract (architecture doc §5). Only the kinds in use are
 * produced today; the rest are reserved so the evidence contract does not move.
 */
export type EventKind =
  | "session_started"
  | "user_prompt"
  | "artifact_added"
  | "skill_invoked"
  | "model_request"
  | "model_response"
  | "tool_call"
  | "tool_result"
  | "artifact_created"
  | "egress_call"
  | "usage"
  | "guardrail_verdict"
  | "turn_refused"
  | "turn_interrupted"
  | "branch_created"
  /**
   * Retired for new Sessions (#143): the Submission is composed at finish and is
   * never revised. The kind and its projection replay stay so a historical
   * Session, which recorded a declared Submission, still rebuilds and renders.
   */
  | "submission_updated"
  | "judging_started"
  | "judging_completed"
  | "session_finished"
  | "session_expired"
  /**
   * Deferred Assessment Attempt scoring (#366): Submit assessment scored a
   * pending Multiple choice Session record synchronously from the answer key.
   * Payload: `{ resultJson, attempt }` (the scored Session-record snapshot). The
   * projection replay sets the Session's stored result and its Attempt snapshot;
   * the Session's `judgeStatus` is unchanged (no judge ran).
   */
  | "session_scored"
  /**
   * Deferred Assessment Attempt scoring (#366): Submit assessment moved a
   * pending Session record into its settled scoring state. Payload:
   * `{ attempt, judgeStatus }` — `judgeStatus: "pending"` when a per-Question
   * judge job was enqueued (Single prompt, instrumented Conversation), or
   * `judgeStatus: null` when an uninstrumented Conversation settles `unscored`
   * with no judge. The projection replay applies both explicitly; the judge
   * outcome later lands through the existing `judging_completed` Event.
   */
  | "scoring_requested";

/**
 * A Turn input a guardrail refused before it could become a Turn (#112).
 *
 * A refused attempt is retained evidence, never a Turn: no `turns` row, no Turn
 * number, no Active Path membership, no Attempt consumption and no scoring. The
 * typed input and the refusing verdicts are recorded once per attempt in the
 * `turn_refused` Event, in the same transaction as the guardrail verdicts.
 */
export interface RefusedAttemptState {
  /** The Event sequence of the refusal, i.e. its position in the Session record. */
  seq: number;
  /** The examinee's input exactly as written. */
  input: string;
  /** The idempotency key of the refused request, when the client supplied one. */
  clientRequestId: string | null;
  /** The verdicts that refused the input, with their screening detail. */
  verdicts: RecordedGuardrailVerdict[];
  /**
   * The Event sequences of the `guardrail_verdict` Events this refusal groups, so
   * the client can render one notice per refused attempt instead of a stacked
   * notice per verdict.
   */
  verdictSeqs: number[];
}

/**
 * A Turn the examinee stopped while the Agent Under Test was replying (#108).
 *
 * An interrupted attempt is evidence, never a Turn: no `turns` row, no Turn
 * number, no Active Path membership, no Attempt consumption and no scoring. The
 * `turn_interrupted` Event keeps the input verbatim, the idempotency key and how
 * long the attempt ran; the Session stays active and resumable.
 */
export interface InterruptedAttemptState {
  /** The Event sequence of the interruption, i.e. its position in the record. */
  seq: number;
  /** The examinee's input exactly as written. */
  input: string;
  /** The idempotency key of the interrupted request, when the client supplied one. */
  clientRequestId: string | null;
  /** Why the Turn stopped. */
  reason: "examinee_stopped";
  /** How long the attempt ran before it was stopped, in milliseconds. */
  elapsedMs: number;
}

/**
 * The deliverable confirmed at finish for a Conversation Session (#143): the
 * final Agent reply on the Active Path plus the Agent-generated Artifacts whose
 * producing Turn is on that path. Composed by the engine at finish; the shape is
 * unchanged from the retired declared Submission so stored evidence, the judge
 * payload and the Session report do not move.
 */
export interface SubmissionSnapshot {
  text: string;
  artifactIds: number[];
  updatedAt: string;
}

export interface SessionSnapshot {
  id: number;
  organizationId: number;
  questionId: number;
  /** The published Assessment this Session ran under; null for direct delivery (#334). */
  assessmentId?: number | null;
  /** The frozen published version that supplied the weights and Attempt policy. */
  assessmentVersionId?: number | null;
  /** The Assessment-level Attempt this Session runs inside; null for direct/preview Sessions. */
  assessmentAttemptId?: number | null;
  employeeId: number | null;
  origin: SessionOrigin;
  status: SessionStatus;
  harnessVersion: number | null;
  configHash: string;
  materialHash: string | null;
  modelId: string | null;
  /** Provenance the Session ran (ADR-0026): configuration version and harness hash. */
  configurationVersion: number | null;
  harnessHash: string | null;
  /** The effective Conversation system prompt and the live Test Case the run saw. */
  effectivePrompt: string | null;
  liveTestCaseId: string | null;
  tokenBudget: number | null;
  executionBudgetMs: number | null;
  /** Rubric/config snapshot; judging scores against this, not the live Question. */
  rubricSnapshot: string;
  judgeStatus: JudgeStatus | null;
  judgeError: string | null;
  /**
   * Conversation Submission; null until finish composes it from the Active Path.
   * A historical Session may carry the declared Submission it stored (#143).
   */
  submission: SubmissionSnapshot | null;
  timeLimitSeconds: number;
  startedAt: string;
  endedAt: string | null;
  lastEventSeq: number;
  createdAt: string;
}

export type ArtifactKind = "submission" | "generated" | "turn_input";
export type ArtifactScanStatus = "clean" | "infected" | "error";

/** One recorded Tool call and its result (ADR-0032). */
export interface RecordedToolCall {
  id?: string;
  name: string;
  /** The raw JSON argument text the model produced. */
  arguments?: string;
  ok?: boolean;
  result?: string;
  error?: string;
}

/** A stored file's metadata; bytes live in object storage, content-addressed. */
export interface ArtifactSnapshot {
  id: number;
  organizationId: number;
  sessionId: number;
  questionId: number;
  employeeId: number | null;
  kind: ArtifactKind;
  /** The Turn that produced a generated Artifact; null for Submission attachments. */
  turnId: number | null;
  /** The Tool call that produced a generated Artifact. */
  toolCallId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  storageKey: string;
  scanStatus: ArtifactScanStatus;
  scanDetail: string | null;
  /** Documents only: the extracted text the Agent received (ADR-0029/0031). */
  extractedText: string | null;
  /** Documents only: extraction provenance (ADR-0029). */
  extraction: QuestionAssetExtraction | null;
  createdAt: string;
}

/**
 * One file input the Agent received for a Turn (ADR-0031): either an uploaded
 * Turn-input Artifact or a forwardable Material Item attached by reference.
 * Frozen in the Turn evidence; the Event log carries the same snapshot.
 */
export interface TurnInputEvidence {
  source: "upload" | "material";
  /** The Turn-input Artifact id for an upload; null for a forwarded Material. */
  artifactId: number | null;
  /** The immutable Question Asset id for a forwarded Material; null otherwise. */
  questionAssetId: number | null;
  /** The Material Item id for a forwarded Material; null otherwise. */
  materialItemId: string | null;
  /** How the model received the input: extracted text or a native image part. */
  kind: "document" | "image";
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  /** Extracted characters for a document; null for an image. */
  extractedCharacterCount: number | null;
}

/** One Agent Under Test execution of an Open-Ended Prompt Turn. */
export interface AgentRunEvidence {
  run: number;
  agentOutput: string;
  tokens: TokenUsage;
  agentDurationMs: number;
  model: string;
  /** Provider-reported cost when the Provider returns one (ADR-0034). */
  providerCost?: { amount: number; currency: string } | null;
}

export interface TurnSnapshot {
  id: number;
  organizationId: number;
  sessionId: number;
  parentTurnId: number | null;
  seq: number;
  examineeInput: string | null;
  /** JSON array of selected Multiple Choice option ids, or null. */
  selectedOptions: string | null;
  status: TurnStatus;
  timeSpentMs: number | null;
  /** JSON array of {@link AgentRunEvidence}; null for Multiple Choice. */
  runsJson: string | null;
  /** JSON aggregated AttemptRunResult once judging lands; null before. */
  aggregatedJson: string | null;
  agentOutput: string | null;
  tokensJson: string | null;
  agentDurationMs: number | null;
  modelId: string | null;
  judgeDurationMs: number | null;
  warningsJson: string | null;
  /** JSON array of recorded Tool calls; null when the Turn used no Tools. */
  toolsJson: string | null;
  /** JSON array of recorded Skill invocations; null when none ran (ADR-0035). */
  skillsJson: string | null;
  /** JSON array of the Turn's file inputs (ADR-0031). */
  inputsJson: string | null;
  /** Model calls the Tool loop used; null when no Tool was offered. */
  steps: number | null;
  /** Denormalised usage totals (ADR-0034): tokens and immutable cost snapshot. */
  tokensTotal: number;
  costAmount: number;
  costCurrency: string;
  clientRequestId: string | null;
  createdAt: string;
  completedAt: string | null;
}

/** A full Attempt row snapshot, carried in the finishing event for rebuild. */
export interface AttemptSnapshot {
  id: number;
  organizationId: number;
  questionId: number;
  /** The published Assessment context this Attempt was scored under (#334). */
  assessmentId?: number | null;
  assessmentVersionId?: number | null;
  employeeId: number;
  sessionId: number;
  status: AttemptStatus;
  scoredAt: string | null;
  promptText: string | null;
  selectedOptions: string | null;
  agentOutput: string | null;
  resultJson: string | null;
  /** Provenance the Attempt ran (ADR-0026). */
  configurationVersion?: number | null;
  harnessHash?: string | null;
  effectivePrompt?: string | null;
  liveTestCaseId?: string | null;
  /** Frozen evidence contract for a Conversation Attempt; null for scored types. */
  evidenceJson: string | null;
  /** Denormalised usage totals (ADR-0034). */
  tokensTotal: number;
  costAmount: number;
  costCurrency: string;
  error: string | null;
  rubricSnapshot: string;
  /** Attempt Policy snapshot in force when the Attempt was created (ADR-0017). */
  maxAttempts: number;
  /** The explicit Unlimited attempts value snapshotted with the Attempt (#128). */
  unlimitedAttempts?: boolean;
  attemptAggregation: AttemptAggregation;
  weightedTotal: number | null;
  outputScore: number | null;
  promptScore: number | null;
  tokenScore: number | null;
  createdAt: string;
}

export interface SessionEvent {
  id: number;
  organizationId: number;
  sessionId: number;
  seq: number;
  kind: EventKind;
  actor: EventActor;
  payload: Record<string, unknown>;
  prevHash: string;
  hash: string;
  createdAt: string;
}

/** The read model the HTTP boundary and the UI consume. */
export interface SessionTurnState {
  id: number;
  seq: number;
  parentTurnId: number | null;
  examineeInput: string | null;
  selectedOptionIds: number[];
  status: TurnStatus;
  timeSpentMs: number | null;
  agentOutput: string | null;
  tokens: TokenUsage | null;
  agentDurationMs: number | null;
  modelId: string | null;
  toolCalls: RecordedToolCall[];
  /** Skill invocations recorded for this Turn, in call order (ADR-0035). */
  skillInvocations: RecordedSkillInvocation[];
  /** File inputs the Agent received for this Turn (ADR-0031). */
  inputs: TurnInputEvidence[];
  steps: number | null;
  /** Denormalised usage totals (ADR-0034): tokens and immutable cost. */
  tokensTotal: number;
  costAmount: number;
  costCurrency: string;
  judgeDurationMs: number | null;
  warnings: string[];
  createdAt: string;
  completedAt: string | null;
}

export interface SessionArtifactState {
  id: number;
  kind: ArtifactKind;
  /** The Turn that generated the Artifact; null for Submission attachments. */
  turnId: number | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  scanStatus: ArtifactScanStatus;
  /** Documents only: the extracted text length the Agent received (ADR-0031). */
  extractedCharacterCount: number | null;
  /** Documents only: the extracted text itself, so the deliverable can be composed (#324). */
  extractedText?: string | null;
  /** A short-lived signed download URL for a clean Artifact. */
  downloadUrl: string | null;
  createdAt: string;
}

export interface SessionAttemptState {
  id: number;
  status: AttemptStatus;
  weightedTotal: number | null;
  scoredAt: string | null;
  error: string | null;
  /** Attempt Policy snapshot in force when this Attempt was created. */
  maxAttempts: number;
  /** The explicit Unlimited attempts value snapshotted with the Attempt (#128). */
  unlimitedAttempts?: boolean;
  attemptAggregation: AttemptAggregation;
  /** Denormalised usage totals (ADR-0034). */
  tokensTotal: number;
  costAmount: number;
  costCurrency: string;
}

/** One Turn's frozen evidence in a Conversation Attempt. */
export interface ConversationTurnEvidence {
  turnId: number;
  parentTurnId: number | null;
  seq: number;
  examineeInput: string | null;
  agentOutput: string | null;
  tokens: TokenUsage | null;
  latencyMs: number | null;
  modelId: string | null;
  /** Tool calls recorded for the Turn, in call order (ADR-0032). */
  toolCalls: { id?: string; name: string; ok?: boolean; arguments?: string; error?: string }[];
  /** Skill invocations recorded for the Turn, in call order (ADR-0035). */
  skillInvocations: RecordedSkillInvocation[];
  /** Generated Artifact ids the Turn produced. */
  artifactIds: number[];
  /** File inputs the Agent received for the Turn (ADR-0031). */
  inputs: TurnInputEvidence[];
}

/**
 * The frozen evidence contract for an unscored Conversation Attempt (architecture
 * doc §5). Stored as JSON at finish so the deferred assessment framework needs no
 * schema migration; every field is also present in the Event log itself.
 */
export interface ConversationEvidence {
  variant: "conversation";
  activePathTurnIds: number[];
  /** Turns retained in the Event log but outside the active transcript. */
  displacedTurnIds: number[];
  turns: ConversationTurnEvidence[];
  /** Every Session Artifact id, in Event order (Turn inputs and generated files). */
  artifactIds: number[];
  submission: SubmissionSnapshot | null;
  guardrailVerdicts: RecordedGuardrailVerdict[];
  tokens: TokenUsage;
  harnessVersion: number | null;
  configHash: string;
  materialHash: string | null;
  modelId: string | null;
  startedAt: string;
  endedAt: string;
}

export interface SessionState {
  id: number;
  organizationId: number;
  /** The published Assessment context this Session ran under, if any (#334). */
  assessmentId?: number | null;
  assessmentVersionId?: number | null;
  /** The Assessment-level Attempt this Session runs inside, if any. */
  assessmentAttemptId?: number | null;
  questionKey: string;
  questionTitle: string;
  questionType: QuestionType;
  origin: SessionOrigin;
  status: SessionStatus;
  employeeId: number | null;
  harnessVersion: number | null;
  configHash: string;
  materialHash: string | null;
  modelId: string | null;
  configurationVersion: number | null;
  harnessHash: string | null;
  effectivePrompt: string | null;
  liveTestCaseId: string | null;
  judgeStatus: JudgeStatus | null;
  judgeError: string | null;
  timeLimitSeconds: number;
  startedAt: string;
  endedAt: string | null;
  lastEventSeq: number;
  /** Interaction rules snapshotted when the Session started (ADR-0020). */
  capabilities: QuestionCapabilities;
  /**
   * The examinee-visible Material Items of the Session's pinned configuration
   * version (ADR-0028). A resumed Session renders these, never the latest edit.
   */
  materials: MaterialView[];
  turns: SessionTurnState[];
  /**
   * Turn inputs a guardrail refused before recording, in Event order (#112). They
   * are evidence, never Turns: they carry no Turn id, consume no Attempt and are
   * outside the Active Path. The client rebuilds the flagged messages from here.
   */
  refusedAttempts: RefusedAttemptState[];
  /**
   * Turn attempts the examinee stopped while the reply was generating, in Event
   * order (#108). The Session stays active and no Turn or Attempt was created.
   */
  interruptedAttempts: InterruptedAttemptState[];
  /** Root-to-active-leaf Turn ids; displaced branches stay in `turns` but not here. */
  activePathTurnIds: number[];
  activeTurnId: number | null;
  /**
   * The Session token limit snapshotted at start and the recorded usage against it,
   * derived by the one seam (`src/lib/session-limits.ts`, ADR-0043). There is no
   * Turn cap: a Conversation runs until this limit is spent.
   */
  tokenUsage: SessionTokenUsage;
  /** The Submission confirmed at finish; null while the Session is active. */
  submission: SubmissionSnapshot | null;
  /** Every Artifact stored with this Session (Turn inputs and generated files). */
  artifacts: SessionArtifactState[];
  /** The stored EvaluationResult for preview and finished Sessions, if any. */
  result: EvaluationResult | null;
  attempt: SessionAttemptState | null;
  /** True while an Open-Ended Attempt (or Preview) is still awaiting judging. */
  scoring: boolean;
}

/** Minimal Session identity used for HTTP ownership/role checks before any mutation. */
export interface SessionAccess {
  id: number;
  organizationId: number;
  origin: SessionOrigin;
  employeeId: number | null;
  status: SessionStatus;
}

export interface StartSessionInput {
  questionKey: string;
  origin: SessionOrigin;
  /** Required for `origin = 'examinee'`; must be null for `preview`. */
  employeeId?: number | null;
  /**
   * The published Assessment to deliver this Session under (#334): its frozen
   * weights and Attempt policy replace the Question's mutable columns. Examinee
   * Sessions only; direct Question Sessions leave it null.
   */
  assessmentId?: number | null;
  /**
   * The one-based Assessment Attempt to run this Session inside. The journey
   * starts the Attempt first and passes its number; omitted, the engine resumes
   * the in-progress Attempt or starts the next one under the Attempt Policy.
   */
  assessmentAttemptNumber?: number | null;
  actor?: EventActor;
}

export interface SubmitTurnInput {
  /** Multiple Choice Selection: the chosen option ids. */
  selectedOptionIds?: number[];
  /** Open-Ended Prompt and Conversation: the examinee's input. */
  examineeInput?: string | null;
  /** Client-measured writing time, clamped to the Question's time limit. */
  timeSpentMs?: number;
  /**
   * Conversation branching only: the Turn whose parent receives the new sibling
   * (edit). The engine resolves the Turn's parent and moves the active chain.
   */
  editTurnId?: number;
  /** Conversation branching only: create a sibling of this Turn with the same input. */
  regenerateTurnId?: number;
  /**
   * Files In: uploaded Turn-input Artifact ids to send with this Turn (ADR-0031).
   * They must be clean, belong to this Session and not yet belong to a Turn.
   */
  attachmentIds?: number[];
  /**
   * Files In: forwardable Material Item ids to attach to the Agent's context by
   * reference, without re-uploading (ADR-0031, ADR-0073).
   */
  forwardedMaterialIds?: string[];
  /** Idempotency key: a retry with the same id must not create a second Turn. */
  clientRequestId?: string | null;
}

export interface UploadedArtifactInput {
  filename: string;
  /** The browser-declared MIME type; validated against the bytes and extension. */
  declaredMimeType: string;
  bytes: Uint8Array;
}

/** Injected clock so expiry and timestamps are testable without sleeping. */
export type Clock = () => string;

export function defaultClock(): string {
  return new Date().toISOString();
}

export type SessionEngineErrorCode =
  | "QUESTION_NOT_FOUND"
  | "ASSESSMENT_NOT_FOUND"
  | "NOT_READY"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "SESSION_NOT_FOUND"
  | "SESSION_NOT_ACTIVE"
  | "SESSION_FINISHED"
  | "SESSION_ACTIVE"
  | "UNSUPPORTED_QUESTION_TYPE"
  | "GUARDRAIL_BLOCKED"
  | "BRANCHING_DISABLED"
  | "TURN_CONFLICT"
  | "TURN_INTERRUPTED"
  | "ATTEMPT_LIMIT_REACHED"
  | "ATTEMPT_NOT_FOUND"
  | "ATTEMPT_NOT_ACTIVE"
  | "ATTEMPT_INCOMPLETE"
  | "ATTEMPT_DEADLINE_PASSED"
  | "QUESTION_ALREADY_COMPLETED"
  | "QUESTION_OUT_OF_ORDER"
  | "ARTIFACT_TYPE_REJECTED"
  | "ARTIFACT_TOO_LARGE"
  | "ARTIFACT_LIMIT_REACHED"
  | "ARTIFACT_SCAN_BLOCKED"
  | "ARTIFACT_SCAN_FAILED"
  | "ARTIFACT_NOT_FOUND"
  | "CAPABILITY_DISABLED"
  | "VISION_UNSUPPORTED"
  | "EXTRACTION_FAILED"
  | "QUESTION_ASSET_NOT_FOUND"
  | "QUESTION_ASSET_NOT_CLEAN"
  | "STORAGE_FAILED"
  | "AGENT_FAILED"
  | "EVENT_LOG_CORRUPT";

export const SESSION_ENGINE_ERROR_STATUS: Record<SessionEngineErrorCode, number> = {
  QUESTION_NOT_FOUND: 404,
  ASSESSMENT_NOT_FOUND: 404,
  NOT_READY: 409,
  FORBIDDEN: 403,
  INVALID_INPUT: 422,
  SESSION_NOT_FOUND: 404,
  SESSION_NOT_ACTIVE: 409,
  SESSION_FINISHED: 409,
  SESSION_ACTIVE: 409,
  UNSUPPORTED_QUESTION_TYPE: 422,
  GUARDRAIL_BLOCKED: 423,
  BRANCHING_DISABLED: 422,
  TURN_CONFLICT: 409,
  TURN_INTERRUPTED: 409,
  ATTEMPT_LIMIT_REACHED: 409,
  ATTEMPT_NOT_FOUND: 404,
  ATTEMPT_NOT_ACTIVE: 409,
  ATTEMPT_INCOMPLETE: 409,
  ATTEMPT_DEADLINE_PASSED: 409,
  QUESTION_ALREADY_COMPLETED: 409,
  QUESTION_OUT_OF_ORDER: 409,
  ARTIFACT_TYPE_REJECTED: 422,
  ARTIFACT_TOO_LARGE: 413,
  ARTIFACT_LIMIT_REACHED: 422,
  ARTIFACT_SCAN_BLOCKED: 422,
  ARTIFACT_SCAN_FAILED: 422,
  ARTIFACT_NOT_FOUND: 404,
  CAPABILITY_DISABLED: 422,
  VISION_UNSUPPORTED: 422,
  EXTRACTION_FAILED: 422,
  QUESTION_ASSET_NOT_FOUND: 404,
  QUESTION_ASSET_NOT_CLEAN: 422,
  STORAGE_FAILED: 502,
  AGENT_FAILED: 502,
  EVENT_LOG_CORRUPT: 500,
};

export class SessionEngineError extends Error {
  readonly code: SessionEngineErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: SessionEngineErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "SessionEngineError";
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return SESSION_ENGINE_ERROR_STATUS[this.code];
  }
}

/**
 * A strategy finalizes synchronously (Multiple Choice: scored result),
 * asynchronously (Open-Ended: create a `scoring` Attempt and enqueue the judge),
 * or with no score at all (Conversation: an unscored evidence Attempt).
 */
export type StrategyOutcome =
  | { kind: "scored"; result: EvaluationResult }
  | { kind: "deferred"; request: JudgeWorkerRequest }
  | { kind: "unscored" };
