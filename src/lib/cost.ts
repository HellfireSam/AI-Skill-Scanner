/**
 * Cost snapshots and the read-only usage/cost report (Phase 5, ADR-0034, #38).
 *
 * Every usage event writes one immutable `usage_records` row with the catalog
 * price in force at that moment and the computed cost (provider-reported cost
 * wins when the Provider returns one). Totals are denormalised onto the Turn and
 * Attempt so a dashboard aggregates without replaying evidence, and a later price
 * change can never rewrite history.
 *
 * There are no caps, alerts or gateway enforcement: this module and the views over
 * it report only.
 */

import { getJudgeModelId, getLlmConfig } from "./env";
import { findCatalogModel, resolveProviderCatalog } from "./provider/catalog";
import type { ModelPricing } from "./provider/catalog";
import type { ProviderReportedCost, TokenUsage } from "./types";

/**
 * Where a usage event came from. `egress` is the governed network activity
 * (ADR-0037, #54): one row per external search/fetch call, zero tokens and the
 * configured per-call price.
 */
export type UsageActivity = "agent" | "judge" | "screening" | "extraction" | "egress";

export const USAGE_ACTIVITIES: UsageActivity[] = ["agent", "judge", "screening", "extraction", "egress"];

export const USAGE_ACTIVITY_LABELS: Record<UsageActivity, string> = {
  agent: "Agent Under Test",
  judge: "Judge",
  screening: "Screening",
  extraction: "Extraction",
  egress: "Network egress",
};

/** The catalog price in force at the moment a usage event was recorded. */
export interface CostSnapshot {
  currency: string;
  amount: number;
  /** `provider` when the Provider reported the cost, else the catalog price. */
  source: "provider" | "pricing";
  /** The catalog price used, or null when the Model had no price. */
  pricing: ModelPricing | null;
  providerReported: ProviderReportedCost | null;
}

/** The denormalised totals a Turn/Attempt stores (ADR-0034). */
export interface UsageTotals {
  tokensTotal: number;
  costAmount: number;
  costCurrency: string;
}

export const ZERO_USAGE_TOTALS: UsageTotals = { tokensTotal: 0, costAmount: 0, costCurrency: "USD" };

function roundCost(value: number): number {
  // Sub-cent precision: keep six decimals so aggregation over many calls does not
  // drift visibly and stored amounts stay readable.
  return Math.round(value * 1_000_000) / 1_000_000;
}

function catalogModelId(configured: string): string {
  try {
    return findCatalogModel(resolveProviderCatalog(), configured)?.id ?? configured;
  } catch {
    return configured;
  }
}

/**
 * The catalog Model id the **v2** (Open-Ended) judge runs: the harness Model, so
 * stored Open-Ended certificates and G2 parity do not move when the Conversation
 * judge Model is separated (ADR-0036).
 */
export function judgeUsageModelId(): string {
  return catalogModelId(getLlmConfig().model);
}

/**
 * The catalog Model id the **v3** (Conversation) judge runs: the dedicated
 * `JUDGE_MODEL` when configured, else the harness Model (ADR-0036, #57). Judge
 * usage and cost are attributed to it, so the report separates generation from
 * assessment.
 */
export function conversationJudgeUsageModelId(): string {
  return catalogModelId(getJudgeModelId());
}

/** The deployment's reporting currency (the first catalog Model's currency, else USD). */
export function catalogCostCurrency(): string {
  try {
    return resolveProviderCatalog().models[0]?.pricing.currency ?? "USD";
  } catch {
    return "USD";
  }
}

/** The catalog price for a Model id, or null when it is not declared/priced. */
export function priceForModel(modelId: string | null): ModelPricing | null {
  if (!modelId) return null;
  try {
    return findCatalogModel(resolveProviderCatalog(), modelId)?.pricing ?? null;
  } catch {
    return null;
  }
}

/**
 * Computes the immutable cost snapshot for one usage event. Provider-reported
 * cost wins (user story 28); otherwise the catalog price is applied to the token
 * counts. An unpriced/unknown Model records a zero cost rather than failing a
 * Session, and the zero is visible with `pricing: null`.
 */
