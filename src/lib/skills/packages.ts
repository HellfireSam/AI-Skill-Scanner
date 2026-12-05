/**
 * The repository's Skill packages (Phase 5, ADR-0035).
 *
 * These are developer-defined code checked into the repository, not content
 * authored through the web. Each handler is deterministic, in-process and pure
 * over its arguments; nothing here touches the network, the filesystem, the
 * database or a process. An operator may whitelist a package per Question; the
 * package content hash is part of its identity and provenance.
 */

import type { SkillPackage } from "./types";
import { webResearchSkill } from "./web-research";

const MAX_TOPIC_LENGTH = 120;
const MAX_AMOUNT = 1_000_000_000_000;

/** Internal policy positions an Agent may reference while drafting a brief. */
const POLICY_ENTRIES: Record<string, string> = {
  renewal:
    "Renewal outreach must happen at least 60 days before the contract end date and must cite the current service tier.",
  pricing: "List prices are approved annually; any non-standard price needs Deal Desk approval before it is quoted.",
  discounts:
    "Discounts above 15% require the Sales Director; above 25% require the Finance Director; never promise a discount that is not signed.",
  "data retention":
    "Customer data is retained for the contract term plus 90 days, unless a legal hold applies.",
  escalation:
    "Escalate an at-risk renewal to the Account Director within one business day of a red health signal.",
  sla: "The standard SLA is 99.9% monthly availability with a four-hour response for Priority 1 incidents.",
};

function policyReferenceHandler(args: Record<string, unknown>): string {
  const topic = args.topic;
  if (typeof topic !== "string" || topic.trim() === "") {
    throw new Error('lookup_policy requires a non-empty string "topic".');
  }
  if (topic.length > MAX_TOPIC_LENGTH) {
    throw new Error(`The policy topic must be ${MAX_TOPIC_LENGTH} characters or fewer.`);
  }
  const key = topic.trim().toLowerCase();
  const direct = POLICY_ENTRIES[key];
  const matched =
    direct ??
    Object.entries(POLICY_ENTRIES).find(([entry]) => key.includes(entry))?.[1] ??
    null;
  return JSON.stringify({
    ok: true,
    topic: key,
    policy: matched,
    ...(matched === null ? { note: "No policy entry matches this topic." } : {}),
  });
}

function renewalDeltaHandler(args: Record<string, unknown>): string {
  const current = args.currentAnnualValue;
  const proposed = args.proposedAnnualValue;
  const readAmount = (value: unknown, label: string): number => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`calculate_renewal_delta requires "${label}" to be a finite number.`);
    }
    if (value < 0 || value > MAX_AMOUNT) {
      throw new Error(`"${label}" must be between 0 and ${MAX_AMOUNT}.`);
    }
    return value;
  };
  const currentValue = readAmount(current, "currentAnnualValue");
  const proposedValue = readAmount(proposed, "proposedAnnualValue");
  const delta = Math.round((proposedValue - currentValue) * 100) / 100;
  const percentChange =
    currentValue === 0 ? null : Math.round(((proposedValue - currentValue) / currentValue) * 10_000) / 100;
  return JSON.stringify({
    ok: true,
    delta,
    percentChange,
    direction: delta === 0 ? "flat" : delta > 0 ? "up" : "down",
  });
}

/** `policy-reference`: look up an approved internal policy position. */
export const policyReferenceSkill: SkillPackage = {
  name: "policy-reference",
  version: "1.0.0",
  description: "Look up an approved internal policy position by topic.",
  instructions:
    "Use lookup_policy whenever a deliverable depends on an internal policy (renewal timing, pricing, discounts, retention, escalation, SLA)."
      + " Cite the returned policy position; never invent one that is not returned.",
  tools: [
    {
      name: "lookup_policy",
      description: "Return the approved internal policy position for a topic, or a no-entry note.",
      parameters: {
        type: "object",
        properties: {
          topic: {
            type: "string",
            description: "The policy topic, e.g. renewal, pricing, discounts, data retention, escalation or SLA.",
          },
        },
        required: ["topic"],
        additionalProperties: false,
      },
    },
  ],
  handlers: { lookup_policy: policyReferenceHandler },
};

/** `renewal-math`: compute a deterministic renewal value delta. */
export const renewalMathSkill: SkillPackage = {
  name: "renewal-math",
  version: "1.0.0",
  description: "Compute the annual-value delta and percentage change for a renewal.",
  instructions:
    "Use calculate_renewal_delta for any arithmetic on renewal values so the figures in a deliverable are consistent;"
      + " never do the arithmetic in prose when the Tool is available.",
  tools: [
    {
      name: "calculate_renewal_delta",
      description: "Compute proposed minus current annual value, the percentage change and the direction.",
      parameters: {
        type: "object",
        properties: {
          currentAnnualValue: { type: "number", description: "The current annual contract value." },
          proposedAnnualValue: { type: "number", description: "The proposed annual contract value." },
        },
        required: ["currentAnnualValue", "proposedAnnualValue"],
        additionalProperties: false,
      },
    },
  ],
  handlers: { calculate_renewal_delta: renewalDeltaHandler },
};

