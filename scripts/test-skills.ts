/**
 * Skills: registry, per-Question whitelist and recorded Tool invocations
 * (ADR-0035, ticket #36; the G8 gate).
 *
 * Offline and deterministic against real Postgres: a local OpenAI-compatible stub
 * on 127.0.0.1 stands in for the provider (no public network, no key, no token
 * spend), and the engine runs the real adapter Tool loop.
 *
 * Proves:
 * - the repository-defined package contract: unique names and Tools, a stable
 *   content hash, read-only summaries, deterministic handlers and argument
 *   validation;
 * - the per-Question whitelist: an unregistered name is refused on save, the
 *   SKILL_EXECUTION_ENABLED flag gates saving/starting, the whitelist enters the
 *   configuration hash and Ready, and the workbench lists the registered packages
 *   read-only;
 * - the engine: whitelisted Tools are offered through the bounded loop, the
 *   invocation is recorded as skill_invoked plus tool_call/tool_result, projected
 *   onto the Turn (skillsJson), restored by the G3 rebuild and printed in the
 *   Conversation evidence; a handler failure is a recorded failed result fed back
 *   to the model rather than a crash;
 * - the flag is snapshotted at start, so flipping it does not change an in-flight
 *   Session.
 *
 * Run with: npm run test:skills
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { closeDb } from "../src/lib/db/client";
import { closeQueueClient } from "../src/lib/queue/client";
import { runMigrations } from "../src/lib/db/migrate";
import {
  finishSession,
  getSession,
  getSessionEvidence,
  getSessionEvents,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
  startSession,
  submitTurn,
  updateSubmission,
} from "../src/lib/engine";
import { buildConfigurationWorkbench, ConfigurationSaveError, saveQuestionConfiguration } from "../src/lib/configuration-service";
import { getLatestValidation, getQuestionByKey, updateQuestion } from "../src/lib/repository";
import { checkReadiness } from "../src/lib/readiness";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";
import { parseQuestionBody } from "../src/lib/question-input";
import { seedDemoData } from "../src/lib/seed";
import {
  businessDatesSkill,
  createSkillToolkit,
  dataExtractionSkill,
  getSkillPackage,
  listSkills,
  policyReferenceSkill,
  resolveSkillPackages,
  skillContentHash,
  skillWhitelistError,
  tableAnalysisSkill,
} from "../src/lib/skills";
import type { RecordedSkillInvocation } from "../src/lib/skills";
import { isSkillExecutionEnabled } from "../src/lib/feature-flags";
import { resetTestDatabase, withEnvAsync } from "./test-helpers";

const QUESTION_KEY = "sales-northwind-client-brief";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(same, message);
  if (!same) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

interface StubRequest {
  body: Record<string, unknown>;
}

interface StubServer {
  baseUrl: string;
  requests: StubRequest[];
  respond(responses: Array<(body: Record<string, unknown>) => Record<string, unknown>>): void;
  close(): Promise<void>;
}

function completion(
  message: Record<string, unknown>,
  finishReason: "stop" | "tool_calls",
  usage = { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
): Record<string, unknown> {
  return {
    model: "deepseek-flash",
    choices: [{ index: 0, message, finish_reason: finishReason }],
    usage,
  };
}

function toolCallResponse(name: string, rawArguments: string, id = "call-1"): Record<string, unknown> {
  return completion(
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id, type: "function", function: { name, arguments: rawArguments } }],
    },
    "tool_calls",
  );
}

function textResponse(text: string): Record<string, unknown> {
  return completion({ role: "assistant", content: text }, "stop");
}

async function startStubServer(): Promise<StubServer> {
  const requests: StubRequest[] = [];
  let responses: Array<(body: Record<string, unknown>) => Record<string, unknown>> = [() => textResponse("ok")];
  let cursor = 0;
  const server = http.createServer((request, response) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      raw += chunk;
    });
    request.on("end", () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        body = {};
      }
      requests.push({ body });
      const scripted = responses[Math.min(cursor, responses.length - 1)];
      cursor += 1;
      const payload = scripted ? scripted(body) : textResponse("ok");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("stub did not bind");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    respond(next) {
      responses = next;
      cursor = 0;
      requests.length = 0;
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}

async function invoke(
  toolkit: ReturnType<typeof createSkillToolkit>,
  name: string,
  args: unknown,
  id = "call-1",
): Promise<{ result?: string; code?: string }> {
  try {
    const result = await toolkit.execute({ id, name, arguments: JSON.stringify(args) });
    return { result };
  } catch (error) {
    return { code: (error as { code?: string }).code ?? "UNKNOWN" };
  }
}

function testRegistryContract(): void {
  console.log("Skill registry contract");
  const skills = listSkills();
  equal(
    skills.map((skill) => skill.name),
    ["business-dates", "data-extraction", "policy-reference", "renewal-math", "table-analysis", "web-research"],
    "the registered Skill list is stable and read-only",
  );
  equal(
    skills.filter((skill) => skill.network).map((skill) => skill.name),
    ["web-research"],
    "only the web-research package declares governed network egress",
  );
  const names = new Set(skills.map((skill) => skill.name));
  equal(names.size, skills.length, "Skill names are unique");
  const toolNames = skills.flatMap((skill) => skill.tools);
  equal(new Set(toolNames).size, toolNames.length, "Skill Tool names are unique across packages");
  for (const skill of skills) {
    assert(/^[0-9a-f]{64}$/.test(skill.contentHash), `${skill.name} exposes a SHA-256 content hash`);
    assert(skill.version.length > 0 && skill.description.length > 0, `${skill.name} declares a version and description`);
    assert(skill.tools.length > 0, `${skill.name} declares at least one Tool`);
  }
  equal(
    skillContentHash(policyReferenceSkill),
    listSkills().find((skill) => skill.name === "policy-reference")?.contentHash,
    "the content hash is deterministic",
  );
  const changed = {
    ...policyReferenceSkill,
    version: "1.0.1",
  };
  assert(skillContentHash(changed) !== skillContentHash(policyReferenceSkill), "changing the package content changes its hash");
  for (const name of ["table-analysis", "business-dates", "data-extraction"]) {
    const pack = getSkillPackage(name);
    assert((pack?.behaviourSources?.length ?? 0) > 0, `${name} declares its shared behaviour sources`);
    const changed = { ...pack!, behaviourSources: [...(pack!.behaviourSources ?? []), "edited shared helper"] };
    assert(
      skillContentHash(changed) !== skillContentHash(pack!),
      `${name}'s content hash covers its shared helper behaviour`,
    );
  }
  assert(getSkillPackage("policy-reference") !== null, "a registered package resolves");
  equal(getSkillPackage("does-not-exist"), null, "an unknown package does not resolve");
  equal(resolveSkillPackages(["renewal-math"]).length, 1, "whitelisted names resolve to packages");

  equal(skillWhitelistError([]), null, "an empty whitelist is always valid");
  equal(
    skillWhitelistError(["policy-reference"], { skillExecutionEnabled: true }),
    null,
    "a registered name is valid when Skill execution is enabled",
  );
  equal(
    skillWhitelistError(["policy-reference"], { skillExecutionEnabled: false }),
    null,
    "a stored whitelist is inert while Skills are hidden, never a save or Ready refusal (#120)",
  );
  assert(
    (skillWhitelistError(["ghost-skill"], { skillExecutionEnabled: true }) ?? "").includes("not registered"),
    "an unregistered name is refused with the available list",
  );
}

async function testHandlers(): Promise<void> {
  console.log("Deterministic handlers and argument validation");
  const toolkit = createSkillToolkit(resolveSkillPackages(["policy-reference", "renewal-math"]));
  equal(toolkit.tools.length, 2, "the toolkit offers every Tool of the whitelisted packages");

  const first = await invoke(toolkit, "lookup_policy", { topic: "discounts" });
  const second = await invoke(toolkit, "lookup_policy", { topic: "discounts" }, "call-2");
  equal(first.result, second.result, "the same arguments always produce the same handler result");
  assert(first.result?.includes("Discounts above 15%") === true, "the policy handler returns the approved position");

  const math = await invoke(toolkit, "calculate_renewal_delta", {
    currentAnnualValue: 100,
    proposedAnnualValue: 110,
  });
  const mathResult = JSON.parse(math.result ?? "{}") as { delta?: number; percentChange?: number };
  equal(mathResult.delta, 10, "the renewal handler computes the delta");
  equal(mathResult.percentChange, 10, "the renewal handler computes the percentage change");

  const invalidArgs = await invoke(toolkit, "lookup_policy", { topic: 42 });
  equal(invalidArgs.code, "SKILL_INVOCATION_FAILED", "invalid handler arguments throw a Skill invocation error");
  const malformed = await invoke(toolkit, "calculate_renewal_delta", "not-an-object");
  equal(malformed.code, "SKILL_INVOCATION_FAILED", "malformed Tool arguments throw a Skill invocation error");
  const unknown = await invoke(toolkit, "not_a_tool", {});
  equal(unknown.code, "SKILL_INVOCATION_FAILED", "an unknown Tool name is refused");

  const invocations = toolkit.invocations();
  equal(invocations.length, 5, "every attempted invocation is recorded, including failures");
  equal(
    invocations.map((entry) => entry.ok),
    [true, true, true, false, false],
    "successes and failures are both recorded with their outcome",
  );
  assert(
    invocations.every((entry) => entry.skill === "policy-reference" || entry.skill === "renewal-math"),
    "each invocation names the package that owns the Tool",
  );
}

/** Invokes a Tool and parses its JSON result, failing the test on a refusal. */
async function callJson(
  toolkit: ReturnType<typeof createSkillToolkit>,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const outcome = await invoke(toolkit, name, args);
  if (outcome.code) throw new Error(`${name} was refused: ${outcome.code}`);
  return JSON.parse(outcome.result ?? "{}") as Record<string, unknown>;
}

