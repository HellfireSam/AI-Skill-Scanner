/**
 * Records the committed G5 acceptance provider fixtures (offline, deterministic).
 *
 * The Playwright acceptance journey takes the retained pilot Conversation with the
 * provider adapter in fixture mode, so every Turn must be recorded. This script
 * replays the exact journey Turns through the production
 * `defaultConversationAgentRunner` path with the Question's already-recorded
 * Reference Conversation replies injected, and writes
 * `data/provider-fixtures/acceptance.json` (#170).
 *
 * Re-run whenever the acceptance inputs (`e2e/acceptance-inputs.ts`), the
 * recorded Reference Conversation (`data/fixtures/conversation-replays.json`), the
 * Golden Script or the Conversation Question's Harness Profile change:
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
