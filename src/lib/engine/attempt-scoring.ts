/**
 * Deferred Assessment Attempt scoring (#366).
 *
 * An employee Session inside an Assessment-level Attempt finishes into a
 * `pending` per-Question Session record (`attempts` row) carrying its answer /
 * transcript / deliverable and frozen evidence, with no score, no result JSON
 * and no judge job. The Attempt clock's scoring port calls
 * {@link engineAttemptScorer} at explicit Submit assessment, deadline
 * auto-submit and read reconciliation; the scorer applies every pending Session
 * record of a submitted Attempt exactly once:
 *
 * - Multiple choice: scored synchronously from the stored answer key and moved
 *   to `scored` (the `session_scored` Event replays the result);
 * - Open-Ended Prompt: the existing protocol v2 judge request is rebuilt from the
 *   pinned Question, turns and Artifacts and enqueued; the Session record moves
 *   to `scoring`, the Session projection to `judgeStatus = pending`, and the
 *   existing `applyJudgeOutcome` path completes it when the result lands;
 * - Conversation: an instrumented pin rebuilds and enqueues its protocol v5
 *   judge request the same way; a Conversation with no rubric fields settles
 *   `unscored` (No score) with no judge;
 * - a record that is already scored/scoring/unscored is skipped, so repeat
 *   Submit, reconciliation and concurrent callers never re-score or enqueue a
 *   duplicate job, and a failed dispatch leaves the record `pending` to retry.
 *
 * The Submission, evidence and composed deliverable are read from what finish
 * recorded; nothing is recomputed from a live Question. The Event log stays the
 * root: each transition appends its projection snapshot (`scoring_requested` or
 * `session_scored`) so `rebuildSessionProjections` reproduces the same state.
 */

import { and, asc, eq } from "drizzle-orm";
import type { AttemptScoring } from "../assessment-attempt-clock";
import { questionForDeliveredSession } from "../assessment-delivery";
import { getDb } from "../db/client";
import { assessmentAttempts, attempts, sessions } from "../db/schema";
import {
  buildConversationJudgeRequest,
  prepareConversationJudgePayload,
} from "../judge";
import type { JudgeJobData } from "../queue/judge";
import { JUDGE_EXECUTION_TIMING_MS, type QuestionRecord } from "../types";
import { encodeSelectedOptionIds, scoringColumns } from "./attempts";
import { activePathTurns } from "./conversation";
import { appendSessionEvents } from "./event-store";
import {
  attemptRowToSnapshot,
  sessionRowToSnapshot,
  toIso,
  turnRowToSnapshot,
} from "./projections";
import type { EngineOptions } from "./ports";
import {
  findAttemptById,
  findAttemptBySession,
  findSessionWithQuestion,
  listArtifacts,
  listTurns,
  lockSessionRow,
  updateAttemptProjection,
  updateSessionProjection,
} from "./repository";
import { materialFor, questionForSessionRow, resolveOptions } from "./runtime";
import { getStrategy } from "./strategies";
import { composeConversationSubmission } from "./submission";
import {
  SessionEngineError,
  type AttemptSnapshot,
  type SessionArtifactState,
  type SessionSnapshot,
  type StrategyOutcome,
  type TurnSnapshot,
} from "./types";

type ArtifactRows = Awaited<ReturnType<typeof listArtifacts>>;

function artifactsForFinalize(rows: ArtifactRows, now: string): SessionArtifactState[] {
  return rows.map((artifact) => ({
    id: artifact.id,
    kind: artifact.kind as SessionArtifactState["kind"],
    turnId: artifact.turnId,
    filename: artifact.filename,
    mimeType: artifact.mimeType,
    sizeBytes: artifact.sizeBytes,
    scanStatus: artifact.scanStatus as SessionArtifactState["scanStatus"],
    extractedCharacterCount: artifact.extractedText === null ? null : artifact.extractedText.length,
    extractedText: artifact.extractedText,
    downloadUrl: null,
    createdAt: toIso(artifact.createdAt) ?? now,
  }));
}

/** The unchanged protocol v2 judge job finish used to enqueue for an Open-Ended Session. */
function openEndedJudgeJobFor(args: {
  organizationId: number;
  sessionId: number;
  attemptId: number;
  questionKey: string;
  outcome: StrategyOutcome;
  turnId: number;
}): JudgeJobData {
  if (args.outcome.kind !== "deferred") {
    throw new SessionEngineError("EVENT_LOG_CORRUPT", "A deferred outcome has no judge request.");
  }
  return {
    request: args.outcome.request,
    metadata: {
      organizationId: args.organizationId,
      questionKey: args.questionKey,
      sessionId: args.sessionId,
      turnId: args.turnId,
      attemptId: args.attemptId,
    },
  };
}

/**
 * The unchanged protocol v5 Conversation judge job finish used to enqueue for an
 * instrumented Conversation: the same payload, metadata and `judgeJobKey`
 * (`attempt:<attemptId>`), built from the recorded Submission and evidence.
 */
