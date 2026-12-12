# Agent-created deliverable files

**Status:** **accepted** · 12 December 2026 · related UIUX ticket **T-R1-273** (Question
configuration — three config views with materials, guardrails and system prompts). Accepted with
the round-9 confirmation of T-R1-273; the session-UI surface remains a separate UIUX ticket, and
the durable decision moves to an ADR when the behaviour ships.

## Decision

A Question can declare that its Agent may **create files as part of the deliverable**, and which
formats it may create. Created files are ordinary deliverables: they are attached to the
submission and assessed with it.

- **Per-Question capability.** The Question configuration stores:
  - `fileCreation.enabled` — default **off**;
  - `fileCreation.formats` — a subset of `csv`, `txt`, `md`, `xlsx` (no other formats; the list is
    extensible later, executables never).
  The capability is authored on the Agent configuration alongside the model, system prompt and
  limits. Conversation and Single prompt can both have it; Multiple choice has no agent and no
  capability.
- **Created files are deliverable artifacts.** They are stored as immutable Session assets
  (same asset/scanning pipeline as Material uploads), attached to the Attempt/Submission, and
  included in the deliverable the assessor evaluates. The assessor sees each file's extracted text
  (and image parts only if images were ever added to the capability; not in this wave).
- **The capability is the only way the agent writes files.** With it off, the agent returns text
  only and the deliverable is the final reply. With it on, the allowed formats bound the tool; an
  attempt to write a disallowed type is refused by the runtime, not just hidden in the UI.
- **Session UI consequence (separate ticket).** The examinee must be able to see that the agent can
  create files and to see the files it created: the session transcript shows created files as file
  cards, and the deliverable/submission surface lists them before submission. This is a
  **session-UI gap** not designed in T-R1-273; it needs its own UIUX ticket once this spec is
  accepted.
- **Report consequence.** The Session report and the deliverable view list the created files and
  their extracted content, like examinee-uploaded files.

## Why

- Many AI-fluency tasks end in a real artifact (a cleaned spreadsheet, a markdown brief, a CSV
  export); scoring only the chat reply under-measures the work.
- Reusing the existing asset/extraction pipeline keeps scanning, provenance, disclosure and the
  assessor's text-only contract intact.
- A per-Question capability (rather than a global toggle) lets an Assessment include questions where
  file output is the point and questions where it is irrelevant.

## Constraints

- Formats are limited to CSV/TXT/MD/XLSX for this wave. An allowed format is a property of the
  Question; the agent cannot widen it.
- Created files are immutable once written by a Turn; a later Turn may create another file.
- File count and size are bounded by the Question's Limits (files per Submission / max file bytes);
  the existing scanning and content-hash pipeline applies.
- Created files are part of the Attempt snapshot: validation replays and historical Attempts keep
  the files they ran with. A capability change creates a new configuration version.
- No overwrite of an existing Material or a previously created file; names are unique within the
  Submission.

## Alternatives rejected

- **Text-only agent output.** Simplest, but loses the artifact-shaped tasks this capability exists
  for.
- **Let the agent upload arbitrary files.** Executables/archives/unknown types widen the security
  surface and the extraction pipeline; the four-format subset is deliberate.
- **A global (platform) toggle instead of per-Question.** Makes every Question file-capable or none;
  the capability needs to match the task.
- **Deliverable file creation only at submission (structured final output).** Less realistic and
  hides the work from the session/repair loop the examinee is supposed to have.
- **Design the session UI inside this ticket.** T-R1-273 is the Question-config surface; the
  session UI is a separate decision.

## Implementation consequences / open questions

- **Agent tool protocol.** Tool/function calling vs a structured "write file" instruction; how the
  runtime validates the format, size and count on each write.
- **Where the files appear in the assessor payload.** Likely as extracted-text entries under the
  Deliverable evidence, alongside the final reply; decide whether each file is a rubric-field
  input or part of the submission's deliverable bundle.
- **Does the examinee get to remove a created file before submitting?** Proposed: no deletion, but
  the session shows them so the examinee can ask the agent to replace one.
- **Default caps.** Max created files and max total bytes per Attempt (proposed: reuse the
  Submission file limits, no new numbers).
- **Report/disclosure copy.** How the report names generated files vs examinee-uploaded ones; mark
  them as agent-generated.
- **Validation/replay.** Replay includes the reference files; a fixture change is a new version.
- **Session UI ticket.** Once accepted, raise the session-surface UIUX ticket(s) that show the
  capability and the created files before submission.
