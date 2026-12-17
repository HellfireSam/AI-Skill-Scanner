/**
 * Docs-truth gate (the documentation counterpart to `guard:legacy`).
 *
 * Five checks over the live documentation:
 *
 * 1. relative links resolve;
 * 2. `path:line` code references point at an existing file and an in-range line;
 * 3. every ADR has a `Status:` line;
 * 4. a retired-token denylist is not used as current (retired rubric keys, the
 *    retired five-dimension model, proficiency bands, protocol v4 as current,
 *    deleted routes);
 * 5. the demo seed counts quoted in live docs match the canonical constants.
 *
 * Historical material — ADR bodies, research notes, `docs/history/` and the
 * design-stream review records under `docs/review/` (tickets, rework, handoffs) —
 * may mention retired facts and stale code references by design: they record what
 * was reviewed or shipped when written. Everything else must be current. The
 * baseline allowlist records the violations the corpus still carries, each with a
 * reason; it must shrink, and a stale entry fails the check so a fixed claim's
 * waiver cannot linger.
 *
 * Usage:
 *
 *   npm run docs:check           # fail on new violations (check:docs + CI)
 *   npm run docs:check -- --report   # print everything, including allowlisted violations
 */

import fs from "node:fs";
import path from "node:path";
import { SEED_COUNTS, SEED_DEMO_BREAKDOWN } from "../src/lib/seed-counts";
import { ALLOWLIST, type AllowlistEntry } from "./docs-check-allowlist";
import { GENERATED_PAGES } from "./docs/generated-pages";

const ROOT = process.cwd();

/**
 * Explicitly historical sources, each with the reason it is exempt from the
 * current-claim rules: they legitimately record what was true when written.
 */
const HISTORICAL_SOURCES: ReadonlyArray<{ prefix: string; reason: string }> = [
  { prefix: "docs/adr/", reason: "decision records keep the reasoning and superseded decisions of their time" },
  { prefix: "docs/research/", reason: "primary-source research notes, explicitly research-era" },
  { prefix: "docs/history/", reason: "the archive: the release narrative and the retired plan/walkthrough" },
  {
    prefix: "docs/review/",
    reason: "design-stream review records (tickets, rework, handoffs) cite the source tree as captured at review time",
  },
];
const SKIP_DIRECTORIES = new Set([
 "node_modules",
 ".next",
 ".git",
 ".cache",
 ".dsh",
 "storage",
 "test-results",
 "playwright-report",
 "data/object-store",
]);

type RuleId = AllowlistEntry["rule"];

export interface Violation {
  rule: RuleId;
  file: string;
  line: number;
  detail: string;
}

interface RetiredTokenRule {
  name: string;
  pattern: RegExp;
  /** The advice shown to the author. */
  fix: string;
  /** When the matched line also matches this, the doc is marking the fact as history, not current. */
  context?: RegExp;
}

const RETIRED_TOKEN_RULES: RetiredTokenRule[] = [
  {
    name: "retired rubric key",
    pattern:
      /(?<![\w-])(conv_goal_before_work|conv_format|conv_iterates|conv_questions_reasoning|conv_missing_context|conv_verification|conv_corrects_error|conv_example|conv_sequence|conv_interaction_mode|conv_consult_approach|conv_split_work|conv_progress_check|conv_final_check|conv_sensitive_data|conv_(?!audience_defined)[A-Za-z_]*audience)(?![\w-])/g,
    fix: "the fixed five Conversation rubrics are the current model; link the generated instrument catalogue",
  },
  {
    name: "retired five-dimension model",
    pattern: /\bfive[- ]dimension(?:al|s)?\b/gi,
    fix: "the scoring model has three dimensions (ADR-0041); link STATUS or the rubric rationale",
    context: /\b(?:retired|superseded|historical|research-era)\b/i,
  },
  {
    name: "retired proficiency bands",
    pattern: /\bproficiency bands?\b/gi,
    fix: "bands are retired (ADR-0046); do not present them as current",
    context: /\b(?:retired|no longer|superseded|historical)\b/i,
  },
  {
    name: "protocol v4 presented as current",
    pattern: /\bprotocol (?:version )?v4\b/gi,
    fix: "protocol v5 is the live Conversation protocol (ADR-0057); v4 is a readable historical path only",
    context: /\b(?:historical|history|readable|pre-v5|before|retained|v4 results)\b/i,
  },
  {
    name: "deleted route",
    pattern: /\/api\/evaluate\b|\/api\/sessions\/\[id\]\/submission\b|\/admin\/employees\b/g,
    fix: "this route was deleted; point at the shipped surface",
    context: /\b(?:deleted|removed|retired|formerly|previously|disabled|redirects?)\b/i,
  },
];

