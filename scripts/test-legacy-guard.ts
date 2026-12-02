/**
 * G6 guard self-test (ticket #15).
 *
 * Proves the build guard passes on the cut-over tree and actually catches a
 * reintroduced legacy route, interactive runner, SQLite import and protocol-v1
 * call. No database or network needed.
 *
 * Run with: npm run test:legacy
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanLegacy } from "./guard-legacy";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function writeFile(root: string, relative: string, content: string): void {
  const full = path.join(root, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function main(): void {
  const root = path.resolve(process.cwd());
  const clean = scanLegacy(root);
  assert(clean.length === 0, `the cut-over tree has no legacy runtime path (${clean.length} violation(s))`);
  for (const violation of clean) console.error(`    ${violation.file}:${violation.line ?? "-"} ${violation.label}`);

  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-legacy-guard-"));
  try {
    writeFile(fixtureRoot, "src/app/api/evaluate/route.ts", "export async function POST() {}\n");
    writeFile(fixtureRoot, "src/lib/probe.ts", 'const route = "/api/evaluate";\nconst question = evaluateQuestion({});\n');
    writeFile(fixtureRoot, "src/lib/db.ts", 'import { DatabaseSync } from "node:sqlite";\n');
    writeFile(fixtureRoot, "workers/judge/main.py", 'PROTOCOL_VERSION = 1\n');
    writeFile(fixtureRoot, "workers/judge/call.ts", "const request = { protocolVersion: 1 };\n");

    const violations = scanLegacy(fixtureRoot);
    const labels = new Set(violations.map((violation) => violation.label));
    assert(labels.has("legacy evaluate route directory"), "the guard catches a reintroduced /api/evaluate route");
    assert(labels.has("legacy evaluate route"), "the guard catches a legacy route string");
    assert(labels.has("legacy evaluateQuestion call"), "the guard catches evaluateQuestion");
    assert(labels.has("SQLite persistence"), "the guard catches a node:sqlite import");
    assert(labels.has("judge protocol v1 constant"), "the guard catches a protocol-v1 Python constant");
    assert(labels.has("judge protocol v1 call"), "the guard catches a protocol-v1 request");
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main();
