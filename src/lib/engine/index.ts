/**
 * Session Engine facade.
 *
 * The highest domain seam: Session lifecycle (start, turn, finish, expiry),
 * Attempt creation, guardrail verdicts, same-transaction judging dispatch, the
 * asynchronous judge application path, event append and projection rebuild.
 * Route handlers call these functions; they never manipulate Session rows or
 * append events themselves.
 *
 * Lifecycle rules (architecture doc §4):
 * - opening a Session does not consume an Attempt; only finished Attempts count;
 * - exactly one active examinee Session per employee per Question;
 * - expiry with zero Turns abandons the Session without an Attempt, expiry with
 *   Turns becomes an Attempt; explicit finish requires at least one Turn;
 * - Preview Sessions are persisted and never become Attempts;
 * - Multiple Choice is scored synchronously; Open-Ended Prompt creates a
 *   `scoring` Attempt and enqueues judging in the same transaction, and the
 *   queue worker applies the result through the moved scoring math.
 */

import { getDb } from "../db/client";
import { loadDeveloperMaterial } from "../developer-material";
import type { JudgeWorkerRun } from "../judge/worker";
import type { JudgeJobData, JudgeJobMetadata } from "../queue/judge";
import { defaultJudgeDispatcher } from "../queue/judge-dispatch";
import { getLatestValidation, getEmployeeById, getQuestionByKey } from "../repository";
import { checkReadiness } from "../readiness";
import { bandOf, clamp } from "../scoring";
import type {
  AttemptRunResult,
  DeveloperMaterial,
  EvaluationResult,
  QuestionRecord,
  TokenUsage,
} from "../types";
import {
  attemptInsertValues,
  buildRubricSnapshot,
  decodeSelectedOptionIds,
  scoringAttemptInsertValues,
  scoringColumns,
} from "./attempts";
import { defaultAgentRunner } from "./defaults";
import { decodeAgentRuns, decodeTokens, decodeWarnings } from "./turn-evidence";
import { appendSessionEvents, listSessionEvents, verifyEventChain } from "./event-store";
import {
  defaultGuardrailChain,
  firstBlockingVerdict,
  runGuardrailChain,
  type GuardrailVerdict,
} from "./guardrails";
import { aggregateOpenEndedJudgements, scoreOpenEndedAttempt } from "./open-ended-scoring";
import type { EngineOptions } from "./ports";
import {
  attemptRowToSnapshot,
  rebuildSessionProjections,
  sessionRowToSnapshot,
  toIso,
  turnRowToSnapshot,
} from "./projections";
import {
  findActiveExamineeSession,
  findAttemptById,
  findAttemptBySession,
  findSession,
  findSessionWithQuestion,
  insertAttempt,
  insertSession,
  insertTurn,
  listTurns,
  listStalePendingSessions,
  lockSessionRow,
  updateAttemptProjection,
  updateSessionProjection,
  updateTurnProjection,
} from "./repository";
import { getStrategy } from "./strategies";
import {
  defaultClock,
  SessionEngineError,
  type AgentRunEvidence,
  type AttemptSnapshot,
  type Clock,
  type SessionAccess,
  type SessionAttemptState,
  type SessionEvent,
  type SessionSnapshot,
  type SessionState,
  type SessionStatus,
  type SessionTurnState,
  type StartSessionInput,
  type StrategyOutcome,
  type SubmitTurnInput,
  type TurnSnapshot,
} from "./types";

export * from "./types";
export { rebuildSessionProjections, getSessionProjectionSnapshot } from "./projections";
export { verifyEventChain } from "./event-store";
export { getStrategy } from "./strategies";
export type { EngineOptions, AgentRunner, JudgeDispatcher } from "./ports";

interface ResolvedOptions {
  clock: Clock;
  agentRunner: typeof defaultAgentRunner;
  judgeDispatcher: typeof defaultJudgeDispatcher;
}

