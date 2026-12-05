/**
 * G6 — no legacy path (Phase 2 build guard).
 *
 * The strangler cutover deletes the legacy surface, and this guard makes it
 * impossible to reintroduce it silently: `npm run build` (via `prebuild`),
 * `npm run typecheck`/`lint` (via their pre-hooks), and CI's G6 gate all run it.
 * It scans the **runtime** source (`src/` and `workers/`) for the removed route,
 * interactive Python runner, stdin/stdout protocol version 1, SQLite persistence
 * and local-disk artifact storage. Docs and ADRs may mention the legacy path;
 * runtime code may not contain it.
 *
 * Usage: npm run guard:legacy
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface LegacyViolation {
  file: string;
  line: number | null;
  label: string;
  detail: string;
}

interface ForbiddenPattern {
  pattern: RegExp;
  label: string;
  detail: string;
  /** Optional path scope: only files whose relative path matches are checked. */
  scope?: RegExp;
}

const FORBIDDEN_PATTERNS: ForbiddenPattern[] = [
  {
    pattern: /node:sqlite/,
    label: "SQLite persistence",
    detail: "The Postgres repository replaced node:sqlite.",
  },
  {
    pattern: /["'`]\/api\/evaluate\b/,
    label: "legacy evaluate route",
    detail: "POST /api/evaluate was deleted; Sessions use /api/sessions.",
  },
  {
    pattern: /\bevaluateQuestion\s*\(/,
    label: "legacy evaluateQuestion call",
    detail: "Question types are resolved by the engine strategy registry.",
  },
  {
    pattern: /\bpipeline-runner\b|\brunInteractivePipeline\b/,
    label: "Python interactive runner",
    detail: "Python runs only as the queued, judge-only protocol v2 worker.",
  },
  {
    pattern: /protocolVersion\s*:\s*1\b/,
    label: "judge protocol v1 call",
    detail: "The judge worker speaks protocol version 2 only.",
  },
  {
    pattern: /\bPROTOCOL_VERSION\s*=\s*1\b/,
    label: "judge protocol v1 constant",
    detail: "The judge worker speaks protocol version 2 only.",
  },
  {
    pattern: /["'`]protocolVersion["'`]\s*:\s*1\b/,
    label: "judge protocol v1 payload",
    detail: "The judge worker speaks protocol version 2 only.",
  },
  {
    pattern: /(?:from|require\s*\(|import\s*\()\s*["'`][^"'`]*\/evaluation["'`]/,
    label: "legacy evaluation module import",
    detail: "Production scoring lives under src/lib/scoring.ts and src/lib/engine/.",
  },
  {
    pattern: /\blocal-disk\b|\bAPP_STORAGE_DIR\b|\bstorage\/artifacts\b/i,
    label: "local-disk artifact storage",
    detail: "Artifacts belong behind the ObjectStorage port, not local disk.",
  },
  // G6 extension for Phase 4 Files Out/skills (ADR-0032): the document builders
  // and the Tool loop must never execute arbitrary code, spawn a process or open
  // a sandbox. The judge worker legitimately spawns Python, so the scope is the
  // file/tool path only.
  {
    pattern: /node:child_process|from\s+["'`]child_process["'`]|require\s*\(\s*["'`]child_process["'`]/,
    label: "process spawn in the file/tool path",
    detail: "Document builders and Tool handlers are deterministic in-process code; no child process may run.",
    scope:
      /^src\/lib\/tools\/|^src\/lib\/engine\/(index|strategies\/conversation)\.ts$|^src\/lib\/extraction\//,
  },
  // Skills are developer-defined code packages (ADR-0035). Their handlers are
  // deterministic in-process functions, so a Skill handler may never spawn a
  // process either; the label is distinct so a violation names the offending path.
  {
    pattern: /node:child_process|from\s+["'`]child_process["'`]|require\s*\(\s*["'`]child_process["'`]/,
    label: "process spawn in a Skill handler",
    detail: "Skill handlers are deterministic in-process code; no child process may run (ADR-0035).",
    scope: /^src\/lib\/skills\//,
  },
  {
    pattern: /node:vm\b|node:worker_threads|new\s+Worker\s*\(/,
    label: "sandbox/worker execution in the file/tool path",
    detail: "The pilot has no code-execution sandbox (ADR-0016); Tool and Skill handlers stay in-process.",
    scope: /^src\/lib\/tools\/|^src\/lib\/skills\/|^src\/lib\/engine\/(index|strategies\/conversation)\.ts$/,
  },
  {
    pattern: /\bexecSync\s*\(|\bspawnSync\s*\(|\bexecFileSync\s*\(/,
    label: "synchronous process execution in the file/tool path",
    detail: "No Tool, Skill or document-builder path may spawn a process.",
    scope: /^src\/lib\/tools\/|^src\/lib\/skills\/|^src\/lib\/engine\/(index|strategies\/conversation)\.ts$/,
  },
  // G6 extension for governed network egress (ADR-0037, ticket #50): a Tool or
  // Skill handler may reach the network only through the governed port in
  // `src/lib/egress/`. The Provider adapter's hand-written `fetch` (ADR-0019) is
  // the sanctioned non-Tool network path and is deliberately out of scope.
  {
    pattern:
      /(?<![.\w])fetch\s*\(|globalThis\.fetch\s*\(|["'`]undici["'`]|["'`]node:https?["'`]|["'`]node:net["'`]|["'`]node:dns(?:\/promises)?["'`]/,
    label: "raw network call in the Tool/Skill path",
    detail:
      "Tool and Skill handlers may reach the network only through the governed egress port in src/lib/egress/ (ADR-0037).",
    scope: /^src\/lib\/skills\/|^src\/lib\/tools\/|^src\/lib\/extraction\//,
  },
  // A handler must not import the port's internals directly: the engine injects
  // the port only into a package that declared `network: true`, so reaching around
  // it would bypass that declaration (ADR-0037 decisions 1 and 11).
  {
    pattern: /["'`][^"'`]*\/egress(?:\/(?:index|transport|address|fixtures|search))?["'`]/,
    label: "direct governed-egress internals import in the Tool/Skill path",
    detail:
      "A networked handler receives the injected EgressPort; importing the port's transport/address internals would bypass the network declaration (ADR-0037).",
    scope: /^src\/lib\/skills\/|^src\/lib\/tools\/|^src\/lib\/extraction\//,
  },
];

/** Deleted files/directories that must never reappear in the runtime tree. */
const FORBIDDEN_PATHS = [
  { relative: "src/app/api/evaluate", label: "legacy evaluate route directory" },
  { relative: "src/lib/pipeline-runner.ts", label: "Python interactive runner module" },
  { relative: "src/lib/evaluation.ts", label: "legacy evaluation module" },
  { relative: "pipelines", label: "legacy question pipeline directories" },
];

const SCAN_DIRS = ["src", "workers"];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".py"]);

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) files.push(full);
  }
  return files;
}

/** Scans a checkout root for the deleted legacy runtime surface. */
export function scanLegacy(root: string): LegacyViolation[] {
  const violations: LegacyViolation[] = [];
  for (const forbiddenPath of FORBIDDEN_PATHS) {
    const full = path.join(root, forbiddenPath.relative);
    if (fs.existsSync(full)) {
      violations.push({
        file: forbiddenPath.relative,
        line: null,
        label: forbiddenPath.label,
        detail: "This legacy path must not exist.",
      });
    }
  }
  for (const dir of SCAN_DIRS) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const file of walk(full)) {
      const relative = path.relative(root, file);
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      for (const [index, text] of lines.entries()) {
        for (const forbidden of FORBIDDEN_PATTERNS) {
          if (forbidden.scope && !forbidden.scope.test(relative)) continue;
          if (!forbidden.pattern.test(text)) continue;
          violations.push({ file: relative, line: index + 1, label: forbidden.label, detail: forbidden.detail });
        }
      }
    }
  }
  return violations;
}

function main(): void {
  const violations = scanLegacy(process.cwd());
  if (violations.length === 0) {
    console.log("✓ G6 legacy guard: no legacy route, interactive runner, SQLite, local-disk artifact storage or protocol-v1 call in src/ or workers/.");
    return;
  }
  console.error("✗ G6 legacy guard failed — the deleted legacy path was reintroduced:");
  for (const violation of violations) {
    console.error(`  ${violation.file}${violation.line ? `:${violation.line}` : ""} — ${violation.label}`);
    console.error(`    ${violation.detail}`);
  }
  process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invokedDirectly) main();
