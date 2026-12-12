/**
 * Baseline allowlist for the docs-truth gate.
 *
 * Each entry records a violation the corpus currently carries, with the reason it
 * is tolerated. History (ADR bodies, research notes, `docs/history/`) is exempt
 * from the current-claim rules in code; this list is for live documents that have
 * not been corrected yet. It is meant to shrink: `npm run docs:check` fails on a
 * stale entry, so a fixed claim's waiver cannot linger.
 *
 * Introduced by #311 with the ~100 violations the long-standing corpus carried.
 * #312 removes the entries for the archived history documents and the rewritten
 * README; #313 fixes the rest and empties this list down to genuinely historical
 * material.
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
  { rule: "retired-token", file: ".impeccable/surfaces/admin-dashboard.md", reason: "design-tool surface brief (planning artefact), not the shipped documentation; revisited with the Phase 4 design archive" },
  { rule: "seed-count", file: ".impeccable/surfaces/admin-dashboard.md", reason: "design-tool surface brief (planning artefact), not the shipped documentation; revisited with the Phase 4 design archive" },
  { rule: "retired-token", file: "CONTEXT.md", reason: "live doc still carries this retired fact; corrected in #313" },
  { rule: "retired-token", file: "DESIGN.md", reason: "live doc still carries this retired fact; corrected in #313" },
  { rule: "retired-token", file: "README.md", reason: "release-narrative paragraph; replaced by the entry-point rewrite in #312" },
  { rule: "ref-line", file: "docs/adr/0036-conversation-assessment-instrument.md", reason: "historical ADR body cites the pre-v4 protocol file; corrected in #313 without deleting the decision record" },
  { rule: "retired-token", file: "docs/architecture-session-engine.md", reason: "live doc still carries this retired fact; corrected in #313" },
  { rule: "retired-token", file: "docs/conversation-scoring-rubric.md", reason: "live doc still carries this retired fact; corrected in #313" },
  { rule: "retired-token", file: "docs/implementation-plan.md", reason: "historical plan narrative; archived as docs/history in #312" },
  { rule: "seed-count", file: "docs/implementation-plan.md", reason: "historical plan narrative; archived as docs/history in #312" },
  { rule: "retired-token", file: "docs/pipeline-contract.md", reason: "live doc still carries this retired fact; corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/README.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/file-work-conversations.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/finance-gross-margin-bridge-workbook.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/finance-meridian-renewal-negotiation.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/it-aurora-incident-postmortem.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/it-prompt-reconciliation-techniques.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/operations-customer-fix-priority.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/operations-fix-prioritisation-evidence.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/operations-harbor-supplier-replan.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-bank/sales-kestrel-save-plan.md", reason: "item-design prose still names the retired instrument model; the fields themselves are generated and the prose is corrected in #313" },
  { rule: "retired-token", file: "docs/question-config/conversation-question-config.md", reason: "live doc still carries this retired fact; corrected in #313" },
  { rule: "ref-line", file: "docs/review/SOURCE-CAPTURE.md", reason: "review-process example reference; corrected in #313" },
  { rule: "ref-line", file: "docs/review/WORKFLOW.md", reason: "review-process example reference; corrected in #313" },
  { rule: "ref-line", file: "docs/review/tickets/T-R1-271/notes.md", reason: "review-process example reference; corrected in #313" },
  { rule: "ref-line", file: "docs/review/tickets/T-R1-273/notes.md", reason: "review-process example reference; corrected in #313" },
  { rule: "ref-line", file: "docs/tech-stack-walkthrough.md", reason: "historical onboarding walkthrough with deleted-route citations; archived as docs/history in #312" },
  { rule: "retired-token", file: "docs/tech-stack-walkthrough.md", reason: "historical onboarding walkthrough with deleted-route citations; archived as docs/history in #312" },
  { rule: "retired-token", file: "docs/testing.md", reason: "live doc still carries this retired fact; corrected in #313" },
];
