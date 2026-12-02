/**
 * Session Engine facade.
 *
 * The highest domain seam: Session lifecycle (start, turn, finish, expiry),
 * Attempt creation, guardrail verdicts, event append and projection rebuild.
 * Route handlers call these functions; they never manipulate Session rows or
 * append events themselves.
 *
 * Lifecycle rules (architecture doc §4):
 * - opening a Session does not consume an Attempt; only finished Attempts count;
 * - exactly one active examinee Session per employee per Question;
 * - expiry with zero Turns abandons the Session without an Attempt, expiry with
 *   Turns becomes an Attempt; explicit finish requires at least one Turn;
 * - Preview Sessions are persisted and never become Attempts;
 * - Multiple Choice is scored synchronously and deterministically at finish.
 */

import { getDb } from "../db/client";
import { getLatestValidation, getEmployeeById, getQuestionByKey } from "../repository";
import { checkReadiness } from "../readiness";
import { bandOf, clamp } from "../scoring";
import type { EvaluationResult, QuestionRecord } from "../types";
import { decodeSelectedOptionIds, attemptInsertValues } from "./attempts";
import { appendSessionEvents, listSessionEvents, verifyEventChain } from "./event-store";
import {
  defaultGuardrailChain,
  firstBlockingVerdict,
  runGuardrailChain,
  type GuardrailVerdict,
} from "./guardrails";
import {
  attemptRowToSnapshot,
  rebuildSessionProjections,
  sessionRowToSnapshot,
  toIso,
  turnRowToSnapshot,
} from "./projections";
import {
  findActiveExamineeSession,
  findAttemptBySession,
  findSession,
  findSessionWithQuestion,
  insertAttempt,
  insertSession,
  insertTurn,
  listTurns,
  lockSessionRow,
  updateSessionProjection,
} from "./repository";
import { getStrategy } from "./strategies";
import {
  defaultClock,
  SessionEngineError,
  type AttemptSnapshot,
  type Clock,
  type EngineOptions,
  type SessionAccess,
  type SessionAttemptState,
  type SessionEvent,
  type SessionSnapshot,
  type SessionState,
  type SessionStatus,
  type SessionTurnState,
  type StartSessionInput,
  type SubmitTurnInput,
} from "./types";

export * from "./types";
export { rebuildSessionProjections, getSessionProjectionSnapshot } from "./projections";
export { verifyEventChain } from "./event-store";
export { getStrategy } from "./strategies";

function clockOf(options: EngineOptions): Clock {
  return options.clock ?? defaultClock;
}

