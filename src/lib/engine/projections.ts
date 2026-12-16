/**
 * Session projections: the mutable read model derived from the Event log.
 *
 * `sessions`, `turns` and `attempts` are written in the same transaction as the
 * events that justify them. `rebuildSessionProjections` drops those rows and
 * replays the validated hash chain to an identical state (G3). The Event log is
 * never touched by a rebuild.
 *
 * Finishing events carry serialised `resultJson` strings rather than objects so
 * a replayed projection is byte-identical to the original write.
 */

import { getDb } from "../db/client";
import { artifacts } from "../db/schema";
import type { AttemptRow, SessionRow, TurnRow } from "../db/schema";
import { listSessionEvents, verifyEventChain } from "./event-store";
import {
  deleteSessionProjections,
  deleteSessionRow,
  findAttemptBySession,
  findSession,
  artifactRowToSnapshot,
  insertArtifact,
  insertAttempt,
  insertSessionProjection,
  insertTurn,
  listArtifacts,
  listTurns,
} from "./repository";
import { submissionFromColumns } from "./submission";
import { SessionEngineError, type SessionEvent, type SessionSnapshot, type TurnSnapshot } from "./types";
import type { ArtifactSnapshot, AttemptSnapshot } from "./types";

/** Postgres returns timestamptz text in its own format; the engine exposes ISO. */
export function toIso(value: string | null): string | null {
  if (value === null) return null;
  return new Date(value).toISOString();
}

export interface ProjectionState {
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  artifacts: ArtifactSnapshot[];
  attempt: AttemptSnapshot | null;
  resultJson: string | null;
}

export function sessionRowToSnapshot(row: SessionRow): SessionSnapshot {
  return {
    id: row.id,
    organizationId: row.organizationId,
    questionId: row.questionId,
    assessmentId: row.assessmentId ?? null,
    assessmentVersionId: row.assessmentVersionId ?? null,
    assessmentAttemptId: row.assessmentAttemptId ?? null,
    employeeId: row.employeeId,
    origin: row.origin as SessionSnapshot["origin"],
    status: row.status as SessionSnapshot["status"],
    harnessVersion: row.harnessVersion,
    configHash: row.configHash,
    materialHash: row.materialHash,
    modelId: row.modelId,
    configurationVersion: row.configurationVersion,
    harnessHash: row.harnessHash,
    effectivePrompt: row.effectivePrompt,
    liveTestCaseId: row.liveTestCaseId,
    tokenBudget: row.tokenBudget,
    executionBudgetMs: row.executionBudgetMs,
    rubricSnapshot: row.rubricSnapshot ?? "",
    judgeStatus: row.judgeStatus as SessionSnapshot["judgeStatus"],
    judgeError: row.judgeError,
    submission: submissionFromColumns(row),
    timeLimitSeconds: row.timeLimitSeconds,
    startedAt: toIso(row.startedAt) as string,
    endedAt: toIso(row.endedAt),
    lastEventSeq: row.lastEventSeq,
    createdAt: toIso(row.createdAt) as string,
  };
}

export function turnRowToSnapshot(row: TurnRow): TurnSnapshot {
  return {
    id: row.id,
    organizationId: row.organizationId,
    sessionId: row.sessionId,
    parentTurnId: row.parentTurnId,
    seq: row.seq,
    examineeInput: row.examineeInput,
    selectedOptions: row.selectedOptions,
    status: row.status as TurnSnapshot["status"],
    timeSpentMs: row.timeSpentMs,
    runsJson: row.runsJson,
    aggregatedJson: row.aggregatedJson,
    agentOutput: row.agentOutput,
    tokensJson: row.tokensJson,
    agentDurationMs: row.agentDurationMs,
    modelId: row.modelId,
    judgeDurationMs: row.judgeDurationMs,
    warningsJson: row.warningsJson,
    toolsJson: row.toolsJson,
    skillsJson: row.skillsJson,
    inputsJson: row.inputsJson,
    steps: row.steps,
    tokensTotal: row.tokensTotal,
    costAmount: row.costAmount,
    costCurrency: row.costCurrency,
    clientRequestId: row.clientRequestId,
    createdAt: toIso(row.createdAt) as string,
    completedAt: toIso(row.completedAt),
  };
}

