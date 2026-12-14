/**
 * Organization-scoped persistence access for the Session Engine.
 *
 * The engine never accepts a Session or Question from outside the caller's
 * Organization: every helper takes `organizationId` and filters on it (ADR-0010).
 * These functions are the projection read/write path used by the engine facade
 * and by the projection rebuild.
 */

import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { artifacts, attempts, events, questions, sessions, turns, usageRecords } from "../db/schema";
import type { ArtifactRow, AttemptRow, SessionRow, TurnRow } from "../db/schema";
import type { QuestionType } from "../types";
import { submissionColumns } from "./submission";
import type { ArtifactSnapshot, SessionEvent, SessionSnapshot } from "./types";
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
      assessmentId: snapshot.assessmentId,
      assessmentVersionId: snapshot.assessmentVersionId,
      assessmentAttemptId: snapshot.assessmentAttemptId,
      employeeId: snapshot.employeeId,
      origin: snapshot.origin,
      status: snapshot.status,
      harnessVersion: snapshot.harnessVersion,
      configHash: snapshot.configHash,
      materialHash: snapshot.materialHash,
      modelId: snapshot.modelId,
      configurationVersion: snapshot.configurationVersion,
      harnessHash: snapshot.harnessHash,
      effectivePrompt: snapshot.effectivePrompt,
      liveTestCaseId: snapshot.liveTestCaseId,
      tokenBudget: snapshot.tokenBudget,
      executionBudgetMs: snapshot.executionBudgetMs,
      rubricSnapshot: snapshot.rubricSnapshot,
      judgeStatus: snapshot.judgeStatus,
      judgeError: snapshot.judgeError,
      ...(snapshot.submission
        ? submissionColumns(snapshot.submission)
        : { submissionText: null, submissionArtifactIds: "[]", submissionUpdatedAt: null }),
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
    | "submissionText"
    | "submissionArtifactIds"
    | "submissionUpdatedAt"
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

export async function listArtifacts(
  executor: Executor,
  organizationId: number,
  sessionId: number,
): Promise<ArtifactRow[]> {
  return executor
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.sessionId, sessionId)))
    .orderBy(asc(artifacts.id));
}

export async function insertArtifact(
  executor: Executor,
  values: typeof artifacts.$inferInsert,
): Promise<ArtifactRow> {
  const [row] = await executor.insert(artifacts).values(values).returning();
  return row;
}

/** Links a Turn-input Artifact to the Turn it was sent with (ADR-0031). */
export async function updateArtifactTurn(
  executor: Executor,
  organizationId: number,
  artifactId: number,
  turnId: number,
): Promise<void> {
  await executor
    .update(artifacts)
    .set({ turnId })
    .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.id, artifactId)));
}

export async function findArtifactById(
  executor: Executor,
  organizationId: number,
  artifactId: number,
): Promise<ArtifactRow | null> {
  const rows = await executor
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.id, artifactId)))
    .limit(1);
  return rows[0] ?? null;
}

