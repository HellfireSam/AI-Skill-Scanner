/**
 * The harness and runner contract.
 *
 * This suite is the harness's own test surface: it fails when the suite registry
 * drifts from package.json, when a fast lane entry would need a database, when
 * shard selection loses or duplicates a suite, or when the assertion/env/wait/clock
 * helpers stop behaving as the converted suites expect. Plain, no database.
 *
 * Run with: npm run test:runner
 */

import fs from "node:fs";
import path from "node:path";
import {
  AssertionFailure,
  assert,
  close,
  equal,
  makeClock,
  matches,
  request,
  suite,
  waitFor,
  withEnv,
  withEnvAsync,
} from "../tests/harness/index";
import {
  GATES,
  SUITES,
  parseRunArgs,
  registryProblems,
  selectSuites,
  type SuiteEntry,
} from "../tests/registry";

/** Runs `run` and returns the thrown error, failing when it does not throw. */
function thrown(run: () => unknown, message: string): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new AssertionFailure(message);
}

/** Runs `run` and returns the rejected error, failing when it does not reject. */
async function rejected(run: () => Promise<unknown>, message: string): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new AssertionFailure(message);
}

function packageScripts(): Record<string, string> {
  const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as {
    scripts?: Record<string, string>;
  };
  return manifest.scripts ?? {};
}

function ids(entries: SuiteEntry[]): string[] {
  return entries.map((entry) => entry.id);
}

