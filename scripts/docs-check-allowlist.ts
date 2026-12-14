/**
 * Baseline allowlist for the docs-truth gate.
 *
 * Deliberately empty: the gate runs against the whole live corpus with no
 * exceptions. ADR bodies, research notes, `docs/history/` and the design-stream
 * review records under `docs/review/` are exempt from the current-claim rules in
 * code, because they may cite what was true when they were written; everything
 * else must be current. If a live document genuinely needs a waiver, add a
 * precise `{ rule, file, match, reason }` entry here — and remove it when the
 * claim is corrected, because a stale entry fails the check.
 */

export interface AllowlistEntry {
  rule: "links" | "ref-line" | "adr-status" | "retired-token" | "seed-count";
  /** Repository-relative markdown file the violation is in. */
  file: string;
  /** Optional substring of the detail; omit to waive the whole rule for the file. */
  match?: string;
  reason: string;
}

export const ALLOWLIST: AllowlistEntry[] = [];
