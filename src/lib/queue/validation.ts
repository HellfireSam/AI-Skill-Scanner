/**
 * Queued Validation (pg-boss backed by Postgres, ticket #14).
 *
 * Validation is admin-triggered but never runs in a request: the Config View
 * inserts a `queued` validation row and publishes a `validation.run` job. The
 * worker consumes it, marks the row `running`, replays every Reference Answer
 * through the same Harness Profile + Judging Pipeline as live scoring, then
 * settles the row `passed`/`failed` with per-case results and the hashes it
 * covered.
 *
 * The queue contract mirrors judging: one in-flight run per Question through a
 * single-key policy, bounded retries with exponential backoff, a hard timeout,
 * and a dead letter queue so a poison run is visible instead of leaving a
 * Question stuck in `queued`.
 */

import type { PgBoss, SendOptions } from "pg-boss";
import type { Executor } from "../engine/db";
import { createLogger, type Logger } from "../logging";
import { failValidation, getQuestionById, markValidationRunning, settleValidation } from "../repository";
import { hasRecordedConversationJudge, recordedConversationJudgeRun } from "../fixture-replay";
import { isFixtureProviderMode } from "../provider";
import type { QuestionType } from "../types";
import { databaseForTransaction } from "./judge";
import { evaluateQuestionPipeline, type ValidationOutcome, type ValidationRunOptions } from "../validation";

const logger = createLogger({ component: "web", queue: "validation" });

export const VALIDATION_JOB = "validation.run";
export const VALIDATION_DEAD_LETTER_QUEUE = "validation.run.dlq";

export interface ValidationJobData {
  validationId: number;
  organizationId: number;
  questionId: number;
  questionKey: string;
}

export interface ValidationQueueOptions {
  retryLimit?: number;
  retryDelaySeconds?: number;
  expireInSeconds?: number;
}

const DEFAULT_RETRY_LIMIT = 1;
const DEFAULT_RETRY_DELAY_SECONDS = 5;
/** Validation makes several real model calls; the worker's hard timeout is minutes, not seconds. */
export const VALIDATION_EXPIRE_SECONDS = 900;

/** Stable idempotency key: at most one queued/running run per Question. */
export function validationJobKey(data: Pick<ValidationJobData, "questionId">): string {
  return `validation:question:${data.questionId}`;
}

async function ensureQueue(boss: PgBoss, name: string): Promise<void> {
  if ((await boss.getQueue(name)) === null) await boss.createQueue(name);
}

export async function ensureValidationQueue(boss: PgBoss, options: ValidationQueueOptions = {}): Promise<void> {
  await ensureQueue(boss, VALIDATION_DEAD_LETTER_QUEUE);
  if ((await boss.getQueue(VALIDATION_JOB)) === null) {
    await boss.createQueue(VALIDATION_JOB, {
      // `stately` permits one job per state per singleton key, so a second
      // trigger while a run is queued or running cannot duplicate work.
      policy: "stately",
      retryLimit: options.retryLimit ?? DEFAULT_RETRY_LIMIT,
      retryDelay: options.retryDelaySeconds ?? DEFAULT_RETRY_DELAY_SECONDS,
      retryBackoff: true,
      expireInSeconds: options.expireInSeconds ?? VALIDATION_EXPIRE_SECONDS,
      deadLetter: VALIDATION_DEAD_LETTER_QUEUE,
    });
  }
}

/**
 * Publishes a validation run. Returns null when an identical run (same Question)
 * is already queued or running, which is what makes a double-click idempotent.
 */
export async function sendValidationJob(
  boss: PgBoss,
  data: ValidationJobData,
  options: ValidationQueueOptions = {},
): Promise<string | null> {
  await ensureValidationQueue(boss, options);
  const sendOptions: SendOptions = { singletonKey: validationJobKey(data) };
  if (options.retryLimit !== undefined) sendOptions.retryLimit = options.retryLimit;
  if (options.retryDelaySeconds !== undefined) sendOptions.retryDelay = options.retryDelaySeconds;
  if (options.expireInSeconds !== undefined) sendOptions.expireInSeconds = options.expireInSeconds;
  return boss.send(VALIDATION_JOB, data, sendOptions);
}

/**
 * Publishes the job inside the caller's transaction through the pg-boss `db`
 * option, so the `queued` run row and the job commit or roll back together
 * (the same invariant judging uses for `session_finished`). The queue must exist
 * first; `getQueueClient()` ensures that before the transaction opens.
 */
export async function sendValidationJobInTransaction(
  boss: PgBoss,
  tx: Executor,
  data: ValidationJobData,
  options: ValidationQueueOptions = {},
): Promise<string | null> {
  await ensureValidationQueue(boss, options);
  return boss.send(
    VALIDATION_JOB,
    data,
    {
      singletonKey: validationJobKey(data),
      db: databaseForTransaction(tx),
      ...(options.retryLimit !== undefined ? { retryLimit: options.retryLimit } : {}),
      ...(options.retryDelaySeconds !== undefined ? { retryDelay: options.retryDelaySeconds } : {}),
      ...(options.expireInSeconds !== undefined ? { expireInSeconds: options.expireInSeconds } : {}),
    },
  );
}

export type ValidationRunner = (data: ValidationJobData) => Promise<ValidationOutcome>;

