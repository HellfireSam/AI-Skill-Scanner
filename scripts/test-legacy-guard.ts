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
    // One fixture per forbidden path and per codified pattern, so the self-test
    // proves the guard catches every documented reintroduction rather than a
    // representative subset.
    writeFile(fixtureRoot, "src/app/api/evaluate/route.ts", "export async function POST() {}\n");
    writeFile(fixtureRoot, "src/lib/pipeline-runner.ts", "export {};\n");
    writeFile(fixtureRoot, "src/lib/evaluation.ts", "export {};\n");
    writeFile(fixtureRoot, "pipelines/legacy/pipeline.py", "print('legacy')\n");
    writeFile(fixtureRoot, "src/lib/db.ts", 'import { DatabaseSync } from "node:sqlite";\n');
    writeFile(
      fixtureRoot,
      "src/lib/probe.ts",
      'import { x } from "./evaluation";\n' +
        'const route = "/api/evaluate";\n' +
        "const question = evaluateQuestion({});\n" +
        'const runner = "pipeline-runner";\n' +
        'const artifacts = "local-disk";\n',
    );
    writeFile(fixtureRoot, "workers/judge/main.py", "PROTOCOL_VERSION = 1\n");
    writeFile(fixtureRoot, "workers/judge/call.ts", "const request = { protocolVersion: 1 };\n");
    // G6 extension (ADR-0032): the file/Tool path must not spawn a process or
    // open a sandbox. The judge worker's legitimate Python spawn is out of scope.
    writeFile(fixtureRoot, "src/lib/tools/spawn.ts", 'import { exec } from "node:child_process";\nexport {};\n');
    writeFile(fixtureRoot, "src/lib/tools/vm.ts", 'const worker = new Worker("x");\nexport {};\n');
    writeFile(fixtureRoot, "src/lib/tools/sync.ts", 'import { execSync } from "node:child_process";\nexecSync("echo x");\n');
    // G6 extension (ADR-0035): Skill handlers are in-process code too.
    writeFile(
      fixtureRoot,
      "src/lib/skills/spawn.ts",
      'import { spawn } from "node:child_process";\nspawn("sh");\nexport {};\n',
    );
    // G6 extension (ADR-0037): the Tool/Skill path may reach the network only
    // through the governed egress port.
    writeFile(
      fixtureRoot,
      "src/lib/skills/net.ts",
      'export async function run() { return fetch("https://example.com"); }\n',
    );
    writeFile(fixtureRoot, "src/lib/tools/dns.ts", 'import dns from "node:dns";\nexport {};\n');
    writeFile(
      fixtureRoot,
      "src/lib/skills/bypass.ts",
      'import { createEgressPort } from "../egress";\nexport { createEgressPort };\n',
    );

    const violations = scanLegacy(fixtureRoot);
    const labels = new Set(violations.map((violation) => violation.label));
    const expectedLabels = [
      ["legacy evaluate route directory", "the guard catches a reintroduced /api/evaluate route directory"],
      ["Python interactive runner module", "the guard catches a reintroduced interactive runner module"],
      ["legacy evaluation module", "the guard catches a reintroduced legacy evaluation module file"],
      ["legacy question pipeline directories", "the guard catches reintroduced pipelines/ directories"],
      ["legacy evaluate route", "the guard catches a legacy route string"],
      ["legacy evaluateQuestion call", "the guard catches evaluateQuestion"],
      ["legacy evaluation module import", "the guard catches a sibling ./evaluation import"],
      ["Python interactive runner", "the guard catches a pipeline-runner reference"],
      ["local-disk artifact storage", "the guard catches local-disk artifact storage"],
      ["SQLite persistence", "the guard catches a node:sqlite import"],
      ["judge protocol v1 constant", "the guard catches a protocol-v1 Python constant"],
      ["judge protocol v1 call", "the guard catches a protocol-v1 request"],
      ["process spawn in the file/tool path", "the guard catches a child process in the Tool path"],
      ["sandbox/worker execution in the file/tool path", "the guard catches a worker/sandbox in the Tool path"],
      ["synchronous process execution in the file/tool path", "the guard catches synchronous process execution"],
      ["process spawn in a Skill handler", "the guard catches a child process in a Skill handler"],
      ["raw network call in the Tool/Skill path", "the guard catches a raw fetch/node:dns call in the Tool/Skill path"],
      [
        "direct governed-egress internals import in the Tool/Skill path",
        "the guard catches a Skill importing the governed port internals directly",
      ],
    ];
    for (const [label, message] of expectedLabels) {
      assert(labels.has(label), message);
    }
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main();
