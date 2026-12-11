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
import { suite, assert } from "../tests/harness/index";

suite("acceptance-fixtures", async () => {


async function main(): Promise<void> {
  console.log("acceptance provider fixtures");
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
}

await main();
});