export function attemptRowToSnapshot(row: AttemptRow): AttemptSnapshot {
  if (row.sessionId === null) {
    throw new SessionEngineError("EVENT_LOG_CORRUPT", "An engine Attempt must reference its Session.");
  }
  return {
    id: row.id,
    organizationId: row.organizationId,
    questionId: row.questionId,
    assessmentId: row.assessmentId ?? null,
    assessmentVersionId: row.assessmentVersionId ?? null,
    employeeId: row.employeeId,
    sessionId: row.sessionId,
    status: row.status as AttemptSnapshot["status"],
    scoredAt: toIso(row.scoredAt),
    promptText: row.promptText,
    selectedOptions: row.selectedOptions,
    agentOutput: row.agentOutput,
    resultJson: row.resultJson,
    configurationVersion: row.configurationVersion,
    harnessHash: row.harnessHash,
    effectivePrompt: row.effectivePrompt,
    liveTestCaseId: row.liveTestCaseId,
    evidenceJson: row.evidenceJson,
    tokensTotal: row.tokensTotal,
    costAmount: row.costAmount,
    costCurrency: row.costCurrency,
    error: row.error,
    rubricSnapshot: row.rubricSnapshot,
    maxAttempts: row.maxAttempts,
    unlimitedAttempts: row.unlimitedAttempts,
    attemptAggregation: row.attemptAggregation as AttemptSnapshot["attemptAggregation"],
    weightedTotal: row.weightedTotal,
    outputScore: row.outputScore,
    promptScore: row.promptScore,
    tokenScore: row.tokenScore,
    createdAt: toIso(row.createdAt) as string,
  };
}

/**
 * Deterministic replay of the Event log into projection state. Unknown event
 * kinds are tolerated (the contract is append-only and forward-compatible); a
 * missing `session_started` or a broken chain is corruption.
 */