function sessionActor(session: { origin: "examinee" | "preview" }): "admin" | "employee" {
  return session.origin === "preview" ? "admin" : "employee";
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

function clampTimeSpent(startedAt: string, now: string, limitSeconds: number, requested?: number): number {
  const limitMs = limitSeconds * 1000;
  const elapsed = new Date(now).getTime() - new Date(startedAt).getTime();
  const candidate = typeof requested === "number" && Number.isFinite(requested) ? requested : elapsed;
  return Math.round(clamp(candidate, 0, limitMs));
}

function inactiveSessionError(session: { status: string } | null): SessionEngineError {
  if (!session) return new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  return new SessionEngineError("SESSION_FINISHED", `The Session is already ${session.status}.`);
}

async function loadSessionState(organizationId: number, sessionId: number): Promise<SessionState> {
  const db = getDb();
  const row = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const [turnRows, attemptRow] = await Promise.all([
    listTurns(db, organizationId, sessionId),
    findAttemptBySession(db, organizationId, sessionId),
  ]);
  const resultJson = row.session.resultJson ?? attemptRow?.resultJson ?? null;
  const result = resultJson ? (JSON.parse(resultJson) as EvaluationResult) : null;
  const attempt: SessionAttemptState | null = attemptRow
    ? {
        id: attemptRow.id,
        status: attemptRow.status as SessionAttemptState["status"],
        weightedTotal: attemptRow.weightedTotal,
        band: bandOf(attemptRow.weightedTotal),
        scoredAt: toIso(attemptRow.scoredAt),
      }
    : null;
  return {
    id: row.session.id,
    organizationId: row.session.organizationId,
    questionKey: row.questionKey,
    questionTitle: row.questionTitle,
    questionType: row.questionType,
    origin: row.session.origin as SessionState["origin"],
    status: row.session.status as SessionState["status"],
    employeeId: row.session.employeeId,
    harnessVersion: row.session.harnessVersion,
    configHash: row.session.configHash,
    modelId: row.session.modelId,
    timeLimitSeconds: row.session.timeLimitSeconds,
    startedAt: toIso(row.session.startedAt) as string,
    endedAt: toIso(row.session.endedAt),
    lastEventSeq: row.session.lastEventSeq,
    turns: turnRows.map(
      (turn): SessionTurnState => ({
        id: turn.id,
        seq: turn.seq,
        parentTurnId: turn.parentTurnId,
        examineeInput: turn.examineeInput,
        selectedOptionIds: decodeSelectedOptionIds(turn.selectedOptions),
        status: turn.status as SessionTurnState["status"],
        timeSpentMs: turn.timeSpentMs,
        createdAt: toIso(turn.createdAt) as string,
        completedAt: toIso(turn.completedAt),
      }),
    ),
    result,
    attempt,
  };
}

export async function startSession(
  organizationId: number,
  input: StartSessionInput,
  options: EngineOptions = {},
): Promise<SessionState> {
  const clock = clockOf(options);
  const now = clock();
  const question = await getQuestionByKey(organizationId, input.questionKey);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  const strategy = getStrategy(question.type);

  let employeeId: number | null = null;
  if (input.origin === "examinee") {
    if (typeof input.employeeId !== "number") {
      throw new SessionEngineError("INVALID_INPUT", "An examinee Session requires an Employee.");
    }
    const employee = await getEmployeeById(organizationId, input.employeeId);
    if (!employee) throw new SessionEngineError("FORBIDDEN", "Employee not found in this Organization.");
    if (employee.functionId !== question.functionId) {
      throw new SessionEngineError("FORBIDDEN", "This Question is not available to your Function.");
    }
    employeeId = employee.id;
  } else if (input.employeeId !== undefined && input.employeeId !== null) {
    throw new SessionEngineError("INVALID_INPUT", "A Preview Session is not tied to an Employee.");
  }

  const validation = await getLatestValidation(organizationId, question.id);
  const readiness = checkReadiness(question, validation);
  if (readiness.status !== "ready") {
    throw new SessionEngineError("NOT_READY", readiness.reason);
  }

  const db = getDb();
  if (employeeId !== null) {
    const existing = await findActiveExamineeSession(db, organizationId, employeeId, question.id);
    if (existing) {
      // Expiry is lazy; a Session past its time limit is abandoned here so it
      // cannot block a fresh start with a stale SESSION_ACTIVE conflict.
      await expireIfDue(organizationId, existing.id, options);
      const stillActive = await findActiveExamineeSession(db, organizationId, employeeId, question.id);
      if (stillActive) {
        throw new SessionEngineError(
          "SESSION_ACTIVE",
          "You already have an active Session for this Question; resume it instead.",
          { sessionId: stillActive.id },
        );
      }
    }
  }

  const start = await strategy.start(question);
  const actor = input.actor ?? (input.origin === "preview" ? "admin" : "employee");
  let createdId: number;
  try {
    createdId = await db.transaction(async (tx) => {
      const row = await insertSession(tx, {
        organizationId,
        questionId: question.id,
        employeeId,
        origin: input.origin,
        status: "active",
        harnessVersion: start.harnessVersion,
        configHash: question.configHash,
        modelId: start.modelId,
        timeLimitSeconds: question.timeLimitSeconds,
        startedAt: now,
        endedAt: null,
        resultJson: null,
        lastEventSeq: 0,
        createdAt: now,
      });
      await appendSessionEvents(tx, {
        organizationId,
        sessionId: row.id,
        actor,
        createdAt: now,
        events: [{ kind: "session_started", payload: { session: sessionRowToSnapshot(row) } }],
      });
      return row.id;
    });
  } catch (error) {
    if (uniqueViolation(error) && employeeId !== null) {
      const existing = await findActiveExamineeSession(db, organizationId, employeeId, question.id);
      throw new SessionEngineError(
        "SESSION_ACTIVE",
        "You already have an active Session for this Question; resume it instead.",
        existing ? { sessionId: existing.id } : {},
      );
    }
    throw error;
  }

  return loadSessionState(organizationId, createdId);
}

export async function submitTurn(
  organizationId: number,
  sessionId: number,
  input: SubmitTurnInput,
  options: EngineOptions = {},
): Promise<SessionState> {
  const clock = clockOf(options);
  const now = clock();
  await expireIfDue(organizationId, sessionId, options);
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const question = await getQuestionByKey(organizationId, sessionRow.questionKey);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  const strategy = getStrategy(question.type);

  const blocked: { verdict: GuardrailVerdict | null } = { verdict: null };
  await db.transaction(async (tx) => {
    // Serialise writers on this Session and re-read state inside the transaction.
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.status !== "active") throw inactiveSessionError(current);
    const session = sessionRowToSnapshot(current);
    const turns = (await listTurns(tx, organizationId, sessionId)).map(turnRowToSnapshot);
    const timeSpentMs = clampTimeSpent(session.startedAt, now, session.timeLimitSeconds, input.timeSpentMs);
    const verdicts = runGuardrailChain(defaultGuardrailChain, {
      question,
      session,
      turns,
      input,
      maxTurns: strategy.maxTurns,
    });
    const blocking = firstBlockingVerdict(verdicts);
    const verdictEvents = verdicts.map((verdict) => ({
      kind: "guardrail_verdict" as const,
      payload: { rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason },
    }));
    if (blocking) {
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(session),
        createdAt: now,
        events: verdictEvents,
      });
      blocked.verdict = blocking;
      return;
    }

    const turnResult = await strategy.handleUserTurn({ question, session, turns, input, now, timeSpentMs });
    const parentTurnId = turns.length > 0 ? turns[turns.length - 1].id : null;
    const turnRow = await insertTurn(tx, {
      organizationId,
      sessionId,
      parentTurnId,
      seq: turns.length,
      examineeInput: turnResult.examineeInput,
      selectedOptions: turnResult.selectedOptionIds ? JSON.stringify(turnResult.selectedOptionIds) : null,
      status: "complete",
      timeSpentMs,
      createdAt: now,
      completedAt: now,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: sessionActor(session),
      createdAt: now,
      events: [...verdictEvents, { kind: "user_prompt", payload: { turn: turnRowToSnapshot(turnRow) } }],
    });
  });

  if (blocked.verdict) {
    throw new SessionEngineError("GUARDRAIL_BLOCKED", blocked.verdict.reason, { rule: blocked.verdict.rule });
  }
  return loadSessionState(organizationId, sessionId);
}

