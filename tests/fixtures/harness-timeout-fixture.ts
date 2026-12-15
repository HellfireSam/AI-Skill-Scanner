/**
 * Fixture for `test:registry`'s suite-timeout self-test.
 *
 * Not a suite in the registry: `scripts/test-registry.ts` spawns the test runner
 * against this file to prove the suite timeout still bounds a slow case.
 */

import { case as testCase, equal, suite } from "../harness/index";

suite("timeout-fixture", () => {
  testCase("slow case", async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    equal(1, 1, "the slow case would pass if the timeout did not bound it");
  });
  testCase("later after timeout", () => {
    equal(1, 1, "the later case is not reached");
  });
}, { timeoutMs: 60 });