// ---------------------------------------------------------------------------
// Shared deterministic helpers for the sample packages
// ---------------------------------------------------------------------------

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A bounded integer argument with a clear, model-visible refusal. */
function integerArg(value: unknown, label: string, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
  }
  if (value < min || value > max) throw new Error(`${label} must be between ${min} and ${max}.`);
  return value;
}

/** A required string argument with a size bound. */
function stringArg(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be a non-empty string.`);
  }
  if (value.length > maxLength) {
    throw new Error(`${label} is too large: ${value.length} characters (limit ${maxLength}).`);
  }
  return value;
}

/** A string bounded for the model context, with an explicit ellipsis marker. */
function boundedText(text: string, maxLength = 80): string {
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

/** One result value as it appears in a Tool result: bounded text, primitive type kept. */
function boundedValueForModel(value: unknown): unknown {
  return typeof value === "string" ? boundedText(value) : value;
}

// ---------------------------------------------------------------------------
// Sample Skill: table and spreadsheet analysis (#46)
// ---------------------------------------------------------------------------

const TABLE_MAX_ROWS = 500;
const TABLE_MAX_COLUMNS = 30;
const TABLE_MAX_RESULT_ROWS = 50;

type TableRow = Record<string, unknown>;

function tableRows(value: unknown, label: string): TableRow[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be a JSON array of row objects.`);
  if (value.length === 0) throw new Error(`${label} must contain at least one row.`);
  if (value.length > TABLE_MAX_ROWS) {
    throw new Error(`${label} has ${value.length} rows; this Tool accepts at most ${TABLE_MAX_ROWS}.`);
  }
  return value.map((row, index) => {
    if (!isPlainRecord(row)) throw new Error(`${label} row ${index + 1} must be a JSON object.`);
    for (const cell of Object.values(row)) {
      if (cell !== null && typeof cell !== "string" && typeof cell !== "number" && typeof cell !== "boolean") {
        throw new Error(
          `${label} row ${index + 1} may contain only string, number, boolean or null values; nested objects and arrays are refused.`,
        );
      }
    }
    return row;
  });
}

function tableColumns(rows: TableRow[]): string[] {
  const names = new Set<string>();
  for (const row of rows) for (const name of Object.keys(row)) names.add(name);
  const columns = [...names].sort();
  if (columns.length === 0) throw new Error("The rows have no columns.");
  if (columns.length > TABLE_MAX_COLUMNS) {
    throw new Error(`The rows have ${columns.length} columns; this Tool accepts at most ${TABLE_MAX_COLUMNS}.`);
  }
  return columns;
}