export function reduceSessionEvents(events: SessionEvent[]): ProjectionState {
  let session: SessionSnapshot | null = null;
  let resultJson: string | null = null;
  const turns: TurnSnapshot[] = [];
  const artifacts: ArtifactSnapshot[] = [];
  let attempt: AttemptSnapshot | null = null;

  for (const event of events) {
    switch (event.kind) {
      case "session_started": {
        const snapshot = event.payload.session as SessionSnapshot | undefined;
        if (!snapshot) throw new SessionEngineError("EVENT_LOG_CORRUPT", "session_started has no Session snapshot.");
        session = { ...snapshot };
        break;
      }
      case "user_prompt": {
        const turn = event.payload.turn as TurnSnapshot | undefined;
        if (!turn) throw new SessionEngineError("EVENT_LOG_CORRUPT", "user_prompt has no Turn snapshot.");
        turns.push({ ...turn });
        // A Turn-input Artifact was recorded at upload with no Turn; the Turn's
        // event carries the linked snapshot so a rebuild restores the same link
        // (ADR-0031). Upsert by id rather than appending a second copy.
        const inputArtifacts = event.payload.inputArtifacts as ArtifactSnapshot[] | undefined;
        for (const artifact of inputArtifacts ?? []) {
          const index = artifacts.findIndex((existing) => existing.id === artifact.id);
          if (index >= 0) artifacts[index] = { ...artifact };
          else artifacts.push({ ...artifact });
        }
        break;
      }
      case "session_finished":
      case "session_expired": {
        if (!session) throw new SessionEngineError("EVENT_LOG_CORRUPT", "a finishing event precedes session_started.");
        const status = event.payload.status as SessionSnapshot["status"] | undefined;
        const endedAt = (event.payload.endedAt as string | null | undefined) ?? event.createdAt;
        if (!status) throw new SessionEngineError("EVENT_LOG_CORRUPT", `${event.kind} has no terminal status.`);
        // A Conversation finish carries the Submission it composed from the Active
        // Path (#143), so the projection rebuild recreates exactly what the finish
        // wrote without a `submission_updated` Event. Historical finishing events
        // have no `submission` key; their Session keeps the declared Submission the
        // older submission_updated Events replayed.
        const submission = event.payload.submission as SessionSnapshot["submission"] | undefined;
        const current: SessionSnapshot = session;
        session = {
          ...current,
          status,
          endedAt,
          ...(submission !== undefined ? { submission } : {}),
          judgeStatus: (event.payload.judgeStatus as SessionSnapshot["judgeStatus"] | undefined) ?? current.judgeStatus,
        };
        resultJson = (event.payload.resultJson as string | null | undefined) ?? null;
        attempt = (event.payload.attempt as AttemptSnapshot | null | undefined) ?? attempt;
        break;
      }
      case "session_scored": {
        // Deferred Assessment Attempt scoring (#366): Submit assessment applied a
        // synchronous answer-key result to a pending Multiple choice Session
        // record. The result and the scored Session-record snapshot replay; the
        // Session's `judgeStatus` is unchanged because no judge ran.
        if (!session) throw new SessionEngineError("EVENT_LOG_CORRUPT", "session_scored precedes session_started.");
        const scoredAttempt = event.payload.attempt as AttemptSnapshot | null | undefined;
        if (scoredAttempt !== undefined) attempt = scoredAttempt;
        resultJson = (event.payload.resultJson as string | null | undefined) ?? null;
        break;
      }
      case "scoring_requested": {
        // Deferred Assessment Attempt scoring (#366): Submit assessment moved a
        // pending Session record into its settled scoring state. `judgeStatus` is
        // explicit: "pending" after enqueuing a per-Question judge, or null when
        // an uninstrumented Conversation settles `unscored`. The judge outcome
        // itself lands later through the existing `judging_completed` Event.
        if (!session) throw new SessionEngineError("EVENT_LOG_CORRUPT", "scoring_requested precedes session_started.");
        const dispatchedAttempt = event.payload.attempt as AttemptSnapshot | null | undefined;
        if (dispatchedAttempt !== undefined) attempt = dispatchedAttempt;
        if (Object.prototype.hasOwnProperty.call(event.payload, "judgeStatus")) {
          const dispatchCurrent: SessionSnapshot = session;
          session = {
            ...dispatchCurrent,
            judgeStatus: event.payload.judgeStatus as SessionSnapshot["judgeStatus"],
            judgeError: null,
          };
        }
        break;
      }
      case "judging_completed": {
        if (!session) throw new SessionEngineError("EVENT_LOG_CORRUPT", "judging_completed precedes session_started.");
        const judgedStatus = event.payload.status === "completed" ? "completed" : "failed";
        const judgeCurrent: SessionSnapshot = session;
        session = {
          ...judgeCurrent,
          judgeStatus: judgedStatus,
          judgeError: (event.payload.error as string | null | undefined) ?? null,
        };
        resultJson = (event.payload.resultJson as string | null | undefined) ?? null;
        attempt = (event.payload.attempt as AttemptSnapshot | null | undefined) ?? attempt;
        const judgedTurn = event.payload.turn as TurnSnapshot | undefined;
        if (judgedTurn) {
          const index = turns.findIndex((turn) => turn.id === judgedTurn.id);
          if (index >= 0) turns[index] = { ...judgedTurn };
          else turns.push({ ...judgedTurn });
        }
        break;
      }
      case "submission_updated": {
        if (!session) throw new SessionEngineError("EVENT_LOG_CORRUPT", "submission_updated precedes session_started.");
        const submission = event.payload.submission as SessionSnapshot["submission"] | undefined;
        if (submission === undefined) {
          throw new SessionEngineError("EVENT_LOG_CORRUPT", "submission_updated has no Submission snapshot.");
        }
        const submissionSession: SessionSnapshot = session;
        session = { ...submissionSession, submission };
        break;
      }
      case "artifact_added":
      case "artifact_created": {
        const artifact = event.payload.artifact as ArtifactSnapshot | undefined;
        if (!artifact) throw new SessionEngineError("EVENT_LOG_CORRUPT", `${event.kind} has no Artifact snapshot.`);
        artifacts.push({ ...artifact });
        break;
      }
      case "judging_started":
      case "branch_created":
      case "skill_invoked":
      case "model_request":
      case "model_response":
      case "tool_call":
      case "tool_result":
      case "usage":
      case "guardrail_verdict":
      case "turn_refused":
      case "turn_interrupted":
        // Turn/Event projections carried by `user_prompt` or deliberately not
        // projected yet: the Event log is the authoritative record.
        break;
      default:
        break;
    }
    if (session) session.lastEventSeq = event.seq;
  }

  if (!session) throw new SessionEngineError("EVENT_LOG_CORRUPT", "The Event log has no session_started event.");
  return { session, turns, artifacts, attempt, resultJson };
}

