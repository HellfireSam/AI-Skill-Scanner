/**
 * Judging queue (pg-boss backed by Postgres).
 *
 * The web/engine process only enqueues; the worker process consumes. Judging is
 * never executed in a request path (ADR-0012). The queue is the operational
 * contract for that boundary:
 *
 * - jobs are idempotent per Session/Turn (plus run index) through a singleton key;
 * - failures retry with exponential backoff up to a bounded limit;
 * - a poison job is dead-lettered with its payload visible for replay;
 * - the job has a hard timeout; the Python worker is additionally killed at the
 *   same bound by `runJudgeWorker`;
 * - `replayJudgeJob` re-runs a specific job from its recorded evidence.
 *
 * The job payload carries the whole protocol v2 request plus engine identifiers,
 * so a dead-lettered job is self-describing evidence: no foreign key needed to
 * reproduce the judgement.
 */

import type { Db, PgBoss, SendOptions } from "pg-boss";
import { loadServerConfig } from "../db/config";
import { transactionClient } from "../db/client";
import type { Executor } from "../engine/db";
import { createLogger, type Logger } from "../logging";
import { hydrateJudgeRequest, sanitizeJudgeRequest } from "../judge";
import type { JudgeWorkerRequest } from "../judge/protocol";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../judge/protocol-v4";
import type { ConversationJudgeRequest } from "../judge/protocol-v4";
import {
  runConversationJudgeWorker,
  runJudgeWorker,
  type ConversationJudgeWorkerRun,
  type JudgeWorkerRun,
} from "../judge/worker";

const logger = createLogger({ component: "web", queue: "judge" });

export const JUDGE_JOB = "judge.run";
export const JUDGE_DEAD_LETTER_QUEUE = "judge.run.dlq";

export interface JudgeJobMetadata {
  questionKey: string;
  /** Organization scope so the worker can apply the result tenant-safely. */
  organizationId?: number;
  /** Engine identifiers; absent for validation/one-off jobs. */
  sessionId?: number | string;
  turnId?: number | string;
  attemptId?: number | string;
  /** Which Repeat Count run this job belongs to; omit when one job covers all runs. */
  run?: number;
  /** Human-readable provenance, e.g. "validation:meridian-q3". */
  source?: string;
}

/** A recorded judge request: Open-Ended (protocol v2) or Conversation (v4). */
export type JudgeJobRequest = JudgeWorkerRequest | ConversationJudgeRequest;

export interface JudgeJobData {
  request: JudgeJobRequest;
  metadata: JudgeJobMetadata;
}

/** A judge-client run: v2 per-run judgements or v4 per-field verdicts. */
export type JudgeJobRun = JudgeWorkerRun | ConversationJudgeWorkerRun;

/** Stable idempotency key: one judging job per Session/Turn (per run if split). */
export function judgeJobKey(metadata: JudgeJobMetadata): string {
  if (metadata.sessionId !== undefined && metadata.turnId !== undefined) {
    // One job per Turn covers all Repeat Count runs; if a producer splits runs
    // into separate jobs, the run index keeps them distinct.
    return `session:${metadata.sessionId}:turn:${metadata.turnId}:run:${metadata.run ?? 0}`;
  }
  if (metadata.attemptId !== undefined) return `attempt:${metadata.attemptId}`;
  if (metadata.source) return `source:${metadata.source}`;
  return `question:${metadata.questionKey}:run:${metadata.run ?? 0}`;
}

async function ensureQueue(boss: PgBoss, name: string): Promise<void> {
  if ((await boss.getQueue(name)) === null) await boss.createQueue(name);
}

export interface JudgeQueueOptions {
  retryLimit?: number;
  retryDelaySeconds?: number;
  expireInSeconds?: number;
}

interface JudgeQueueSettings {
  retryLimit: number;
  retryDelay: number;
  retryBackoff: boolean;
  expireInSeconds: number;
  deadLetter: string;
}

/** The bounded retry/backoff/timeout/dead-letter settings every judge job gets. */
function judgeQueueSettings(bossOptions: JudgeQueueOptions): JudgeQueueSettings {
  const config = loadServerConfig();
  return {
    retryLimit: bossOptions.retryLimit ?? config.judgeRetryLimit,
    retryDelay: bossOptions.retryDelaySeconds ?? config.judgeRetryDelaySeconds,
    retryBackoff: true,
    expireInSeconds: bossOptions.expireInSeconds ?? config.judgeTimeoutSeconds,
    deadLetter: JUDGE_DEAD_LETTER_QUEUE,
  };
}