function resolveOptions(options: EngineOptions): ResolvedOptions {
  return {
    clock: options.clock ?? defaultClock,
    agentRunner: options.agentRunner ?? defaultAgentRunner,
    judgeDispatcher: options.judgeDispatcher ?? defaultJudgeDispatcher,
  };
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

function sessionActor(session: { origin: "examinee" | "preview" }): "admin" | "employee" {
  return session.origin === "preview" ? "admin" : "employee";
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

function materialFor(question: QuestionRecord): DeveloperMaterial | null {
  if (question.type !== "open_ended") return null;
  const { material, error } = loadDeveloperMaterial(question.key);
  if (!material) {
    throw new SessionEngineError(
      "NOT_READY",
      `Developer material unavailable for this Open-Ended Question: ${error ?? "not found"}.`,
    );
  }
  return material;
}

/**
 * The Question as it was configured when the Session started: judging must use
 * the stored rubric snapshot, not whatever the admin has edited since.
 */
function questionForScoring(
  live: QuestionRecord,
  session: SessionSnapshot,
  attemptSnapshot: string | null,
): QuestionRecord {
  const snapshotJson = attemptSnapshot ?? session.rubricSnapshot;
  if (!snapshotJson) return live;
  try {
    const snapshot = JSON.parse(snapshotJson) as {
      dimensionWeights?: QuestionRecord["dimensionWeights"];
      fields?: QuestionRecord["fields"];
      questionType?: QuestionRecord["type"];
    };
    return {
      ...live,
      type: snapshot.questionType ?? live.type,
      dimensionWeights: snapshot.dimensionWeights ?? live.dimensionWeights,
      fields: snapshot.fields ?? live.fields,
      timeLimitSeconds: session.timeLimitSeconds,
    };
  } catch {
    return live;
  }
}

function budgetsForSession(
  session: SessionSnapshot,
  question: QuestionRecord,
): { tokenBudget: number; executionBudgetMs: number } {
  if (session.tokenBudget !== null && session.executionBudgetMs !== null) {
    return { tokenBudget: session.tokenBudget, executionBudgetMs: session.executionBudgetMs };
  }
  const material = materialFor(question);
  if (!material) {
    throw new SessionEngineError("NOT_READY", "The Session has no Open-Ended scoring budgets.");
  }
  return {
    tokenBudget: material.manifest.tokenBudget,
    executionBudgetMs: material.manifest.executionBudgetMs,
  };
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
        error: attemptRow.error,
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
    materialHash: row.session.materialHash,
    modelId: row.session.modelId,
    judgeStatus: row.session.judgeStatus as SessionState["judgeStatus"],
    judgeError: row.session.judgeError,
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
        agentOutput: turn.agentOutput,
        tokens: decodeTokens(turn.tokensJson),
        agentDurationMs: turn.agentDurationMs,
        modelId: turn.modelId,
        judgeDurationMs: turn.judgeDurationMs,
        warnings: decodeWarnings(turn.warningsJson),
        createdAt: toIso(turn.createdAt) as string,
        completedAt: toIso(turn.completedAt),
      }),
    ),
    result,
    attempt,
    scoring: attempt?.status === "scoring" || (attempt === null && row.session.judgeStatus === "pending"),
  };
}