/**
 * Finishes a Session. `finished` is the explicit finish; `expired` is the time
 * limit (with zero Turns it abandons the Session instead of creating an Attempt).
 */
async function finalizeSession(
  organizationId: number,
  sessionId: number,
  terminal: "finished" | "expired",
  now: string,
): Promise<SessionState> {
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const question = await getQuestionByKey(organizationId, sessionRow.questionKey);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  const strategy = getStrategy(question.type);

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.status !== "active") throw inactiveSessionError(current);
    const session = sessionRowToSnapshot(current);
    const turns = (await listTurns(tx, organizationId, sessionId)).map(turnRowToSnapshot);

    if (turns.length === 0 && terminal === "expired") {
      await updateSessionProjection(tx, organizationId, sessionId, {
        status: "abandoned",
        endedAt: now,
        resultJson: null,
      });
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: "system",
        createdAt: now,
        events: [
          {
            kind: "session_expired",
            payload: { status: "abandoned", reason: "time_limit", endedAt: now, resultJson: null, attempt: null },
          },
        ],
      });
      return;
    }

    if (turns.length === 0) {
      throw new SessionEngineError("INVALID_INPUT", "Submit an answer before finishing.");
    }

    const result = await strategy.finalize({ question, session, turns, now });
    const resultJson = JSON.stringify(result);
    let attemptSnapshot: AttemptSnapshot | null = null;
    if (session.origin === "examinee" && session.employeeId !== null) {
      const attemptRow = await insertAttempt(tx, attemptInsertValues({ question, session, result, now }));
      attemptSnapshot = attemptRowToSnapshot(attemptRow);
    }

    const status: SessionStatus = terminal;
    await updateSessionProjection(tx, organizationId, sessionId, {
      status,
      endedAt: now,
      resultJson,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: sessionActor(session),
      createdAt: now,
      events: [
        {
          kind: terminal === "finished" ? "session_finished" : "session_expired",
          payload: {
            status,
            endedAt: now,
            resultJson,
            attempt: attemptSnapshot,
            ...(terminal === "expired" ? { reason: "time_limit" } : {}),
          },
        },
      ],
    });
  });

  return loadSessionState(organizationId, sessionId);
}

