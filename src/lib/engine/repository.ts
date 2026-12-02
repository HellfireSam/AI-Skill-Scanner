/**
 * Organization-scoped persistence access for the Session Engine.
 *
 * The engine never accepts a Session or Question from outside the caller's
 * Organization: every helper takes `organizationId` and filters on it (ADR-0010).
 * These functions are the projection read/write path used by the engine facade
 * and by the projection rebuild.
 */

import { and, asc, eq, isNotNull, lt, sql } from "drizzle-orm";
import { attempts, questions, sessions, turns } from "../db/schema";
import type { AttemptRow, SessionRow, TurnRow } from "../db/schema";
import type { QuestionType } from "../types";
import type { SessionSnapshot } from "./types";
import type { Executor } from "./db";

export interface SessionRowWithQuestion {
  session: SessionRow;
  questionKey: string;
  questionTitle: string;
  questionType: QuestionType;
}

/**
 * Locks the Session row for the rest of the transaction. Every engine mutation
 * takes this lock first so concurrent writers serialise their Event sequences.
 */
export async function lockSessionRow(executor: Executor, organizationId: number, sessionId: number): Promise<void> {
  await executor.execute(
    sql`select id from sessions where organization_id = ${organizationId} and id = ${sessionId} for update`,
  );
}

export async function findSession(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<SessionRow | null> {
  const rows = await executor
    .select()
    .from(sessions)
    .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function findSessionWithQuestion(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<SessionRowWithQuestion | null> {
  const rows = await executor
    .select({
      session: sessions,
      questionKey: questions.key,
      questionTitle: questions.title,
      questionType: questions.type,
    })
    .from(sessions)
    .innerJoin(questions, eq(questions.id, sessions.questionId))
    .where(
      and(
        eq(sessions.organizationId, organizationId),
        eq(questions.organizationId, organizationId),
        eq(sessions.id, sessionId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    session: row.session,
    questionKey: row.questionKey,
    questionTitle: row.questionTitle,
    questionType: row.questionType as QuestionType,
  };
}

export async function findActiveExamineeSession(
  executor: Executor,
  organizationId: number,
  employeeId: number,
  questionId: number,
): Promise<SessionRow | null> {
  const rows = await executor
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.organizationId, organizationId),
        eq(sessions.origin, "examinee"),
        eq(sessions.status, "active"),
        eq(sessions.employeeId, employeeId),
        eq(sessions.questionId, questionId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function insertSession(
  executor: Executor,
  values: typeof sessions.$inferInsert,
): Promise<SessionRow> {
  const [row] = await executor.insert(sessions).values(values).returning();
  return row;
}

/** Re-inserts the `sessions` projection row from an Event-log snapshot. */
export async function insertSessionProjection(
  executor: Executor,
  snapshot: SessionSnapshot,
  resultJson: string | null,
): Promise<SessionRow> {
  const [row] = await executor
    .insert(sessions)
    .values({
      id: snapshot.id,
      organizationId: snapshot.organizationId,
      questionId: snapshot.questionId,
      employeeId: snapshot.employeeId,
      origin: snapshot.origin,
      status: snapshot.status,
      harnessVersion: snapshot.harnessVersion,
      configHash: snapshot.configHash,
      materialHash: snapshot.materialHash,
      modelId: snapshot.modelId,
      tokenBudget: snapshot.tokenBudget,
      executionBudgetMs: snapshot.executionBudgetMs,
      rubricSnapshot: snapshot.rubricSnapshot,
      judgeStatus: snapshot.judgeStatus,
      judgeError: snapshot.judgeError,
      timeLimitSeconds: snapshot.timeLimitSeconds,
      startedAt: snapshot.startedAt,
      endedAt: snapshot.endedAt,
      resultJson,
      lastEventSeq: snapshot.lastEventSeq,
      createdAt: snapshot.createdAt,
    })
    .returning();
  return row;
}

export type SessionProjectionPatch = Partial<
  Pick<
    typeof sessions.$inferInsert,
    | "employeeId"
    | "origin"
    | "status"
    | "harnessVersion"
    | "configHash"
    | "materialHash"
    | "modelId"
    | "tokenBudget"
    | "executionBudgetMs"
    | "rubricSnapshot"
    | "judgeStatus"
    | "judgeError"
    | "timeLimitSeconds"
    | "startedAt"
    | "endedAt"
    | "resultJson"
    | "lastEventSeq"
    | "createdAt"
  >
>;

export async function updateSessionProjection(
  executor: Executor,
  organizationId: number,
  sessionId: number,
  patch: SessionProjectionPatch,
): Promise<void> {
  await executor
    .update(sessions)
    .set(patch)
    .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)));
}

export async function listTurns(executor: Executor, organizationId: number, sessionId: number): Promise<TurnRow[]> {
  return executor
    .select()
    .from(turns)
    .where(and(eq(turns.organizationId, organizationId), eq(turns.sessionId, sessionId)))
    .orderBy(asc(turns.seq), asc(turns.id));
}

export async function insertTurn(executor: Executor, values: typeof turns.$inferInsert): Promise<TurnRow> {
  const [row] = await executor.insert(turns).values(values).returning();
  return row;
}

/** Sessions whose judge result never landed (worker crash, hard timeout). */
export async function listStalePendingSessions(
  executor: Executor,
  endedBefore: string,
): Promise<{ id: number; organizationId: number; questionKey?: string }[]> {
  const rows = await executor
    .select({
      id: sessions.id,
      organizationId: sessions.organizationId,
      questionKey: questions.key,
    })
    .from(sessions)
    .innerJoin(questions, eq(questions.id, sessions.questionId))
    .where(
      and(
        eq(sessions.judgeStatus, "pending"),
        isNotNull(sessions.endedAt),
        lt(sessions.endedAt, endedBefore),
      ),
    );
  return rows.map((row) => ({ id: row.id, organizationId: row.organizationId, questionKey: row.questionKey }));
}

export async function findAttemptById(
  executor: Executor,
  organizationId: number,
  attemptId: number,
): Promise<AttemptRow | null> {
  const rows = await executor
    .select()
    .from(attempts)
    .where(and(eq(attempts.organizationId, organizationId), eq(attempts.id, attemptId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function findAttemptBySession(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<AttemptRow | null> {
  const rows = await executor
    .select()
    .from(attempts)
    .where(and(eq(attempts.organizationId, organizationId), eq(attempts.sessionId, sessionId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function insertAttempt(executor: Executor, values: typeof attempts.$inferInsert): Promise<AttemptRow> {
  const [row] = await executor.insert(attempts).values(values).returning();
  return row;
}

export type AttemptProjectionPatch = Partial<
  Pick<
    typeof attempts.$inferInsert,
    | "status"
    | "scoredAt"
    | "promptText"
    | "selectedOptions"
    | "agentOutput"
    | "resultJson"
    | "error"
    | "weightedTotal"
    | "outputScore"
    | "promptScore"
    | "tokenScore"
    | "timeScore"
    | "executionScore"
  >
>;

export async function updateAttemptProjection(
  executor: Executor,
  organizationId: number,
  attemptId: number,
  patch: AttemptProjectionPatch,
): Promise<void> {
  await executor
    .update(attempts)
    .set(patch)
    .where(and(eq(attempts.organizationId, organizationId), eq(attempts.id, attemptId)));
}

export type TurnProjectionPatch = Partial<
  Pick<
    typeof turns.$inferInsert,
    | "status"
    | "agentOutput"
    | "aggregatedJson"
    | "tokensJson"
    | "agentDurationMs"
    | "modelId"
    | "judgeDurationMs"
    | "warningsJson"
  >
>;

export async function updateTurnProjection(
  executor: Executor,
  organizationId: number,
  turnId: number,
  patch: TurnProjectionPatch,
): Promise<void> {
  await executor
    .update(turns)
    .set(patch)
    .where(and(eq(turns.organizationId, organizationId), eq(turns.id, turnId)));
}

/** Drops the mutable Session projections (not the Event log) before a rebuild. */
export async function deleteSessionProjections(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<void> {
  await executor
    .delete(attempts)
    .where(and(eq(attempts.organizationId, organizationId), eq(attempts.sessionId, sessionId)));
  await executor.delete(turns).where(and(eq(turns.organizationId, organizationId), eq(turns.sessionId, sessionId)));
}

/**
 * Drops the Session projection row itself. The Event log has no foreign key to
 * it, so the log survives and `rebuildSessionProjections` can recreate the row.
 */
export async function deleteSessionRow(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<void> {
  await executor.delete(sessions).where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)));
}