function numericCell(row: TableRow, column: string): number | null {
  const value = row[column];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function roundSix(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function summariseColumns(rows: TableRow[], columns: string[]) {
  return columns.map((column) => {
    const present = rows.filter((row) => row[column] !== undefined && row[column] !== null);
    const numeric = present
      .map((row) => numericCell(row, column))
      .filter((value): value is number => value !== null);
    const base = {
      column,
      present: present.length,
      missing: rows.length - present.length,
      distinct: new Set(present.map((row) => String(row[column]))).size,
    };
    if (numeric.length === 0 || numeric.length !== present.length) return { ...base, type: "text" as const };
    const sorted = [...numeric].sort((a, b) => a - b);
    const sum = numeric.reduce((total, value) => total + value, 0);
    const middle = Math.floor(sorted.length / 2);
    const median =
      sorted.length % 2 === 1
        ? sorted[middle]!
        : roundSix((sorted[middle - 1]! + sorted[middle]!) / 2);
    return {
      ...base,
      type: "number" as const,
      min: sorted[0]!,
      max: sorted[sorted.length - 1]!,
      sum: roundSix(sum),
      mean: roundSix(sum / numeric.length),
      median,
    };
  });
}

function groupTable(
  rows: TableRow[],
  columns: string[],
  groupBy: unknown,
  aggregate: unknown,
  aggregateColumn: unknown,
) {
  if (typeof groupBy !== "string" || !columns.includes(groupBy)) {
    throw new Error(`group_by needs "groupBy" to name one of the columns: ${columns.join(", ")}.`);
  }
  const mode = aggregate === undefined || aggregate === null ? "count" : aggregate;
  if (mode !== "sum" && mode !== "count") {
    throw new Error('group_by "aggregate" must be "sum" or "count".');
  }
  let valueColumn: string | null = null;
  if (mode !== "count") {
    if (typeof aggregateColumn !== "string" || !columns.includes(aggregateColumn)) {
      throw new Error(`group_by ${mode} needs "aggregateColumn" to name one of the columns: ${columns.join(", ")}.`);
    }
    valueColumn = aggregateColumn;
  }
  const groups = new Map<string, { key: string; count: number; values: number[] }>();
  for (const row of rows) {
    const rawKey = row[groupBy];
    const key = rawKey === undefined || rawKey === null ? "(missing)" : String(rawKey);
    const entry = groups.get(key) ?? { key, count: 0, values: [] };
    entry.count += 1;
    if (valueColumn !== null) {
      const numeric = numericCell(row, valueColumn);
      if (numeric !== null) entry.values.push(numeric);
    }
    groups.set(key, entry);
  }
  const results = [...groups.values()].map((entry) => {
    const value = mode === "count" ? entry.count : roundSix(entry.values.reduce((total, item) => total + item, 0));
    return {
      key: entry.key,
      rows: entry.count,
      ...(valueColumn === null ? {} : { numericRows: entry.values.length }),
      value,
    };
  });
  results.sort((left, right) => right.value - left.value || (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
  return {
    groupBy,
    aggregate: mode,
    aggregateColumn: valueColumn,
    totalGroups: results.length,
    truncated: results.length > TABLE_MAX_RESULT_ROWS,
    groups: results.slice(0, TABLE_MAX_RESULT_ROWS),
  };
}

function rankTable(rows: TableRow[], columns: string[], column: unknown, n: unknown, order: unknown) {
  if (typeof column !== "string" || !columns.includes(column)) {
    throw new Error(`top_n needs "column" to name one of the columns: ${columns.join(", ")}.`);
  }
  const direction = order === undefined || order === null ? "desc" : order;
  if (direction !== "desc" && direction !== "asc") throw new Error('top_n "order" must be "desc" or "asc".');
  const limit = integerArg(n, 'top_n "n"', 1, TABLE_MAX_RESULT_ROWS, 5);
  const ranked = rows
    .map((row, index) => ({ row, index, value: numericCell(row, column) }))
    .filter((entry): entry is { row: TableRow; index: number; value: number } => entry.value !== null);
  if (ranked.length === 0) throw new Error(`top_n found no numeric values in column "${column}".`);
  ranked.sort((left, right) =>
    direction === "desc"
      ? right.value - left.value || left.index - right.index
      : left.value - right.value || left.index - right.index,
  );
  const top = ranked.slice(0, limit).map((entry, index) => {
    const cells = Object.fromEntries(Object.entries(entry.row).map(([key, value]) => [key, boundedValueForModel(value)]));
    return { rank: index + 1, value: entry.value, ...cells };
  });
  return { column, order: direction, matchedRows: ranked.length, truncated: ranked.length > limit, top };
}

function compareTables(left: TableRow[], right: TableRow[], columns: string[], key: unknown) {
  if (typeof key !== "string" || !columns.includes(key)) {
    throw new Error(`compare needs "key" to name one of the columns: ${columns.join(", ")}.`);
  }
  const indexRows = (rows: TableRow[]) => {
    const index = new Map<string, TableRow>();
    for (const row of rows) {
      const rawKey = row[key];
      if (rawKey === undefined || rawKey === null) {
        throw new Error(`compare needs every row to carry the key column "${key}".`);
      }
      index.set(String(rawKey), row);
    }
    return index;
  };
  const leftIndex = indexRows(left);
  const rightIndex = indexRows(right);
  const added = [...rightIndex.keys()].filter((rowKey) => !leftIndex.has(rowKey)).sort();
  const removed = [...leftIndex.keys()].filter((rowKey) => !rightIndex.has(rowKey)).sort();
  const changed: { key: string; column: string; left: unknown; right: unknown }[] = [];
  for (const [rowKey, leftRow] of leftIndex) {
    const rightRow = rightIndex.get(rowKey);
    if (!rightRow) continue;
    for (const column of new Set([...Object.keys(leftRow), ...Object.keys(rightRow)])) {
      if (JSON.stringify(leftRow[column] ?? null) === JSON.stringify(rightRow[column] ?? null)) continue;
      changed.push({
        key: rowKey,
        column,
        left: boundedValueForModel(leftRow[column] ?? null),
        right: boundedValueForModel(rightRow[column] ?? null),
      });
    }
  }
  changed.sort(
    (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) || (a.column < b.column ? -1 : a.column > b.column ? 1 : 0),
  );
  return {
    key,
    leftRows: left.length,
    rightRows: right.length,
    addedCount: added.length,
    removedCount: removed.length,
    changedCount: changed.length,
    truncated: added.length > TABLE_MAX_RESULT_ROWS || removed.length > TABLE_MAX_RESULT_ROWS || changed.length > TABLE_MAX_RESULT_ROWS,
    added: added.slice(0, TABLE_MAX_RESULT_ROWS),
    removed: removed.slice(0, TABLE_MAX_RESULT_ROWS),
    changed: changed.slice(0, TABLE_MAX_RESULT_ROWS),
  };
}

function tableAnalysisHandler(args: Record<string, unknown>): string {
  const operation = args.operation;
  const rows = tableRows(args.rows, "rows");
  const columns = tableColumns(rows);
  if (operation === "summary") {
    return JSON.stringify({ ok: true, operation, rowCount: rows.length, columns: summariseColumns(rows, columns) });
  }
  if (operation === "group_by") {
    return JSON.stringify({ ok: true, operation, ...groupTable(rows, columns, args.groupBy, args.aggregate, args.aggregateColumn) });
  }
  if (operation === "top_n") {
    return JSON.stringify({ ok: true, operation, ...rankTable(rows, columns, args.column, args.n, args.order) });
  }
  if (operation === "compare") {
    if (args.rightRows === undefined) throw new Error('compare needs "rightRows" (the second table).');
    const rightRows = tableRows(args.rightRows, "rightRows");
    const rightColumns = tableColumns(rightRows);
    const allColumns = [...new Set([...columns, ...rightColumns])].sort();
    return JSON.stringify({ ok: true, operation, ...compareTables(rows, rightRows, allColumns, args.key) });
  }
  throw new Error('operation must be "summary", "group_by", "top_n" or "compare".');
}

/** `table-analysis`: deterministic summary, grouping, ranking and comparison over JSON rows. */
export const tableAnalysisSkill: SkillPackage = {
  name: "table-analysis",
  version: "1.0.0",
  description: "Deterministic summary statistics, grouping, ranking and two-table comparison over JSON rows supplied as arguments.",
  instructions:
    "Use analyse_table whenever a deliverable depends on numbers in a table: never compute sums, means, rankings or"
    + " diffs in prose. Operations: summary (per-column statistics), group_by (with sum/count), top_n (ranked rows)"
    + " and compare (added/removed/changed rows between two tables). Rows are JSON objects of primitives; a refusal names"
    + " the offending argument.",
  tools: [
    {
      name: "analyse_table",
      description:
        "Analyse JSON rows. operation=summary returns per-column statistics; group_by aggregates by a column; top_n ranks"
        + " by a numeric column; compare diffs two tables by a key column. Results are deterministic and bounded.",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "string",
            enum: ["summary", "group_by", "top_n", "compare"],
            description: "The analysis to run.",
          },
          rows: {
            type: "array",
            items: { type: "object" },
            description: "The table as an array of row objects with primitive values.",
          },
          groupBy: { type: "string", description: "group_by only: the column to group by." },
          aggregate: { type: "string", enum: ["sum", "count"], description: "group_by only: the aggregate (default count)." },
          aggregateColumn: { type: "string", description: "group_by sum only: the numeric column to aggregate." },
          column: { type: "string", description: "top_n only: the numeric column to rank by." },
          n: { type: "integer", description: "top_n only: how many rows to return (1–50, default 5)." },
          order: { type: "string", enum: ["desc", "asc"], description: "top_n only: ranking direction (default desc)." },
          rightRows: {
            type: "array",
            items: { type: "object" },
            description: "compare only: the second table as an array of row objects.",
          },
          key: { type: "string", description: "compare only: the key column that identifies a row in both tables." },
        },
        required: ["operation", "rows"],
        additionalProperties: false,
      },
    },
  ],
  // Shared behaviour that lives outside the handler source, folded into the
  // content hash (ADR-0035 addendum) so a helper or limit edit changes identity.
  behaviourSources: [
    `TABLE_MAX_ROWS=${TABLE_MAX_ROWS}`,
    `TABLE_MAX_COLUMNS=${TABLE_MAX_COLUMNS}`,
    `TABLE_MAX_RESULT_ROWS=${TABLE_MAX_RESULT_ROWS}`,
    boundedText,
    boundedValueForModel,
    integerArg,
    isPlainRecord,
    tableRows,
    tableColumns,
    numericCell,
    roundSix,
    summariseColumns,
    groupTable,
    rankTable,
    compareTables,
  ],
  handlers: { analyse_table: tableAnalysisHandler },
};

// ---------------------------------------------------------------------------
// Sample Skill: business-date calculations (#47)
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseCalendarDate(value: unknown, label: string): number {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    throw new Error(`${label} must be an ISO calendar date in YYYY-MM-DD form (no time or timezone).`);
  }
  const match = DATE_PATTERN.exec(value)!;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`${label} "${value}" is not a real calendar date.`);
  }
  return ms;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function holidayDates(value: unknown): Set<number> {
  if (value === undefined || value === null) return new Set();
  if (!Array.isArray(value)) throw new Error('"holidays" must be an array of YYYY-MM-DD dates (or omitted).');
  return new Set(value.map((entry, index) => parseCalendarDate(entry, `holidays[${index}]`)));
}

