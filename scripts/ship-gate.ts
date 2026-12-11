/**
 * The ship gate for the fixed five-rubric Conversation instrument and the
 * three-column workspace (#290, follow-up to #281–#289).
 *
 * One integrate-and-verify path for the deployment, run in two phases around the
 * worker/web rollout:
 *
 *   npm run ship:preflight     # apply migration 0026, confirm health + drained queue
 *   # … roll the worker, then the web image …
 *   npm run ship:verify        # worker protocol >= web payload, reseeded bank, health
 *
 * It checks the operational facts an operator must not improvise:
 *
 * 1. **Migration 0026 is applied** (the additive `rubric_fields.question_guidance`
 *    column) and the migration journal count matches the committed journal;
 * 2. **The web health check round-trips the database**;
 * 3. **The judge queue is drained** before rolling the worker, so no queued v4 job
 *    is left to fail silently behind the new image;
 * 4. **The live worker speaks at least the protocol version the live web app
 *    sends** (both report it on their health endpoint), so a new payload can never
 *    reach an old worker;
 * 5. **The reseeded bank follows the grandfather/reseed policy**: every Conversation
 *    Question carries exactly the five fixed rubrics plus at least one authored
 *    Deliverable row, and at least one Conversation is Ready with that instrument.
 *
 * The browser/employee/admin smoke is `npm run test:e2e` (the G5 journey), which
 * covers the employee Conversation, the admin config/readiness save and the
 * validation/report paths; this script proves the deployment state they run on.
 *
 * Rollback order is documented in `docs/deployment-notes.md`.
 *
 * Usage:
 *
 *   npm run ship:preflight [-- --web-url=http://127.0.0.1:3100 --worker-url=http://127.0.0.1:3101]
 *   npm run ship:verify    [-- --database-url=… --organization=pwc-demo]
 *
 * Exit code 1 on any failed check, so a deploy pipeline stops before an operator
 * has to notice.
 */

import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { loadEnv } from "../src/lib/env";
import { FIXED_CONVERSATION_KEYS } from "../src/lib/conversation-fixed-rubrics";
import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../src/lib/judge/protocol-v4";
import { checkReadiness } from "../src/lib/readiness";
import { getLatestValidation, listQuestions } from "../src/lib/repository";
import { getDemoOrganizationId } from "../src/lib/tenancy";
import { organizations } from "../src/lib/db/schema";
import { eq } from "drizzle-orm";
import { JUDGE_JOB, JUDGE_DEAD_LETTER_QUEUE } from "../src/lib/queue/judge";
import { VALIDATION_JOB } from "../src/lib/queue/validation";

type Phase = "preflight" | "verify" | "all";

interface Args {
  phase: Phase;
  webUrl: string;
  workerUrl: string;
  organizationSlug: string | null;
  applyMigrations: boolean;
  requireDrained: boolean;
}

const DEFAULT_WEB_URL = "http://127.0.0.1:3100";
const DEFAULT_WORKER_URL = "http://127.0.0.1:3101";

let passed = 0;
let failed = 0;

function pass(message: string): void {
  passed += 1;
  console.log(`  ✓ ${message}`);
}

function fail(message: string): void {
  failed += 1;
  console.error(`  ✗ ${message}`);
}

function check(condition: boolean, message: string): boolean {
  if (condition) pass(message);
  else fail(message);
  return condition;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    phase: "all",
    webUrl: process.env.SHIP_WEB_URL?.trim() || process.env.APP_BASE_URL?.trim() || DEFAULT_WEB_URL,
    workerUrl: process.env.SHIP_WORKER_URL?.trim() || DEFAULT_WORKER_URL,
    organizationSlug: process.env.SHIP_ORGANIZATION?.trim() || null,
    applyMigrations: true,
    requireDrained: true,
  };
  for (const arg of argv) {
    if (arg.startsWith("--phase=")) {
      const value = arg.slice("--phase=".length);
      if (value !== "preflight" && value !== "verify" && value !== "all") {
        throw new Error(`--phase must be preflight, verify or all (got "${value}").`);
      }
      args.phase = value;
    } else if (arg.startsWith("--web-url=")) args.webUrl = arg.slice("--web-url=".length);
    else if (arg.startsWith("--worker-url=")) args.workerUrl = arg.slice("--worker-url=".length);
    else if (arg.startsWith("--organization=")) args.organizationSlug = arg.slice("--organization=".length);
    else if (arg === "--no-migrate") args.applyMigrations = false;
    else if (arg === "--allow-queued") args.requireDrained = false;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: npm run ship:preflight | npm run ship:verify\n" +
          "  --phase=preflight|verify|all  which half of the gate to run (default all)\n" +
          "  --web-url / --worker-url      live health endpoints\n" +
          "  --organization=<slug>         Organization whose seeded bank is checked\n" +
          "  --no-migrate                  verify migration state without applying\n" +
          "  --allow-queued                do not fail on pending judge jobs (dry runs only)",
      );
      process.exit(0);
    }
  }
  return args;
}