/**
 * Drops **every** Session projection row — Attempt, Turns and the Session itself —
 * and replays them from the authoritative Event log. The log is the root: it has
 * no foreign key to the Session row, so this works from zero and never mutates or
 * re-appends an Event. Exposed for operations and the G3 rebuild test.
 */
export async function rebuildSessionProjections(
  organizationId: number,
  sessionId: number,
): Promise<ProjectionState> {
  const db = getDb();
  const events = await listSessionEvents(db, organizationId, sessionId);
  if (events.length === 0) {
    const session = await findSession(db, organizationId, sessionId);
    if (!session) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
    throw new SessionEngineError("EVENT_LOG_CORRUPT", "The Session has no Event log to rebuild from.");
  }
  const verification = verifyEventChain(events);
  if (!verification.ok) {
    throw new SessionEngineError("EVENT_LOG_CORRUPT", `The Event log failed verification: ${verification.reason}.`);
  }
  const state = reduceSessionEvents(events);

  await db.transaction(async (tx) => {
    await deleteSessionProjections(tx, organizationId, sessionId);
    await deleteSessionRow(tx, organizationId, sessionId);
    await insertSessionProjection(tx, state.session, state.resultJson);
    if (state.attempt) await insertAttempt(tx, { ...state.attempt });
    // Turns before Artifacts: a generated Artifact references the Turn that
    // produced it (turn_id FK, ADR-0032), and both keep their recorded ids.
    for (const turn of state.turns) await insertTurn(tx, { ...turn });
    for (const artifact of state.artifacts) await insertArtifact(tx, artifactInsertValues(artifact));
  });

  return state;
}

/** Maps a recorded Artifact snapshot onto the row columns a rebuild writes. */
function artifactInsertValues(artifact: ArtifactSnapshot): typeof artifacts.$inferInsert {
  const { extraction, ...rest } = artifact;
  return { ...rest, extractionJson: extraction === null ? null : JSON.stringify(extraction) };
}

export interface SessionProjectionSnapshot {
  session: SessionSnapshot & { resultJson: string | null };
  turns: TurnSnapshot[];
  artifacts: ArtifactSnapshot[];
  attempt: AttemptSnapshot | null;
}

/** Canonical projection snapshot used by the G3 rebuild test and operations. */
export async function getSessionProjectionSnapshot(
  organizationId: number,
  sessionId: number,
): Promise<SessionProjectionSnapshot> {
  const db = getDb();
  const session = await findSession(db, organizationId, sessionId);
  if (!session) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const [turnRows, attemptRow, artifactRows] = await Promise.all([
    listTurns(db, organizationId, sessionId),
    findAttemptBySession(db, organizationId, sessionId),
    listArtifacts(db, organizationId, sessionId),
  ]);
  return {
    session: { ...sessionRowToSnapshot(session), resultJson: session.resultJson },
    turns: turnRows.map(turnRowToSnapshot),
    artifacts: artifactRows.map(artifactRowToSnapshot),
    attempt: attemptRow ? attemptRowToSnapshot(attemptRow) : null,
  };
}
