/**
 * Session Engine vocabulary: the lifecycle types shared by the event store,
 * projections, strategies and the HTTP boundary.
 *
 * The Event log is authoritative (ADR-0008). Every mutation appends events and
 * writes the `sessions`/`turns`/`attempts` projections in the same transaction;
 * those rows are rebuildable from the log. Preview Sessions are real Sessions
 * with `origin = 'preview'` and never become Attempts (ADR-0014).
 */

import type { EvaluationResult, ProficiencyBand, QuestionType } from "../types";

export type SessionOrigin = "examinee" | "preview";

/** active → finished | expired; expired with zero Turns → abandoned. */
export type SessionStatus = "active" | "finished" | "expired" | "abandoned";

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
  | "usage"
  | "guardrail_verdict"
  | "branch_created"
  | "submission_updated"
  | "judging_started"
  | "judging_completed"
  | "session_finished"
  | "session_expired";

export interface SessionSnapshot {
  id: number;
  organizationId: number;
  questionId: number;
  employeeId: number | null;
  origin: SessionOrigin;
  status: SessionStatus;
  harnessVersion: number | null;
  configHash: string;
  modelId: string | null;
  timeLimitSeconds: number;
  startedAt: string;
  endedAt: string | null;
  lastEventSeq: number;
  createdAt: string;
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
  createdAt: string;
  completedAt: string | null;
}

/** A full Attempt row snapshot, carried in the finishing event for rebuild. */
export interface AttemptSnapshot {
  id: number;
  organizationId: number;
  questionId: number;
  employeeId: number;
  sessionId: number;
  status: "scored" | "scoring" | "failed";
  scoredAt: string | null;
  promptText: string | null;
  selectedOptions: string | null;
  agentOutput: string | null;
  resultJson: string;
  rubricSnapshot: string;
  weightedTotal: number;
  outputScore: number | null;
  promptScore: number | null;
  tokenScore: number | null;
  timeScore: number | null;
  executionScore: number | null;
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
  createdAt: string;
  completedAt: string | null;
}

export interface SessionAttemptState {
  id: number;
  status: "scored" | "scoring" | "failed";
  weightedTotal: number | null;
  band: ProficiencyBand | null;
  scoredAt: string | null;
}

export interface SessionState {
  id: number;
  organizationId: number;
  questionKey: string;
  questionTitle: string;
  questionType: QuestionType;
  origin: SessionOrigin;
  status: SessionStatus;
  employeeId: number | null;
  harnessVersion: number | null;
  configHash: string;
  modelId: string | null;
  timeLimitSeconds: number;
  startedAt: string;
  endedAt: string | null;
  lastEventSeq: number;
  turns: SessionTurnState[];
  /** The stored EvaluationResult for preview and finished Sessions, if any. */
  result: EvaluationResult | null;
  attempt: SessionAttemptState | null;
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
  actor?: EventActor;
}

export interface SubmitTurnInput {
  /** Multiple Choice Selection: the chosen option ids. */
  selectedOptionIds?: number[];
  /** Free-text input; unused by Multiple Choice but part of the frozen Turn shape. */
  examineeInput?: string | null;
  /** Client-measured writing time, clamped to the Question's time limit. */
  timeSpentMs?: number;
}

/** Injected clock so expiry and timestamps are testable without sleeping. */
export type Clock = () => string;

export interface EngineOptions {
  clock?: Clock;
}

export function defaultClock(): string {
  return new Date().toISOString();
}

export type SessionEngineErrorCode =
  | "QUESTION_NOT_FOUND"
  | "NOT_READY"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "SESSION_NOT_FOUND"
  | "SESSION_NOT_ACTIVE"
  | "SESSION_FINISHED"
  | "SESSION_ACTIVE"
  | "UNSUPPORTED_QUESTION_TYPE"
  | "GUARDRAIL_BLOCKED"
  | "EVENT_LOG_CORRUPT";

export const SESSION_ENGINE_ERROR_STATUS: Record<SessionEngineErrorCode, number> = {
  QUESTION_NOT_FOUND: 404,
  NOT_READY: 409,
  FORBIDDEN: 403,
  INVALID_INPUT: 422,
  SESSION_NOT_FOUND: 404,
  SESSION_NOT_ACTIVE: 409,
  SESSION_FINISHED: 409,
  SESSION_ACTIVE: 409,
  UNSUPPORTED_QUESTION_TYPE: 422,
  GUARDRAIL_BLOCKED: 423,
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

/** The attempt/result baseline every strategy produces at finalize. */
export interface StrategyOutcome {
  result: EvaluationResult;
}