export async function startSession(
  organizationId: number,
  input: StartSessionInput,
  options: EngineOptions = {},
): Promise<SessionState> {
  const { clock } = resolveOptions(options);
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

  const material = readiness.material;
  const start = await strategy.start({ question, material });
  const rubricSnapshot = buildRubricSnapshot(question, {
    materialHash: material?.materialHash ?? null,
    harnessVersion: start.harnessVersion,
    modelId: start.modelId,
  });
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
        materialHash: material?.materialHash ?? null,
        modelId: start.modelId,
        tokenBudget: material?.manifest.tokenBudget ?? null,
        executionBudgetMs: material?.manifest.executionBudgetMs ?? null,
        rubricSnapshot,
        judgeStatus: null,
        judgeError: null,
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
  const { clock, agentRunner } = resolveOptions(options);
  const now = clock();
  await expireIfDue(organizationId, sessionId, options);
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (sessionRow.session.status !== "active") throw inactiveSessionError(sessionRow.session);
  const question = await getQuestionByKey(organizationId, sessionRow.questionKey);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  const strategy = getStrategy(question.type);
  const material = materialFor(question);

  const session = sessionRowToSnapshot(sessionRow.session);
  const preflightTurns = (await listTurns(db, organizationId, sessionId)).map(turnRowToSnapshot);
  const timeSpentMs = clampTimeSpent(session.startedAt, now, session.timeLimitSeconds, input.timeSpentMs);
  const preflightVerdicts = runGuardrailChain(defaultGuardrailChain, {
    question,
    session,
    turns: preflightTurns,
    input,
    maxTurns: strategy.maxTurns,
  });
  const preflightBlocking = firstBlockingVerdict(preflightVerdicts);
  if (preflightBlocking) {
    await db.transaction(async (tx) => {
      await lockSessionRow(tx, organizationId, sessionId);
      const current = await findSession(tx, organizationId, sessionId);
      if (!current || current.status !== "active") throw inactiveSessionError(current);
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(session),
        createdAt: now,
        events: preflightVerdicts.map((verdict) => ({
          kind: "guardrail_verdict" as const,
          payload: { rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason },
        })),
      });
    });
    throw new SessionEngineError("GUARDRAIL_BLOCKED", preflightBlocking.reason, { rule: preflightBlocking.rule });
  }

  // Agent Under Test execution happens OUTSIDE the transaction: provider calls
  // can take seconds and must never hold a row lock or a transaction open.
  const turnResult = await strategy.handleUserTurn({
    question,
    material,
    session,
    turns: preflightTurns,
    input,
    now,
    timeSpentMs,
    agentRunner,
  });
  const runs = turnResult.runs ?? [];

  const blocked: { verdict: GuardrailVerdict | null } = { verdict: null };
  await db.transaction(async (tx) => {
    // The lock and the re-read are the concurrency gate: another submit may have
    // recorded the Turn while the agent was running.
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.status !== "active") throw inactiveSessionError(current);
    const currentSession = sessionRowToSnapshot(current);
    const turns = (await listTurns(tx, organizationId, sessionId)).map(turnRowToSnapshot);
    const verdicts = runGuardrailChain(defaultGuardrailChain, {
      question,
      session: currentSession,
      turns,
      input,
      maxTurns: strategy.maxTurns,
    });
    const verdictEvents = verdicts.map((verdict) => ({
      kind: "guardrail_verdict" as const,
      payload: { rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason },
    }));
    const blocking = firstBlockingVerdict(verdicts);
    if (blocking) {
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: sessionActor(currentSession),
        createdAt: now,
        events: verdictEvents,
      });
      blocked.verdict = blocking;
      return;
    }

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
      runsJson: runs.length > 0 ? JSON.stringify(runs) : null,
      aggregatedJson: null,
      agentOutput: runs[0]?.agentOutput ?? null,
      tokensJson: null,
      agentDurationMs: null,
      modelId: null,
      judgeDurationMs: null,
      warningsJson: null,
      createdAt: now,
      completedAt: now,
    });
    const runEvents = runs.flatMap((run) => [
      {
        kind: "model_request" as const,
        payload: {
          run: run.run,
          model: run.model,
          promptSource: "examinee_prompt",
          harnessVersion: currentSession.harnessVersion,
        },
      },
      {
        kind: "model_response" as const,
        payload: { run: run.run, agentOutput: run.agentOutput, model: run.model },
      },
      {
        kind: "usage" as const,
        payload: { run: run.run, tokens: run.tokens, agentDurationMs: run.agentDurationMs },
      },
    ]);
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: sessionActor(currentSession),
      createdAt: now,
      events: [...verdictEvents, { kind: "user_prompt", payload: { turn: turnRowToSnapshot(turnRow) } }, ...runEvents],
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
  options: EngineOptions,
): Promise<SessionState> {
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  const question = await getQuestionByKey(organizationId, sessionRow.questionKey);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  const strategy = getStrategy(question.type);
  const material = materialFor(question);
  const { judgeDispatcher } = resolveOptions(options);
  // Start the queue client before the transaction: the judge INSERT runs inside
  // the transaction, but queue startup must not hold the Session lock. Only an
  // Open-Ended finish with a recorded Turn will enqueue judging.
  if (material) {
    const pendingTurns = await listTurns(db, organizationId, sessionId);
    if (pendingTurns.length > 0) await judgeDispatcher.warm?.();
  }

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

    const outcome: StrategyOutcome = await strategy.finalize({ question, material, session, turns, now });
    const status: SessionStatus = terminal;

    if (outcome.kind === "deferred") {
      // Open-Ended Prompt: the Attempt starts in `scoring`, the judge job is
      // enqueued in this same transaction, and no result is fabricated.
      const turn = turns[0];
      let attemptSnapshot: AttemptSnapshot | null = null;
      if (session.origin === "examinee" && session.employeeId !== null) {
        const attemptRow = await insertAttempt(tx, scoringAttemptInsertValues({ question, session, turn, now }));
        attemptSnapshot = attemptRowToSnapshot(attemptRow);
      }
      await updateSessionProjection(tx, organizationId, sessionId, {
        status,
        endedAt: now,
        resultJson: null,
        judgeStatus: "pending",
        judgeError: null,
      });
      const job: JudgeJobData = {
        request: outcome.request,
        metadata: {
          organizationId,
          questionKey: question.key,
          sessionId,
          turnId: turn.id,
          attemptId: attemptSnapshot?.id,
          ...(session.origin === "preview" ? { source: `preview:${sessionId}` } : {}),
        },
      };
      await judgeDispatcher.enqueue(tx, job);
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
              resultJson: null,
              attempt: attemptSnapshot,
              judgeStatus: "pending",
              ...(terminal === "expired" ? { reason: "time_limit" } : {}),
            },
          },
        ],
      });
      return;
    }

    const result = outcome.result;
    const resultJson = JSON.stringify(result);
    let attemptSnapshot: AttemptSnapshot | null = null;
    if (session.origin === "examinee" && session.employeeId !== null) {
      const attemptRow = await insertAttempt(tx, attemptInsertValues({ question, session, result, now }));
      attemptSnapshot = attemptRowToSnapshot(attemptRow);
    }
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
  const now = resolveOptions(options).clock();
  const row = await findSessionWithQuestion(getDb(), organizationId, sessionId);
  if (!row || row.session.status !== "active") return;
  const deadline = new Date(row.session.startedAt).getTime() + row.session.timeLimitSeconds * 1000;
  if (new Date(now).getTime() < deadline) return;
  try {
    await finalizeSession(organizationId, sessionId, "expired", now, options);
  } catch (error) {
    // Another request may have finished the Session between the check and the
    // write; the authoritative state is re-read by the caller. A queue outage
    // during lazy expiry leaves the Session active and is retried on the next
    // read rather than turning every read into a 500.
    if (error instanceof SessionEngineError && !["SESSION_FINISHED", "SESSION_NOT_ACTIVE"].includes(error.code)) {
      throw error;
    }
    return;
  }
}