/**
 * The Conversation judge seam Validation should use in fixture mode (#170).
 *
 * Fixture mode replays the Agent Under Test from committed provider exchanges, but
 * the protocol-v4 Conversation judge is a model call too: the offline acceptance
 * image has no Python and no provider key, so an instrumented Conversation's
 * Validation could never settle and Ready could never be restored. In fixture mode
 * replay the Question's committed Reference Conversation verdicts instead, exactly
 * as the offline seed does. An injected seam always wins, and a Question with no
 * committed verdict fixture keeps the default judge path — a loud failure rather
 * than an invented judgement.
 */
export function fixtureModeConversationJudgeRunner(
  questionKey: string,
  questionType: QuestionType,
  runOptions: ValidationRunOptions,
): ValidationRunOptions["conversationJudgeRunner"] | undefined {
  if (runOptions.conversationJudgeRunner) return runOptions.conversationJudgeRunner;
  if (questionType !== "conversation" || !isFixtureProviderMode()) return undefined;
  if (!hasRecordedConversationJudge(questionKey)) return undefined;
  return recordedConversationJudgeRun(questionKey);
}

/** The default runner: load the Question in its Organization and replay the Reference Answers. */
export function createDefaultValidationRunner(runOptions: ValidationRunOptions = {}): ValidationRunner {
  return async (data) => {
    const question = await getQuestionById(data.organizationId, data.questionId);
    if (!question) throw new Error(`Question ${data.questionKey} is no longer available for validation.`);
    const conversationJudgeRunner = fixtureModeConversationJudgeRunner(
      data.questionKey,
      question.type,
      runOptions,
    );
    return evaluateQuestionPipeline(question, {
      ...runOptions,
      // The owning-Assessment weight lookup is tenant-scoped by the job's own
      // Organization (#428, ADR-0085).
      organizationId: data.organizationId,
      ...(conversationJudgeRunner ? { conversationJudgeRunner } : {}),
    });
  };
}

export interface ValidationHandlerOptions extends ValidationQueueOptions {
  /** Override the validation computation (offline tests inject recorded evidence). */
  runner?: ValidationRunner;
  /** Seams passed to the default runner so tests need no provider key or Python. */
  runOptions?: ValidationRunOptions;
}

export interface ValidationHandlerHooks {
  /** Marks the run `running` so the Config View shows progress while it executes. */
  onStarted?: (data: ValidationJobData) => Promise<boolean> | boolean;
  /** Applies the outcome to the stored run row. */
  onOutcome?: (data: ValidationJobData, outcome: ValidationOutcome) => Promise<void> | void;
  /** Records a terminal failure after the retries are exhausted. */
  onTerminalFailure?: (data: ValidationJobData, error: Error) => Promise<void> | void;
}

/** Registers the consumer that runs queued validation through the harness and judge. */
export async function registerValidationHandler(
  boss: PgBoss,
  handlerLogger: Logger,
  options: ValidationHandlerOptions & ValidationHandlerHooks = {},
): Promise<void> {
  await ensureValidationQueue(boss, options);
  const queue = await boss.getQueue(VALIDATION_JOB);
  const retryLimit = options.retryLimit ?? queue?.retryLimit ?? DEFAULT_RETRY_LIMIT;
  const runner = options.runner ?? createDefaultValidationRunner(options.runOptions);
  const onStarted =
    options.onStarted ??
    ((data: ValidationJobData) => markValidationRunning(data.organizationId, data.validationId));
  const onOutcome =
    options.onOutcome ??
    (async (data: ValidationJobData, outcome: ValidationOutcome) => {
      await settleValidation(data.organizationId, data.validationId, outcome);
    });
  const onTerminalFailure =
    options.onTerminalFailure ??
    (async (data: ValidationJobData, error: Error) => {
      await failValidation(data.organizationId, data.validationId, error.message);
    });

  await boss.work<ValidationJobData>(
    VALIDATION_JOB,
    { batchSize: 1, pollingIntervalSeconds: 1 },
    async ([job]) => {
      const data = job.data;
      const started = Date.now();
      handlerLogger.info("validation job started", {
        jobId: job.id,
        questionKey: data.questionKey,
        validationId: data.validationId,
        attempt: job.retryCount + 1,
      });
      try {
        const claimed = await onStarted(data);
        if (claimed === false) {
          handlerLogger.info("validation job skipped", { jobId: job.id, validationId: data.validationId });
          return { skipped: true };
        }
        const outcome = await runner(data);
        await onOutcome(data, outcome);
        handlerLogger.info("validation job completed", {
          jobId: job.id,
          questionKey: data.questionKey,
          validationId: data.validationId,
          passed: outcome.passed,
          cases: outcome.results.length,
          durationMs: Date.now() - started,
        });
        return { passed: outcome.passed };
      } catch (error) {
        const terminal = job.retryCount >= retryLimit;
        handlerLogger.warn("validation job failed", {
          jobId: job.id,
          questionKey: data.questionKey,
          validationId: data.validationId,
          attempt: job.retryCount + 1,
          terminal,
          error,
        });
        if (terminal) {
          try {
            await onTerminalFailure(data, error instanceof Error ? error : new Error(String(error)));
            logger.error("validation job terminally failed", {
              jobId: job.id,
              validationId: data.validationId,
            });
          } catch (markError) {
            logger.error("could not record the terminal validation failure", {
              jobId: job.id,
              validationId: data.validationId,
              error: markError,
            });
          }
        }
        throw error;
      }
    },
  );
}
