/**
 * Fixture for `test:harness-teardown`.
 *
 * Not a suite in the registry: the integration self-test spawns the runner
 * against this file *without* `--test-force-exit`, so the process only exits
 * promptly if the harness teardown closes the open database connection.
 */

import { ensureTestDatabaseExists } from "../../scripts/test-db-template";
import { getPool } from "../../src/lib/db/client";
import { assert, case as testCase, equal, resolveTestDatabaseUrl, suite } from "../harness/index";

suite("teardown-fixture", () => {
  testCase("holds an open database connection", async () => {
    const target = resolveTestDatabaseUrl();
    assert(target.databaseName.endsWith("_test"), "the fixture runs against a test database");
    await ensureTestDatabaseExists(target);
    process.env.DATABASE_URL = target.databaseUrl;
    const result = await getPool().query<{ ok: number }>("select 1 as ok");
    equal(result.rows[0]?.ok, 1, "the working database answers");
  });
});