/** Lazily expires a Session whose time limit has passed (injected clock). */
export async function expireIfDue(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<void> {
  const now = clockOf(options)();
  const row = await findSessionWithQuestion(getDb(), organizationId, sessionId);
  if (!row || row.session.status !== "active") return;
  const deadline = new Date(row.session.startedAt).getTime() + row.session.timeLimitSeconds * 1000;
  if (new Date(now).getTime() < deadline) return;
  try {
    await finalizeSession(organizationId, sessionId, "expired", now);
  } catch (error) {
    // Another request may have finished the Session between the check and the
    // write; the authoritative state is re-read by the caller.
    if (error instanceof SessionEngineError && ["SESSION_FINISHED", "SESSION_NOT_ACTIVE"].includes(error.code)) return;
    throw error;
  }
}

export async function finishSession(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<SessionState> {
  const now = clockOf(options)();
  await expireIfDue(organizationId, sessionId, options);
  const row = await findSession(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (row.status === "finished") {
    throw new SessionEngineError("SESSION_FINISHED", "The Session is already finished.");
  }
  // Clicking Finish at the deadline returns the expired/abandoned outcome the
  // clock already produced instead of failing the request.
  if (row.status !== "active") return loadSessionState(organizationId, sessionId);
  return finalizeSession(organizationId, sessionId, "finished", now);
}

/**
 * Ownership/role check data, read without lazily expiring the Session: an
 * unauthorised reader must not mutate another employee's Session.
 */
export async function getSessionAccess(organizationId: number, sessionId: number): Promise<SessionAccess> {
  const row = await findSessionWithQuestion(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  return {
    id: row.session.id,
    organizationId: row.session.organizationId,
    origin: row.session.origin as SessionAccess["origin"],
    employeeId: row.session.employeeId,
    status: row.session.status as SessionAccess["status"],
  };
}

export async function getSession(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<SessionState> {
  await expireIfDue(organizationId, sessionId, options);
  return loadSessionState(organizationId, sessionId);
}

export async function getSessionEvents(
  organizationId: number,
  sessionId: number,
): Promise<SessionEvent[]> {
  const row = await findSession(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const events = await listSessionEvents(getDb(), organizationId, sessionId);
  const verification = verifyEventChain(events);
  if (!verification.ok) {
    throw new SessionEngineError("EVENT_LOG_CORRUPT", `The Event log failed verification: ${verification.reason}.`);
  }
  return events;
}