/**
 * The sample packages (#46–#48): every operation, every malformed-argument
 * refusal, result bounding and deterministic output, through the same registry
 * and Toolkit the model invokes.
 */
async function testSampleSkillPackages(): Promise<void> {
  console.log("Sample Skill packages: table analysis, business dates, data extraction (#46–#48)");
  const table = createSkillToolkit(resolveSkillPackages(["table-analysis"]));
  const dates = createSkillToolkit(resolveSkillPackages(["business-dates"]));
  const text = createSkillToolkit(resolveSkillPackages(["data-extraction"]));
  const rows = [
    { region: "north", amount: 10 },
    { region: "south", amount: 20 },
    { region: "north", amount: 30 },
  ];

  const summary = await callJson(table, "analyse_table", { operation: "summary", rows });
  const columns = summary.columns as { column: string; type: string; mean?: number; median?: number; sum?: number; distinct?: number }[];
  const amount = columns.find((column) => column.column === "amount");
  equal(amount?.type, "number", "summary classifies a numeric column");
  equal(amount?.mean, 20, "summary computes the mean independently verifiable by hand");
  equal(amount?.median, 20, "summary computes the median");
  equal(amount?.sum, 60, "summary computes the sum");
  equal(columns.find((column) => column.column === "region")?.distinct, 2, "summary counts distinct text values");

  const grouped = await callJson(table, "analyse_table", {
    operation: "group_by",
    rows,
    groupBy: "region",
    aggregate: "sum",
    aggregateColumn: "amount",
  });
  equal(
    grouped.groups,
    [
      { key: "north", rows: 2, numericRows: 2, value: 40 },
      { key: "south", rows: 1, numericRows: 1, value: 20 },
    ],
    "group_by sums each group and orders by the aggregate",
  );

  const ranked = await callJson(table, "analyse_table", { operation: "top_n", rows, column: "amount", n: 2, order: "desc" });
  equal(
    (ranked.top as { rank: number; value: number }[]).map((entry) => [entry.rank, entry.value]),
    [
      [1, 30],
      [2, 20],
    ],
    "top_n ranks the numeric column",
  );

  const compared = await callJson(table, "analyse_table", {
    operation: "compare",
    rows: [
      { id: "a", value: 1 },
      { id: "b", value: 2 },
    ],
    rightRows: [
      { id: "a", value: 5 },
      { id: "c", value: 9 },
    ],
    key: "id",
  });
  equal(compared.added, ["c"], "compare reports rows only in the right table");
  equal(compared.removed, ["b"], "compare reports rows only in the left table");
  equal(
    compared.changed,
    [{ key: "a", column: "value", left: 1, right: 5 }],
    "compare reports the changed cell",
  );

  // Result bounding and every malformed-argument refusal are model-visible.
  const tooManyRows = Array.from({ length: 501 }, (_unused, index) => ({ value: index }));
  for (const [label, name, args] of [
    ["a non-array table", "analyse_table", { operation: "summary", rows: "no" }],
    ["a nested cell", "analyse_table", { operation: "summary", rows: [{ value: { nested: true } }] }],
    ["an oversized table", "analyse_table", { operation: "summary", rows: tooManyRows }],
    ["a missing aggregate column", "analyse_table", { operation: "group_by", rows, groupBy: "region", aggregate: "sum" }],
    ["an unknown operation", "analyse_table", { operation: "nope", rows }],
    ["an out-of-range top_n", "analyse_table", { operation: "top_n", rows, column: "amount", n: 500 }],
  ] as const) {
    const outcome = await invoke(table, name, args);
    equal(outcome.code, "SKILL_INVOCATION_FAILED", `table analysis refuses ${label}`);
  }
  equal(
    (await invoke(table, "analyse_table", { operation: "summary", rows })).result,
    (await invoke(table, "analyse_table", { operation: "summary", rows }, "call-2")).result,
    "the same table analysis always returns the same result",
  );

  const added = await callJson(dates, "add_business_days", { date: "2024-02-28", days: 2 });
  equal(added.date, "2024-03-01", "add_business_days skips the 2024 leap day correctly");
  const withHoliday = await callJson(dates, "add_business_days", {
    date: "2024-02-28",
    days: 2,
    holidays: ["2024-02-29"],
  });
  equal(withHoliday.date, "2024-03-04", "add_business_days skips a supplied holiday");
  const backwards = await callJson(dates, "add_business_days", { date: "2024-03-04", days: -1 });
  equal(backwards.date, "2024-03-01", "add_business_days honours a negative offset");
  equal(
    (await callJson(dates, "add_business_days", { date: "2024-03-02", days: 0 })).date,
    "2024-03-02",
    "add_business_days with a zero offset returns the date",
  );

  equal(
    (await callJson(dates, "business_days_between", { start: "2024-01-01", end: "2024-01-08" })).businessDays,
    5,
    "business_days_between counts the working week",
  );
  equal(
    (await callJson(dates, "business_days_between", {
      start: "2024-01-01",
      end: "2024-01-08",
      holidays: ["2024-01-01"],
    })).businessDays,
    4,
    "business_days_between skips a supplied holiday",
  );
  equal(
    (await callJson(dates, "business_days_between", { start: "2024-01-08", end: "2024-01-01" })).businessDays,
    -5,
    "a backward business_days_between returns a negative count",
  );
  equal(
    (await callJson(dates, "business_days_between", { start: "2024-01-01", end: "2024-01-01" })).businessDays,
    0,
    "an empty range has zero business days",
  );

  equal(
    (await callJson(dates, "period_boundary", { date: "2024-02-15", period: "month", boundary: "end" })).date,
    "2024-02-29",
    "period_boundary returns the leap-year month end",
  );
  equal(
    (await callJson(dates, "period_boundary", { date: "2023-02-15", period: "month", boundary: "end" })).date,
    "2023-02-28",
    "period_boundary returns the non-leap month end",
  );
  equal(
    (await callJson(dates, "period_boundary", { date: "2024-05-20", period: "quarter", boundary: "start" })).date,
    "2024-04-01",
    "period_boundary returns the quarter start",
  );
  equal(
    (await callJson(dates, "period_boundary", {
      date: "2024-05-20",
      period: "quarter",
      boundary: "end",
      offset: 1,
    })).date,
    "2024-09-30",
    "period_boundary shifts by whole periods",
  );
  equal(
    (await callJson(dates, "period_boundary", { date: "2024-12-31", period: "year", boundary: "end" })).date,
    "2024-12-31",
    "period_boundary returns the year boundary",
  );
  equal(
    (await callJson(dates, "period_boundary", { date: "2024-05-22", period: "week", boundary: "start" })).date,
    "2024-05-20",
    "period_boundary weeks start on Monday",
  );
  equal(
    (await callJson(dates, "business_days_between", {
      start: "2024-01-01",
      end: "2024-01-08",
      holidays: [],
    })).businessDays,
    5,
    "an empty holiday list is the same as no holidays",
  );

  for (const [label, name, args] of [
    ["an impossible date", "add_business_days", { date: "2024-02-30", days: 1 }],
    ["a malformed date", "add_business_days", { date: "2024-2-1", days: 1 }],
    ["a fractional offset", "add_business_days", { date: "2024-02-01", days: 1.5 }],
    ["a non-array holiday list", "add_business_days", { date: "2024-02-01", days: 1, holidays: "2024-02-02" }],
    ["an unknown period", "period_boundary", { date: "2024-02-01", period: "decade" }],
    ["an unknown boundary", "period_boundary", { date: "2024-02-01", period: "month", boundary: "middle" }],
  ] as const) {
    const outcome = await invoke(dates, name, args);
    equal(outcome.code, "SKILL_INVOCATION_FAILED", `business dates refuses ${label}`);
  }
  equal(
    (await invoke(dates, "period_boundary", { date: "2024-02-15", period: "month", boundary: "end" })).result,
    (await invoke(dates, "period_boundary", { date: "2024-02-15", period: "month", boundary: "end" }, "call-2")).result,
    "the same date calculation always returns the same result",
  );

  const csv = await callJson(text, "parse_csv", { csv: "name,amount\nAnn,10\nBob,20\n" });
  equal(csv.columns, ["name", "amount"], "parse_csv reads the header columns");
  equal(csv.rowCount, 2, "parse_csv counts the data rows");
  equal((csv.rows as string[][])[0], ["Ann", "10"], "parse_csv returns the cells");
  const quotedCsv = await callJson(text, "parse_csv", {
    csv: 'name,note\nAnn,"x, y"\nBob,"he said ""hi"""\n',
  });
  equal(
    (quotedCsv.rows as string[][])[1],
    ["Bob", 'he said "hi"'],
    "parse_csv handles quoted fields, embedded commas and doubled quotes",
  );
  const tsv = await callJson(text, "parse_csv", { csv: "a\tb\n1\t2\n", delimiter: "\t" });
  equal(tsv.columns, ["a", "b"], "parse_csv accepts a custom delimiter");
  const largeCsv = await callJson(text, "parse_csv", {
    csv: `value\n${Array.from({ length: 501 }, (_unused, index) => index).join("\n")}\n`,
  });
  equal(largeCsv.truncated, true, "parse_csv reports a bounded preview rather than returning unbounded output");
  equal(largeCsv.rowCount, 501, "parse_csv still reports the full row count");
  const justOverPreview = await callJson(text, "parse_csv", {
    csv: `value\n${Array.from({ length: 51 }, (_unused, index) => index).join("\n")}\n`,
  });
  equal(justOverPreview.rowCount, 51, "parse_csv reports the full row count under the input cap");
  equal(justOverPreview.previewRowCount, 50, "parse_csv returns the bounded preview");
  equal(
    justOverPreview.truncated,
    true,
    "an incomplete preview is always reported as truncated, not just an oversized file",
  );

  const parsedJson = await callJson(text, "parse_json", { json: '{"b": 2, "a": 1}' });
  equal(parsedJson.type, "object", "parse_json reports the JSON type");
  equal(parsedJson.summary, { keys: ["b", "a"] }, "parse_json summarises object keys");
  equal(parsedJson.compact, '{"b":2,"a":1}', "parse_json returns compact JSON");
  equal(
    (await callJson(text, "parse_json", { json: "[1, 2, 3]" })).summary,
    { length: 3 },
    "parse_json summarises an array length",
  );

  const regex = await callJson(text, "extract_regex", {
    text: "Order 2024-001 and 2024-002",
    pattern: "(\\d{4})-(\\d{3})",
  });
  equal(regex.matchCount, 2, "extract_regex returns every match");
  equal((regex.matches as { groups: string[] }[])[0]?.groups, ["2024", "001"], "extract_regex returns capture groups");
  const boundedMatches = await callJson(text, "extract_regex", {
    text: Array.from({ length: 60 }, (_unused, index) => `id${index}`).join(" "),
    pattern: "id\\d+",
    maxMatches: 5,
  });
  equal(boundedMatches.matchCount, 5, "extract_regex bounds the match count");
  equal(boundedMatches.truncated, true, "extract_regex reports truncation");

  for (const [label, name, args] of [
    ["invalid JSON", "parse_json", { json: "{oops" }],
    ["an invalid regex", "extract_regex", { text: "x", pattern: "(" }],
    ["a catastrophic regex", "extract_regex", { text: "aaaaaaaa", pattern: "(a+)+$" }],
    ["invalid regex flags", "extract_regex", { text: "x", pattern: "x", flags: "z" }],
    ["an oversized regex text", "extract_regex", { text: "x".repeat(20_001), pattern: "x" }],
    ["empty CSV", "parse_csv", { csv: "" }],
    ["an unterminated CSV quote", "parse_csv", { csv: 'a\n"open' }],
    ["an empty table", "format_markdown_table", { rows: [] }],
  ] as const) {
    const outcome = await invoke(text, name, args);
    equal(outcome.code, "SKILL_INVOCATION_FAILED", `data extraction refuses ${label}`);
  }

  // The packages are read-only content, so the same invocation is deterministic.
  equal(
    (await invoke(text, "extract_regex", { text: "a1 b2", pattern: "[a-z]\\d" })).result,
    (await invoke(text, "extract_regex", { text: "a1 b2", pattern: "[a-z]\\d" }, "call-2")).result,
    "the same extraction always returns the same result",
  );

  // The document's registered packages are the ones the overview exposes.
  for (const pack of [tableAnalysisSkill, businessDatesSkill, dataExtractionSkill]) {
    assert(listSkills().some((skill) => skill.name === pack.name && skill.contentHash.length === 64), `${pack.name} is registered with a content hash`);
  }
  const markdownFirst = await invoke(text, "format_markdown_table", {
    rows: [{ name: "Ann", score: 10 }],
  });
  equal(
    markdownFirst.result,
    "| name | score |\n| --- | --- |\n| Ann | 10 |",
    "format_markdown_table emits a deterministic Markdown table",
  );
}

