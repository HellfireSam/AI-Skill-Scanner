/**
 * G5 acceptance-fixture contract test (offline).
 *
 * Proves the committed provider fixtures still cover every Conversation Turn the
 * Playwright journey will make, replayed through the production Agent Under Test
 * path with no network, provider key, database or Python. A Harness Profile,
 * Golden Script or acceptance-input change that is not re-recorded fails here
 * before the compose-stack run.
 *
 * Run with: npm run test:acceptance-fixtures
 */

import { verifyAcceptanceFixtures } from "./acceptance-fixtures";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

async function main(): Promise<void> {
  console.log("acceptance provider fixtures");
  try {
    const { exchanges, turns } = await verifyAcceptanceFixtures();
    assert(turns > 0, `replays all ${turns} journey Turns through the production harness path`);
    assert(exchanges > 0, `the committed bundle holds ${exchanges} recorded exchanges`);
  } catch (error) {
    failed += 1;
    console.error(`  ✗ ${error instanceof Error ? error.message : error}`);
  }

  console.log(`\n${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