function isWeekend(ms: number): boolean {
  const day = new Date(ms).getUTCDay();
  return day === 0 || day === 6;
}

function businessDayCount(startMs: number, endMs: number, holidays: ReadonlySet<number>): number {
  if (startMs === endMs) return 0;
  const direction = endMs > startMs ? 1 : -1;
  if (Math.abs(endMs - startMs) / DAY_MS > 20_000) {
    throw new Error("The date range is too large: this Tool spans at most 20,000 days.");
  }
  let count = 0;
  for (let ms = startMs; ms !== endMs; ms += direction * DAY_MS) {
    if (!isWeekend(ms) && !holidays.has(ms)) count += 1;
  }
  return count * direction;
}

function addBusinessDaysHandler(args: Record<string, unknown>): string {
  const startMs = parseCalendarDate(args.date, "date");
  const days = integerArg(args.days, '"days"', -10_000, 10_000, 0);
  const holidays = holidayDates(args.holidays);
  let ms = startMs;
  let skippedWeekendDays = 0;
  let skippedHolidays = 0;
  const direction = days >= 0 ? 1 : -1;
  let remaining = Math.abs(days);
  while (remaining > 0) {
    ms += direction * DAY_MS;
    if (isWeekend(ms)) {
      skippedWeekendDays += 1;
      continue;
    }
    if (holidays.has(ms)) {
      skippedHolidays += 1;
      continue;
    }
    remaining -= 1;
  }
  return JSON.stringify({
    ok: true,
    startDate: isoDate(startMs),
    days,
    date: isoDate(ms),
    skippedWeekendDays,
    skippedHolidays,
  });
}

