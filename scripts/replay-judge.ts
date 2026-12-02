/**
 * Replay a judging job from recorded evidence.
 *
 * Dead-lettered judge jobs carry the whole protocol v2 request (recorded agent
 * output(s), rubric fields, Test Case material and provider config), so a
 * poisoned judgement can be reproduced and re-run without the database or the
 * original Session.
 *
 * Usage:
 *   npm run judge:replay -- --job <job-id>            # re-enqueue the exact payload
 *   npm run judge:replay -- --job <job-id> --now      # run it in-process and print the result
 *   npm run judge:replay -- --file evidence.json      # run a saved payload in-process
 *
 * The file form accepts either `{ request, metadata }` (a stored job payload) or
 * a bare protocol v2 request. Exit code is non-zero when the replay fails.
 */

import fs from "node:fs";
import { closeDb } from "../src/lib/db/client";
import { createLogger } from "../src/lib/logging";
import { createQueueClient } from "../src/lib/queue";
import { replayJudgeJob } from "../src/lib/queue/judge";
import type { JudgeJobData } from "../src/lib/queue/judge";
import { runJudgeWorker } from "../src/lib/judge/worker";
import type { JudgeWorkerRequest } from "../src/lib/judge/protocol";

interface Args {
  jobId?: string;
  file?: string;
  now: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { now: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--job") {
      args.jobId = argv[index + 1];
      index += 1;
    } else if (value === "--file") {
      args.file = argv[index + 1];
      index += 1;
    } else if (value === "--now") {
      args.now = true;
    } else {
      throw new Error(`Unknown argument "${value}". Use --job <id>, --file <path> and/or --now.`);
    }
  }
  if (!args.jobId && !args.file) throw new Error("Pass --job <id> or --file <path>.");
  return args;
}

function payloadFromFile(file: string): { data: JudgeJobData; request: JudgeWorkerRequest; metadata?: unknown } {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<JudgeJobData> & Partial<JudgeWorkerRequest>;
  if (parsed.request) {
    return { data: parsed as JudgeJobData, request: parsed.request as JudgeWorkerRequest, metadata: parsed.metadata };
  }
  return {
    data: {
      request: parsed as JudgeWorkerRequest,
      metadata: { questionKey: String(parsed.questionKey ?? "unknown"), source: `file:${file}` },
    },
    request: parsed as JudgeWorkerRequest,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const logger = createLogger({ component: "judge-replay" });

  if (args.file) {
    const { request, metadata } = payloadFromFile(args.file);
    logger.info("replaying judging payload from file", { file: args.file, metadata });
    const run = await runJudgeWorker(request);
    console.log(JSON.stringify(run.response, null, 2));
    return;
  }

  const boss = createQueueClient({ applicationName: "pfe-judge-replay" });
  boss.on("error", (error: unknown) => logger.error("queue error", { error }));
  await boss.start();
  try {
    const result = await replayJudgeJob(boss, {
      jobId: args.jobId as string,
      runNow: args.now,
      logger,
    });
    if (args.now) {
      console.log(JSON.stringify(result.run?.response, null, 2));
    } else {
      console.log(`Re-enqueued job ${result.source.id} (${result.source.state}) as ${result.replayedJobId ?? "(duplicate active job)"}.`);
    }
  } finally {
    await boss.stop({ graceful: false });
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
