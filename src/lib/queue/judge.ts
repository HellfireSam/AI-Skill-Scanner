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

import type { PgBoss, SendOptions } from "pg-boss";
import { loadServerConfig } from "../db/config";
import type { Logger } from "../logging";
import type { JudgeWorkerRequest } from "../judge/protocol";
import { runJudgeWorker, type JudgeWorkerRun } from "../judge/worker";

export const JUDGE_JOB = "judge.run";
export const JUDGE_DEAD_LETTER_QUEUE = "judge.run.dlq";

export interface JudgeJobMetadata {
  questionKey: string;
  /** Engine identifiers; absent for validation/one-off jobs. */
  sessionId?: number | string;
  turnId?: number | string;
  attemptId?: number | string;
  /** Which Repeat Count run this job belongs to; omit when one job covers all runs. */
  run?: number;
  /** Human-readable provenance, e.g. "validation:meridian-q3". */
  source?: string;
}

export interface JudgeJobData {
  request: JudgeWorkerRequest;
  metadata: JudgeJobMetadata;
}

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

/** Creates the judge queue with bounded retries, backoff, timeout and dead letter. */
export async function ensureJudgeQueue(boss: PgBoss, options: JudgeQueueOptions = {}): Promise<void> {
  const config = loadServerConfig();
  await ensureQueue(boss, JUDGE_DEAD_LETTER_QUEUE);
  if ((await boss.getQueue(JUDGE_JOB)) === null) {
    await boss.createQueue(JUDGE_JOB, {
      // `stately` allows one job per state per singleton key, so a retried
      // Session/Turn cannot enqueue a duplicate while the first is queued or
      // running. A finished job no longer blocks a new one.
      policy: "stately",
      retryLimit: options.retryLimit ?? config.judgeRetryLimit,
      retryDelay: options.retryDelaySeconds ?? config.judgeRetryDelaySeconds,
      retryBackoff: true,
      expireInSeconds: options.expireInSeconds ?? config.judgeTimeoutSeconds,
      deadLetter: JUDGE_DEAD_LETTER_QUEUE,
    });
  }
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
  return boss.send(JUDGE_JOB, data, sendOptions);
}

export type JudgeRunner = (request: JudgeWorkerRequest) => Promise<JudgeWorkerRun>;

/** Registers the consumer that runs the real Python judge worker. */
export async function registerJudgeHandler(
  boss: PgBoss,
  logger: Logger,
  options: JudgeQueueOptions & { runner?: JudgeRunner } = {},
): Promise<void> {
  const config = loadServerConfig();
  await ensureJudgeQueue(boss, options);
  const runner: JudgeRunner =
    options.runner ??
    ((request) =>
      runJudgeWorker(request, { timeoutMs: (options.expireInSeconds ?? config.judgeTimeoutSeconds) * 1000 }));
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
      const result = await runner(job.data.request);
      logger.info("judge job completed", {
        jobId: job.id,
        questionKey: metadata.questionKey,
        sessionId: metadata.sessionId ?? null,
        turnId: metadata.turnId ?? null,
        judged: result.response.judged?.length ?? 0,
        warnings: result.warnings.length,
        durationMs: Date.now() - started,
      });
      return result.response;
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
  run?: JudgeWorkerRun;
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
    const runner = options.runner ?? ((request) => runJudgeWorker(request));
    options.logger?.info("judge job replayed in-process", { jobId: source.id, state: source.state });
    return { source, run: await runner(source.data.request) };
  }
  const replayedJobId = await sendJudgeJob(boss, source.data);
  options.logger?.info("judge job re-enqueued", { jobId: source.id, replayedJobId, state: source.state });
  return { source, replayedJobId: replayedJobId ?? undefined };
}
