# ADR-0022: Conversation authoring, admin preview of not-ready Questions, and stored replay expectations

**Status:** accepted (Phase 3, tickets #17, #20)
**Amended by:** [ADR-0045](0045-conversation-confirm-and-submit.md) — the stored replay expectations no longer include a declared Submission (#145); Validation judges the replayed final Agent reply and its generated Artifacts, composed from the Active Path.
**Complements:** ADR-0004 (Ready derives from a stored Validation), ADR-0011 (Conversation type and deferred scoring), ADR-0013 (developer-owned Harness Profile), ADR-0020 (Conversation Turn tree, SSE and evidence).

## Context

The Conversation engine and SSE API landed in #16 with a seeded Question, but three authoring/readiness gaps remained before an admin could use the type: the Config View could not author a Conversation shell or its Capabilities; the read-only Harness Profile and Golden Script were only surfaced for Open-Ended Questions; and a Conversation whose Validation went stale had no admin path to preview while fixing it. The Golden Script replay already produced a certificate, but the certificate did not record the **declared expectations** it checked, so the evidence behind Ready was weaker than ADR-0004 requires. The chat surface (#17) also needed a client view contract that survives reconnects without corrupting the transcript.

## Decision

**Authoring is admin-owned; developer material is not.** A Conversation shell is created from the Question form with statement, **Materials**, desired answer, time limit, Capabilities and Attempt Policy. Materials are stored on `questions.materials`, folded into the config hash, and are the live content supplied to the Agent Under Test on every Turn; the developer Test Case input remains the validation/fallback case for seeded or pre-#20 Questions. Capabilities are normalised, stored in `questions.capabilities`, folded into the config hash and snapshotted on the Session. The Config View toggles branching (usable in the pilot) and exposes files-in/images-in/files-out/skills as explicit stored seams for later phases. The Harness Profile and Golden Script are shown read-only with a replay action; no admin surface edits `questions/<key>/`.

**Admin preview is allowed when developer material is structurally valid, even if Ready is false.** The Ready gate exists to protect employees from stale material, not to block an admin from exercising the real harness while repairing a Question. `startSession` permits `origin = preview` for a Conversation whose material gate passes (harness + Golden Script + supported template variables), while employee starts still require the full settled-Validation Ready gate. Preview Sessions remain flagged and never become Attempts (ADR-0014). If the material itself is invalid or missing, the Conversation strategy refuses to start, so a preview can never run a half-built harness silently.

**The replay certificate stores its expectations.** `validations.expectations_json` holds the Golden Script's declared expectations (completion within limits, required tool calls/Artifacts, Submission declared, no guardrail block) alongside the existing config hash, material hash, harness version, model string and per-Turn results. The admin-triggered replay remains a queued `validation.run` job; the offline seed uses the committed recorded replay fixture. Changing configuration, Capabilities, harness text/version, material or the provider model string still invalidates the certificate and drops Ready with the exact reason.

**The client transcript is a pure reducer with an Event watermark.** `conversation-transcript.ts` applies Session Events idempotently by `seq`, derives the active root-to-leaf path from the Turn tree exactly as the server does, and models streaming, reconnect, Submission draft and guardrail notices as explicit state. The surface reconnects the SSE stream from its last sequence number and closes it on a terminal Session, so duplicate or replayed Events cannot corrupt the view; unit tests (`test:transcript`) cover those transitions without a browser or database.

## Consequences

- Admins can fix a broken Conversation (config change, harness update, model drift) while previewing the real experience; employees remain blocked until the replay passes.
- The replay certificate is now explainable: the expectations that were checked are stored and rendered next to the per-Turn results and provenance hashes.
- Capability toggles participate in the config hash, so enabling branching or a future capability invalidates Ready until the Golden Script is replayed again.
- The chat surface is Event-granular (the turn reply lands as `model_response`); `model_request`/token deltas are not persisted, consistent with ADR-0020. The reducer already tolerates out-of-order duplicates by sequence and will accept transient token frames if token streaming is added later.
- `expectations_json` is nullable so Open-Ended certificates and pre-existing rows remain valid; nothing depends on it for the Ready comparison.