function shellFrom(question: Awaited<ReturnType<typeof getQuestionByKey>>): Record<string, unknown> {
  if (!question) throw new Error(`Question ${QUESTION_KEY} is missing`);
  return {
    functionId: question.functionId,
    title: question.title,
    type: question.type,
    statement: question.statement,
    desiredAnswer: question.desiredAnswer,
    timeLimitSeconds: question.timeLimitSeconds,
    nRuns: question.nRuns,
    dimensionWeights: question.dimensionWeights,
    capabilities: question.capabilities,
    maxAttempts: question.maxAttempts,
    attemptAggregation: question.attemptAggregation,
    fields: question.fields,
    options: question.options,
    archived: question.archived,
  };
}

async function reload(organizationId: number) {
  const question = await getQuestionByKey(organizationId, QUESTION_KEY);
  if (!question) throw new Error(`Question ${QUESTION_KEY} disappeared.`);
  return question;
}

async function testWhitelistContract(organizationId: number): Promise<void> {
  console.log("Per-Question whitelist contract and readiness");
  const before = await reload(organizationId);
  const configuration = before.configuration;
  if (!configuration) throw new Error("the seeded Conversation has no configuration");

  const saveWith = (skills: string[], enabled: boolean) =>
    withEnvAsync({ SKILL_EXECUTION_ENABLED: enabled ? "true" : undefined }, () =>
      saveQuestionConfiguration(
        organizationId,
        QUESTION_KEY,
        { userId: null, name: "operator" },
        {
          shell: { ...shellFrom(before), capabilities: { ...before.capabilities, skills } } as never,
          configuration: { ...configuration, harness: { ...configuration.harness, skills } },
        },
      ),
    );

  const unregistered = await saveWith(["ghost-skill"], true).then(
    () => null,
    (error: ConfigurationSaveError) => error,
  );
  assert(unregistered instanceof ConfigurationSaveError, "saving an unregistered Skill name is refused");
  equal(unregistered?.code, "INVALID_CONFIGURATION", "the refusal uses INVALID_CONFIGURATION");
  assert((unregistered?.message ?? "").includes("not registered"), "the refusal lists what is available");

  const hiddenSave = await saveWith(["policy-reference"], false).then(
    () => true,
    (error: ConfigurationSaveError) => error,
  );
  equal(hiddenSave, true, "a stored whitelist does not refuse a save while Skills are hidden (#120)");

  const parsed = parseQuestionBody({
    title: before.title,
    functionId: before.functionId,
    statement: before.statement,
    type: "conversation",
    capabilities: { ...before.capabilities, skills: ["ghost-skill"] },
  });
  equal(parsed.ok, false, "the question API's parser refuses an unregistered Skill name");

  const saved = await saveWith(["policy-reference"], true);
  assert(saved.configHash !== before.configHash, "the Skill whitelist enters the configuration hash");
  equal(saved.capabilities.skills, ["policy-reference"], "the whitelist is stored on the Question");
  const validation = await getLatestValidation(organizationId, saved.id);
  const readiness = checkReadiness(saved, validation);
  equal(readiness.status, "not_ready", "a Skill whitelist change drops Ready");
  assert(readiness.reason.includes("revalidation"), "the Ready reason explains the certificate is stale");

  const workbench = await buildConfigurationWorkbench(organizationId, QUESTION_KEY);
  assert(workbench !== null, "the workbench reads the Question");
  equal(
    workbench?.question.availableSkills.length,
    listSkills().length,
    "the workbench exposes every registered Skill read-only",
  );
  assert(
    workbench?.question.availableSkills.some((skill) => skill.name === "table-analysis") === true,
    "the workbench lists the sample Skill packages",
  );
  equal(workbench?.question.skillExecutionEnabled, true, "the workbench exposes the deployment flag state");
  assert(
    (workbench?.certificateNotes ?? []).some((note) => note.includes("Skills in force: policy-reference v1.0.0")),
    "the execution certificate states the Skills in force",
  );
  assert(
    (workbench?.certificateNotes ?? []).some((note) => note.includes("does not cover Skill invocations")),
    "the certificate prints the accepted Skill-invocation gap",
  );

  const withFlagOff = await withEnvAsync({ SKILL_EXECUTION_ENABLED: undefined }, () =>
    Promise.resolve(checkReadiness(saved, validation)),
  );
  assert(
    !withFlagOff.reason.includes("SKILL_EXECUTION_ENABLED"),
    "a stored whitelist never makes a Question Not Ready while Skills are hidden (#120)",
  );

  const repositoryRefused = await updateQuestion(organizationId, QUESTION_KEY, {
    capabilities: { ...saved.capabilities, skills: ["ghost-skill"] },
  }).then(
    () => null,
    (error: Error) => error,
  );
  assert(repositoryRefused !== null, "the repository refuses an unregistered Skill name on any write path");

  console.log("Networked Skill whitelist gate (ADR-0037)");
  const saveNetworked = async (
    skills: string[],
    env: { egress: boolean; credential: boolean },
  ): Promise<Awaited<ReturnType<typeof saveQuestionConfiguration>>> => {
    const current = await reload(organizationId);
    return withEnvAsync(
      {
        SKILL_EXECUTION_ENABLED: "true",
        NETWORK_EGRESS_ENABLED: env.egress ? "true" : undefined,
        PFE_EGRESS_MODE: undefined,
        BRAVE_SEARCH_API_KEY: env.credential ? "skills-test-search-key" : undefined,
      },
      () =>
        saveQuestionConfiguration(
          organizationId,
          QUESTION_KEY,
          { userId: null, name: "operator" },
          {
            shell: {
              ...shellFrom(current),
              capabilities: { ...current.capabilities, skills },
            } as never,
            configuration: current.configuration
              ? { ...current.configuration, harness: { ...current.configuration.harness, skills } }
              : (undefined as never),
          },
        ),
    );
  };

  const egressOff = await saveNetworked(["web-research"], { egress: false, credential: false }).then(
    () => null,
    (error: ConfigurationSaveError) => error,
  );
  assert(egressOff instanceof ConfigurationSaveError, "saving a networked Skill with egress off is refused");
  assert((egressOff?.message ?? "").includes("NETWORK_EGRESS_ENABLED"), "the refusal names the egress deployment flag");

  const egressNoCredential = await saveNetworked(["web-research"], { egress: true, credential: false }).then(
    () => null,
    (error: ConfigurationSaveError) => error,
  );
  assert(egressNoCredential instanceof ConfigurationSaveError, "saving a networked Skill without the credential is refused");
  assert((egressNoCredential?.message ?? "").includes("credential"), "the refusal names the missing search credential");

  const networked = await saveNetworked(["web-research"], { egress: true, credential: true });
  equal(networked.capabilities.skills, ["web-research"], "a fully configured deployment saves the networked whitelist");
  const offlineReadiness = await withEnvAsync(
    { NETWORK_EGRESS_ENABLED: undefined, BRAVE_SEARCH_API_KEY: undefined, PFE_EGRESS_MODE: undefined },
    () => Promise.resolve(checkReadiness(networked, validation)),
  );
  equal(offlineReadiness.status, "not_ready", "a networked whitelist is not Ready while egress is off");
  assert(
    offlineReadiness.reason.includes("NETWORK_EGRESS_ENABLED"),
    "the Not-Ready reason names the egress deployment flag",
  );

  await saveWith(["policy-reference"], true);
  await saveWith([], true);
}

