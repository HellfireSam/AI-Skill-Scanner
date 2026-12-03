/**
 * Records the committed G5 acceptance provider fixtures (offline, deterministic).
 *
 * The Playwright acceptance journey takes a Conversation with the provider adapter
 * in fixture mode, so every Turn must be recorded. This script replays the exact
 * journey Turns through the production `runHarnessAgent` path against a
 * deterministic stub provider and writes `data/provider-fixtures/acceptance.json`.
 *
 * Re-run whenever the acceptance inputs (`e2e/acceptance-inputs.ts`), the Golden
 * Script or the Conversation Question's Harness Profile change:
 *
 *   npm run fixtures:acceptance
 */

import { recordAcceptanceFixtures } from "./acceptance-fixtures";

recordAcceptanceFixtures()
  .then(({ exchanges, path }) => {
    console.log(`Recorded ${exchanges} acceptance provider exchanges at ${path}.`);
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
