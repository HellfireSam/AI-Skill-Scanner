/**
 * The read-only cost report loader (ADR-0034, ticket #38).
 *
 * Reporting only: no caps, alerts or gateway. Kept out of `cost.ts` so the pure
 * aggregation and the price/cost computation stay free of any database import.
 */

import { aggregateCostReport, reportCurrency, type CostReport } from "./cost";
import { listUsageRecords } from "./repository";

/** Builds the Organization-scoped cost report from the immutable usage rows. */
export async function buildCostReport(organizationId: number): Promise<CostReport> {
  const facts = await listUsageRecords(organizationId);
  return aggregateCostReport(facts, reportCurrency(facts));
}

/** Formats an amount for display (USD cents precision where needed). */
export function formatCost(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: amount > 0 && amount < 0.01 ? 4 : 2,
      maximumFractionDigits: amount > 0 && amount < 0.01 ? 4 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(4)} ${currency}`;
  }
}