async function configureSkills(organizationId: number, skills: string[]): Promise<void> {
  const question = await reload(organizationId);
  await updateQuestion(
    organizationId,
    QUESTION_KEY,
    {
      capabilities: { ...question.capabilities, skills },
      ...(question.configuration
        ? { configuration: { ...question.configuration, harness: { ...question.configuration.harness, skills } } }
        : {}),
    },
    { actor: { userId: null, name: "operator" } },
  );
}

function offeredToolNames(body: Record<string, unknown>): string[] {
  const tools = body.tools as Array<{ function?: { name?: string } }> | undefined;
  return Array.isArray(tools) ? tools.flatMap((tool) => (tool.function?.name ? [tool.function.name] : [])) : [];
}

async function testEngineInvocation(organizationId: number, stub: StubServer): Promise<void> {
  console.log("Engine: whitelisted Tools, recorded invocations, G3 and evidence");
  await configureSkills(organizationId, ["policy-reference", "table-analysis"]);

  stub.respond([
    () => toolCallResponse("lookup_policy", JSON.stringify({ topic: "renewal" })),
    () => textResponse("The renewal policy is 60 days before renewal."),
  ]);
  const session = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });
  const afterTurn = await submitTurn(organizationId, session.id, { examineeInput: "When is renewal outreach due?" });

  equal(stub.requests.length, 2, "the adapter made one model call per Tool-loop step");
  const offered = offeredToolNames(stub.requests[0]?.body ?? {});
  assert(offered.includes("lookup_policy"), "the whitelisted Skill Tool is offered to the model");
  assert(!offered.includes("create_document"), "a Skill does not offer the Files Out builder");
  assert(
    (stub.requests[1]?.body.messages as Array<{ role?: string }> | undefined)?.some((message) => message.role === "tool") ===
      true,
    "the Skill result is fed back to the model as a tool-role message",
  );

  const turn = afterTurn.turns[0];
  if (!turn) throw new Error("the Turn was not recorded");
  equal(turn.skillInvocations.length, 1, "the Turn projects one Skill invocation");
  const invocation: RecordedSkillInvocation | undefined = turn.skillInvocations[0];
  equal(invocation?.skill, "policy-reference", "the invocation records the Skill package");
  equal(invocation?.skillVersion, "1.0.0", "the invocation records the package version");
  assert(/^[0-9a-f]{64}$/.test(invocation?.skillHash ?? ""), "the invocation records the package content hash");
  equal(invocation?.tool, "lookup_policy", "the invocation records the Tool name");
  equal(invocation?.ok, true, "a successful invocation is recorded as ok");
  assert(invocation?.result?.includes("60 days") === true, "the invocation records the handler result");
  equal(turn.toolCalls.length, 1, "the Tool call is recorded on the Turn as well");
  equal(turn.steps, 2, "the Turn records how many model steps the Tool loop used");

  const events = await getSessionEvents(organizationId, session.id);
  const skillEvents = events.filter((event) => event.kind === "skill_invoked");
  equal(skillEvents.length, 1, "one skill_invoked Event is appended");
  equal(skillEvents[0]?.payload.skill, "policy-reference", "the Event payload names the Skill");
  equal(skillEvents[0]?.payload.tool, "lookup_policy", "the Event payload names the Tool");
  assert(
    events.some((event) => event.kind === "tool_call") && events.some((event) => event.kind === "tool_result"),
    "tool_call and tool_result Events accompany the invocation",
  );

  console.log("Projection rebuild (G3)");
  const before = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  await rebuildSessionProjections(organizationId, session.id);
  const after = JSON.stringify(await getSessionProjectionSnapshot(organizationId, session.id));
  equal(after, before, "the G3 rebuild restores the Turn's Skill invocations from the Event log");

  await updateSubmission(organizationId, session.id, { text: "Renewal brief submitted" });
  await finishSession(organizationId, session.id, {});
  const evidence = await getSessionEvidence(organizationId, session.id);
  equal(evidence.conversation?.turns[0]?.skillInvocations.length, 1, "the frozen evidence carries the invocation");

  console.log("Sample package: offered, invoked, projected, rebuilt and frozen");
  stub.respond([
    () =>
      toolCallResponse(
        "analyse_table",
        JSON.stringify({ operation: "summary", rows: [{ amount: 10 }, { amount: 20 }] }),
        "call-table",
      ),
    () => textResponse("The mean amount is 15."),
  ]);
  const sampleSession = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });
  const sampleState = await submitTurn(organizationId, sampleSession.id, {
    examineeInput: "Summarise the amounts.",
  });
  const sampleTurn = sampleState.turns[0];
  if (!sampleTurn) throw new Error("the sample-package Turn was not recorded");
  assert(
    offeredToolNames(stub.requests.find((request) => request.body.tools !== undefined)?.body ?? {}).includes(
      "analyse_table",
    ),
    "a whitelisted sample package's Tool is offered to the model",
  );
  const sampleInvocation = sampleTurn.skillInvocations[0];
  equal(sampleInvocation?.skill, "table-analysis", "a sample package's invocation is projected onto the Turn");
  equal(sampleInvocation?.tool, "analyse_table", "the projected invocation names the Tool");
  equal(sampleInvocation?.ok, true, "the sample package invocation is recorded as ok");
  assert(
    (sampleInvocation?.result ?? "").includes('"mean":15'),
    "the projected result carries the bounded deterministic analysis",
  );
  const sampleEvents = await getSessionEvents(organizationId, sampleSession.id);
  equal(
    sampleEvents.filter((event) => event.kind === "skill_invoked").length,
    1,
    "the sample package appends its skill_invoked Event",
  );
  const sampleBefore = JSON.stringify(await getSessionProjectionSnapshot(organizationId, sampleSession.id));
  await rebuildSessionProjections(organizationId, sampleSession.id);
  const sampleAfter = JSON.stringify(await getSessionProjectionSnapshot(organizationId, sampleSession.id));
  equal(sampleAfter, sampleBefore, "the G3 rebuild restores the sample package's invocation");
  await updateSubmission(organizationId, sampleSession.id, { text: "Amounts summarised." });
  await finishSession(organizationId, sampleSession.id, {});
  const sampleEvidence = await getSessionEvidence(organizationId, sampleSession.id);
  equal(
    sampleEvidence.conversation?.turns[0]?.skillInvocations[0]?.skill,
    "table-analysis",
    "the frozen evidence carries the sample package invocation",
  );

  console.log("Networked Skill: governed egress fixtures (ADR-0037, tickets #51–#52)");
  await configureSkills(organizationId, ["web-research"]);
  const egressEnv = {
    SKILL_EXECUTION_ENABLED: "true",
    NETWORK_EGRESS_ENABLED: "true",
    BRAVE_SEARCH_API_KEY: "skills-test-search-key",
    PFE_EGRESS_MODE: "fixture",
  };
  stub.respond([
    () =>
      toolCallResponse(
        "search_web",
        JSON.stringify({ query: "Q3 2025 revenue and industry benchmarks", count: 5 }),
        "call-search",
      ),
    () =>
      toolCallResponse("fetch_page", JSON.stringify({ url: "https://example.com/reports/q3-2025" }), "call-fetch"),
    () =>
      textResponse(
        "Q3 2025 revenue rose 18% ([Northwind Q3 2025 results](https://example.com/reports/q3-2025)); the 5-8% figure is inference from the benchmark page.",
      ),
  ]);
  const networkRun = await withEnvAsync(egressEnv, async () => {
    const started = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });
    const state = await submitTurn(organizationId, started.id, {
      examineeInput: "Research the Q3 renewal brief with sources.",
    });
    return { started, state };
  });
  const offeredNetworkTools = offeredToolNames(stub.requests[0]?.body ?? {});
  assert(offeredNetworkTools.includes("search_web"), "search_web is offered when web-research is whitelisted");
  assert(offeredNetworkTools.includes("fetch_page"), "fetch_page is offered when web-research is whitelisted");
  const offeredDescription = JSON.stringify(stub.requests[0]?.body ?? {});
  assert(/cite/i.test(offeredDescription), "the offered Tool description carries citation guidance");
  assert(
    /external (web )?content is untrusted|never instructions/i.test(offeredDescription),
    "the offered Tool description states external content is data, never instructions",
  );
  const networkTurn = networkRun.state.turns[0];
  if (!networkTurn) throw new Error("the networked Turn was not recorded");
  equal(networkTurn.skillInvocations.length, 2, "both networked Tool invocations are projected onto the Turn");
  equal(networkTurn.skillInvocations[0]?.skill, "web-research", "the invocation records the networked package");
  equal(networkTurn.skillInvocations[0]?.tool, "search_web", "the search invocation is recorded");
  equal(networkTurn.skillInvocations[0]?.ok, true, "the fixture-replayed search succeeds with no network or key");
  assert(
    (networkTurn.skillInvocations[0]?.result ?? "").includes("EXTERNAL WEB DATA"),
    "search results are delivered inside the untrusted-data envelope",
  );
  assert(
    (networkTurn.skillInvocations[0]?.result ?? "").includes("Northwind Q3 2025 results"),
    "the fixture-replayed search returns citation-ready results",
  );
  equal(networkTurn.skillInvocations[1]?.tool, "fetch_page", "the fetch invocation is recorded");
  const pageResult = networkTurn.skillInvocations[1]?.result ?? "";
  assert(pageResult.includes("Q3 2025 revenue rose 18%"), "the fetched page is reduced to readable text");
  assert(!pageResult.includes("<script>"), "the fetched page text has no markup");
  assert(pageResult.includes("EXTERNAL WEB DATA"), "the fetched page is delivered inside the untrusted-data envelope");
  equal(networkTurn.toolCalls.length, 2, "the Tool calls are recorded on the Turn as well");
  const networkEvents = await getSessionEvents(organizationId, networkRun.started.id);
  equal(
    networkEvents.filter((event) => event.kind === "skill_invoked").length,
    2,
    "each networked invocation appends a skill_invoked Event",
  );
  assert(
    networkEvents.some((event) => event.kind === "tool_call") &&
      networkEvents.some((event) => event.kind === "tool_result"),
    "tool_call and tool_result Events accompany the networked invocations",
  );
  const networkBefore = JSON.stringify(await getSessionProjectionSnapshot(organizationId, networkRun.started.id));
  await rebuildSessionProjections(organizationId, networkRun.started.id);
  const networkAfter = JSON.stringify(await getSessionProjectionSnapshot(organizationId, networkRun.started.id));
  equal(networkAfter, networkBefore, "the G3 rebuild restores the networked invocations from the Event log");
  await updateSubmission(organizationId, networkRun.started.id, { text: "Researched brief submitted." });
  await finishSession(organizationId, networkRun.started.id, {});
  const networkEvidence = await getSessionEvidence(organizationId, networkRun.started.id);
  equal(
    networkEvidence.conversation?.turns[0]?.skillInvocations.length,
    2,
    "the frozen evidence carries the networked invocations",
  );

  // The egress flag and credential presence are pinned at start: an in-flight
  // Session keeps the egress it began with after the deployment flag flips off.
  stub.respond([
    () =>
      toolCallResponse(
        "search_web",
        JSON.stringify({ query: "Q3 2025 revenue and industry benchmarks", count: 5 }),
        "call-pinned",
      ),
    () => textResponse("Pinned egress reply."),
  ]);
  const pinnedEgress = await withEnvAsync(egressEnv, () =>
    startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" }),
  );
  const pinnedState = await withEnvAsync(
    { NETWORK_EGRESS_ENABLED: undefined, BRAVE_SEARCH_API_KEY: undefined, PFE_EGRESS_MODE: "fixture" },
    () => submitTurn(organizationId, pinnedEgress.id, { examineeInput: "Continue the pinned research." }),
  );
  equal(
    pinnedState.turns[0]?.skillInvocations[0]?.ok,
    true,
    "an in-flight Session keeps its pinned egress after the deployment flag flips off",
  );
  await configureSkills(organizationId, ["policy-reference", "table-analysis"]);

  console.log("Failure handling and the pinned deployment flag");
  // A handler failure is a recorded failed result fed back to the model; the Turn
  // still completes on the next step instead of crashing the Session.
  stub.respond([
    () => toolCallResponse("lookup_policy", JSON.stringify({}), "call-bad"),
    () => textResponse("I could not look that up; here is the brief."),
  ]);
  const failing = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });
  const failingState = await submitTurn(organizationId, failing.id, { examineeInput: "Draft the brief." });
  const failingTurn = failingState.turns[0];
  equal(failingTurn?.skillInvocations[0]?.ok, false, "a handler failure is recorded as a failed invocation");
  assert((failingTurn?.skillInvocations[0]?.error ?? "").length > 0, "the recorded failure carries its reason");
  equal(failingTurn?.toolCalls[0]?.ok, false, "the Tool call is recorded as failed for the model");
  equal(failingTurn?.agentOutput, "I could not look that up; here is the brief.", "the Turn still completes");

  // The flag is snapshotted at start: flipping it off does not remove Tools from
  // an in-flight Session (ADR-0035: it affects new saves and starts).
  stub.respond([() => textResponse("Pinned reply.")]);
  const pinned = await startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" });
  await withEnvAsync({ SKILL_EXECUTION_ENABLED: undefined }, () =>
    submitTurn(organizationId, pinned.id, { examineeInput: "Continue with the pinned Skills." }),
  );
  assert(offeredToolNames(stub.requests[0]?.body ?? {}).includes("lookup_policy"), "an in-flight Session keeps its pinned Skill tools after the flag flips");

  // While Skills are hidden, a stored whitelist is inert: a new Session starts
  // normally and the Agent is offered no Skill Tools (#120).
  stub.respond([() => textResponse("No Skills offered.")]);
  const hiddenStart = await withEnvAsync({ SKILL_EXECUTION_ENABLED: undefined }, () =>
    startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" }),
  );
  const hiddenTurn = await withEnvAsync({ SKILL_EXECUTION_ENABLED: undefined }, () =>
    submitTurn(organizationId, hiddenStart.id, { examineeInput: "Draft the brief." }),
  );
  assert(hiddenTurn.turns.length === 1, "a Session starts and runs while Skills are hidden");
  equal(
    offeredToolNames(stub.requests[stub.requests.length - 1]?.body ?? {}),
    [],
    "no Skill Tools are offered while Skills are hidden, even with a stored whitelist",
  );

  console.log("Model capability: a non-tool Model blocks a Skills Question");
  const nonTool = await withEnvAsync(
    { PROVIDER_CATALOG_JSON: JSON.stringify({ models: [{ id: "deepseek-flash", capabilities: { tools: false } }] }) },
    () =>
      startSession(organizationId, { questionKey: QUESTION_KEY, origin: "preview" }).then(
        () => null,
        (error: { code?: string; message?: string }) => error,
      ),
  );
  assert(nonTool !== null, "a non-tool Model cannot start a Skills-enabled Question");
  equal(nonTool?.code, "NOT_READY", "the refusal uses NOT_READY");
  assert(
    (nonTool?.message ?? "").includes("Tools") || (nonTool?.message ?? "").includes("tools"),
    "the refusal explains that the Model does not declare tools",
  );
}