function businessDaysBetweenHandler(args: Record<string, unknown>): string {
  const startMs = parseCalendarDate(args.start, "start");
  const endMs = parseCalendarDate(args.end, "end");
  const holidays = holidayDates(args.holidays);
  const businessDays = businessDayCount(startMs, endMs, holidays);
  return JSON.stringify({
    ok: true,
    start: isoDate(startMs),
    end: isoDate(endMs),
    businessDays,
    calendarDays: Math.abs(endMs - startMs) / DAY_MS,
    direction: endMs === startMs ? "same" : endMs > startMs ? "forward" : "backward",
  });
}

const PERIODS = ["week", "month", "quarter", "year"] as const;
type Period = (typeof PERIODS)[number];

/** One entry per period kind: the containing period's start and a whole-period shift. */
const PERIOD_KINDS: Record<Period, { startOf(ms: number): number; shift(ms: number, steps: number): number }> = {
  week: {
    startOf: (ms) => {
      const date = new Date(ms);
      return Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate() - ((date.getUTCDay() + 6) % 7),
      );
    },
    shift: (ms, steps) => ms + steps * 7 * DAY_MS,
  },
  month: {
    startOf: (ms) => {
      const date = new Date(ms);
      return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    },
    shift: (ms, steps) => {
      const date = new Date(ms);
      return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + steps, 1);
    },
  },
  quarter: {
    startOf: (ms) => {
      const date = new Date(ms);
      return Date.UTC(date.getUTCFullYear(), Math.floor(date.getUTCMonth() / 3) * 3, 1);
    },
    shift: (ms, steps) => {
      const date = new Date(ms);
      return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + steps * 3, 1);
    },
  },
  year: {
    startOf: (ms) => {
      const date = new Date(ms);
      return Date.UTC(date.getUTCFullYear(), 0, 1);
    },
    shift: (ms, steps) => {
      const date = new Date(ms);
      return Date.UTC(date.getUTCFullYear() + steps, 0, 1);
    },
  },
};

function periodBoundaryHandler(args: Record<string, unknown>): string {
  const dateMs = parseCalendarDate(args.date, "date");
  const period = args.period;
  if (typeof period !== "string" || !(PERIODS as readonly string[]).includes(period)) {
    throw new Error(`"period" must be one of ${PERIODS.join(", ")}.`);
  }
  const boundary = args.boundary === undefined ? "start" : args.boundary;
  if (boundary !== "start" && boundary !== "end") throw new Error('"boundary" must be "start" or "end".');
  const offset = integerArg(args.offset, '"offset"', -100, 100, 0);
  const kind = PERIOD_KINDS[period as Period];
  const startOfPeriod = kind.startOf(dateMs);
  const rangeStart = kind.shift(startOfPeriod, offset);
  const rangeEnd = kind.shift(startOfPeriod, offset + 1) - DAY_MS;
  return JSON.stringify({
    ok: true,
    period,
    boundary,
    offset,
    start: isoDate(rangeStart),
    end: isoDate(rangeEnd),
    date: isoDate(boundary === "start" ? rangeStart : rangeEnd),
    timezone: "UTC",
    weekStartsOn: period === "week" ? "Monday" : null,
  });
}

