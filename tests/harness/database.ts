/**
 * The seeded test-database lease.
 *
 * A suite asks for a seed profile and gets a working `_test` database cloned
 * from the profile's migrated-and-seeded template, plus that template's cached
 * seed summary. Query paths and seed counts are identical to a fresh seed; the
 * clone is measured in tenths of a second.
 *
 * The underlying implementation (template build, fingerprint, clone, per-suite
 * seed fallback) is shared with the operator CLI and stays behind this seam.
 */

import { prepareTestDatabase, type PreparedTestDatabase } from "../../scripts/test-helpers";
import type { SeedProfile } from "../../scripts/test-db-template";

export type { SeedProfile };

/** One prepared working database: its URL, name and the demo seed summary. */
export type TestDatabase = PreparedTestDatabase;

/**
 * Prepares the working test database for the given seed profile.
 *
 * Called once per suite before the scenario starts. A suite that deliberately
 * exercises several profiles calls it again for each profile, exactly as the
 * previous helper allowed.
 */
export async function database(profile: SeedProfile = "full"): Promise<TestDatabase> {
  return prepareTestDatabase(profile);
}

// The few deliberate exceptions (schema-only suites reset without cloning; queue
// and judge resolve the queue database; certificate re-baselining) still cross the
// harness interface rather than importing the helper module directly.
export {
  rebaselineCertificate,
  resetTestDatabase,
  resolveTestDatabaseUrl,
} from "../../scripts/test-helpers";
