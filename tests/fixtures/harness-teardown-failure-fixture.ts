/**
 * Fixture for `test:harness-teardown`.
 *
 * The failing case still holds an open database connection; the harness teardown
 * must close it even when the case fails, so the spawned runner exits promptly
 * without `--test-force-exit`.
 */

import { ensureTestDatabaseExists } from "../../scripts/test-db-template";
import { getPool } from "../../src/lib/db/client";
import { case as testCase, equal, resolveTestDatabaseUrl, suite } from "../harness/index";

suite("teardown-failure-fixture", () => {
  testCase("fails while holding an open database connection", async () => {
    const target = resolveTestDatabaseUrl();
    await ensureTestDatabaseExists(target);
    process.env.DATABASE_URL = target.databaseUrl;
    await getPool().query("select 1 as ok");
    equal(1, 2, "this case fails on purpose");
  });
});