/** `business-dates`: deterministic working-day and calendar-period arithmetic on UTC dates. */
export const businessDatesSkill: SkillPackage = {
  name: "business-dates",
  version: "1.0.0",
  description: "Deterministic working-day arithmetic and calendar period boundaries over UTC dates.",
  instructions:
    "Use these Tools for any deadline, working-day or period-boundary calculation: models routinely get month-end,"
    + " leap-year, quarter and holiday handling wrong. All dates are UTC calendar dates in YYYY-MM-DD form; weekends"
    + " are Saturday and Sunday; holidays are supplied as ISO dates (missing means none); no local timezone or locale"
    + " is applied. add_business_days moves by working days (negative moves backwards); business_days_between counts"
    + " working days from start inclusive to end exclusive; period_boundary returns the start or end of the containing"
    + " week/month/quarter/year, optionally shifted by whole periods.",
  tools: [
    {
      name: "add_business_days",
      description:
        "Add or subtract working days from a calendar date, skipping Saturdays, Sundays and supplied holidays. A"
        + " negative count moves backwards; 0 returns the date unchanged.",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string", description: "The starting date, YYYY-MM-DD." },
          days: { type: "integer", description: "Working days to add (negative subtracts), between -10000 and 10000." },
          holidays: {
            type: "array",
            items: { type: "string" },
            description: "Optional holiday dates (YYYY-MM-DD) skipped as non-working days.",
          },
        },
        required: ["date", "days"],
        additionalProperties: false,
      },
    },
    {
      name: "business_days_between",
      description:
        "Count working days from start (inclusive) to end (exclusive), skipping weekends and supplied holidays. A"
        + " backward range returns a negative count.",
      parameters: {
        type: "object",
        properties: {
          start: { type: "string", description: "The start date, YYYY-MM-DD (inclusive)." },
          end: { type: "string", description: "The end date, YYYY-MM-DD (exclusive)." },
          holidays: {
            type: "array",
            items: { type: "string" },
            description: "Optional holiday dates (YYYY-MM-DD) skipped as non-working days.",
          },
        },
        required: ["start", "end"],
        additionalProperties: false,
      },
    },
    {
      name: "period_boundary",
      description:
        "Return the first or last calendar day of the week/month/quarter/year containing a date, optionally shifted by"
        + " whole periods. Weeks start on Monday; periods are calendar periods (not adjusted for business days).",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string", description: "A date inside the period, YYYY-MM-DD." },
          period: { type: "string", enum: ["week", "month", "quarter", "year"], description: "The period kind." },
          boundary: { type: "string", enum: ["start", "end"], description: "Which edge of the period to return (default start)." },
          offset: {
            type: "integer",
            description: "Whole periods to shift from the containing period, between -100 and 100 (default 0).",
          },
        },
        required: ["date", "period"],
        additionalProperties: false,
      },
    },
  ],
  behaviourSources: [
    `DAY_MS=${DAY_MS}`,
    `DATE_PATTERN=${DATE_PATTERN.source}`,
    `PERIODS=${PERIODS.join(",")}`,
    integerArg,
    parseCalendarDate,
    isoDate,
    holidayDates,
    isWeekend,
    businessDayCount,
    ...PERIODS.flatMap((kind) => [
      `period:${kind}:start`,
      PERIOD_KINDS[kind].startOf,
      `period:${kind}:shift`,
      PERIOD_KINDS[kind].shift,
    ]),
  ],
  handlers: {
    add_business_days: addBusinessDaysHandler,
    business_days_between: businessDaysBetweenHandler,
    period_boundary: periodBoundaryHandler,
  },
};

// ---------------------------------------------------------------------------
// Sample Skill: text and data extraction utilities (#48)
// ---------------------------------------------------------------------------

const CSV_MAX_INPUT = 50_000;
const CSV_MAX_PREVIEW_ROWS = 50;
const JSON_MAX_INPUT = 50_000;
const JSON_MAX_OUTPUT = 8_000;
const REGEX_MAX_TEXT = 20_000;
const REGEX_MAX_PATTERN = 200;
const REGEX_MAX_MATCHES = 50;
const MARKDOWN_MAX_ROWS = 50;
const MARKDOWN_MAX_COLUMNS = 20;

function parseCsvHandler(args: Record<string, unknown>): string {
  const csv = stringArg(args.csv, '"csv"', CSV_MAX_INPUT);
  const delimiter = args.delimiter === undefined ? "," : args.delimiter;
  if (typeof delimiter !== "string" || delimiter.length !== 1 || delimiter === '"' || delimiter === "\n" || delimiter === "\r") {
    throw new Error('"delimiter" must be a single character other than a quote or newline (default ",").');
  }
  const hasHeader = args.hasHeader === undefined ? true : args.hasHeader;
  if (typeof hasHeader !== "boolean") throw new Error('"hasHeader" must be true or false.');
  const records: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]!;
    if (quoted) {
      if (character === '"') {
        if (csv[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"' && field === "") {
      quoted = true;
    } else if (character === delimiter) {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field);
      records.push(row);
      row = [];
      field = "";
    } else if (character !== "\r") {
      field += character;
    }
  }
  if (quoted) throw new Error("The CSV has an unterminated quoted field.");
  if (field !== "" || row.length > 0) {
    row.push(field);
    records.push(row);
  }
  if (records.length === 0) throw new Error("The CSV has no records.");
  if (records[records.length - 1]!.every((cell) => cell === "")) records.pop();
  const rawHeader = records[0]!;
  const columns = rawHeader.map((header, index) => (hasHeader && header.trim() !== "" ? header.trim() : `column_${index + 1}`));
  const dataRows = hasHeader ? records.slice(1) : records;
  const truncated = dataRows.length > CSV_MAX_PREVIEW_ROWS;
  const previewRows = dataRows
    .slice(0, CSV_MAX_PREVIEW_ROWS)
    .map((dataRow) => columns.map((_column, index) => boundedValueForModel(dataRow[index] ?? "")));
  return JSON.stringify({
    ok: true,
    delimiter,
    hasHeader,
    columns,
    rowCount: dataRows.length,
    previewRowCount: previewRows.length,
    truncated,
    rows: previewRows,
  });
}