export function computeCostSnapshot(args: {
  modelId: string | null;
  tokens: TokenUsage;
  providerReported?: ProviderReportedCost | null;
}): CostSnapshot {
  const pricing = priceForModel(args.modelId);
  if (args.providerReported) {
    return {
      currency: args.providerReported.currency,
      amount: roundCost(args.providerReported.amount),
      source: "provider",
      pricing,
      providerReported: args.providerReported,
    };
  }
  if (!pricing) {
    return { currency: "USD", amount: 0, source: "pricing", pricing: null, providerReported: null };
  }
  const amount =
    (args.tokens.input ?? 0) * pricing.inputPerToken + (args.tokens.output ?? 0) * pricing.outputPerToken;
  return {
    currency: pricing.currency,
    amount: roundCost(amount),
    source: "pricing",
    pricing,
    providerReported: null,
  };
}

/**
 * The immutable cost snapshot for one governed network call (ADR-0037, #54).
 * There is no catalog token price for a search API, so the deployment's
 * configured per-call price is the price in force, denominated in the deployment's
 * catalog cost currency (USD by default); 0 means unpriced while the call is still
 * counted. Storing it on the usage row means a later
 * price change never rewrites history.
 */
export function computeEgressCostSnapshot(priceMicroUsdPerCall: number, currency = "USD"): CostSnapshot {
  return {
    currency,
    amount: roundCost(Math.max(0, priceMicroUsdPerCall) / 1_000_000),
    source: "pricing",
    pricing: null,
    providerReported: null,
  };
}

/**
 * Adds one usage event's tokens and cost to running totals. The first recorded
 * usage sets the currency label; a later different currency is not converted (the
 * cost report names and excludes it), so the label always describes the sum.
 */
export function addUsageTotals(totals: UsageTotals, tokens: TokenUsage, snapshot: CostSnapshot): UsageTotals {
  const empty = totals.tokensTotal === 0 && totals.costAmount === 0;
  return {
    tokensTotal: totals.tokensTotal + (tokens.total ?? 0),
    costAmount: roundCost(totals.costAmount + snapshot.amount),
    costCurrency: empty ? snapshot.currency : totals.costCurrency,
  };
}

/** Combines per-Turn totals into an Attempt total, keeping the first real currency. */
export function sumUsageTotals(items: readonly UsageTotals[]): UsageTotals {
  const reduced = items.reduce<UsageTotals>(
    (sum, item) => ({
      tokensTotal: sum.tokensTotal + item.tokensTotal,
      costAmount: roundCost(sum.costAmount + item.costAmount),
      costCurrency: sum.costCurrency,
    }),
    { ...ZERO_USAGE_TOTALS },
  );
  const currency = items.find((item) => item.tokensTotal > 0 || item.costAmount !== 0)?.costCurrency;
  return currency === undefined ? reduced : { ...reduced, costCurrency: currency };
}

/** One usage row as read back for a dashboard (joined to its Question/Function). */
export interface UsageRecordFact {
  sessionId: number;
  questionId: number;
  questionKey: string;
  questionTitle: string;
  functionSlug: string;
  functionName: string;
  employeeId: number | null;
  employeeName: string | null;
  turnId: number | null;
  attemptId: number | null;
  activity: UsageActivity;
  modelId: string | null;
  tokensInput: number;
  tokensOutput: number;
  tokensTotal: number;
  costAmount: number;
  costCurrency: string;
  costSource: "provider" | "pricing";
  durationMs: number | null;
  createdAt: string;
  origin: "examinee" | "preview";
}

export interface CostActivityTotal {
  tokens: number;
  cost: number;
}

export interface CostBreakdownRow {
  key: string;
  label: string;
  detail: string | null;
  tokens: number;
  cost: number;
  activities: Record<UsageActivity, CostActivityTotal>;
}

export interface CostReport {
  /** The currency totals are reported in (the deployment catalog's currency). */
  currency: string;
  totals: CostBreakdownRow;
  byQuestion: CostBreakdownRow[];
  byFunction: CostBreakdownRow[];
  byEmployee: CostBreakdownRow[];
  byDay: CostBreakdownRow[];
  /** Usage rows from Preview Sessions, excluded from every analytic total. */
  previewRecordsExcluded: number;
  /** Rows in another currency, excluded from the totals rather than converted. */
  otherCurrencyRecords: number;
  notes: string[];
}

function emptyActivities(): Record<UsageActivity, CostActivityTotal> {
  return Object.fromEntries(USAGE_ACTIVITIES.map((activity) => [activity, { tokens: 0, cost: 0 }])) as Record<
    UsageActivity,
    CostActivityTotal
  >;
}

