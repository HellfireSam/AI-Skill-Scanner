/**
 * Cross-platform readiness check for a fresh clone.
 * Run with: npm run doctor
 *
 * Verifies the things that usually break a first run: Node version, model
 * configuration, seeded database + fixtures, a usable Python interpreter for
 * the judge worker, developer material (questions/<key>/), and whether a dev
 * server is running.
 * It never prints the API key and never creates or modifies the database.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { checkDatabase, closeDb } from "../src/lib/db/client";
import { ConfigError, loadServerConfig } from "../src/lib/db/config";
import { getFixturesDir, loadEnv } from "../src/lib/env";
import { resolveDefaultModelConnection } from "../src/lib/provider/catalog";
import { resolvePython } from "../src/lib/judge/worker";
import { scanDeveloperMaterial } from "../src/lib/developer-material";
import { counts, listQuestions } from "../src/lib/repository";
import { getObjectStorage, getObjectStorageConfig } from "../src/lib/storage";
import { getDemoOrganization } from "../src/lib/tenancy";

interface Check {
  ok: boolean;
  blocking: boolean;
  label: string;
  detail: string;
}

/** Fingerprint of the legacy key that shipped in the pre-migration working tree. */
const EXPOSED_LEGACY_KEY_SHA256 = "25661b7d8d1676ea05056a431f4e0ebef9e2d761558862996f0a7f701bb4d58f";

const checks: Check[] = [];

function add(check: Check): void {
  checks.push(check);
}

async function serverRunning(): Promise<{ running: boolean; detail: string }> {
  try {
    const response = await fetch("http://127.0.0.1:3100/", { signal: AbortSignal.timeout(1500) });
    return { running: true, detail: `dev server responded (HTTP ${response.status})` };
  } catch {
    return { running: false, detail: "no dev server on port 3100 (run `npm run dev`)" };
  }
}

