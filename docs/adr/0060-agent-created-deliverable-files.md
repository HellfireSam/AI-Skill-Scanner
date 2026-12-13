# ADR-0060: Agent-created deliverable files

**Status:** accepted (13 December 2026; UIUX ticket T-R1-273, implementation #324). Spec:
[docs/specs/agent-created-deliverable-files.md](../specs/agent-created-deliverable-files.md)
(accepted). Amends [ADR-0032](0032-files-out-tool-loop-and-builders.md) (the Files Out
Tool's format set and its deliverable role) and reuses the per-Attempt Artifact and
extraction pipeline ([ADR-0031](0031-file-capability-enforcement-and-turn-inputs.md),
[ADR-0028](0028-material-items-assets-and-pinning.md)).

## Context

The Files Out Capability shipped as a Conversation-only permission: with it enabled the
Agent could call the deterministic `create_document` Tool, whose generated Artifacts were
composed into the Conversation Submission and judged with it. The T-R1-273 review asked
for the same idea as a **per-Question, explicitly bounded capability**: the agent may
create files as part of the deliverable, but only the formats the author allows. The
accepted spec names CSV, TXT, MD and XLSX (an extensible list; executables never), and
makes the created files ordinary deliverables assessed with the Submission. The session
UI that shows created files to the examinee is explicitly a separate UIUX ticket.

## Decision

1. **One authored capability.** A weighted Question's configuration stores
   `fileCreation: { enabled, formats }`. It defaults to off with no formats; when enabled
   it needs a non-empty subset of **CSV / TXT / MD / XLSX**. Multiple choice has no agent
   and no capability. The policy enters the configuration fingerprint only when enabled,
   so a legacy configuration hashes exactly as it did before.
2. **The capability is the only format authority.** The runtime offers the
   deterministic `create_document` Tool to the Single prompt and Conversation agent,
   bounded to the authored formats (the Tool's schema enum and the executor both refuse a
   disallowed format, not merely the UI) and to the Question's Limits: a created file may
   not exceed `maxFileBytes`, and one Turn may create at most `maxFilesPerTurn` files.
   The shipped Files Out Capability still drives the older Conversation-only path until
   it is retired; the two do not widen each other.
3. **Created files are deliverable artifacts.** Each successful Tool write stages one
   immutable Session Artifact through the same scan/extract/content-address pipeline as an
   upload, recorded in the Turn transaction with its Tool-call provenance. A Conversation
   Submission continues to be composed from the final reply plus every generated Artifact
   on the Active Path; a Single prompt's judge receives each created file's extracted text
   appended under a `--- File: <name> (<mime>) ---` header as part of the deliverable it
   scores.
4. **Bounded by the existing limits.** The per-file byte cap and the per-Turn file count
   come from the Question's Limits; no new numbers are introduced. The files are part of
   the frozen Attempt evidence and survive projection rebuilds like any other Artifact.
5. **The session surface is a separate decision.** The transcript/file-card display of
   created files before submission is not designed here; a follow-up UIUX ticket covers it.
   The Session report already lists the Artifacts and their extracted content.

## Consequences

- Authors configure the capability on the Agent configuration surface of both weighted
  types; exported configuration carries the policy and an import restores it.
- The single-prompt judge payload is unchanged in shape: the created files travel as text
  inside the deliverable, so the protocol v2 worker needs no version bump.
- The legacy Files Out Capability and the new capability coexist for now; removing the old
  Conversation-only surface is a later cleanup once every Question authors the bounded
  capability.
- Session UI ticket #335 shows created files to the examinee; it does not change this
  storage or assessor contract.