const KNOWN_ATTEMPT_COUNTS = new Set<number>([
  SEED_COUNTS.pilot.attempts,
  SEED_COUNTS.pilot.scoredAttempts,
  SEED_COUNTS.pilot.assessmentAttempts,
  SEED_COUNTS.full.attempts,
  SEED_COUNTS.full.scoredAttempts,
  SEED_COUNTS.full.awaitingAttempts,
  SEED_COUNTS.full.conversationScoredAttempts,
  SEED_COUNTS.full.assessmentAttempts,
  SEED_DEMO_BREAKDOWN.multipleChoiceScored,
  SEED_DEMO_BREAKDOWN.businessScored,
  SEED_DEMO_BREAKDOWN.itScored,
  SEED_DEMO_BREAKDOWN.pilotConversationScored,
  SEED_DEMO_BREAKDOWN.demoConversationScored,
  SEED_DEMO_BREAKDOWN.demoConversationAwaiting,
  SEED_DEMO_BREAKDOWN.pilotPromptFoundationsAttempts,
  SEED_DEMO_BREAKDOWN.pilotVendorSpendAttempts,
  SEED_DEMO_BREAKDOWN.incidentResponseAttempts,
  SEED_DEMO_BREAKDOWN.orderingAttempts,
  SEED_DEMO_BREAKDOWN.orderingCorrect,
  SEED_DEMO_BREAKDOWN.orderingIncorrect,
  SEED_DEMO_BREAKDOWN.orderingScored,
  SEED_DEMO_BREAKDOWN.fullPromptFoundationsAttempts,
  SEED_DEMO_BREAKDOWN.fullVendorSpendAttempts,
  SEED_DEMO_BREAKDOWN.fullLegacyDirectSessions,
]);

/** A line must be talking about the demo/seed catalogue before its counts are checked. */
const SEED_CONTEXT = /\b(?:seed|seeded|demo|catalogue|full|pilot)\b/i;

/**
 * The other demo totals a live doc may quote by hand. Each value must be one of
 * the canonical profile counts; the gate cannot tell pilot from full, but it can
 * tell a stale number from a real one.
 */
const KNOWN_COUNT_RULES = (
  [
    { label: "Questions", field: "questions", pattern: /\b(\d{1,3})\s+Questions\b/g },
    { label: "Validation", field: "validations", pattern: /\b(\d{1,3})\s+Validations?\b/g },
    { label: "Employees", field: "employees", pattern: /\b(\d{1,3})\s+Employees\b/g },
    { label: "Functions", field: "functions", pattern: /\b(\d{1,3})\s+Functions\b/g },
    { label: "Departments", field: "departments", pattern: /\b(\d{1,3})\s+Departments\b/g },
  ] as const
).map(({ label, field, pattern }) => ({
  label,
  pattern,
  values: new Set([SEED_COUNTS.pilot[field], SEED_COUNTS.full[field]]),
  context: SEED_CONTEXT,
}));

/** Pages generated from validated sources; their copied text is not re-checked here. */
const GENERATED_FILES = new Set(GENERATED_PAGES);

/** The user's local learning workspace is gitignored and not part of the product docs. */
const LOCAL_WORKSPACE_FILES = new Set(["MISSION.md", "NOTES.md", "RESOURCES.md"]);

function isHistorical(file: string): boolean {
  return HISTORICAL_SOURCES.some((source) => file.startsWith(source.prefix));
}

function isGenerated(file: string): boolean {
  return GENERATED_FILES.has(file);
}

function walkMarkdown(directory = ROOT): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(ROOT, absolute).split(path.sep).join("/");
    if (SKIP_DIRECTORIES.has(entry.name) || SKIP_DIRECTORIES.has(relative)) continue;
    if (entry.isDirectory()) files.push(...walkMarkdown(absolute));
    else if (entry.name.endsWith(".md")) files.push(relative);
  }
  return files;
}

