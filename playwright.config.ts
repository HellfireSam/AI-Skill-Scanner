import { defineConfig, devices } from "@playwright/test";

/**
 * G5 — the pilot acceptance run (#170).
 *
 * Drives the real Next.js app against the compose stack in fixture mode
 * (`PFE_PROVIDER_MODE=fixture` + committed `data/provider-fixtures/`) so the run
 * needs no provider key, public network or token spend. The stack is expected to
 * be up and seeded with the **pilot profile** before this config runs; `npm run
 * test:e2e` does not start it.
 *
 * The acceptance stack:
 *
 *   PFE_PROVIDER_MODE=fixture docker compose -f infra/compose.yml up -d --build
 *   docker compose -f infra/compose.yml --profile demo run --rm seed   # pilot bank
 *   npm run test:e2e
 *
 * See docs/testing.md.
 */
export default defineConfig({
  testDir: "./e2e",
  // One journey, one worker: the steps depend on each other's effects.
  fullyParallel: false,
  workers: 1,
  // The journey changes durable state (Ready, Attempt Policy), so a retry without a
  // re-seed cannot be assumed to pass; the CI job is the retry boundary.
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  // The journey covers admin preview, config edits, validation, invite and an
  // employee Conversation; a slow dev-mode compile on one machine can add a minute
  // to a single navigation, so the budget is deliberately generous (CI runs the
  // same journey well inside it).
  timeout: 300_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [{ name: "acceptance", use: { ...devices["Desktop Chrome"] } }],
});