function addRow(
  rows: Map<string, CostBreakdownRow>,
  key: string,
  label: string,
  detail: string | null,
  fact: UsageRecordFact,
): void {
  const row =
    rows.get(key) ??
    ({
      key,
      label,
      detail,
      tokens: 0,
      cost: 0,
      activities: emptyActivities(),
    } satisfies CostBreakdownRow);
  row.tokens += fact.tokensTotal;
  row.cost += fact.costAmount;
  row.activities[fact.activity].tokens += fact.tokensTotal;
  row.activities[fact.activity].cost += fact.costAmount;
  rows.set(key, row);
}

function sortedRows(rows: Map<string, CostBreakdownRow>): CostBreakdownRow[] {
  return [...rows.values()]
    .map((row) => ({ ...row, cost: roundCost(row.cost) }))
    .sort((left, right) => right.cost - left.cost || left.label.localeCompare(right.label));
}

/**
 * Aggregates usage facts into the read-only report: totals and breakdowns by
 * Question, Function, employee and day, each split by activity. Preview Sessions
 * are excluded from every figure. Pure so the suite can prove the aggregation
 * without a database.
 */
export function aggregateCostReport(facts: readonly UsageRecordFact[], currency: string): CostReport {
  const byQuestion = new Map<string, CostBreakdownRow>();
  const byFunction = new Map<string, CostBreakdownRow>();
  const byEmployee = new Map<string, CostBreakdownRow>();
  const byDay = new Map<string, CostBreakdownRow>();
  const totals: CostBreakdownRow = {
    key: "total",
    label: "Total",
    detail: null,
    tokens: 0,
    cost: 0,
    activities: emptyActivities(),
  };
  let previewRecordsExcluded = 0;
  let otherCurrencyRecords = 0;
  for (const fact of facts) {
    if (fact.origin === "preview") {
      previewRecordsExcluded += 1;
      continue;
    }
    if (fact.costCurrency !== currency) {
      otherCurrencyRecords += 1;
      continue;
    }
    addRow(byQuestion, `question:${fact.questionId}`, fact.questionTitle, fact.questionKey, fact);
    addRow(byFunction, `function:${fact.functionSlug}`, fact.functionName, fact.functionSlug, fact);
    addRow(byEmployee, `employee:${fact.employeeId ?? "none"}`, fact.employeeName ?? "Unattributed", null, fact);
    addRow(byDay, `day:${fact.createdAt.slice(0, 10)}`, fact.createdAt.slice(0, 10), null, fact);
    totals.tokens += fact.tokensTotal;
    totals.cost += fact.costAmount;
    totals.activities[fact.activity].tokens += fact.tokensTotal;
    totals.activities[fact.activity].cost += fact.costAmount;
  }
  totals.cost = roundCost(totals.cost);
  const notes = [
    "Read-only reporting: there are no budget caps, threshold alerts or gateway enforcement.",
    "Cost uses provider-reported cost when available, else the catalog price in force when the usage was recorded; price changes never rewrite history.",
    "Preview Sessions are excluded from every total.",
    "Network egress calls carry zero tokens and the deployment's configured per-call price in force when the call was recorded.",
  ];
  if (otherCurrencyRecords > 0) {
    notes.push(
      `${otherCurrencyRecords} usage record${otherCurrencyRecords === 1 ? "" : "s"} in another currency were not converted and are excluded from the ${currency} totals.`,
    );
  }
  return {
    currency,
    totals: { ...totals, activities: { ...totals.activities } },
    byQuestion: sortedRows(byQuestion),
    byFunction: sortedRows(byFunction),
    byEmployee: sortedRows(byEmployee),
    byDay: sortedRows(byDay).sort((left, right) => (left.label < right.label ? -1 : 1)),
    previewRecordsExcluded,
    otherCurrencyRecords,
    notes,
  };
}

/** The report's primary currency: the catalog's declared currency, else USD. */
export function reportCurrency(facts: readonly UsageRecordFact[]): string {
  for (const fact of facts) {
    if (fact.origin !== "preview" && fact.costCurrency) return fact.costCurrency;
  }
  try {
    const catalog = resolveProviderCatalog();
    return catalog.models[0]?.pricing.currency ?? "USD";
  } catch {
    return "USD";
  }
}
