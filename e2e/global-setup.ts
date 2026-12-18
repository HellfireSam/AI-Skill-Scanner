import { execFileSync } from "node:child_process";

/**
 * Prepares the pilot demo dataset for a local fixture-mode acceptance run (#362).
 *
 * The local Playwright webServer starts the web and worker processes against the
 * local Postgres database; this setup rebuilds the **legacy-pilot** fixture
 * catalogue once so the existing feature journeys start from the same state.
 * The shipped supplied-seed pilot is covered by the final `supplied-seed` spec,
 * which reseeds it after those journeys, and by the integration suite. CI's
 * acceptance job seeds its compose stack with the same legacy-pilot fixture
 * before running the browser suite, so it sets `E2E_SKIP_SEED=1` to keep that
 * seed authoritative.
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_SKIP_SEED === "1" || process.env.E2E_BASE_URL?.trim()) return;
  console.log("Seeding the legacy-pilot fixture dataset for the fixture-mode acceptance run…");
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  execFileSync(npm, ["run", "seed", "--", "--profile=legacy-pilot"], { stdio: "inherit", env: process.env });
}