function conversationJudgeJobFor(args: {
  organizationId: number;
  attemptId: number;
  question: QuestionRecord;
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  activePath: TurnSnapshot[];
  artifactRows: ArtifactRows;
  now: string;
}): JudgeJobData | null {
  const { organizationId, attemptId, question, session, turns, activePath, artifactRows, now } = args;
  const submission =
    session.submission ??
    composeConversationSubmission({
      activePath,
      artifacts: artifactsForFinalize(artifactRows, now),
      updatedAt: session.endedAt ?? now,
    });
  const attachmentTexts: Record<number, string> = {};
  for (const row of artifactRows) {
    if (row.extractedText) attachmentTexts[row.id] = row.extractedText;
  }
  const budgetToken = session.tokenBudget ?? question.configuration?.harness.limits.maxSessionTokens ?? 0;
  const budgetExecution = session.executionBudgetMs ?? JUDGE_EXECUTION_TIMING_MS;
  const payload = prepareConversationJudgePayload({
    question,
    turns: turns.map((turn) => ({
      id: turn.id,
      examineeInput: turn.examineeInput,
      agentOutput: turn.agentOutput,
      tokensTotal: turn.tokensTotal,
      agentDurationMs: turn.agentDurationMs,
    })),
    activePathTurnIds: activePath.map((turn) => turn.id),
    submission,
    artifacts: artifactRows.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      turnId: artifact.turnId,
      filename: artifact.filename,
      mimeType: artifact.mimeType,
    })),
    attachmentTexts,
    startedAt: session.startedAt,
    endedAt: session.endedAt ?? now,
    tokenBudget: budgetToken,
    executionBudgetMs: budgetExecution,
  });
  if (!payload) return null;
  return {
    request: buildConversationJudgeRequest({ ...payload, passes: 1 }),
    metadata: {
      organizationId,
      questionKey: question.key,
      sessionId: session.id,
      attemptId,
    },
  };
}