export async function finishSession(
  organizationId: number,
  sessionId: number,
  options: EngineOptions = {},
): Promise<SessionState> {
  const now = resolveOptions(options).clock();
  await expireIfDue(organizationId, sessionId, options);
  const row = await findSession(getDb(), organizationId, sessionId);
  if (!row) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  if (row.status === "finished") {
    throw new SessionEngineError("SESSION_FINISHED", "The Session is already finished.");
  }
  // Clicking Finish at the deadline returns the expired/abandoned outcome the
  // clock already produced instead of failing the request.
  if (row.status !== "active") return loadSessionState(organizationId, sessionId);
  return finalizeSession(organizationId, sessionId, "finished", now, options);
}

/**
 * Records `judging_started` when the worker begins a job, before the (possibly
 * long) judge call. Idempotent enough for retries: each attempt is an Event.
 */
export async function beginJudging(metadata: JudgeJobMetadata, options: EngineOptions = {}): Promise<void> {
  const target = judgeTarget(metadata);
  if (!target) return;
  const { organizationId, sessionId } = target;
  const now = resolveOptions(options).clock();
  await getDb().transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current || current.judgeStatus !== "pending") return;
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [{ kind: "judging_started", payload: { attemptId: attempt?.id ?? null } }],
    });
  });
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