function parseJsonHandler(args: Record<string, unknown>): string {
  const json = stringArg(args.json, '"json"', JSON_MAX_INPUT);
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new Error(`The JSON is invalid: ${(error as Error).message}`);
  }
  const compact = JSON.stringify(parsed) ?? "null";
  const type = Array.isArray(parsed) ? "array" : parsed === null ? "null" : typeof parsed;
  const summary = Array.isArray(parsed)
    ? { length: parsed.length }
    : isPlainRecord(parsed)
      ? { keys: Object.keys(parsed) }
      : { scalar: parsed };
  const bounded = compact.length > JSON_MAX_OUTPUT;
  return JSON.stringify({
    ok: true,
    type,
    summary,
    truncated: bounded,
    compact: bounded ? `${compact.slice(0, JSON_MAX_OUTPUT)}…` : compact,
  });
}

/** A conservative ReDoS guard: a quantified group whose body is itself quantified. */
function looksCatastrophic(pattern: string): boolean {
  return (
    /\((?:\\.|[^()\\])*(?:[+*]|\{\d+(?:,\d*)?\})(?:\\.|[^()\\])*\)(?:[+*]|\{\d+,?\d*\})/.test(pattern) ||
    /(?:[+*]|\{\d+,?\d*\})\s*(?:[+*]|\{\d+,?\d*\})/.test(pattern)
  );
}

function extractRegexHandler(args: Record<string, unknown>): string {
  const text = stringArg(args.text, '"text"', REGEX_MAX_TEXT);
  const pattern = stringArg(args.pattern, '"pattern"', REGEX_MAX_PATTERN);
  if (looksCatastrophic(pattern)) {
    throw new Error("The regex pattern is refused as potentially catastrophic (nested or repeated quantifiers). Simplify it.");
  }
  const rawFlags = args.flags === undefined ? "g" : args.flags;
  if (typeof rawFlags !== "string" || !/^[gimsuy]*$/.test(rawFlags) || new Set(rawFlags).size !== rawFlags.length) {
    throw new Error('"flags" must be unique characters from g, i, m, s, u, y (default "g").');
  }
  const flags = rawFlags.includes("g") ? rawFlags : `${rawFlags}g`;
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, flags);
  } catch (error) {
    throw new Error(`The regex pattern is invalid: ${(error as Error).message}`);
  }
  const maxMatches = integerArg(args.maxMatches, '"maxMatches"', 1, REGEX_MAX_MATCHES, 20);
  const matches: { match: unknown; index: number; groups: unknown[] }[] = [];
  let truncated = false;
  for (const match of text.matchAll(regex)) {
    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }
    matches.push({
      match: boundedValueForModel(match[0]),
      index: match.index ?? 0,
      groups: match.slice(1).map((group) => (group === undefined ? null : boundedValueForModel(group))),
    });
  }
  return JSON.stringify({ ok: true, pattern, flags, matchCount: matches.length, truncated, matches });
}

function formatMarkdownTableHandler(args: Record<string, unknown>): string {
  const rawRows = args.rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) throw new Error('"rows" must be a non-empty array of row objects.');
  if (rawRows.length > MARKDOWN_MAX_ROWS) {
    throw new Error(`"rows" has ${rawRows.length} rows; this Tool formats at most ${MARKDOWN_MAX_ROWS}.`);
  }
  let columns: string[];
  if (args.columns !== undefined) {
    if (!Array.isArray(args.columns) || args.columns.some((entry) => typeof entry !== "string" || entry.trim() === "")) {
      throw new Error('"columns" must be an array of non-empty column names.');
    }
    columns = (args.columns as string[]).map((entry) => entry.trim());
  } else {
    const names = new Set<string>();
    for (const [index, entry] of rawRows.entries()) {
      if (!isPlainRecord(entry)) throw new Error(`rows row ${index + 1} must be an object.`);
      for (const name of Object.keys(entry)) names.add(name);
    }
    columns = [...names];
  }
  if (columns.length === 0) throw new Error("The rows have no columns.");
  if (columns.length > MARKDOWN_MAX_COLUMNS) {
    throw new Error(`The table has ${columns.length} columns; this Tool formats at most ${MARKDOWN_MAX_COLUMNS}.`);
  }
  const cellText = (value: unknown): string => {
    const text = value === undefined || value === null ? "" : String(value);
    return boundedText(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  };
  const lines = [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...rawRows.map((entry) => {
      const cells = columns.map((column) => (isPlainRecord(entry) ? entry[column] : ""));
      return `| ${cells.map((cell) => cellText(cell)).join(" | ")} |`;
    }),
  ];
  return lines.join("\n");
}