suite("registry", async () => {
  console.log("registry matches package.json");
  const problems = registryProblems(packageScripts(), {
    fileExists: (file) => fs.existsSync(path.join(process.cwd(), file)),
  });
  equal(problems, [], "every test script has one registry entry with an existing file");

  const fast = selectSuites({ lane: "fast" });
  const integration = selectSuites({ lane: "integration" });
  equal(fast.length + integration.length, SUITES.length, "the two lanes partition the registry");
  assert(fast.length > 0 && integration.length > 0, "both lanes have suites");
  assert(ids(fast).includes("scoring"), "the fast lane carries the scoring suite");
  assert(ids(fast).includes("split-pane"), "the fast lane carries the split-pane suite");
  assert(!ids(integration).includes("scoring"), "the scoring suite is not also integration");
  for (const id of ["db", "engine", "security", "judge", "egress", "conversation-assessment"]) {
    assert(ids(integration).includes(id), `the ${id} suite is tagged integration`);
  }
  assert(!ids(integration).includes("auth"), "the auth suite was consolidated into the security suite");
  assert(!ids(integration).includes("engine-parity"), "the engine-parity suite was consolidated into the engine suite");
  assert(
    SUITES.filter((entry) => entry.serial).length > 0,
    "at least one suite is marked serial (the queue/judge/worker suites share process-level state)",
  );

  console.log("gate taxonomy");
  assert(GATES.length === 12, "the twelve quality gates are declared once");
  for (const gate of GATES) {
    assert(
      SUITES.some((entry) => (entry.gates ?? []).includes(gate)),
      `gate ${gate} is served by at least one suite`,
    );
  }
  for (const entry of SUITES) {
    for (const gate of entry.gates ?? []) {
      assert(GATES.includes(gate), `suite ${entry.id} names a real gate (${gate})`);
    }
  }

  console.log("lane and text selection");
  equal(ids(selectSuites({ lane: "fast", filter: "split" })), ["split-pane"], "a text filter narrows the lane");
  equal(selectSuites({ filter: "zzz-no-such-suite" }), [], "a filter that matches nothing selects nothing");
  assert(selectSuites({}).length === SUITES.length, "an empty selection is everything");
  const excluded = ids(selectSuites({ exclude: "engine" }));
  assert(!excluded.includes("engine") && !excluded.includes("engine-parity"), "an exclusion filter drops matching suites");
  assert(excluded.includes("split-pane"), "an exclusion filter keeps suites that do not match");
  assert(!excluded.includes("scoring"), "the exclusion matches descriptions too (scoring's says engine)");

  console.log("shard selection partitions the lane");
  for (const lane of ["fast", "integration"] as const) {
    const laneIds = ids(selectSuites({ lane }));
    const shards = [1, 2, 3, 4].map((count) => [1, 2, 3, 4]
      .filter((index) => index <= count)
      .map((index) => ids(selectSuites({ lane, shard: { index: index - 1, count } }))));
    for (let count = 1; count <= 4; count += 1) {
      const parts = shards[count - 1];
      const union = parts.flat();
      equal([...union].sort(), [...laneIds].sort(), `a ${count}-shard split covers every ${lane} suite exactly once`);
      assert(union.length === laneIds.length, `a ${count}-shard split is disjoint for ${lane}`);
      const sizes = parts.map((part) => part.length);
      assert(Math.max(...sizes) - Math.min(...sizes) <= 1, `a ${count}-shard split of ${lane} is balanced`);
    }
  }

  console.log("runner argument parsing");
  const defaults = parseRunArgs([]);
  equal(defaults.lane, "all", "the default lane is everything");
  assert(defaults.workers === 1 && !defaults.watch, "the runner is serial and non-watching by default");
  equal(parseRunArgs(["--lane", "fast"]).lane, "fast", "--lane takes a value");
  equal(parseRunArgs(["--lane=integration"]).lane, "integration", "--lane accepts an inline value");
  equal(parseRunArgs(["--filter", "engine"]).filter, "engine", "--filter takes a value");
  equal(parseRunArgs(["--exclude", "boot"]).exclude, "boot", "--exclude takes a value");
  equal(parseRunArgs(["--shard", "2/4"]).shard, { index: 1, count: 4 }, "--shard is 1-based on the command line and 0-based in the plan");
  equal(parseRunArgs(["--workers", "4"]).workers, 4, "--workers takes a count");
  thrown(() => parseRunArgs(["--shard", "5/4"]), "a shard index above the shard count is refused");
  thrown(() => parseRunArgs(["--shard", "0/4"]), "a zero shard index is refused");
  thrown(() => parseRunArgs(["--shard", "two-of-four"]), "a malformed shard is refused");
  thrown(() => parseRunArgs(["--workers", "0"]), "zero workers is refused");
  thrown(() => parseRunArgs(["--nonsense"]), "an unknown flag is refused");

  console.log("assertions throw with a readable message");
  assert(true, "a passing assertion stays quiet");
  const assertionError = thrown(() => assert(false, "the expected failure message"), "assert(false) throws");
  assert(assertionError instanceof AssertionFailure, "an assertion failure is an AssertionFailure");
  assert((assertionError as Error).message === "the expected failure message", "assert keeps its message");
  equal({ a: 1 }, { a: 1 }, "equal compares structurally");
  const equalError = thrown(() => equal({ a: 1 }, { a: 2 }, "objects differ"), "equal throws on a mismatch");
  assert((equalError as Error).message.includes("expected: {\"a\":2}"), "equal prints the expected value");
  assert((equalError as Error).message.includes("actual:   {\"a\":1}"), "equal prints the actual value");
  close(63.02, 63, "close accepts a value inside the default tolerance");
  thrown(() => close(70, 63, "far off"), "close throws outside the tolerance");
  thrown(() => close(null, 63, "missing"), "close refuses a missing value");
  matches("Session token limit is 5,000", /token limit/, "matches accepts a pattern hit");
  thrown(() => matches("nothing here", /token limit/, "no hit"), "matches throws on a miss");
  await rejected(async () => {
    throw new Error("boom");
  }, "rejects accepts a rejection");

  console.log("environment overrides restore");
  process.env.PFE_HARNESS_PROBE = "original";
  await withEnvAsync({ PFE_HARNESS_PROBE: "temporary" }, async () => {
    await Promise.resolve();
    assert(process.env.PFE_HARNESS_PROBE === "temporary", "the override is visible inside withEnvAsync");
  });
  assert(process.env.PFE_HARNESS_PROBE === "original", "withEnvAsync restores the previous value");
  withEnv({ PFE_HARNESS_PROBE: undefined }, () => {
    assert(process.env.PFE_HARNESS_PROBE === undefined, "an undefined override deletes the variable");
  });
  assert(process.env.PFE_HARNESS_PROBE === "original", "the deleted variable comes back");
  let sawTemporary = false;
  try {
    withEnv({ PFE_HARNESS_PROBE: "throw-path" }, () => {
      sawTemporary = process.env.PFE_HARNESS_PROBE === "throw-path";
      throw new Error("scenario failure");
    });
  } catch {
    // expected
  }
  assert(sawTemporary && process.env.PFE_HARNESS_PROBE === "original", "withEnv restores even when the scenario throws");
  delete process.env.PFE_HARNESS_PROBE;

  console.log("the deterministic clock");
  const clock = makeClock("2026-01-05T09:00:00.000Z");
  equal(clock.now(), "2026-01-05T09:00:00.000Z", "the clock starts at the given instant");
  clock.advance(90_000);
  equal(clock.clock(), "2026-01-05T09:01:30.000Z", "advancing the clock moves the engine-facing function");
  equal(clock.now(), "2026-01-05T09:01:30.000Z", "advancing the clock moves now()");

  console.log("waitFor polls until the value appears");
  let reads = 0;
  const value = await waitFor(() => {
    reads += 1;
    return reads >= 3 ? "ready" : null;
  }, { intervalMs: 5, timeoutMs: 1_000 });
  equal(value, "ready", "waitFor returns the first defined value");
  assert(reads >= 3, "waitFor polls until the value exists");
  const timeoutError = await rejected(
    () => waitFor(() => null, { intervalMs: 5, timeoutMs: 50, message: "the job never drained" }),
    "waitFor throws on timeout",
  );
  assert((timeoutError as Error).message === "the job never drained", "waitFor keeps the caller's timeout message");

  console.log("route-handler request adapter");
  const get = request("/api/sessions/7", { cookie: "authjs.session-token=abc" });
  equal(get.method, "GET", "a request without a body defaults to GET");
  equal(get.url, "http://127.0.0.1:3100/api/sessions/7", "a relative path resolves against the test origin");
  equal(get.headers.get("cookie"), "authjs.session-token=abc", "the session cookie travels on the request");
  equal(get.headers.get("origin"), "http://127.0.0.1:3100", "the deployment origin travels on the request");
  const post = request("/api/sessions", { json: { questionKey: "q" } });
  equal(post.method, "POST", "a JSON body defaults to POST");
  equal(post.headers.get("content-type"), "application/json", "a JSON body sets the content type");
  equal(await post.json(), { questionKey: "q" }, "the JSON body round-trips");
  const absolute = request("http://127.0.0.1:3100/api/health");
  equal(absolute.url, "http://127.0.0.1:3100/api/health", "an absolute URL is kept as-is");

  console.log(`\n${SUITES.length} suites registered: ${fast.length} fast, ${integration.length} integration`);
});

// `await` at the top level of a node:test file is supported, but keeping the
// scenario inside the suite body means the runner timeout and teardown cover it.
