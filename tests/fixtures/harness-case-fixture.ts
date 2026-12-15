/**
 * Fixture for `test:registry`'s case-harness self-test.
 *
 * Not a suite in the registry: `scripts/test-registry.ts` spawns the test runner
 * against this file to prove nested case naming, failure isolation and
 * `--test-name-pattern` selection. The intentional failure lives only here.
 */

import { case as testCase, equal, suite } from "../harness/index";

suite("case-fixture", () => {
  testCase("first passing case", () => {
    equal(1, 1, "the first case passes");
  });
  testCase("failing case", () => {
    equal(1, 2, "this case fails on purpose");
  });
  testCase("later passing case", () => {
    equal(2, 2, "a case after the failure still runs");
  });
  testCase("metacharacter case (#361)", () => {
    equal(3, 3, "a case name with regex metacharacters is selected by an escaped pattern");
  });
});