/** Marks the lines inside fenced code blocks so examples are not checked. */
function fencedMask(lines: string[]): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false);
  let fenced = false;
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\s*(```|~~~)/.test(lines[index])) {
      fenced = !fenced;
      mask[index] = true;
      continue;
    }
    mask[index] = fenced;
  }
  return mask;
}

function stripInlineCode(line: string): string {
  return line.replace(/`[^`]*`/g, "");
}

function checkLinks(file: string, lines: string[], mask: boolean[]): Violation[] {
  const violations: Violation[] = [];
  const directory = path.dirname(path.join(ROOT, file));
  for (const [index, line] of lines.entries()) {
    if (mask[index]) continue;
    for (const match of stripInlineCode(line).matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const raw = match[1].replace(/^<|>$/g, "");
      if (/^(?:https?:|mailto:|tel:|#)/.test(raw) || raw.startsWith("/")) continue;
      const target = raw.split("#")[0];
      if (!target) continue;
      const decoded = decodeURIComponent(target).replace(/\\/g, "/");
      if (!fs.existsSync(path.resolve(directory, decoded))) {
        violations.push({ rule: "links", file, line: index + 1, detail: `relative link does not resolve: ${raw}` });
      }
    }
  }
  return violations;
}

const REFERENCE_PATTERN =
  /(?<![\w~-])((?:\.{1,2}\/)+)?((?:src|scripts|tests|workers|questions|data|e2e|infra|docs)\/[A-Za-z0-9_./[\]@-]+\.(?:tsx|ts|jsx|js|mjs|cjs|json|py|yml|yaml|md|sql|css|toml))(?::(\d+)(?:-(\d+))?)?(?![A-Za-z0-9])/g;

function checkReferences(file: string, lines: string[], mask: boolean[]): Violation[] {
  const violations: Violation[] = [];
  for (const [index, line] of lines.entries()) {
    if (mask[index]) continue;
    for (const match of line.matchAll(REFERENCE_PATTERN)) {
      const prefix = match[1] ?? "";
      const target = match[2];
      if (target.includes("*") || target.includes("$")) continue;
      // A `./` or `../` reference resolves from the document that contains it (review
      // asset paths do this); a bare path is repository-relative.
      const absolute = prefix
        ? path.resolve(path.dirname(path.join(ROOT, file)), prefix + target)
        : path.join(ROOT, target);
      const detailTarget = `${prefix}${target}`;
      if (!fs.existsSync(absolute)) {
        violations.push({ rule: "ref-line", file, line: index + 1, detail: `code reference missing: ${detailTarget}` });
        continue;
      }
      const start = match[3] ? Number(match[3]) : undefined;
      const end = match[4] ? Number(match[4]) : undefined;
      if (start === undefined) continue;
      const targetLineCount = fs.readFileSync(absolute, "utf8").split("\n").length;
      if (start < 1 || start > targetLineCount || (end !== undefined && (end < start || end > targetLineCount))) {
        violations.push({
          rule: "ref-line",
          file,
          line: index + 1,
          detail: `code reference out of range: ${detailTarget}:${start}${end === undefined ? "" : `-${end}`} (file has ${targetLineCount} lines)`,
        });
      }
    }
  }
  return violations;
}

function checkAdrStatus(file: string, lines: string[]): Violation[] {
  if (!file.startsWith("docs/adr/") || !/^docs\/adr\/\d{4}-/.test(file)) return [];
  return lines.some((line) => line.startsWith("**Status:**"))
    ? []
    : [{ rule: "adr-status", file, line: 1, detail: "the ADR has no `**Status:**` line" }];
}

function checkRetiredTokens(file: string, lines: string[], mask: boolean[]): Violation[] {
  if (isHistorical(file)) return [];
  const violations: Violation[] = [];
  for (const [index, line] of lines.entries()) {
    if (mask[index]) continue;
    for (const rule of RETIRED_TOKEN_RULES) {
      rule.pattern.lastIndex = 0;
      const match = rule.pattern.exec(line);
      if (match && !(rule.context?.test(line) ?? false)) {
        violations.push({
          rule: "retired-token",
          file,
          line: index + 1,
          detail: `${rule.name} used as current: "${match[0]}" — ${rule.fix}`,
        });
      }
    }
  }
  return violations;
}

function checkSeedCounts(file: string, lines: string[], mask: boolean[]): Violation[] {
  if (isHistorical(file)) return [];
  const violations: Violation[] = [];
  const text = lines.filter((_line, index) => !mask[index]).join("\n");
  for (const [index, line] of lines.entries()) {
    if (mask[index]) continue;
    for (const match of line.matchAll(/\b(\d{2,3})\s+(?:scored\s+)?Attempts\b/g)) {
      const value = Number(match[1]);
      if (!KNOWN_ATTEMPT_COUNTS.has(value)) {
        violations.push({
          rule: "seed-count",
          file,
          line: index + 1,
          detail: `documented Attempt count ${value} is not one of the canonical seed counts`,
        });
      }
    }
    for (const { label, pattern, values, context } of KNOWN_COUNT_RULES) {
      if (!context.test(line)) continue;
      pattern.lastIndex = 0;
      for (const match of line.matchAll(pattern)) {
        const value = Number(match[1]);
        if (!values.has(value)) {
          violations.push({
            rule: "seed-count",
            file,
            line: index + 1,
            detail: `documented ${label} count ${value} is not one of the canonical demo counts (${[...values].join(", ")})`,
          });
        }
      }
    }
  }
  if (file === "docs/testing.md") {
    const pilot = SEED_COUNTS.pilot;
    const full = SEED_COUNTS.full;
    const expected = [
      `${pilot.attempts} scored`,
      `${full.attempts} Attempts`,
      `${full.scoredAttempts} scored`,
    ];
    const missing = expected.filter((phrase) => !text.includes(phrase));
    if (missing.length > 0) {
      violations.push({
        rule: "seed-count",
        file,
        line: 1,
        detail: `the seed section must quote the canonical counts: missing ${missing.map((phrase) => `"${phrase}"`).join(", ")} from src/lib/seed-counts.ts`,
      });
    }
  }
  return violations;
}

function allows(entry: AllowlistEntry, violation: Violation): boolean {
  if (entry.rule !== violation.rule || entry.file !== violation.file) return false;
  return entry.match === undefined || violation.detail.includes(entry.match);
}

function main(): number {
  const report = process.argv.includes("--report");
  const files = walkMarkdown()
    .filter((file) => !LOCAL_WORKSPACE_FILES.has(file))
    .sort();
  const violations: Violation[] = [];
  for (const file of files) {
    const lines = fs.readFileSync(path.join(ROOT, file), "utf8").split("\n");
    const mask = fencedMask(lines);
    const generated = isGenerated(file);
    violations.push(
      ...checkLinks(file, lines, mask),
      ...(generated || isHistorical(file) ? [] : checkReferences(file, lines, mask)),
      ...checkAdrStatus(file, lines),
      ...(generated ? [] : checkRetiredTokens(file, lines, mask)),
      ...(generated ? [] : checkSeedCounts(file, lines, mask)),
    );
  }
  violations.sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line);

  const allowed: Array<{ violation: Violation; entry: AllowlistEntry }> = [];
  const unallowed: Violation[] = [];
  for (const violation of violations) {
    const entry = ALLOWLIST.find((candidate) => allows(candidate, violation));
    if (entry) allowed.push({ violation, entry });
    else unallowed.push(violation);
  }
  const stale = ALLOWLIST.filter(
    (entry) => !allowed.some((candidate) => candidate.entry === entry),
  );

  if (report) {
    for (const { violation, entry } of allowed) {
      console.log(`ALLOWED ${violation.file}:${violation.line} [${violation.rule}] ${violation.detail} (reason: ${entry.reason})`);
    }
  }
  for (const violation of unallowed) {
    console.error(`${violation.file}:${violation.line} [${violation.rule}] ${violation.detail}`);
  }
  for (const entry of stale) {
    console.error(`stale allowlist entry (no violation matches it): ${entry.file} [${entry.rule}]${entry.match ? ` "${entry.match}"` : ""} — remove it`);
  }
  console.log(
    `\ndocs:check — ${files.length} markdown files, ${violations.length} violations, ${allowed.length} allowed, ${unallowed.length} new, ${stale.length} stale allowlist entries.`,
  );
  if (unallowed.length > 0 || stale.length > 0) {
    console.error("Fix the violations (or, if genuinely historical, add a file/rule entry to the allowlist with a reason).");
    return 1;
  }
  return 0;
}

process.exitCode = main();
