/**
 * Run every non-e2e test script in package order, sequentially.
 *
 * The repository has one script per suite and no aggregate command, so "the full
 * suite" was previously only reproducible by reading package.json and running the
 * scripts by hand (or by letting CI run them one step at a time). `npm test` covers
 * four pure suites; this runner covers them all.
 *
 * The browser acceptance suite (`test:e2e`) is deliberately excluded: it needs the
 * containerised stack and is the ship-gate/nightly lane.
 *
 * Usage: npm run test:all
 *
 * Exits non-zero on the first summary count of failures, after every suite has run
 * so one red suite does not hide the rest.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

interface Manifest {
  scripts?: Record<string, string>;
}

const manifestPath = path.join(process.cwd(), "package.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;
const suites = Object.keys(manifest.scripts ?? {}).filter(
  (name) => name.startsWith("test:") && !name.startsWith("test:e2e") && name !== "test:all",
);

if (suites.length === 0) {
  console.error("No non-e2e test scripts found in package.json.");
  process.exit(1);
}

const startedAt = Date.now();
const failures: string[] = [];
console.log(`Running ${suites.length} non-e2e suites (browser acceptance is a separate lane)\n`);
for (const suite of suites) {
  const suiteStartedAt = Date.now();
  const result = spawnSync("npm", ["run", suite], {
    stdio: "inherit",
    env: { ...process.env, OBJECT_STORAGE: process.env.OBJECT_STORAGE ?? "memory" },
    timeout: 300_000,
    shell: process.platform === "win32",
  });
  const seconds = ((Date.now() - suiteStartedAt) / 1000).toFixed(1);
  if (result.status === 0) {
    console.log(`\n✔ ${suite} (${seconds}s)\n`);
  } else {
    failures.push(suite);
    console.error(`\n✘ ${suite} (${seconds}s)\n`);
  }
}

const totalSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(`\n${suites.length - failures.length}/${suites.length} suites passed in ${totalSeconds}s.`);
if (failures.length > 0) {
  console.error(`Failed: ${failures.join(", ")}`);
  process.exit(1);
}