/** Creates the judge queue with bounded retries, backoff, timeout and dead letter. */
export async function ensureJudgeQueue(boss: PgBoss, options: JudgeQueueOptions = {}): Promise<void> {
  await ensureQueue(boss, JUDGE_DEAD_LETTER_QUEUE);
  if ((await boss.getQueue(JUDGE_JOB)) === null) {
    await boss.createQueue(JUDGE_JOB, {
      // `stately` allows one job per state per singleton key, so a retried
      // Session/Turn cannot enqueue a duplicate while the first is queued or
      // running. A finished job no longer blocks a new one.
      policy: "stately",
      ...judgeQueueSettings(options),
    });
  }
}

/**
 * Applies the configured retry/timeout settings to a judge queue that already
 * exists. `createQueue` options only take effect the first time a queue is made,
 * so without this a deployment that raised `JUDGE_TIMEOUT_SECONDS` for the
 * Conversation assessor (ADR-0053) would keep enforcing the old hard timeout
 * forever. The worker calls it once at startup; request paths do not need it.
 */
export async function syncJudgeQueueSettings(
  boss: PgBoss,
  options: JudgeQueueOptions = {},
): Promise<void> {
  await ensureJudgeQueue(boss, options);
  await boss.updateQueue(JUDGE_JOB, judgeQueueSettings(options));
}

/**
 * Enqueues a judging job. Returns null when an identical job (same Session/Turn)
 * is already queued or running, which is what makes turn retries idempotent.
 */
export async function sendJudgeJob(
  boss: PgBoss,
  data: JudgeJobData,
  options: JudgeQueueOptions = {},
): Promise<string | null> {
  await ensureJudgeQueue(boss, options);
  const sendOptions: SendOptions = { singletonKey: judgeJobKey(data.metadata) };
  if (options.retryLimit !== undefined) sendOptions.retryLimit = options.retryLimit;
  if (options.retryDelaySeconds !== undefined) sendOptions.retryDelay = options.retryDelaySeconds;
  if (options.expireInSeconds !== undefined) sendOptions.expireInSeconds = options.expireInSeconds;
  // Queue payloads are persisted evidence; never write the provider credential.
  return boss.send(JUDGE_JOB, { ...data, request: sanitizeJudgeRequest(data.request) }, sendOptions);
}

/**
 * Adapts a Drizzle Postgres transaction into the pg-boss `IDatabase` seam, so a
 * job INSERT can join the engine's transaction. The pg-boss `db` option is the
 * supported way to publish a job atomically with application writes.
 */
export function databaseForTransaction(tx: Executor): Db {
  const client = transactionClient(tx);
  return {
    async executeSql(text: string, values?: unknown[]) {
      const result = await client.query(text, values as unknown[] | undefined);
      return { rows: result.rows };
    },
  };
}

/**
 * Enqueues a judge job inside the caller's transaction: either the Session
 * finish and the job both commit, or neither does (ADR-0012). pg-boss requires
 * the queue to exist first, which is idempotent.
 */
export async function sendJudgeJobInTransaction(
  boss: PgBoss,
  tx: Executor,
  data: JudgeJobData,
  options: JudgeQueueOptions = {},
): Promise<string | null> {
  await ensureJudgeQueue(boss, options);
  return boss.send(
    JUDGE_JOB,
    { ...data, request: sanitizeJudgeRequest(data.request) },
    {
      singletonKey: judgeJobKey(data.metadata),
      db: databaseForTransaction(tx),
      ...(options.retryLimit !== undefined ? { retryLimit: options.retryLimit } : {}),
      ...(options.retryDelaySeconds !== undefined ? { retryDelay: options.retryDelaySeconds } : {}),
      ...(options.expireInSeconds !== undefined ? { expireInSeconds: options.expireInSeconds } : {}),
    },
  );
}

export type JudgeRunner = (request: JudgeJobRequest) => Promise<JudgeJobRun>;

export interface JudgeHandlerHooks {
  /** Called before the judge runs so `judging_started` exists while it runs. */
  onStarted?: (metadata: JudgeJobMetadata) => Promise<void> | void;
  /** Applies a successful judge result to the owning Session/Attempt (engine). */
  onOutcome?: (metadata: JudgeJobMetadata, request: JudgeJobRequest, run: JudgeJobRun) => Promise<void> | void;
  /** Records a terminal failure after the retries are exhausted. */
  onTerminalFailure?: (metadata: JudgeJobMetadata, error: Error) => Promise<void> | void;
}

