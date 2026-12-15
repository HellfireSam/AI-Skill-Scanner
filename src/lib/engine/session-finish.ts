/**
 * Session finish (#354).
 *
 * Prepares and records the finish write plan — Submission, scoring (synchronous
 * or deferred), Session-record creation (the per-Question `attempts` row), usage
 * attachment and judge dispatch — through the Session commit kernel. Explicit
 * finish and time-limit expiry are the only creation points for a Session record
 * and a judge job: a Turn never creates either.
 */

import { expireAssessmentAttemptRowIfDue } from "../assessment-attempts";
import { sumUsageTotals } from "../cost";
import { getDb } from "../db/client";
import { questionForDeliveredSession } from "../assessment-delivery";
import {
  buildConversationJudgeRequest,
  prepareConversationJudgePayload,
} from "../judge";
import type { JudgeJobData } from "../queue/judge";
import { listPriorConversationSubmissions } from "../repository";
import {
  advisorySubmissionVerdicts,
  screeningVerdictPayload,
} from "../screening";
import { JUDGE_EXECUTION_TIMING_MS } from "../types";
import {
  attemptInsertValues,
  scoringAttemptInsertValues,
  scoringConversationAttemptInsertValues,
  unscoredAttemptInsertValues,
} from "./attempts";
import {
  activePathTurns,
  buildConversationEvidence,
} from "./conversation";
import { listSessionEvents } from "./event-store";
import {
  artifactRowToSnapshot,
  findSessionWithQuestion,
  listArtifacts,
  listTurns,
} from "./repository";
import { toIso } from "./projections";
import {
  materialFor,
  previewJudgeSource,
  questionForSessionRow,
  resolveOptions,
} from "./runtime";
import { runSessionCommit, type FinishWrites, type FinishWritePlan } from "./session-commit";
import { getStrategy } from "./strategies";
import { composeConversationSubmission, submissionColumns } from "./submission";
import type { EngineOptions } from "./ports";
import {
  SessionEngineError,
  type SessionArtifactState,
  type SessionStatus,
  type StrategyOutcome,
} from "./types";

/**
 * Finishes (or time-limit expires) one Session through the commit kernel. A
 * zero-Turn expiry abandons the Session; an explicit finish requires at least one
 * Turn. The caller loads the resulting Session state.
 */
