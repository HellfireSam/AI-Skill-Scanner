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

import { FIXTURE_REPLY_MARKER } from "../e2e/acceptance-inputs";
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
    const { exchanges, turns, validationTurns, composedValidationDeliverable } =
      await verifyAcceptanceFixtures();
    assert(turns > 0, `replays all ${turns} journey Turns through the production harness path`);
    assert(exchanges > 0, `the committed bundle holds ${exchanges} recorded exchanges`);
    assert(
      validationTurns > 0,
      `the bundle replays all ${validationTurns} Reference Conversation Validation Turns`,
    );
    // #145: the acceptance path composes the deliverable from the replay's own
    // Active Path — the final Agent reply — with no authored submission. The
    // marker identifies text that came from a recorded acceptance exchange.
    assert(
      composedValidationDeliverable !== null && composedValidationDeliverable.includes(FIXTURE_REPLY_MARKER),
      "the Validation replay's composed deliverable is the replayed final Agent reply",
    );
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
