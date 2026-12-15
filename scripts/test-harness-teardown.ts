/**
 * Case-suite teardown against a real Postgres connection, without the runner's
 * `--test-force-exit` safety net.
 *
 * `test:registry` proves the fast harness contract with fixtures that never
 * open a database. This suite covers the other half: a case that holds an open
 * database pool must still let the process exit promptly after a pass or a
 * failure, because the harness's `after(closeHarnessResources)` hook closed it.
 * A leaked pool keeps the process alive past the 15 s fixture spawn timeout.
 *
 * Run with: npm run test:harness-teardown
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { case as testCase, assert, equal, suite } from "../tests/harness/index";

function runWithoutForceExit(relativePath: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_WORKER_ID;
  return spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", path.join(process.cwd(), relativePath)],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      env,
      timeout: 15_000,
      killSignal: "SIGKILL",
    },
  );
}

suite("harness-teardown", () => {
  testCase("teardown closes the database pool after a passing case", () => {
    const result = runWithoutForceExit("tests/fixtures/harness-teardown-fixture.ts");
    assert(result.error === undefined, `the passing fixture exits before the timeout (${result.error?.message ?? ""})`);
    equal(result.status, 0, "the passing fixture exits successfully without --test-force-exit");
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    assert(output.includes("holds an open database connection"), "the fixture ran its database case");
  });

  testCase("teardown closes the database pool after a failing case", () => {
    const result = runWithoutForceExit("tests/fixtures/harness-teardown-failure-fixture.ts");
    assert(result.error === undefined, `the failing fixture exits before the timeout (${result.error?.message ?? ""})`);
    assert(result.status !== 0, "the failing fixture exits non-zero");
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    assert(output.includes("this case fails on purpose"), "the intentional failure is reported");
  });
});