interface JudgeTarget {
  organizationId: number;
  sessionId: number;
}

function judgeTarget(metadata: JudgeJobMetadata): JudgeTarget | null {
  const sessionId = Number(metadata.sessionId);
  const organizationId = Number(metadata.organizationId);
  // Non-engine jobs (validation, one-off replays) carry no Session and are not
  // applied to a Session projection.
  if (!Number.isInteger(sessionId) || sessionId <= 0) return null;
  if (!Number.isInteger(organizationId) || organizationId <= 0) {
    throw new SessionEngineError("INVALID_INPUT", "A judge job is missing its Organization scope.", { sessionId });
  }
  return { organizationId, sessionId };
}

/**
 * Applies a successful judge result to the owning Session/Attempt — or to the
 * Preview Session when there is no Attempt. Idempotent: a duplicate or replayed
 * job for an already-judged Session is a no-op.
 */
export async function applyJudgeOutcome(
  metadata: JudgeJobMetadata,
  run: JudgeWorkerRun,
  options: EngineOptions = {},
): Promise<SessionState | null> {
  const target = judgeTarget(metadata);
  if (!target) return null;
  const { organizationId, sessionId } = target;
  const now = resolveOptions(options).clock();
  const db = getDb();

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const sessionRow = await findSessionWithQuestion(tx, organizationId, sessionId);
    if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
    const current = sessionRow.session;
    if (current.judgeStatus === "completed" || current.judgeStatus === "failed") return;
    if (current.judgeStatus !== "pending") {
      throw new SessionEngineError("SESSION_NOT_ACTIVE", "This Session is not awaiting a judge result.");
    }
    const question = await getQuestionByKey(organizationId, sessionRow.questionKey);
    if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
    const session = sessionRowToSnapshot(current);
    const turnRows = await listTurns(tx, organizationId, sessionId);
    const turn = turnRows[0] ? turnRowToSnapshot(turnRows[0]) : null;
    if (!turn) throw new SessionEngineError("EVENT_LOG_CORRUPT", "A judged Session has no Turn.");
    const agentRuns = decodeAgentRuns(turn);
    if (agentRuns.length === 0) {
      throw new SessionEngineError("EVENT_LOG_CORRUPT", "The Turn recorded no Agent Under Test runs.");
    }

    const judged = run.response.judged ?? [];
    const judgeDurationMs = judged.reduce((total, entry) => total + (entry.judgeDurationMs ?? 0), 0);
    const response: AttemptRunResult = aggregateOpenEndedJudgements({
      agentRuns,
      judged,
      warnings: run.warnings,
      judgeDurationMs,
    });
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    const scoringQuestion = questionForScoring(question, session, attempt?.rubricSnapshot ?? null);
    const result = scoreOpenEndedAttempt({
      question: scoringQuestion,
      prompt: turn.examineeInput ?? "",
      response,
      timeSpentMs: turn.timeSpentMs ?? 0,
      budgets: budgetsForSession(session, question),
      preview: session.origin === "preview",
      now,
    });
    const resultJson = JSON.stringify(result);

    let attemptSnapshot: AttemptSnapshot | null = null;
    if (attempt) {
      await updateAttemptProjection(tx, organizationId, attempt.id, {
        status: "scored",
        scoredAt: now,
        agentOutput: response.agentOutput ?? null,
        resultJson,
        error: null,
        ...scoringColumns(result),
      });
      const updated = await findAttemptById(tx, organizationId, attempt.id);
      attemptSnapshot = updated ? attemptRowToSnapshot(updated) : null;
    } else if (session.origin === "examinee") {
      throw new SessionEngineError("EVENT_LOG_CORRUPT", "An examinee judged Session has no Attempt.");
    }

    await updateSessionProjection(tx, organizationId, sessionId, {
      resultJson,
      judgeStatus: "completed",
      judgeError: null,
    });
    const judgedTurn: TurnSnapshot = {
      ...turn,
      aggregatedJson: JSON.stringify(response),
      agentOutput: response.agentOutput ?? null,
      tokensJson: response.tokens ? JSON.stringify(response.tokens) : null,
      agentDurationMs: response.agentDurationMs ?? null,
      modelId: response.model ?? session.modelId,
      judgeDurationMs,
      warningsJson: JSON.stringify(response.warnings ?? []),
    };
    await updateTurnProjection(tx, organizationId, turn.id, {
      aggregatedJson: judgedTurn.aggregatedJson,
      agentOutput: judgedTurn.agentOutput,
      tokensJson: judgedTurn.tokensJson,
      agentDurationMs: judgedTurn.agentDurationMs,
      modelId: judgedTurn.modelId,
      judgeDurationMs: judgedTurn.judgeDurationMs,
      warningsJson: judgedTurn.warningsJson,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [
        {
          kind: "judging_completed",
          payload: {
            status: "completed",
            resultJson,
            attempt: attemptSnapshot,
            turn: judgedTurn,
            error: null,
            judgeDurationMs,
          },
        },
      ],
    });
  });

  return loadSessionState(organizationId, sessionId);
}

