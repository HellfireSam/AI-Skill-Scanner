/**
 * The harness and runner contract.
 *
 * This suite is the harness's own test surface: it fails when the suite registry
 * drifts from package.json, when the lanes or gates stop partitioning or serving
 * the registry, when shard selection loses or duplicates a suite, when the
 * assertion/env/wait/clock helpers stop behaving as the converted suites expect,
 * or when the case-level harness stops nesting, filtering or isolating cases.
 * Plain, no database; the last case spawns only local `node:test` fixtures.
 *
 * Run with: npm run test:registry
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  AssertionFailure,
  assert,
  case as testCase,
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
  GATE_LABELS,
  GATES,
  LANES,
  META_SCRIPTS,
  SUITES,
  parseRunArgs,
  registryProblems,
  selectSuites,
  suiteScriptCommand,
  type SuiteEntry,
} from "../tests/registry";
import { LANE_TABLE_END, LANE_TABLE_START, TESTING_DOC_PATH } from "./docs/suite-artifacts";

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

function runFixture(relativePath: string, extraArgs: string[] = []) {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  // A nested node:test runner is a real fresh run, not a recursive test file.
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_WORKER_ID;
  return spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--test",
      "--test-reporter=tap",
      "--test-force-exit",
      ...extraArgs,
      path.join(process.cwd(), relativePath),
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      env,
      timeout: 15_000,
      killSignal: "SIGKILL",
    },
  );
}

suite("registry", () => {
  testCase("registry matches package.json and the derived suite scripts", () => {
    const scripts = packageScripts();
    const problems = registryProblems(scripts, {
      fileExists: (file) => fs.existsSync(path.join(process.cwd(), file)),
    });
    equal(problems, [], "every test script has one registry entry with an existing file");
    for (const entry of SUITES) {
      equal(
        scripts[entry.script],
        suiteScriptCommand(entry),
        `package script ${entry.script} is derived from the registry entry for ${entry.file}`,
      );
      assert(entry.id.length > 0 && entry.description.length > 0, `suite ${entry.id} has an id and description`);
    }
    const stale = Object.keys(scripts).filter(
      (script) =>
        script.startsWith("test:") &&
        !META_SCRIPTS.has(script) &&
        !SUITES.some((entry) => entry.script === script),
    );
    equal(stale, [], "no stale test script survives outside the registry and the runner meta scripts");
  });

  testCase("lanes partition the registry", () => {
    const byLane = new Map(LANES.map((lane) => [lane, selectSuites({ lane })]));
    for (const lane of LANES) {
      const selected = byLane.get(lane) ?? [];
      assert(selected.length > 0, `the ${lane} lane has suites`);
      equal(
        ids(selected),
        ids(SUITES.filter((entry) => entry.lane === lane)),
        `the ${lane} lane is exactly the suites tagged ${lane}`,
      );
    }
    const union = LANES.flatMap((lane) => ids(byLane.get(lane) ?? []));
    equal([...union].sort(), ids(SUITES).sort(), "the lanes cover every registered suite exactly once");
    const seen = new Set<string>();
    for (const id of union) {
      assert(!seen.has(id), `suite ${id} belongs to only one lane`);
      seen.add(id);
    }
    for (const entry of SUITES) {
      assert(LANES.includes(entry.lane), `suite ${entry.id} names a real lane`);
      assert(
        entry.serial === undefined || typeof entry.serial === "boolean",
        `suite ${entry.id} has a valid serial flag`,
      );
    }
    assert(SUITES.some((entry) => entry.serial === true), "shared-state suites are marked serial");
  });

  testCase("testing-doc lane table reflects the registry lane sizes", () => {
    const doc = fs.readFileSync(path.join(process.cwd(), TESTING_DOC_PATH), "utf8");
    const start = doc.indexOf(LANE_TABLE_START);
    const end = doc.indexOf(LANE_TABLE_END);
    assert(start >= 0 && end > start, "docs/testing.md carries the generated lane table markers");
    const table = doc.slice(start, end);
    const fast = selectSuites({ lane: "fast" }).length;
    const integration = selectSuites({ lane: "integration" }).length;
    assert(table.includes(`(${fast} suites;`), "the fast-lane row states the registry's fast suite count");
    assert(
      table.includes(`(${integration} suites;`),
      "the integration-lane row states the registry's integration suite count",
    );
    assert(
      table.includes(`(${fast + integration} suites)`),
      "the all-lanes row states the registry's total suite count",
    );
  });

  testCase("gate taxonomy is declared, unique and fully served", () => {
    assert(GATES.length > 0, "the quality gates are declared once");
    equal(new Set(GATES).size, GATES.length, "gate ids are unique");
    for (const gate of GATES) {
      assert((GATE_LABELS[gate] ?? "").length > 0, `gate ${gate} has a label`);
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
  });

  testCase("lane, exclusion and text selection are properties of the registry", () => {
    const sample = SUITES[0];
    if (!sample) throw new Error("The suite registry is empty.");
    const byId = selectSuites({ lane: sample.lane, filter: sample.id });
    assert(ids(byId).includes(sample.id), "a text filter selects the matching suite");
    assert(
      ids(selectSuites({ filter: sample.description })).includes(sample.id),
      "a text filter matches the suite description too",
    );
    equal(selectSuites({ filter: "zzz-no-such-suite" }), [], "a filter that matches nothing selects nothing");
    equal(selectSuites({}).length, SUITES.length, "an empty selection is everything");
    const excluded = selectSuites({ exclude: sample.id });
    assert(!ids(excluded).includes(sample.id), "an exclusion drops the matching suite");
    assert(excluded.length < SUITES.length, "an exclusion removes at least the matching suite");
    assert(
      selectSuites({ lane: sample.lane, exclude: sample.id }).every((entry) => entry.lane === sample.lane),
      "lane selection and exclusion compose",
    );
  });

  testCase("shard selection partitions each lane", () => {
    for (const lane of LANES) {
      const laneIds = ids(selectSuites({ lane }));
      for (let count = 1; count <= 4; count += 1) {
        const parts = Array.from({ length: count }, (_, index) =>
          ids(selectSuites({ lane, shard: { index, count } })),
        );
        const union = parts.flat();
        equal(
          [...union].sort(),
          [...laneIds].sort(),
          `a ${count}-shard split covers every ${lane} suite exactly once`,
        );
        assert(union.length === laneIds.length, `a ${count}-shard split is disjoint for ${lane}`);
        const sizes = parts.map((part) => part.length);
        assert(Math.max(...sizes) - Math.min(...sizes) <= 1, `a ${count}-shard split of ${lane} is balanced`);
      }
    }
  });

  testCase("runner argument parsing", () => {
    const defaults = parseRunArgs([]);
    equal(defaults.lane, "all", "the default lane is everything");
    assert(defaults.workers === 1 && !defaults.watch, "the runner is serial and non-watching by default");
    equal(parseRunArgs(["--lane", "fast"]).lane, "fast", "--lane takes a value");
    equal(parseRunArgs(["--lane=integration"]).lane, "integration", "--lane accepts an inline value");
    equal(parseRunArgs(["--filter", "sample"]).filter, "sample", "--filter takes a value");
    equal(parseRunArgs(["--exclude", "skip-me"]).exclude, "skip-me", "--exclude takes a value");
    equal(
      parseRunArgs(["--shard", "2/4"]).shard,
      { index: 1, count: 4 },
      "--shard is 1-based on the command line and 0-based in the plan",
    );
    equal(parseRunArgs(["--workers", "4"]).workers, 4, "--workers takes a count");
    thrown(() => parseRunArgs(["--shard", "5/4"]), "a shard index above the shard count is refused");
    thrown(() => parseRunArgs(["--shard", "0/4"]), "a zero shard index is refused");
    thrown(() => parseRunArgs(["--shard", "two-of-four"]), "a malformed shard is refused");
    thrown(() => parseRunArgs(["--workers", "0"]), "zero workers is refused");
    thrown(() => parseRunArgs(["--nonsense"]), "an unknown flag is refused");
  });

  testCase("assertions throw with a readable message", async () => {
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
  });

  testCase("environment overrides restore", async () => {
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
    assert(
      sawTemporary && process.env.PFE_HARNESS_PROBE === "original",
      "withEnv restores even when the scenario throws",
    );
    delete process.env.PFE_HARNESS_PROBE;
  });

  testCase("the deterministic clock", () => {
    const clock = makeClock("2026-01-05T09:00:00.000Z");
    equal(clock.now(), "2026-01-05T09:00:00.000Z", "the clock starts at the given instant");
    clock.advance(90_000);
    equal(clock.clock(), "2026-01-05T09:01:30.000Z", "advancing the clock moves the engine-facing function");
    equal(clock.now(), "2026-01-05T09:01:30.000Z", "advancing the clock moves now()");
  });

  testCase("waitFor polls until the value appears", async () => {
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
  });

  testCase("route-handler request adapter", async () => {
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
  });

  testCase("case registration nests, filters and isolates failures", () => {
    const caseFixture = "tests/fixtures/harness-case-fixture.ts";
    const timeoutFixture = "tests/fixtures/harness-timeout-fixture.ts";

    const full = runFixture(caseFixture);
    assert(full.error === undefined, `the case fixture runner starts (${full.error?.message ?? ""})`);
    assert(full.status !== 0, "a failing case makes the run fail");
    const fullOutput = `${full.stdout ?? ""}${full.stderr ?? ""}`;
    for (const name of ["first passing case", "failing case", "later passing case", "metacharacter case"]) {
      assert(fullOutput.includes(name), `the suite output names the case "${name}"`);
    }
    assert(fullOutput.includes("this case fails on purpose"), "the failing case reports its own assertion failure");
    assert(/ok \d+ - later passing case/.test(fullOutput), "a later case still passes after an earlier failure");

    const selected = runFixture(caseFixture, ["--test-name-pattern=later passing case"]);
    assert(selected.error === undefined, `the selected-case runner starts (${selected.error?.message ?? ""})`);
    equal(selected.status, 0, "a passing case selected by name pattern succeeds");
    const selectedOutput = `${selected.stdout ?? ""}${selected.stderr ?? ""}`;
    assert(/ok \d+ - later passing case/.test(selectedOutput), "the selected case name appears in the output");
    assert(!selectedOutput.includes("first passing case"), "unselected cases do not run");
    assert(!selectedOutput.includes("failing case"), "an unselected failing case does not run");

    const escaped = runFixture(caseFixture, ["--test-name-pattern=metacharacter case \\(#361\\)"]);
    assert(escaped.error === undefined, `the escaped-pattern runner starts (${escaped.error?.message ?? ""})`);
    equal(escaped.status, 0, "a case name with regex metacharacters is selected by an escaped pattern");
    const escapedOutput = `${escaped.stdout ?? ""}${escaped.stderr ?? ""}`;
    assert(/ok \d+ - metacharacter case/.test(escapedOutput), "the escaped pattern runs exactly the named case");
    assert(!escapedOutput.includes("first passing case"), "the escaped pattern does not run other cases");

    const timeout = runFixture(timeoutFixture);
    assert(timeout.error === undefined, `the timeout fixture runner starts (${timeout.error?.message ?? ""})`);
    assert(timeout.status !== 0, "a suite timeout fails the run");
    const timeoutOutput = `${timeout.stdout ?? ""}${timeout.stderr ?? ""}`;
    assert(timeoutOutput.includes("test timed out after 60ms"), "the suite timeout is reported");
    assert(timeoutOutput.includes("not ok 1 - slow case"), "the slow case is selected by the fixture");
    assert(
      timeoutOutput.includes("not ok 2 - later after timeout"),
      "the suite timeout cancels the later sibling case",
    );
  });
});
