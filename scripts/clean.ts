/**
 * Local workspace reset: remove build output and regenerable runtime weight.
 *
 * The repository accumulates several local-only directories between runs — the
 * Next build, the agent/LLM caches, the filesystem object store used by the demo
 * seed, the retired SQLite database and typecheck/test artefacts. None of them is
 * tracked, and all of them are rebuilt by `npm run db:migrate` + `npm run seed`,
 * but there was no single documented way to get back to a clean machine.
 *
 * Usage:
 *
 *   npm run clean              remove the regenerable paths
 *   npm run clean -- --dry-run list what would be removed, touch nothing
 *
 * The target list is a fixed allowlist resolved under the repository root: the
 * script never removes installed dependencies, the git directory, source, docs or
 * fixtures. A path outside the root, or a root that is not this repository, is
 * refused.
 */

import fs from "node:fs";
import path from "node:path";

interface Target {
  /** Repository-relative path. */
  path: string;
  /** Why the path is regenerable, printed in the summary. */
  why: string;
}

const TARGETS: Target[] = [
  { path: ".next", why: "Next build output (npm run build / next dev)" },
  { path: ".turbo", why: "task-runner cache" },
  { path: ".cache", why: "agent, LLM and review scratch caches" },
  { path: "tsconfig.tsbuildinfo", why: "TypeScript incremental build info (tsc)" },
  { path: "test-results", why: "Playwright failure artefacts" },
  { path: "playwright-report", why: "Playwright HTML report" },
  { path: "blob-report", why: "Playwright blob report" },
  { path: "storage", why: "retired SQLite-era local database (ADR-0009 replaced it)" },
  { path: "data/object-store", why: "filesystem object store rebuilt by npm run seed" },
];

/** Directories whose only regenerable content is Python bytecode caches. */
const PYCACHE_ROOTS = ["workers", "scripts"];

const root = process.cwd();
const dryRun = process.argv.includes("--dry-run");

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function isInsideRoot(target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function assertRepositoryRoot(): void {
  const packagePath = path.join(root, "package.json");
  if (!fs.existsSync(packagePath)) fail(`No package.json in ${root}: run this from the repository root.`);
  const manifest = JSON.parse(fs.readFileSync(packagePath, "utf8")) as { name?: unknown };
  if (manifest.name !== "ai-skill-scanner") {
    fail(`Refusing to clean: ${root} is not the ai-skill-scanner repository.`);
  }
}

function sizeOf(target: string): number {
  let total = 0;
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) return stat.size;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    total += entry.isDirectory() ? sizeOf(full) : fs.statSync(full).size;
  }
  return total;
}

function humanBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

/** Finds `__pycache__` directories under the allowlisted Python roots. */
function pycacheTargets(): string[] {
  const found: string[] = [];
  const walk = (directory: string): void => {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(directory, entry.name);
      if (entry.name === "__pycache__") {
        found.push(full);
        continue;
      }
      walk(full);
    }
  };
  for (const directory of PYCACHE_ROOTS) walk(path.join(root, directory));
  return found;
}

function main(): void {
  assertRepositoryRoot();
  const plan: Array<{ target: string; label: string; why: string }> = [];
  for (const target of TARGETS) {
    const absolute = path.join(root, target.path);
    if (!isInsideRoot(absolute)) fail(`Refusing to remove a path outside the repository: ${absolute}`);
    if (!fs.existsSync(absolute)) continue;
    plan.push({ target: absolute, label: target.path, why: target.why });
  }
  for (const absolute of pycacheTargets()) {
    if (!isInsideRoot(absolute)) fail(`Refusing to remove a path outside the repository: ${absolute}`);
    plan.push({
      target: absolute,
      label: path.relative(root, absolute),
      why: "Python bytecode cache",
    });
  }

  if (plan.length === 0) {
    console.log("Nothing to clean: the workspace is already like a fresh checkout.");
    return;
  }

  let reclaimed = 0;
  for (const item of plan) {
    const bytes = sizeOf(item.target);
    reclaimed += bytes;
    if (dryRun) {
      console.log(`  would remove ${item.label} (${humanBytes(bytes)}) — ${item.why}`);
      continue;
    }
    fs.rmSync(item.target, { recursive: true, force: true });
    console.log(`  removed ${item.label} (${humanBytes(bytes)}) — ${item.why}`);
  }

  const verb = dryRun ? "would reclaim" : "reclaimed";
  console.log(`\n${verb} ${humanBytes(reclaimed)} across ${plan.length} path${plan.length === 1 ? "" : "s"}.`);
  if (!dryRun) {
    console.log("Rebuild with: npm run db:migrate && npm run seed");
  }
}

main();
