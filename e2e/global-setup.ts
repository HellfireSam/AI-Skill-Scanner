import { execFileSync } from "node:child_process";

/**
 * Prepares the pilot demo dataset for a local fixture-mode acceptance run (#362).
 *
 * The local Playwright webServer starts the web and worker processes against the
 * local Postgres database; this setup rebuilds the **pilot** seed once so every
 * `npm run test:e2e` starts from the same state. CI's acceptance job already
 * seeds its compose stack before running the browser suite, so it sets
 * `E2E_SKIP_SEED=1` to keep that seed authoritative.
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_SKIP_SEED === "1" || process.env.E2E_BASE_URL?.trim()) return;
  console.log("Seeding the pilot demo dataset for the fixture-mode acceptance run…");
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  execFileSync(npm, ["run", "seed"], { stdio: "inherit", env: process.env });
}
