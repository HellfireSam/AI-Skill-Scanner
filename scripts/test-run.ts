/**
 * The one suite runner.
 *
 * Runs the registry selected by lane, text filter and shard. Converted suites run
 * under `node:test` (per-test timeout, filtering, isolation); suites still on the
 * old harness run through their npm script, so the migration stays green at every
 * commit.
 *
 * Usage:
 *
 *   npm run test:run -- --lane fast
 *   npm run test:run -- --lane integration --shard 1/4
 *   npm run test:run -- --filter engine
 *   npm run test:run -- --lane fast --watch
 *
 * With more than one worker, converted fast suites run in parallel; the
 * integration lane is serial in this ticket because every worker would otherwise
 * share one working database (per-worker clones land with the sharding ticket).
 */

import { spawn } from "node:child_process";
import { DEFAULT_SUITE_TIMEOUT_MS } from "../tests/harness/lifecycle";
import {
  parseRunArgs,
  selectSuites,
  type RunOptions,
  type SuiteEntry,
} from "../tests/registry";

const HELP = `Run the non-e2e test suite.

  --lane fast|integration|all   Which lane to run (default: all)
  --filter <text>               Only suites whose id, script or description matches
  --shard i/n                   Run one CI shard (1-based, e.g. 2/4)
  --workers <n>                 Parallel converted suites (default: 1; integration is serial)
  --watch                       Re-run the selected converted fast suites on change
  --list                        List the selected suites without running them
  --dry-run                     Print the spawn plan without running it
  --help                        This message

Environment:
  OBJECT_STORAGE                Defaults to "memory" for every suite (as the old aggregate did)
  TEST_DATABASE_URL             The working test database for the integration lane
`;

interface SuiteResult {
  suite: SuiteEntry;
  ok: boolean;
  seconds: number;
  output: string;
}

/** Builds the child command for one suite. */
function commandFor(entry: SuiteEntry): { command: string; args: string[] } {
  if (entry.mode === "harness") {
    return {
      command: process.execPath,
      args: [
        "--import",
        "tsx",
        "--test",
        "--test-force-exit",
        `--test-timeout=${DEFAULT_SUITE_TIMEOUT_MS}`,
        entry.file,
      ],
    };
  }
  return { command: "npm", args: ["run", "--silent", entry.script] };
}

/** The environment a suite process runs with. */
function environmentFor(entry?: SuiteEntry): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    OBJECT_STORAGE: process.env.OBJECT_STORAGE ?? "memory",
  };
  // The SSR-render suites need the test-only JSX runtime; tsx reads it from here.
  if (entry?.tsconfig) environment.TSX_TSCONFIG_PATH = entry.tsconfig;
  return environment;
}

function effectiveWorkers(options: RunOptions, selected: SuiteEntry[]): number {
  if (options.workers === 1) return 1;
  const hasIntegration = selected.some((entry) => entry.lane === "integration");
  if (hasIntegration) {
    console.warn("⚠ The integration lane is serial until per-worker databases land; running one suite at a time.");
    return 1;
  }
  return options.workers;
}

function spawnSuite(entry: SuiteEntry, capture: boolean): Promise<SuiteResult> {
  const startedAt = Date.now();
  const { command, args } = commandFor(entry);
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
      env: environmentFor(entry),
      shell: process.platform === "win32",
    });
    let output = "";
    if (capture) {
      child.stdout?.on("data", (chunk: Buffer) => {
        output += chunk.toString("utf8");
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        output += chunk.toString("utf8");
      });
    }
    let settled = false;
    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return;
      settled = true;
      const seconds = (Date.now() - startedAt) / 1000;
      resolve({ suite: entry, ok: code === 0 && signal === null, seconds, output });
    };
    child.on("error", (error) => {
      output += `\nFailed to start: ${error.message}\n`;
      finish(1, null);
    });
    child.on("close", finish);
  });
}

function printResult(result: SuiteResult): void {
  const mark = result.ok ? "✔" : "✘";
  const stream = result.ok ? process.stdout : process.stderr;
  stream.write(`\n${mark} ${result.suite.id} (${result.seconds.toFixed(1)}s)\n`);
  if (!result.ok && result.output.trim()) stream.write(`${result.output}\n`);
}

async function runSuiteList(options: RunOptions, selected: SuiteEntry[]): Promise<number> {
  const workers = effectiveWorkers(options, selected);
  const startedAt = Date.now();
  const failures: SuiteResult[] = [];
  if (workers === 1) {
    const shard = options.shard ? ` (shard ${options.shard.index + 1}/${options.shard.count})` : "";
    console.log(`Running ${selected.length} suite(s) serially${shard}\n`);
    for (const entry of selected) {
      const result = await spawnSuite(entry, false);
      if (!result.ok) failures.push(result);
      printResult(result);
    }
  } else {
    console.log(`Running ${selected.length} suite(s) across ${workers} workers\n`);
    let cursor = 0;
    const next = async (): Promise<void> => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        const entry = selected[index];
        if (entry === undefined) return;
        const result = await spawnSuite(entry, true);
        if (!result.ok) failures.push(result);
        printResult(result);
      }
    };
    await Promise.all(Array.from({ length: Math.min(workers, selected.length) }, () => next()));
    failures.sort((left, right) => left.suite.id.localeCompare(right.suite.id));
  }
  const totalSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n${selected.length - failures.length}/${selected.length} suites passed in ${totalSeconds}s.`);
  if (failures.length > 0) {
    console.error(`Failed: ${failures.map((failure) => failure.suite.id).join(", ")}`);
    return 1;
  }
  return 0;
}

function watchFastLane(selected: SuiteEntry[]): Promise<number> {
  const harness = selected.filter((entry) => entry.mode === "harness");
  if (harness.length === 0) {
    console.error("--watch needs converted (harness-mode) suites; none of the selected suites are converted yet.");
    return Promise.resolve(1);
  }
  if (harness.length !== selected.length) {
    console.warn(
      `⚠ --watch covers the ${harness.length} converted suite(s); ${selected.length - harness.length} script-mode suite(s) are skipped.`,
    );
  }
  const args = [
    "--import",
    "tsx",
    "--test",
    // `--watch` and `--test-force-exit` are mutually exclusive in Node 24.
    "--watch",
    `--test-timeout=${DEFAULT_SUITE_TIMEOUT_MS}`,
    ...harness.map((entry) => entry.file),
  ];
  const child = spawn(process.execPath, args, {
    stdio: "inherit",
    env: environmentFor(harness.find((entry) => entry.tsconfig)),
  });
  return new Promise<number>((resolve) => child.on("close", (code) => resolve(code ?? 0)));
}

async function main(): Promise<number> {
  const options = parseRunArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return 0;
  }
  const selected = selectSuites({ lane: options.lane, filter: options.filter, shard: options.shard });
  if (selected.length === 0) {
    console.error("No suites matched the selection.");
    return 1;
  }
  if (options.list) {
    for (const entry of selected) {
      console.log(`${entry.lane.padEnd(11)} ${entry.id.padEnd(26)} ${entry.mode.padEnd(7)} ${entry.description}`);
    }
    console.log(`\n${selected.length} suite(s).`);
    return 0;
  }
  if (options.dryRun) {
    for (const entry of selected) {
      const { command, args } = commandFor(entry);
      console.log(`${entry.id}: ${[command, ...args].join(" ")}`);
    }
    return 0;
  }
  if (options.watch) return watchFastLane(selected);
  return runSuiteList(options, selected);
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  });