async function main(): Promise<void> {
  loadEnv();
  const cwd = process.cwd();
  console.log(`Prompting Fluency Evaluation — readiness check\nWorking directory: ${cwd}\n`);

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  add({
    ok: nodeMajor >= 24,
    blocking: true,
    label: "Node.js version",
    detail: `v${process.versions.node}${nodeMajor >= 24 ? "" : " — Node 24+ is required"}`,
  });

  const envFile = [".env.local", ".env"]
    .map((file) => path.join(cwd, file))
    .find((file) => fs.existsSync(file));
  add({
    ok: Boolean(envFile),
    blocking: true,
    label: "Environment file",
    detail: envFile ? `found ${path.basename(envFile)}` : "missing .env.local — copy .env.example and add LLM_API_KEY",
  });

  let connection: ReturnType<typeof resolveDefaultModelConnection> | null = null;
  let catalogError: string | null = null;
  try {
    connection = resolveDefaultModelConnection();
  } catch (error) {
    catalogError = (error as Error).message.replace(/\n/g, " ");
  }
  add({
    ok: connection !== null,
    blocking: true,
    label: "Provider/Model catalog",
    detail:
      connection !== null
        ? `${connection.model.id} → ${connection.provider.id} (${connection.providerModelId} @ ${connection.baseUrl})`
        : catalogError ?? "the Provider/Model catalog did not resolve",
  });
  const apiKey = (connection?.apiKey ?? "").trim();
  add({
    ok: apiKey.length > 0,
    blocking: false,
    label: "Model API key",
    detail:
      connection === null
        ? "cannot resolve the Model until the catalog is valid"
        : apiKey.length > 0
          ? `configured for ${connection.provider.id} (${connection.provider.apiKeyEnv})`
          : "not configured — live agent calls are unavailable, but the offline demo, seed and tests need no key",
  });
  if (apiKey.length > 0) {
    const fingerprint = crypto.createHash("sha256").update(apiKey).digest("hex");
    const usesExposedKey = fingerprint === EXPOSED_LEGACY_KEY_SHA256;
    add({
      ok: !usesExposedKey,
      blocking: true,
      label: "Provider key rotation",
      detail: usesExposedKey
        ? "the known-exposed legacy LLM_API_KEY is still configured — rotate it in the provider console and use the new key from the secret store"
        : "the known-exposed legacy key is not in use",
    });
  }

  let postgresConfigured = false;
  let postgresConfigDetail = "";
  try {
    const config = loadServerConfig();
    postgresConfigured = true;
    postgresConfigDetail = `DATABASE_URL configured (pool size ${config.databasePoolMax})`;
  } catch (error) {
    postgresConfigDetail =
      error instanceof ConfigError
        ? `${error.message.replace(/\n/g, " ")} — copy .env.example to .env.local and set DATABASE_URL`
        : (error as Error).message;
  }
  add({
    ok: postgresConfigured,
    blocking: true,
    label: "Postgres configuration",
    detail: postgresConfigDetail,
  });

  if (postgresConfigured) {
    const postgres = await checkDatabase();
    add({
      ok: postgres.ok,
      blocking: true,
      label: "Postgres connection",
      detail: postgres.ok
        ? `database reachable (${postgres.latencyMs}ms)`
        : "database unreachable — start it with `docker compose -f infra/compose.yml up -d`, then `npm run db:migrate`",
    });
  }

  if (postgresConfigured) {
    try {
      const organization = await getDemoOrganization();
      const dataset = await counts(organization.id);
      const seeded = dataset.functions > 0 && dataset.questions > 0 && dataset.attempts > 0;
      add({
        ok: seeded,
        blocking: true,
        label: "Seeded demo dataset",
        detail: seeded
          ? `"${organization.name}": ${dataset.functions} functions, ${dataset.questions} questions, ${dataset.attempts} attempts`
          : "empty — run `npm run seed` to rebuild the demo dataset in Postgres",
      });
      // The file-work Questions keep their case documents and the whiteboard
      // image as Question Assets in object storage. The seed writes those bytes,
      // but the web and worker processes are separate processes: a per-process
      // memory store, or a seeded store that differs from the one this process
      // reads, makes Validation and Preview fail with "could not be read from
      // object storage". Report the effective store and whether the bytes are
      // actually there.
      try {
        const storageConfig = getObjectStorageConfig();
        if (storageConfig.mode === "memory") {
          add({
            ok: false,
            blocking: false,
            label: "File pipeline object store",
            detail:
              "OBJECT_STORAGE=memory (per process). The file-work Questions' image and workbook Assets are not visible to the web/worker processes; set OBJECT_STORAGE=filesystem (OBJECT_STORAGE_DIR=data/object-store) or s3 and re-run `npm run seed`",
          });
        } else if (seeded) {
          const storage = getObjectStorage();
          const questions = await listQuestions(organization.id);
          const assets = questions.flatMap((question) => question.materialAssets);
          let missing = 0;
          for (const asset of assets) {
            if ((await storage.getObject(asset.storageKey)) === null) missing += 1;
          }
          const where =
            storageConfig.mode === "filesystem" ? `filesystem at ${storageConfig.directory}` : "s3";
          add({
            ok: assets.length > 0 && missing === 0,
            blocking: false,
            label: "File pipeline object store",
            detail:
              assets.length === 0
                ? `${where}: no seeded file Material Assets found — re-run ` + "`npm run seed`"
                : missing === 0
                  ? `${where}: all ${assets.length} seeded file Material Assets are readable`
                  : `${where}: ${missing}/${assets.length} seeded file Material Assets are MISSING — the seed wrote its bytes to a different store (re-run ` + "`npm run seed`" + " with this setting, from the repo root)",
          });
        } else {
          add({
            ok: true,
            blocking: false,
            label: "File pipeline object store",
            detail: `configured (${storageConfig.mode}); seed the demo to check the Asset bytes`,
          });
        }
      } catch (error) {
        add({
          ok: false,
          blocking: false,
          label: "File pipeline object store",
          detail: (error as Error).message.replace(/\n/g, " "),
        });
      }
    } catch (error) {
      add({
        ok: false,
        blocking: true,
        label: "Seeded demo dataset",
        detail: `${(error as Error).message} — run \`npm run db:migrate\` then \`npm run seed\``,
      });
    }
  }

  const fixturesFile = path.join(getFixturesDir(), "fixtures.json");
  add({
    ok: fs.existsSync(fixturesFile),
    blocking: true,
    label: "Committed fixtures",
    detail: fs.existsSync(fixturesFile) ? "data/fixtures/fixtures.json present" : "fixtures missing from the checkout",
  });

  let pythonDetail = "";
  let pythonOk = false;
  try {
    const python = resolvePython();
    const result = spawnSync(python, ["--version"], { encoding: "utf8", windowsHide: true });
    pythonDetail = `${python} (${(result.stdout || result.stderr || "").trim() || "version unknown"})`;
    pythonOk = result.status === 0;
  } catch (error) {
    pythonDetail = `${(error as Error).message} — judging will fail until this is fixed (set PYTHON_BIN if installed but not on PATH)`;
  }
  add({ ok: pythonOk, blocking: false, label: "Python 3 interpreter", detail: pythonDetail });

  const materials = scanDeveloperMaterial();
  add({
    ok: materials.errors.size === 0,
    blocking: false,
    label: "Developer material",
    detail:
      materials.errors.size === 0
        ? `${materials.materials.size} valid questions/<key>/ material set(s)`
        : [...materials.errors.entries()].map(([key, error]) => `${key}: ${error}`).join("; "),
  });

  const judgeWorker = path.join(process.cwd(), "workers", "judge", "main.py");
  add({
    ok: fs.existsSync(judgeWorker),
    blocking: true,
    label: "Judge worker",
    detail: fs.existsSync(judgeWorker)
      ? "workers/judge/main.py (protocol version 2, judge-only)"
      : "workers/judge/main.py is missing",
  });

  const server = await serverRunning();
  add({ ok: server.running, blocking: false, label: "Dev server", detail: server.detail });

  for (const check of checks) {
    const symbol = check.ok ? "✓" : check.blocking ? "✗" : "!";
    console.log(`  ${symbol} ${check.label}: ${check.detail}`);
  }

  const blockingFailures = checks.filter((check) => check.blocking && !check.ok);
  const warnings = checks.filter((check) => !check.blocking && !check.ok);
  console.log(
    `\n${blockingFailures.length === 0 ? "Ready to run." : `${blockingFailures.length} blocking issue(s) to fix.`}` +
      (warnings.length > 0 ? ` ${warnings.length} warning(s).` : ""),
  );
  if (blockingFailures.length > 0) {
    console.log("Next step: fix the ✗ items above, then run `npm run seed` (if the database is missing) and `npm run dev`.");
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