export async function finalizeSession(
  organizationId: number,
  sessionId: number,
  terminal: "finished" | "expired",
  now: string,
  options: EngineOptions,
): Promise<void> {
  const db = getDb();
  const sessionRow = await findSessionWithQuestion(db, organizationId, sessionId);
  if (!sessionRow) throw new SessionEngineError("SESSION_NOT_FOUND", "Session not found.");
  let question = await questionForSessionRow(organizationId, sessionRow);
  if (!question) throw new SessionEngineError("QUESTION_NOT_FOUND", "Question not found.");
  // A delivered Session's frozen published weights/policy are the source of truth
  // for this finish: scoring and the Session-record snapshot never read a later draft.
  question = await questionForDeliveredSession(organizationId, sessionRow.session, question);
  const strategy = getStrategy(question.type);
  const material = materialFor(question);
  const { judgeDispatcher } = resolveOptions(options);
  // Start the queue client before the transaction: the judge INSERT runs inside
  // the transaction, but queue startup must not hold the Session lock. An
  // Open-Ended finish with a Turn always judges; a Conversation finish judges
  // only when its pinned instrument has rubric fields (ADR-0036). A Conversation
  // with no rubric fields keeps the unscored evidence path and never starts the
  // producer queue.
  const conversationWillJudge = question.type === "conversation" && question.fields.length > 0;
  if (question.type === "open_ended" || conversationWillJudge) {
    const pendingTurns = await listTurns(db, organizationId, sessionId);
    if (pendingTurns.length > 0) await judgeDispatcher.warm?.();
  }

  const status: SessionStatus = terminal;
  await runSessionCommit<void>({
    organizationId,
    sessionId,
    now,
    inactive: "throw",
    judgeDispatcher,
    prepare: async (locked) => {
      const { tx, session, turns } = locked;
      if (turns.length === 0 && terminal === "expired") {
        return {
          kind: "write",
          result: undefined,
          plan: {
            kind: "finish",
            then: (): FinishWrites => ({ kind: "abandon", reason: "time_limit" }),
          },
        };
      }
      if (turns.length === 0) {
        throw new SessionEngineError(
          "INVALID_INPUT",
          question.type === "conversation"
            ? "Send at least one Turn before finishing."
            : "Submit an answer before finishing.",
        );
      }

      const activePath = activePathTurns(turns);
      // The Artifacts generated so far, so a Single prompt deliverable can include
      // the files the agent created (#324).
      const finalizeArtifactRows = await listArtifacts(tx, organizationId, sessionId);
      const finalizeArtifacts: SessionArtifactState[] = finalizeArtifactRows.map((artifact) => ({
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
        createdAt: toIso(artifact.createdAt) as string,
      }));
      const outcome: StrategyOutcome = await strategy.finalize({
        question,
        material,
        session,
        turns,
        activePath,
        artifacts: finalizeArtifacts,
        now,
      });

      if (outcome.kind === "unscored") {
        // Conversation: no score, but the frozen evidence contract is stored on
        // the Session record for the deferred assessment framework. The Submission is
        // composed from the Active Path at finish (#143): the final Agent reply
        // plus every Agent-generated Artifact produced on that path.
        const artifactRows = await listArtifacts(tx, organizationId, sessionId);
        const artifacts = artifactRows.map(artifactRowToSnapshot);
        const submission = composeConversationSubmission({ activePath, artifacts, updatedAt: now });
        if (!submission) {
          throw new SessionEngineError("INVALID_INPUT", "Send at least one Turn before finishing.");
        }
        // Advisory duplicate/padding detection (ADR-0033): recorded in evidence at
        // finish, never blocking. The comparison is within the Question, across
        // earlier compose-at-finish deliverable texts.
        const priorSubmissions = await listPriorConversationSubmissions(
          organizationId,
          question.id,
          sessionId,
        );
        const advisory = advisorySubmissionVerdicts({
          text: submission.text,
          priorSubmissions,
        });
        const leadEvents =
          advisory.verdicts.length > 0
            ? advisory.verdicts.map((verdict) => ({
                kind: "guardrail_verdict" as const,
                payload: {
                  ...screeningVerdictPayload(verdict),
                  submissionHash: advisory.textHash,
                  similarity: advisory.similarity,
                },
              }))
            : undefined;
        const instrumented = question.fields.length > 0;
        const plan: FinishWritePlan = {
          kind: "finish",
          ...(leadEvents !== undefined ? { leadEvents } : {}),
          then: async ({ tx: eventTx }): Promise<FinishWrites> => {
            const events = await listSessionEvents(eventTx, organizationId, sessionId);
            // The composition is the one stored deliverable: the evidence
            // snapshot, the judge payload and the Session projection all read this
            // same value.
            const evidence = buildConversationEvidence({
              session: { ...session, submission },
              turns,
              activePath,
              artifacts,
              events,
              endedAt: now,
            });
            const evidenceJson = JSON.stringify(evidence);
            const attemptUsage = sumUsageTotals(
              turns.map((turn) => ({
                tokensTotal: turn.tokensTotal,
                costAmount: turn.costAmount,
                costCurrency: turn.costCurrency,
              })),
            );
            const attempt =
              session.origin === "examinee" && session.employeeId !== null
                ? {
                    values: instrumented
                      ? scoringConversationAttemptInsertValues({
                          question,
                          session,
                          evidenceJson,
                          now,
                          usage: attemptUsage,
                        })
                      : unscoredAttemptInsertValues({
                          question,
                          session,
                          evidenceJson,
                          now,
                          usage: attemptUsage,
                        }),
                    attachUsage: true,
                  }
                : undefined;
            // A pinned instrument with rubric fields is judged for a Preview
            // Session exactly as for an examinee Session record (ticket #87,
            // ADR-0014 addendum): a preview is a real Session and its score is
            // part of its evidence, but it never creates a Session record. The job
            // is enqueued in the same transaction so a crash cannot leave a pending
            // judgment with no consumer.
            let payload: ReturnType<typeof prepareConversationJudgePayload> = null;
            if (instrumented) {
              const attachmentTexts: Record<number, string> = {};
              for (const row of artifactRows) {
                if (row.extractedText) attachmentTexts[row.id] = row.extractedText;
              }
              const budgetToken =
                session.tokenBudget ?? question.configuration?.harness.limits.maxSessionTokens ?? 0;
              const budgetExecution = session.executionBudgetMs ?? JUDGE_EXECUTION_TIMING_MS;
              payload = prepareConversationJudgePayload({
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
                endedAt: now,
                tokenBudget: budgetToken,
                executionBudgetMs: budgetExecution,
              });
            }
            return {
              kind: "complete",
              ...(attempt !== undefined ? { attempt } : {}),
              judge: (ctx) => {
                if (!payload) return null;
                const judgeJob: JudgeJobData = {
                  request: buildConversationJudgeRequest({ ...payload, passes: 1 }),
                  metadata: {
                    organizationId,
                    questionKey: question.key,
                    sessionId,
                    ...(ctx.attempt ? { attemptId: ctx.attempt.id } : {}),
                    ...(session.origin === "preview" ? { source: previewJudgeSource(sessionId) } : {}),
                  },
                };
                return judgeJob;
              },
              projection: (ctx) => ({
                status,
                endedAt: now,
                resultJson: null,
                judgeStatus: ctx.judgeJob ? "pending" : null,
                judgeError: null,
                ...submissionColumns(submission),
              }),
              terminalEvents: (ctx) => [
                {
                  kind: terminal === "finished" ? "session_finished" : "session_expired",
                  payload: {
                    status,
                    endedAt: now,
                    resultJson: null,
                    attempt: ctx.attempt,
                    evidence,
                    // The composed Submission travels in the finishing Event so a
                    // projection rebuild recreates the same Session row without
                    // writing a retired `submission_updated` Event (#143).
                    submission,
                    judgeStatus: ctx.judgeJob ? "pending" : null,
                    ...(terminal === "expired" ? { reason: "time_limit" } : {}),
                  },
                },
              ],
            };
          },
        };
        return { kind: "write", result: undefined, plan };
      }

      if (outcome.kind === "deferred") {
        // Open-Ended Prompt: the Session record starts in `scoring`, the judge job is
        // enqueued in this same transaction, and no result is fabricated. Its
        // projection has always been written before the enqueue.
        const turn = turns[0];
        const plan: FinishWritePlan = {
          kind: "finish",
          then: (): FinishWrites => ({
            kind: "complete",
            projectionBeforeJudge: true,
            ...(session.origin === "examinee" && session.employeeId !== null
              ? {
                  attempt: {
                    values: scoringAttemptInsertValues({ question, session, turn, now }),
                    attachUsage: true,
                  },
                }
              : {}),
            judge: (ctx) => ({
              request: outcome.request,
              metadata: {
                organizationId,
                questionKey: question.key,
                sessionId,
                turnId: turn.id,
                attemptId: ctx.attempt?.id,
                ...(session.origin === "preview" ? { source: previewJudgeSource(sessionId) } : {}),
              },
            }),
            projection: () => ({
              status,
              endedAt: now,
              resultJson: null,
              judgeStatus: "pending",
              judgeError: null,
            }),
            terminalEvents: (ctx) => [
              {
                kind: terminal === "finished" ? "session_finished" : "session_expired",
                payload: {
                  status,
                  endedAt: now,
                  resultJson: null,
                  attempt: ctx.attempt,
                  judgeStatus: "pending",
                  ...(terminal === "expired" ? { reason: "time_limit" } : {}),
                },
              },
            ],
          }),
        };
        return { kind: "write", result: undefined, plan };
      }

      const result = outcome.result;
      const resultJson = JSON.stringify(result);
      const plan: FinishWritePlan = {
        kind: "finish",
        then: (): FinishWrites => ({
          kind: "complete",
          ...(session.origin === "examinee" && session.employeeId !== null
            ? {
                attempt: {
                  values: attemptInsertValues({ question, session, result, now }),
                  attachUsage: false,
                },
              }
            : {}),
          projection: () => ({ status, endedAt: now, resultJson }),
          terminalEvents: (ctx) => [
            {
              kind: terminal === "finished" ? "session_finished" : "session_expired",
              payload: {
                status,
                endedAt: now,
                resultJson,
                attempt: ctx.attempt,
                ...(terminal === "expired" ? { reason: "time_limit" } : {}),
              },
            },
          ],
        }),
      };
      return { kind: "write", result: undefined, plan };
    },
  });

  // An Assessment-level Attempt auto-submits when its deadline arrives; a Session
  // finishing normally leaves its in-progress Attempt untouched (Submit assessment
  // is explicit). A row-level update keeps the Engine free of the read models.
  const attemptId = sessionRow.session.assessmentAttemptId ?? null;
  if (attemptId !== null) {
    await expireAssessmentAttemptRowIfDue({ organizationId, attemptId, now });
  }
}