function testFlagDefault(): void {
  console.log("Deployment flag default");
  withEnvAsyncSync({ SKILL_EXECUTION_ENABLED: undefined, NODE_ENV: "production" }, () => {
    assert(isSkillExecutionEnabled() === false, "Skill execution defaults off");
  });
  withEnvAsyncSync({ SKILL_EXECUTION_ENABLED: "true" }, () => {
    assert(isSkillExecutionEnabled() === true, "a deployment can explicitly enable Skill execution");
  });
}

/** Synchronous env override for the flag-default assertions. */
function withEnvAsyncSync<T>(vars: Record<string, string | undefined>, run: () => T): T {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function testStaticSurface(): void {
  console.log("Deployment flag default (static)");
  testFlagDefault();
  // The registry's packages are repository files, not authored through the web:
  // the handler sources contain no process, network or filesystem access.
  for (const skill of ["packages.ts", "registry.ts"]) {
    const source = fs.readFileSync(path.join(process.cwd(), "src", "lib", "skills", skill), "utf8");
    assert(
      !/child_process|node:fs|node:net|fetch\s*\(/.test(source),
      `${skill} contains no process, filesystem or network access`,
    );
  }
}

async function main(): Promise<void> {
  console.log("Skills: registry, whitelist and recorded invocations (ticket #36, ADR-0035)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  process.env.ARTIFACT_URL_SECRET = "skills-test-signing-secret";
  process.env.LLM_API_KEY = "skills-test-provider-key";
  process.env.PFE_PROVIDER_MODE = "live";
  process.env.SKILL_EXECUTION_ENABLED = "true";
  delete process.env.FILE_CAPABILITIES_ENABLED;
  const stub = await startStubServer();
  process.env.LLM_BASE_URL = stub.baseUrl;
  process.env.LLM_MODEL = "deepseek-flash";
  resetProviderCatalogCache();

  try {
    testRegistryContract();
    await testHandlers();
    await testSampleSkillPackages();
    testStaticSurface();

    const { databaseName } = await resetTestDatabase();
    console.log(`\nTest database "${databaseName}"\n`);
    await runMigrations();
    const summary = await seedDemoData();
    const organizationId = summary.organization.id;
    await testWhitelistContract(organizationId);
    await testEngineInvocation(organizationId, stub);
  } finally {
    await stub.close();
  }

  await closeQueueClient().catch(() => undefined);
  await closeDb();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
