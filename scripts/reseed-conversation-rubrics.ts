/**
 * Reseeds the pilot/dev Conversation bank onto the fixed five-rubric instrument
 * (#289, follow-up to #281/#284).
 *
 * See `src/lib/reseed-conversation-rubrics.ts` for the policy: stored versions are
 * grandfathered (never rewritten), while this one-off path writes a new
 * configuration version for every Conversation Question that still carries pre-fix
 * prompt rows, has no Deliverable row, or keeps an inline text Material. It is
 * idempotent — a second run reports zero changes and writes nothing.
 *
 * Usage:
 *
 *   npm run reseed:conversation-rubrics            # apply to the demo Organization
 *   npm run reseed:conversation-rubrics -- --dry-run
 *
 * The target database is `DATABASE_URL` (like `npm run seed`). The script needs no
 * provider key, network, judge worker or token spend: it edits stored
 * configuration only.
 */

import { closeDb } from "../src/lib/db/client";
import {
  formatReseedSummary,
  reseedConversationRubrics,
} from "../src/lib/reseed-conversation-rubrics";
import { getDemoOrganizationId } from "../src/lib/tenancy";

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const organizationId = await getDemoOrganizationId();
  const summary = await reseedConversationRubrics(organizationId, { dryRun });
  for (const line of formatReseedSummary(summary)) console.log(line);
  if (dryRun) console.log("Nothing was written. Re-run without --dry-run to apply.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
