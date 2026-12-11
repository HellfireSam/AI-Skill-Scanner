/**
 * The one suite runner.
 *
 * Runs the registry selected by lane, text filter, exclusion and shard. Every
 * suite runs under `node:test` (per-suite timeout, filtering, isolation); the
 * deliberately dependency-free parity oracle keeps its own command entry.
 *
 * Lanes:
 *
 *   npm test                                  fast lane (pure suites, seconds)
 *   npm run test:integration                  database lane, serially
 *   npm run test:integration -- --workers 4   database lane, sharded across workers
 *   npm run test:all                          both lanes
 *
 * With more than one worker the integration lane gives every worker its own
 * working database (`<test>_w<slot>_test`) cloned from a single shared template,
 * so suites never share schema or queue state. Suites marked `serial` run alone
 * after the parallel phase.
 *
 * Usage also supports `--filter`, `--exclude`, `--shard i/n`, `--list`,
 * `--dry-run`, `--watch` and `--help`.
 */

import { spawn } from "node:child_process";
import { DEFAULT_SUITE_TIMEOUT_MS } from "../tests/harness/lifecycle";
import {
  parseRunArgs,
  selectSuites,
  type RunOptions,
  type SuiteEntry,
} from "../tests/registry";
import { resolveWorkingTestTarget } from "./test-db-template";

const HELP = `Run the non-e2e test suite.

  --lane fast|integration|all   Which lane to run (default: all)
  --filter <text>               Only suites whose id, script or description matches
  --exclude <text>              Drop suites whose id, script or description matches
  --shard i/n                   Run one CI shard (1-based, e.g. 2/4)
  --workers <n>                 Run converted suites in parallel (default: 1; the lane scripts pass 4)
  --watch                       Re-run the selected fast suites on change
  --list                        List the selected suites without running them
  --dry-run                     Print the spawn plan without running it
  --help                        This message

Integration workers each get their own cloned working database, so --workers is
safe up to the Postgres connection budget (DATABASE_POOL_MAX per worker against
max_connections). Suites marked serial always run alone after the parallel phase.

Environment:
  OBJECT_STORAGE                Defaults to "memory" for every suite
  TEST_DATABASE_URL             The working test database for the integration lane
  TEST_DB_TEMPLATE_ROOT         Shared template root for sharded workers (set by the runner)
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

let baseTarget: ReturnType<typeof resolveWorkingTestTarget> | null = null;

/** The shared base test database, resolved once (it also loads `.env.local`). */
function baseTestDatabase(): ReturnType<typeof resolveWorkingTestTarget> {
  baseTarget ??= resolveWorkingTestTarget();
  return baseTarget;
}

/**
 * The per-worker database environment for sharded integration runs.
 *
 * The worker database keeps the `_test` suffix the reset guards require, and the
 * template root points every worker at the same migrated-and-seeded template.
 */
function workerDatabaseEnvironment(slot: number): Record<string, string> {
  const base = baseTestDatabase();
  const workerUrl = new URL(base.databaseUrl);
  workerUrl.pathname = `/${base.databaseName}_w${slot}_test`;
  return {
    TEST_DATABASE_URL: workerUrl.toString(),
    TEST_DB_TEMPLATE_ROOT: base.databaseName,
    // One object-store copy per worker: seeded bytes are readable, uploads stay isolated.
    TEST_DB_WORKER_SLOT: String(slot),
  };
}

/** The environment a suite process runs with. */
function environmentFor(entry?: SuiteEntry, workerSlot?: number): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    OBJECT_STORAGE: process.env.OBJECT_STORAGE ?? "memory",
  };
  // The SSR-render suites need the test-only JSX runtime; tsx reads it from here.
  if (entry?.tsconfig) environment.TSX_TSCONFIG_PATH = entry.tsconfig;
  if (entry?.lane === "integration" && workerSlot !== undefined) {
    Object.assign(environment, workerDatabaseEnvironment(workerSlot));
  }
  return environment;
}

function spawnSuite(entry: SuiteEntry, capture: boolean, workerSlot?: number): Promise<SuiteResult> {
  const startedAt = Date.now();
  const { command, args } = commandFor(entry);
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
      env: environmentFor(entry, workerSlot),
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

/** Prints one finished suite and records it when it failed. */
function record(result: SuiteResult, failures: SuiteResult[]): void {
  if (!result.ok) failures.push(result);
  printResult(result);
}

async function runSuiteList(options: RunOptions, selected: SuiteEntry[]): Promise<number> {
  const startedAt = Date.now();
  const failures: SuiteResult[] = [];
  const shard = options.shard ? ` (shard ${options.shard.index + 1}/${options.shard.count})` : "";
  if (options.workers === 1) {
    console.log(`Running ${selected.length} suite(s) serially${shard}\n`);
    for (const entry of selected) {
      const result = await spawnSuite(entry, false);
      record(result, failures);
    }
  } else {
    const parallel = selected.filter((entry) => !entry.serial);
    const serial = selected.filter((entry) => entry.serial);
    console.log(
      `Running ${parallel.length} suite(s) across ${options.workers} workers` +
        (serial.length > 0 ? `, then ${serial.length} serial suite(s)` : "") +
        `${shard}\n`,
    );
    const workerSlots = Array.from({ length: Math.min(options.workers, parallel.length) }, (_entry, slot) => slot);
    const availableSlots = [...workerSlots];
    let cursor = 0;
    const next = async (): Promise<void> => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        const entry = parallel[index];
        if (entry === undefined) return;
        const slot = availableSlots.shift();
        const result = await spawnSuite(entry, true, slot);
        if (slot !== undefined) availableSlots.push(slot);
        record(result, failures);
      }
    };
    // Iterate a snapshot: next() shifts from availableSlots as workers start.
    await Promise.all(workerSlots.map(() => next()));
    for (const entry of serial) {
      const result = await spawnSuite(entry, true);
      record(result, failures);
    }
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
  const selected = selectSuites({
    lane: options.lane,
    filter: options.filter,
    exclude: options.exclude,
    shard: options.shard,
  });
  if (selected.length === 0) {
    console.error("No suites matched the selection.");
    return 1;
  }
  if (options.list) {
    for (const entry of selected) {
      const serial = entry.serial === true ? " serial" : "";
      console.log(
        `${entry.lane.padEnd(11)} ${entry.id.padEnd(26)} ${entry.mode.padEnd(7)}${serial.padEnd(7)} ${entry.description}`,
      );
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