/** Scores one still-pending Session record of a submitted Attempt exactly once. */
async function scorePendingSession(args: {
  organizationId: number;
  attemptId: number;
  sessionId: number;
  now: string;
  engineOptions: EngineOptions;
}): Promise<void> {
  const { organizationId, attemptId, sessionId, now, engineOptions } = args;
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) return;
  if (sessionRow.session.origin !== "examinee") return;
  if (sessionRow.session.assessmentAttemptId !== attemptId) return;
  let question = await questionForSessionRow(organizationId, sessionRow);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  // The pinned published weights/policy are the source of truth for scoring, the
  // same Question resolution finish used (#334).
  question = await questionForDeliveredSession(organizationId, sessionRow.session, question);
  const material = materialFor(question);
  const strategy = getStrategy(question.type);
  const { judgeDispatcher } = resolveOptions(engineOptions);
  const willJudge =
    question.type === "open_ended" || (question.type === "conversation" && question.fields.length > 0);
  if (willJudge) await judgeDispatcher.warm?.();

  await db.transaction(async (tx) => {
    await lockSessionRow(tx, organizationId, sessionId);
    const lockedRow = await findSessionWithQuestion(tx, organizationId, sessionId);
    if (!lockedRow) return;
    const current = lockedRow.session;
    if (current.origin !== "examinee" || current.assessmentAttemptId !== attemptId) return;
    if (current.status !== "finished" && current.status !== "expired") return;
    // Only a submitted Attempt scores: an in-progress Attempt keeps every
    // finished Question `pending` until explicit Submit or the deadline.
    const [attemptState] = await tx
      .select({ status: assessmentAttempts.status })
      .from(assessmentAttempts)
      .where(and(eq(assessmentAttempts.organizationId, organizationId), eq(assessmentAttempts.id, attemptId)))
      .limit(1);
    if (!attemptState || attemptState.status !== "submitted") return;
    // Idempotency gate: the row was `pending` when selected, but another caller
    // may have scored/dispatched it while this transaction waited for the lock.
    const attempt = await findAttemptBySession(tx, organizationId, sessionId);
    if (!attempt || attempt.status !== "pending") return;

    const session = sessionRowToSnapshot(current);
    const turns = (await listTurns(tx, organizationId, sessionId)).map(turnRowToSnapshot);
    const activePath = activePathTurns(turns);
    const artifactRows = await listArtifacts(tx, organizationId, sessionId);
    const outcome = await strategy.finalize({
      question,
      material,
      session,
      turns,
      activePath,
      artifacts: artifactsForFinalize(artifactRows, now),
      now,
    });

    if (outcome.kind === "scored") {
      // Multiple choice: apply the answer-key result synchronously at Submit.
      const result = outcome.result;
      const resultJson = JSON.stringify(result);
      await updateAttemptProjection(tx, organizationId, attempt.id, {
        status: "scored",
        scoredAt: now,
        promptText: result.prompt,
        selectedOptions: result.mc ? encodeSelectedOptionIds(result.mc.selectedOptionIds) : null,
        agentOutput: result.agentOutput,
        resultJson,
        error: null,
        tokensTotal: result.tokens?.total ?? 0,
        costAmount: 0,
        costCurrency: "USD",
        ...scoringColumns(result),
      });
      const updated = await findAttemptById(tx, organizationId, attempt.id);
      const attemptSnapshot = updated ? attemptRowToSnapshot(updated) : null;
      await updateSessionProjection(tx, organizationId, sessionId, { resultJson });
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: "system",
        createdAt: now,
        events: [
          {
            kind: "session_scored",
            payload: { resultJson, attempt: attemptSnapshot },
          },
        ],
      });
      return;
    }

    if (outcome.kind === "deferred") {
      // Open-Ended Single prompt: rebuild and enqueue its protocol v2 judge job
      // exactly as finish used to, now at Submit assessment.
      const turn = turns[0];
      if (!turn) throw new SessionEngineError("EVENT_LOG_CORRUPT", "A judged Session has no Turn.");
      const judgeJob = openEndedJudgeJobFor({
        organizationId,
        sessionId,
        attemptId: attempt.id,
        questionKey: question.key,
        outcome,
        turnId: turn.id,
      });
      await updateAttemptProjection(tx, organizationId, attempt.id, { status: "scoring", error: null });
      const updated = await findAttemptById(tx, organizationId, attempt.id);
      const attemptSnapshot: AttemptSnapshot | null = updated ? attemptRowToSnapshot(updated) : null;
      await updateSessionProjection(tx, organizationId, sessionId, {
        judgeStatus: "pending",
        judgeError: null,
      });
      await judgeDispatcher.enqueue(tx, judgeJob);
      await appendSessionEvents(tx, {
        organizationId,
        sessionId,
        actor: "system",
        createdAt: now,
        events: [
          {
            kind: "scoring_requested",
            payload: { attempt: attemptSnapshot, judgeStatus: "pending" },
          },
        ],
      });
      return;
    }

    // Conversation: an instrumented pin enqueues its protocol v5 judge job; a
    // Conversation with no rubric fields settles `unscored` with no judge.
    const instrumented = question.type === "conversation" && question.fields.length > 0;
    const judgeJob = instrumented
      ? conversationJudgeJobFor({
          organizationId,
          attemptId: attempt.id,
          question,
          session,
          turns,
          activePath,
          artifactRows,
          now,
        })
      : null;
    if (instrumented && !judgeJob) {
      throw new SessionEngineError(
        "EVENT_LOG_CORRUPT",
        "An instrumented Conversation has no judge payload at scoring time.",
      );
    }
    await updateAttemptProjection(tx, organizationId, attempt.id, {
      status: instrumented ? "scoring" : "unscored",
      error: null,
    });
    const updated = await findAttemptById(tx, organizationId, attempt.id);
    const attemptSnapshot: AttemptSnapshot | null = updated ? attemptRowToSnapshot(updated) : null;
    if (instrumented && judgeJob) {
      await updateSessionProjection(tx, organizationId, sessionId, {
        judgeStatus: "pending",
        judgeError: null,
      });
      await judgeDispatcher.enqueue(tx, judgeJob);
    }
    await appendSessionEvents(tx, {
      organizationId,
      sessionId,
      actor: "system",
      createdAt: now,
      events: [
        {
          kind: "scoring_requested",
          payload: { attempt: attemptSnapshot, judgeStatus: instrumented ? "pending" : null },
        },
      ],
    });
  });
}

/**
 * The production Attempt-scoring port: score every pending Session record of a
 * submitted Attempt exactly once, retrying any record left pending by an earlier
 * failed dispatch. A submitted Attempt with no pending records is a cheap no-op.
 */
export const engineAttemptScorer: AttemptScoring = async ({
  organizationId,
  attemptId,
  now,
  engineOptions,
}) => {
  const db = getDb();
  const [attemptRow] = await db
    .select({ status: assessmentAttempts.status })
    .from(assessmentAttempts)
    .where(and(eq(assessmentAttempts.organizationId, organizationId), eq(assessmentAttempts.id, attemptId)))
    .limit(1);
  if (!attemptRow || attemptRow.status !== "submitted") return;

  // The pending Session records of this Attempt, in Session order. The query is
  // by stored `pending` status, so a record that already moved to
  // scored/scoring/unscored is never selected again.
  const pendingRows = await db
    .select({ sessionId: attempts.sessionId })
    .from(attempts)
    .innerJoin(sessions, eq(sessions.id, attempts.sessionId))
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.status, "pending"),
        eq(sessions.organizationId, organizationId),
        eq(sessions.assessmentAttemptId, attemptId),
      ),
    )
    .orderBy(asc(attempts.sessionId));
  for (const row of pendingRows) {
    if (row.sessionId === null) continue;
    try {
      await scorePendingSession({
        organizationId,
        attemptId,
        sessionId: row.sessionId,
        now,
        engineOptions: engineOptions ?? {},
      });
    } catch {
      // A failed dispatch or scoring step leaves that Question's Session record
      // `pending` for the next Submit or read reconciliation; the other pending
      // Questions still score.
    }
  }
};