/**
 * Records the terminal judge failure after the queue exhausts its retries, so an
 * Attempt cannot stay silently stuck in `scoring`.
 */
export async function applyJudgeFailure(
  metadata: JudgeJobMetadata,
  error: Error,
  options: EngineOptions = {},
): Promise<SessionState | null> {
  const target = judgeTarget(metadata);
  if (!target) return null;
  const { organizationId, sessionId } = target;
  const now = resolveOptions(options).clock();
  const db = getDb();
  // Persisted evidence should not replay arbitrarily long provider text to the UI.
  const message = (error.message || "Judging failed.").slice(0, 500);

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const current = await findSession(tx, organizationId, sessionId);
    if (!current) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
    if (current.judgeStatus !== "pending") return;
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    let attemptSnapshot: AttemptSnapshot | null = null;
    if (attempt) {
      await updateAttemptProjection(tx, organizationId, attempt.id, { status: "failed", error: message });
      const updated = await findAttemptById(tx, organizationId, attempt.id);
      attemptSnapshot = updated ? attemptRowToSnapshot(updated) : null;
    }
    await updateSessionProjection(tx, organizationId, sessionId, {
      judgeStatus: "failed",
      judgeError: message,
    });
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [
        {
          kind: "judging_completed",
          payload: { status: "failed", error: message, resultJson: null, attempt: attemptSnapshot },
        },
      ],
    });
  });

  return loadSessionState(organizationId, sessionId);
}

/**
 * Fails Sessions stuck in `scoring` past a deadline. This covers jobs killed by
 * the queue hard timeout or a worker restart: the in-process catch cannot fire,
 * so the worker calls this periodically instead of leaving an Attempt stranded.
 */
export async function sweepStaleJudging(
  staleAfterMs: number,
  options: EngineOptions = {},
): Promise<number> {
  const now = resolveOptions(options).clock();
  const cutoff = new Date(new Date(now).getTime() - Math.max(staleAfterMs, 1)).toISOString();
  const stale = await listStalePendingSessions(getDb(), cutoff);
  let failedCount = 0;
  for (const row of stale) {
    try {
      await applyJudgeFailure(
        { organizationId: row.organizationId, sessionId: row.id, questionKey: row.questionKey ?? "unknown" },
        new Error("Judging did not produce a result before the deadline; the job was retried or lost."),
        options,
      );
      failedCount += 1;
    } catch {
      // A concurrent completion/failure wins; leave it alone and continue.
    }
  }
  return failedCount;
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
