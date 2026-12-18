import { defineConfig, devices } from "@playwright/test";

/**
 * G5 — the acceptance run (#170; local fixture webServer #362).
 *
 * Drives the real Next.js app in fixture mode (`PFE_PROVIDER_MODE=fixture` +
 * committed `data/provider-fixtures/`) so the run needs no provider key, public
 * network or token spend.
 *
 * Locally, `npm run test:e2e` builds the production app, starts the web and
 * worker processes itself in fixture mode against the local Postgres database,
 * and rebuilds the test-only `legacy-pilot` fixture catalogue (the final
 * `zz-supplied-seed.spec.ts` reseeds the shipped `npm run seed` pilot): the local
 * Postgres must be up (and `.env.local` configured) first, and ports 3100/3101
 * must be free; use `E2E_BASE_URL` to target an already-running stack instead.
 *
 *   docker compose -f infra/compose.yml up -d postgres
 *   npm run db:migrate && npm run seed
 *   npm run test:e2e
 *
 * Set `E2E_BASE_URL` to point at an external stack; in that mode no webServer is
 * started. CI's acceptance job keeps the default base URL and reuses its running
 * compose stack (CI sets `reuseExistingServer`). See docs/testing.md.
 */
const externalBaseUrl = process.env.E2E_BASE_URL?.trim();
const baseURL = externalBaseUrl || "http://127.0.0.1:3100";
const workerHealthUrl = process.env.E2E_WORKER_URL?.trim() || "http://127.0.0.1:3101";

/** The fixture-mode environment the local webServer processes run with. */
const fixtureEnvironment: Record<string, string> = {
  PFE_PROVIDER_MODE: "fixture",
  PROVIDER_FIXTURES_DIR: "data/provider-fixtures",
  OPERATOR_CONSOLE_ENABLED: "true",
  // Match infra/compose.yml: the compose acceptance stack defaults file
  // capabilities on, and the Materials/Files specs exercise that path locally.
  FILE_CAPABILITIES_ENABLED: "true",
  APPROVED_AGENT_MODELS: "deepseek-flash,deepseek-chat",
  RATE_LIMIT_MUTATIONS_PER_MINUTE: "600",
  SEED_ADMIN_EMAIL: process.env.SEED_ADMIN_EMAIL?.trim() || "admin@hk.pwc.com",
  SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD || "admin",
  AUTH_SECRET: process.env.AUTH_SECRET || "acceptance-local-secret-0123456789abcdef",
  AUTH_URL: baseURL,
  APP_BASE_URL: baseURL,
  OBJECT_STORAGE: process.env.OBJECT_STORAGE || "filesystem",
  OBJECT_STORAGE_DIR: process.env.OBJECT_STORAGE_DIR || "data/object-store",
  NODE_ENV: "production",
  PORT: "3100",
  WORKER_HEALTH_PORT: process.env.WORKER_HEALTH_PORT || "3101",
};

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  // One journey, one worker: the steps depend on each other's effects. The specs
  // share the seeded pilot database and mutate durable state, so they run
  // serially; per-file database resets are not feasible without restarting the
  // servers or cloning a template database per file.
  fullyParallel: false,
  workers: 1,
  // The journey changes durable state (Ready, Attempt Policy), so a retry without a
  // re-seed cannot be assumed to pass; the CI job is the retry boundary.
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  // The journey covers admin preview, config edits, validation, invite and an
  // employee Conversation; a slow dev-mode compile on one machine can add a minute
  // to a single navigation, so the budget is deliberately generous (CI runs the
  // production stack well inside it).
  timeout: 300_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  // A provided E2E_BASE_URL is an external stack (a remote deploy); otherwise
  // start the fixture-mode web and worker processes locally. CI reuses its
  // already-healthy compose stack; locally a busy port fails loudly instead of
  // silently testing an unrelated server.
  webServer: externalBaseUrl
    ? undefined
    : [
        {
          // Production build so local runs have the same timing and asset
          // behaviour as the CI compose stack; the worker starts in parallel.
          command: "npm run build && npm run web",
          url: `${baseURL}/api/health`,
          reuseExistingServer: Boolean(process.env.CI),
          timeout: 300_000,
          env: fixtureEnvironment,
        },
        {
          command: "npm run worker",
          url: `${workerHealthUrl}/health`,
          reuseExistingServer: Boolean(process.env.CI),
          timeout: 180_000,
          env: fixtureEnvironment,
        },
      ],
  projects: [{ name: "acceptance", use: { ...devices["Desktop Chrome"] } }],
});
