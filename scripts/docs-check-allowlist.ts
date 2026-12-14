/**
 * Baseline allowlist for the docs-truth gate.
 *
 * The gate runs against the whole live corpus. ADR bodies, research notes and
 * `docs/history/` are exempt from the current-claim rules in code, because
 * history may cite what was true when it was written; everything else must be
 * current. If a live document genuinely needs a waiver, add a precise
 * `{ rule, file, match, reason }` entry here — and remove it when the claim is
 * corrected, because a stale entry fails the check.
 *
 * The only current entries are design-stream review notes that record the
 * pre-walkthrough state and therefore still cite the two static demo modules the
 * employee walkthrough removed (#344/#345). They are not product documentation.
 */

export interface AllowlistEntry {
  rule: "links" | "ref-line" | "adr-status" | "retired-token" | "seed-count";
  /** Repository-relative markdown file the violation is in. */
  file: string;
  /** Optional substring of the detail; omit to waive the whole rule for the file. */
  match?: string;
  reason: string;
}

export const ALLOWLIST: AllowlistEntry[] = [
  {
    rule: "ref-line",
    file: "docs/review/handoffs/2026-12-14-src-gap-inventory.md",
    match: "src/components/employee-home/demo-data.ts",
    reason: "pre-walkthrough gap inventory cites the static demo module removed by #345",
  },
  {
    rule: "ref-line",
    file: "docs/review/handoffs/2026-12-14-src-gap-inventory.md",
    match: "src/components/employee-result/demo-data.ts",
    reason: "pre-walkthrough gap inventory cites the static demo module removed by #344",
  },
  {
    rule: "ref-line",
    file: "docs/review/tickets/T-20261211-001/notes.md",
    match: "src/components/employee-home/demo-data.ts",
    reason: "historical ticket note records the home as shipped before the walkthrough removed the demo module",
  },
];