/** `data-extraction`: deterministic CSV/JSON parsing, safe regex extraction and Markdown tables. */
export const dataExtractionSkill: SkillPackage = {
  name: "data-extraction",
  version: "1.0.0",
  description: "Deterministic CSV/JSON parsing, bounded regex extraction and Markdown-table formatting for pasted data.",
  instructions:
    "Use these Tools to process data the examinee pastes instead of guessing at it: parse_csv and parse_json turn raw"
    + " text into a compact structure, extract_regex pulls matching values safely (bounded pattern/text/matches; invalid"
    + " or potentially catastrophic patterns are refused), and format_markdown_table turns rows into a readable table."
    + " Results are deterministic and bounded with an explicit truncated notice; malformed input is refused with a"
    + " model-visible reason.",
  tools: [
    {
      name: "parse_csv",
      description:
        "Parse CSV/TSV text into columns and up to 50 preview rows. Handles quoted fields and doubled quotes; the row"
        + " count is reported even when the preview is bounded.",
      parameters: {
        type: "object",
        properties: {
          csv: { type: "string", description: "The CSV text (at most 50,000 characters)." },
          delimiter: { type: "string", description: 'A single delimiter character (default ","; use "\\t" for TSV).' },
          hasHeader: { type: "boolean", description: "Whether the first record is the header row (default true)." },
        },
        required: ["csv"],
        additionalProperties: false,
      },
    },
    {
      name: "parse_json",
      description:
        "Parse JSON text and return a compact structure with its type, a summary (array length or top-level keys) and"
        + " the compact JSON, bounded to 8,000 characters with a truncated notice.",
      parameters: {
        type: "object",
        properties: {
          json: { type: "string", description: "The JSON text (at most 50,000 characters)." },
        },
        required: ["json"],
        additionalProperties: false,
      },
    },
    {
      name: "extract_regex",
      description:
        "Extract bounded regex matches with their offsets and capture groups. Invalid patterns and potentially"
        + " catastrophic nested-quantifier patterns are refused; text, pattern and match count are bounded.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "The text to search (at most 20,000 characters)." },
          pattern: { type: "string", description: "The regular-expression source (at most 200 characters)." },
          flags: { type: "string", description: 'Optional flags from g, i, m, s, u, y (default "g").' },
          maxMatches: { type: "integer", description: "Maximum matches to return, 1–50 (default 20)." },
        },
        required: ["text", "pattern"],
        additionalProperties: false,
      },
    },
    {
      name: "format_markdown_table",
      description:
        "Format rows (objects or arrays) as a Markdown table, bounded to 50 rows and 20 columns; useful for a deliverable.",
      parameters: {
        type: "object",
        properties: {
          rows: {
            type: "array",
            items: { type: "object" },
            description: "The rows to format: objects keyed by column name.",
          },
          columns: {
            type: "array",
            items: { type: "string" },
            description: "Optional column order; omitted uses the first-seen keys.",
          },
        },
        required: ["rows"],
        additionalProperties: false,
      },
    },
  ],
  behaviourSources: [
    `CSV_MAX_INPUT=${CSV_MAX_INPUT}`,
    `CSV_MAX_PREVIEW_ROWS=${CSV_MAX_PREVIEW_ROWS}`,
    `JSON_MAX_INPUT=${JSON_MAX_INPUT}`,
    `JSON_MAX_OUTPUT=${JSON_MAX_OUTPUT}`,
    `REGEX_MAX_TEXT=${REGEX_MAX_TEXT}`,
    `REGEX_MAX_PATTERN=${REGEX_MAX_PATTERN}`,
    `REGEX_MAX_MATCHES=${REGEX_MAX_MATCHES}`,
    `MARKDOWN_MAX_ROWS=${MARKDOWN_MAX_ROWS}`,
    `MARKDOWN_MAX_COLUMNS=${MARKDOWN_MAX_COLUMNS}`,
    integerArg,
    stringArg,
    boundedText,
    boundedValueForModel,
    isPlainRecord,
    looksCatastrophic,
  ],
  handlers: {
    parse_csv: parseCsvHandler,
    parse_json: parseJsonHandler,
    extract_regex: extractRegexHandler,
    format_markdown_table: formatMarkdownTableHandler,
  },
};

/** Every Skill this build registers. Tool names are unique across packages. */
export const SKILL_PACKAGES: readonly SkillPackage[] = [
  policyReferenceSkill,
  renewalMathSkill,
  tableAnalysisSkill,
  businessDatesSkill,
  dataExtractionSkill,
  webResearchSkill,
];