export function artifactRowToSnapshot(row: ArtifactRow): ArtifactSnapshot {
  return {
    id: row.id,
    organizationId: row.organizationId,
    sessionId: row.sessionId,
    questionId: row.questionId,
    employeeId: row.employeeId,
    kind: row.kind as ArtifactSnapshot["kind"],
    turnId: row.turnId,
    toolCallId: row.toolCallId,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    contentHash: row.contentHash,
    storageKey: row.storageKey,
    scanStatus: row.scanStatus as ArtifactSnapshot["scanStatus"],
    scanDetail: row.scanDetail,
    extractedText: row.extractedText,
    extraction: decodeExtraction(row.extractionJson),
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

/**
 * Parses stored extraction provenance into a canonical shape. The projection
 * rebuild serialises the Event payload (whose keys are sorted) back to JSON, so
 * the decoder must not expose the stored key order or a G3 rebuild would compare
 * unequal for identical evidence.
 */
function decodeExtraction(json: string | null): ArtifactSnapshot["extraction"] {
  if (!json) return null;
  let raw: Record<string, unknown>;
  try {
    const parsed = JSON.parse(json) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    raw = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const numberOrNull = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) ? value : null;
  return {
    extractor: typeof raw.extractor === "string" ? raw.extractor : "",
    extractorVersion: typeof raw.extractorVersion === "string" ? raw.extractorVersion : "",
    format: typeof raw.format === "string" ? raw.format : "",
    pageCount: numberOrNull(raw.pageCount),
    sheetCount: numberOrNull(raw.sheetCount),
    characterCount: numberOrNull(raw.characterCount) ?? 0,
    originalCharacterCount: numberOrNull(raw.originalCharacterCount) ?? 0,
    truncated: raw.truncated === true,
    warnings: Array.isArray(raw.warnings)
      ? raw.warnings.filter((warning): warning is string => typeof warning === "string")
      : [],
    durationMs: numberOrNull(raw.durationMs) ?? 0,
  };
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

/** Idempotent Turn submission: the Turn already recorded for this client request id. */
export async function findTurnByClientRequestId(
  executor: Executor,
  organizationId: number,
  sessionId: number,
  clientRequestId: string,
): Promise<TurnRow | null> {
  const rows = await executor
    .select()
    .from(turns)
    .where(
      and(
        eq(turns.organizationId, organizationId),
        eq(turns.sessionId, sessionId),
        eq(turns.clientRequestId, clientRequestId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/** Events after a sequence number, for the SSE tail and resume. */
export async function listSessionEventsAfter(
  executor: Executor,
  organizationId: number,
  sessionId: number,
  afterSeq: number,
): Promise<SessionEvent[]> {
  const rows = await executor
    .select()
    .from(events)
    .where(
      and(
        eq(events.organizationId, organizationId),
        eq(events.sessionId, sessionId),
        gt(events.seq, afterSeq),
      ),
    )
    .orderBy(asc(events.seq));
  return rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    sessionId: row.sessionId,
    seq: row.seq,
    kind: row.kind as SessionEvent["kind"],
    actor: row.actor as SessionEvent["actor"],
    payload: JSON.parse(row.payloadJson) as Record<string, unknown>,
    prevHash: row.prevHash,
    hash: row.hash,
    createdAt: row.createdAt,
  }));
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
    | "tokensTotal"
    | "costAmount"
    | "costCurrency"
    | "weightedTotal"
    | "outputScore"
    | "promptScore"
    | "tokenScore"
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
  await executor.delete(artifacts).where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.sessionId, sessionId)));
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

/** Links the Session's pre-Attempt usage rows to the Attempt created at finish. */
export async function attachUsageToAttempt(
  executor: Executor,
  organizationId: number,
  sessionId: number,
  attemptId: number,
): Promise<void> {
  await executor
    .update(usageRecords)
    .set({ attemptId })
    .where(
      and(
        eq(usageRecords.organizationId, organizationId),
        eq(usageRecords.sessionId, sessionId),
        isNull(usageRecords.attemptId),
      ),
    );
}

/**
 * Counts the Session's recorded invocations of networked Skill Tools (ADR-0037).
 * The per-Session egress budget is derived from the Event log rather than a
 * counter column: the log is authoritative and survives a projection rebuild.
 * A refused or failed invocation still counts — the budget is a fail-closed
 * ceiling on how often a model may attempt external access, not a billing counter
 * that would need the (not-yet-recorded) per-call evidence to be exact.
 */
export async function countSessionEgressCalls(
  executor: Executor,
  organizationId: number,
  sessionId: number,
  skillNames: readonly string[],
): Promise<number> {
  if (skillNames.length === 0) return 0;
  const rows = await executor
    .select({ total: sql<number>`count(*)::int` })
    .from(events)
    .where(
      and(
        eq(events.organizationId, organizationId),
        eq(events.sessionId, sessionId),
        eq(events.kind, "skill_invoked"),
        inArray(sql<string>`(${events.payloadJson}::json ->> 'skill')`, [...skillNames]),
      ),
    );
  return rows[0]?.total ?? 0;
}