/** Registers the consumer that runs the real Python judge worker. */
export async function registerJudgeHandler(
  boss: PgBoss,
  logger: Logger,
  options: JudgeQueueOptions & { runner?: JudgeRunner } & JudgeHandlerHooks = {},
): Promise<void> {
  const config = loadServerConfig();
  await ensureJudgeQueue(boss, options);
  // The queue is the source of truth for how many attempts a job gets; a custom
  // retry limit must be the one that decides when a failure is terminal.
  const queue = await boss.getQueue(JUDGE_JOB);
  const retryLimit = options.retryLimit ?? queue?.retryLimit ?? config.judgeRetryLimit;
  const runner: JudgeRunner =
    options.runner ??
    ((request) => {
      const timeoutMs = (options.expireInSeconds ?? config.judgeTimeoutSeconds) * 1000;
      return request.protocolVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION
        ? runConversationJudgeWorker(request, { timeoutMs })
        : runJudgeWorker(request, { timeoutMs });
    });
  await boss.work<JudgeJobData>(
    JUDGE_JOB,
    { batchSize: 1, pollingIntervalSeconds: 1 },
    async ([job]) => {
      const metadata = job.data.metadata ?? { questionKey: job.data.request?.questionKey ?? "unknown" };
      const started = Date.now();
      logger.info("judge job started", {
        jobId: job.id,
        questionKey: metadata.questionKey,
        sessionId: metadata.sessionId ?? null,
        turnId: metadata.turnId ?? null,
        run: metadata.run ?? null,
        attempt: job.retryCount + 1,
      });
      try {
        if (options.onStarted) await options.onStarted(metadata);
        // Queue payloads are persisted without a provider credential.
        const request = hydrateJudgeRequest(job.data.request);
        const result = await runner(request);
        if (options.onOutcome) await options.onOutcome(metadata, request, result);
        const judgedCount =
          result.response.protocolVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION
            ? Object.keys(result.response.fields ?? {}).length
            : (result.response.judged?.length ?? 0);
        logger.info("judge job completed", {
          jobId: job.id,
          questionKey: metadata.questionKey,
          sessionId: metadata.sessionId ?? null,
          turnId: metadata.turnId ?? null,
          protocolVersion: result.response.protocolVersion,
          judged: judgedCount,
          warnings: result.warnings.length,
          durationMs: Date.now() - started,
        });
        return result.response;
      } catch (error) {
        const terminal = job.retryCount >= retryLimit;
        logger.warn("judge job failed", {
          jobId: job.id,
          questionKey: metadata.questionKey,
          sessionId: metadata.sessionId ?? null,
          attempt: job.retryCount + 1,
          terminal,
          error,
        });
        if (terminal && options.onTerminalFailure) {
          try {
            await options.onTerminalFailure(metadata, error instanceof Error ? error : new Error(String(error)));
            logger.error("judge job terminally failed", {
              jobId: job.id,
              questionKey: metadata.questionKey,
              sessionId: metadata.sessionId ?? null,
            });
          } catch (markError) {
            logger.error("could not record the terminal judge failure", { jobId: job.id, error: markError });
          }
        }
        throw error;
      }
    },
  );
}

export interface StoredJudgeJob {
  id: string;
  state: string;
  data: JudgeJobData;
}

/** Finds a judge job (queued, running, completed or dead-lettered) by id. */
export async function findJudgeJob(boss: PgBoss, jobId: string): Promise<StoredJudgeJob | null> {
  for (const queue of [JUDGE_JOB, JUDGE_DEAD_LETTER_QUEUE]) {
    const jobs = await boss.findJobs<JudgeJobData>(queue, { id: jobId });
    const job = jobs[0];
    if (job) return { id: job.id, state: job.state, data: job.data };
  }
  return null;
}

export interface ReplayJudgeJobOptions {
  jobId: string;
  /** Re-run the payload in-process instead of enqueueing it again. */
  runNow?: boolean;
  runner?: JudgeRunner;
  logger?: Logger;
}

export interface ReplayJudgeJobResult {
  source: StoredJudgeJob;
  replayedJobId?: string;
  run?: JudgeJobRun;
}

/**
 * Replays a judging job from its recorded evidence. The default re-enqueues the
 * exact payload; `runNow` executes it in-process (useful while debugging a
 * dead-lettered job without touching the queue).
 */
export async function replayJudgeJob(
  boss: PgBoss,
  options: ReplayJudgeJobOptions,
): Promise<ReplayJudgeJobResult> {
  const source = await findJudgeJob(boss, options.jobId);
  if (!source) throw new Error(`No judge job with id "${options.jobId}" in ${JUDGE_JOB} or ${JUDGE_DEAD_LETTER_QUEUE}.`);
  if (options.runNow) {
    const runner: JudgeRunner =
      options.runner ??
      ((request) =>
        request.protocolVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION
          ? runConversationJudgeWorker(request)
          : runJudgeWorker(request));
    options.logger?.info("judge job replayed in-process", { jobId: source.id, state: source.state });
    return { source, run: await runner(hydrateJudgeRequest(source.data.request)) };
  }
  const replayedJobId = await sendJudgeJob(boss, source.data);
  options.logger?.info("judge job re-enqueued", { jobId: source.id, replayedJobId, state: source.state });
  return { source, replayedJobId: replayedJobId ?? undefined };
}