async function fetchJson(url: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, body };
}

function migrationsJournalCount(): number {
  const journalPath = path.join(process.cwd(), "drizzle", "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as { entries: unknown[] };
  return journal.entries.length;
}

async function migrationCheck(apply: boolean): Promise<void> {
  console.log("\nmigration 0026");
  const journalCount = migrationsJournalCount();
  let appliedCount = 0;
  try {
    const result = await getDb().execute(
      sql`select count(*)::int as count from "drizzle"."__drizzle_migrations"`,
    );
    appliedCount = Number((result.rows[0] as { count?: number } | undefined)?.count ?? 0);
  } catch {
    appliedCount = 0;
  }
  if (apply) {
    await runMigrations();
    const result = await getDb().execute(
      sql`select count(*)::int as count from "drizzle"."__drizzle_migrations"`,
    );
    appliedCount = Number((result.rows[0] as { count?: number } | undefined)?.count ?? 0);
  }
  check(
    appliedCount >= journalCount,
    `the drizzle migration journal is fully applied (${appliedCount}/${journalCount} v${journalCount} entries)`,
  );
  // 0026's one change: the nullable per-Question guidance column. Additive and
  // safe for the old web image, which simply never reads it.
  const column = await getDb().execute(
    sql`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'rubric_fields' and column_name = 'question_guidance'`,
  );
  check(column.rows.length === 1, "migration 0026 is applied (rubric_fields.question_guidance exists)");
}

async function webHealthCheck(args: Args): Promise<number | null> {
  console.log(`\nweb health (${args.webUrl})`);
  try {
    const { status, body } = await fetchJson(`${args.webUrl}/api/health`);
    const ok = check(status === 200 && body.status === "ok", `the web health check returns ok (${status})`);
    check(body.database === "up", "the web health check round-trips the database");
    const version = typeof body.judgeProtocolVersion === "number" ? body.judgeProtocolVersion : null;
    if (version === null) {
      fail("the web health check does not report its Conversation judge protocol version");
    } else {
      pass(`the web image sends Conversation judge protocol v${version}`);
    }
    return version;
  } catch (error) {
    fail(`the web health check is unreachable: ${(error as Error).message}`);
    return null;
  }
}

async function workerHealthCheck(args: Args): Promise<number | null> {
  console.log(`\nworker health (${args.workerUrl})`);
  try {
    const { status, body } = await fetchJson(`${args.workerUrl}/health`);
    check(status === 200 && body.status === "ok" && body.worker === "up", `the worker health check is ok (${status})`);
    const version = typeof body.judgeProtocolVersion === "number" ? body.judgeProtocolVersion : null;
    if (version === null) {
      fail("the worker health check does not report its Conversation judge protocol version");
      return null;
    }
    pass(`the worker speaks Conversation judge protocol v${version}`);
    const versions = Array.isArray(body.judgeProtocolVersions) ? body.judgeProtocolVersions : [];
    check(versions.includes(2) && versions.includes(4), "the worker still reads the stored v2 and v4 judge evidence");
    return version;
  } catch (error) {
    fail(`the worker health check is unreachable: ${(error as Error).message}`);
    return null;
  }
}

async function protocolCompatibilityCheck(webVersion: number | null, workerVersion: number | null): Promise<void> {
  console.log("\nworker/web protocol order");
  if (webVersion === null || workerVersion === null) {
    fail("cannot prove the worker speaks the web payload version without both health checks");
    return;
  }
  check(
    workerVersion >= webVersion,
    `the live worker (v${workerVersion}) speaks at least the payload version the live web app sends (v${webVersion})`,
  );
  check(
    webVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION,
    `the live web app sends the shipped protocol v${CONVERSATION_JUDGE_PROTOCOL_VERSION}`,
  );
}

async function queueDrainCheck(): Promise<void> {
  console.log("\njudge queue drained");
  const table = await getDb().execute(
    sql`select table_name from information_schema.tables where table_schema = 'pgboss' and table_name = 'job'`,
  );
  if (table.rows.length === 0) {
    pass("the judge queue has never been initialised, so nothing can be queued");
    return;
  }
  const result = await getDb().execute(
    sql`select name, state, count(*)::int as count
        from "pgboss"."job"
        where name in (${JUDGE_JOB}, ${VALIDATION_JOB})
          and state in ('created', 'retry', 'active')
        group by name, state`,
  );
  const rows = result.rows as Array<{ name?: string; state?: string; count?: number }>;
  const detail = rows.map((row) => `${row.name} ${row.state} ×${row.count}`).join(", ");
  check(rows.length === 0, `no judge or validation job is queued or running${detail === "" ? "" : ` (${detail})`}`);
  // Dead-lettered jobs are already-failed evidence sitting in the replay queue;
  // they never reach the worker unless an operator replays them, so they do not
  // block the rollout — but the operator should see them before one.
  const deadLetters = await getDb().execute(
    sql`select count(*)::int as count from "pgboss"."job" where name = ${JUDGE_DEAD_LETTER_QUEUE}`,
  );
  const deadLetterCount = Number((deadLetters.rows[0] as { count?: number } | undefined)?.count ?? 0);
  if (deadLetterCount > 0) {
    pass(
      `no live judge job is queued; ${deadLetterCount} dead-lettered job(s) remain in ${JUDGE_DEAD_LETTER_QUEUE} for inspection/replay`,
    );
  }
}

/** The target Organization: the demo one, or the slug the operator named. */
async function resolveOrganizationId(slug: string | null): Promise<number> {
  if (slug === null) return getDemoOrganizationId();
  const [row] = await getDb()
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (!row) throw new Error(`No Organization with slug "${slug}".`);
  return row.id;
}

async function bankPolicyCheck(organizationId: number, organizationSlug: string | null): Promise<void> {
  console.log("\nthe reseeded Conversation bank");
  const questions = (await listQuestions(organizationId)).filter((question) => question.type === "conversation");
  if (questions.length === 0) {
    fail("the target Organization has no Conversation Questions to check");
    return;
  }
  let ready = 0;
  for (const question of questions) {
    const promptKeys = question.fields
      .filter((field) => field.dimension === "prompt")
      .map((field) => field.key);
    const fixed =
      promptKeys.length === FIXED_CONVERSATION_KEYS.length &&
      promptKeys.every((key, index) => key === FIXED_CONVERSATION_KEYS[index]);
    const deliverable = question.fields.filter((field) => field.dimension === "output").length;
    const validation = await getLatestValidation(organizationId, question.id);
    const readiness = checkReadiness(question, validation);
    if (readiness.status === "ready") ready += 1;
    check(
      fixed && deliverable >= 1,
      `${question.key}: five fixed Conversation rubrics + ${deliverable} Deliverable field(s), ${readiness.status}${fixed ? "" : " — reseed it (npm run reseed:conversation-rubrics)"}`,
    );
  }
  check(ready >= 1, `at least one Conversation is Ready with the fixed instrument (${ready}/${questions.length})`);
  if (organizationSlug !== null) {
    pass(`the bank belongs to Organization "${organizationSlug}" (${organizationId})`);
  }
}

async function main(): Promise<void> {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  const runPreflight = args.phase === "preflight" || args.phase === "all";
  const runVerify = args.phase === "verify" || args.phase === "all";
  console.log(`Ship gate — ${args.phase} phase (#290)`);

  if (runPreflight) {
    await migrationCheck(args.applyMigrations);
    await webHealthCheck(args);
    if (args.requireDrained) await queueDrainCheck();
    const workerVersion = await workerHealthCheck(args);
    console.log(
      workerVersion === null
        ? "\nNext: roll the worker image to protocol v5, then roll the web image."
        : `\nNext: roll the web image if it is not yet sending protocol v${CONVERSATION_JUDGE_PROTOCOL_VERSION}, then reseed the bank.`,
    );
  }
  if (runVerify) {
    await migrationCheck(false);
    const webVersion = await webHealthCheck(args);
    const workerVersion = await workerHealthCheck(args);
    await protocolCompatibilityCheck(webVersion, workerVersion);
    await bankPolicyCheck(await resolveOrganizationId(args.organizationSlug), args.organizationSlug);
    console.log("\nBrowser smoke: npm run test:e2e (employee Conversation, admin config/readiness, validation/report).");
    console.log("Rollback order: docs/deployment-notes.md.");
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb().catch(() => undefined);
  });
