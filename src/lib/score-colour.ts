/**
 * One colour rule for a 0–100 score, shared by every scoring surface.
 *
 * Colour is never the only signal — the state word always accompanies it — and
 * it stays inside the design system's roles: success green marks a full-marks
 * (Advanced-band) result, plain ink marks everything still in progress, and the
 * stronger hairline marks a score that does not exist. Orange is deliberately
 * absent: it has exactly four jobs and a score is none of them.
 */

import { bandOf } from "./scoring";

export function scoreColor(score: number | null): string {
  if (score === null) return "var(--line-strong)";
  return bandOf(score) === "Advanced" ? "var(--success)" : "var(--ink)";
}
