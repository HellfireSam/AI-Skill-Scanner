# Question Configuration Console — implementation plan

Decision record: [ADR-0024](adr/0024-admin-owned-question-configuration.md), [ADR-0025](adr/0025-execution-validated-ready.md), [ADR-0026](adr/0026-db-backed-question-configuration.md), [ADR-0027](adr/0027-consolidated-question-configuration-console.md). Vocabulary: [CONTEXT.md](../CONTEXT.md). Surface rules: [DESIGN.md](../DESIGN.md) § Config Workbench.

## Status

**Authoring drafts and the client-safe contract (#355).** The pure configuration contract's client-safe half lives in `src/lib/question-configuration-contract.ts` — configuration normalisers, canonical configuration/Material forms and default builders, with approved Models and the default Model passed explicitly. `src/lib/question-configuration.ts` remains the server-facing facade: it supplies environment defaults, keeps SHA-256/fingerprint computation and re-exports the pure API. The pure draft modules own authoring: `src/lib/question-draft.ts` is the load → edit → validate → save/create payload round trip, authored signature and imported-configuration application; `src/lib/assessment-draft.ts` is the Assessment record ↔ draft mapping, PATCH payload, form validators and unsaved-draft preview gate, delegating the gate to the client-safe `src/lib/assessment-preview-gate.ts`. The workbench hook and tabs, New question and the Assessment builder are shells over those modules; `test:authoring-draft` covers their round trips and statically checks their import graph has no server-only dependency.

**Built (#27).** All three phases are implemented and tested. Phase 1: `OPERATOR_CONSOLE_ENABLED`, the read-only Configuration Register (`/admin/configuration`) and masked Platform record (`/admin/platform`) with read APIs, `test:operator-console` and G4 coverage. Phase 2: execution-validated Ready with the Reference Score per Test Case and a drift flag, removal of the full-marks and missing-Reference-Answer gates, the generic judging-engine fallback and the Reference Answer/Reference Conversation/execution-certificate vocabulary, covered by `test:validation` and `test:judge`. Phase 3: `question_configurations` immutable versions with actor, per-Organization `questions.key`, the pure contract (`src/lib/question-configuration.ts`) and service (`src/lib/configuration-service.ts`), byte-identical seed migration into version 1, database-resolved runtime, the four-tab workbench with `Save` / `Save & validate` (the Agent tab edits the Harness Profile in the database; the repository file is the seed source, ADR-0026; the Question tab also carries the per-Question screening policy, ADR-0033), history and rollback, Session/Attempt provenance and the Session report additions, covered by `test:configuration`, and the G5 journey (retargeted to the pilot cut by #170) drives the retained Conversation from the admin Preview Run through the Ready drop/restore validation to an employee Attempt and its Session report. Key decisions: [ADR-0024](adr/0024-admin-owned-question-configuration.md), [ADR-0025](adr/0025-execution-validated-ready.md), [ADR-0026](adr/0026-db-backed-question-configuration.md), [ADR-0027](adr/0027-consolidated-question-configuration-console.md).

## Outcome

**Current ownership (#395, ADR-0070).** Question authoring, validation, preview and config
export/import inside Assessments are an Organization Admin capability and are no longer gated by
`OPERATOR_CONSOLE_ENABLED`; that flag now gates only the operator surfaces (Platform, Usage & cost,
Configuration Register). Questions live inside exactly one owning Assessment. The operator-console
history below is retained as the original phase plan.

An Admin (the internal operator) configures every per-question setting in the web app: question shell, scoring, capabilities, Attempt Policy, the harness (an optional system prompt on Conversation and Single prompt, model, sampling, limits, budgets, agent identity), Single prompt Test Cases with Reference Answers, and the Conversation Reference Conversation. Changes are versioned, audited, fingerprinted and revalidated; no deploy is needed. Ready is an **execution certificate**: the instrument runs and every field is judged, and the Reference Answer's score is a suggestive baseline with a drift flag, not a pass line. A read-only consolidated page and a read-only Platform page sit beside the per-question workbench.

**Preserved invariants:** offline fixture replay needs no key or network; the Event log stays authoritative; tenant scoping stays in the repository layer; no arbitrary code execution; stored Attempt scores are never rewritten; Conversation Attempts are scored by the pinned instrument and shown behind the not-calibrated label; a Question with no rubric fields keeps its Attempts unscored and shown as **No score**.

## Phase 1 — Visibility

Read-only, no behaviour change, no migration.

- New admin route `/admin/configuration`: one register per Question (title, Function, type, readiness, effective model, harness summary, budgets, Test Case count, last validation state, Reference Answer score when available, configuration version/actor). Filter by Function and readiness; link to each Config View.
- New admin route `/admin/platform`: provider base URL, default agent model, model allowlist, judge model and effort, queue retries/timeouts, rate-limit window, storage backend, scanner mode, judge protocol version, console-flag status. Secrets render only as `configured` / `not configured`.
- Navigation entries for both pages.
- **Acceptance:** no write endpoint is called or added; every value is Organization-scoped; no secret value appears in HTML or in an API response; empty states explain what must exist; `npm run test:security` covers the new routes.

## Phase 2 — Execution-validated Ready

Behaviour change on the current material model; no storage migration.

- Replace the pass rule: a settled Validation passes when the replay completes and every Rubric Field returns a judgement without error. Remove the missing-Golden-Answer gate and the all-fields-100 rule.
- Record the Reference Answer's score per Test Case (Single prompt) on the certificate; display it with the previous score at the same fingerprint and a drift flag when it moves.
- Ready continues to require a settled Validation for the current fingerprint and still auto-invalidates on configuration, harness, model or reference-content changes.
- Naming: Reference Answer, Reference Conversation, execution certificate; update copy and certificate labels.
- Regenerate seeded certificates through the offline script; update the G2 parity oracle and affected tests.
- **Acceptance:** a low Reference Answer score does not block Ready; an execution or judge error does; a fingerprint change drops Ready; the drift flag appears on a moved score; the offline demo opens with valid certificates; docs and tests use the new vocabulary.

## Phase 3 — Database-backed configuration, editing and the workbench

The storage migration plus the authoring UI.

- **Schema:** harness configuration, Test Cases (label, input, Reference Answer, live-case flag), Reference Conversation (Turns + Submission; expectations derived), Materials, budgets, agent identity; immutable configuration versions with actor; per-Organization `questions.key` uniqueness.
- **Fingerprint:** `configHash` + harness hash + model id + version; auto-bump on save; Sessions and Attempts snapshot harness hash, effective prompt and live Test Case. Display metadata leaves the instrument fingerprint.
- **Runtime:** repository resolves effective configuration from the database; the Python judge worker falls back to the generic `judge_request` when no `judge.py` exists; the runtime stops reading `questions/`; an optional custom-judge directory remains documented.
- **Migration:** seed today's three Questions byte-identically so provider fixtures, G2 parity and the G5 acceptance replay still match; then remove the runtime directory dependency. Keep repository directories only as the custom-judge seam.
- **Governance:** configuration history with rollback (rollback creates a new version and requires revalidation); actor on every save and every Validation; operator console behind a deployment flag.
- **UI:** the tabbed workbench (Question, Assessment, Agent, Validation), single action bar (`Save`, `Save & validate`, archive/delete overflow), fixed instrument aside at `xl`, limits summary + Advanced disclosure, read-only provenance inside Validation; the consolidated page now shows effective configuration.
- **Acceptance:** a new Question can be created, configured, given a Test Case and Reference Answer, validated and taken with no `questions/<key>/` directory; every instrument edit drops Ready until `Save & validate`; rollback restores the previous configuration and revalidates; the Session report prints the configuration version, harness hash and live Test Case; fixtures, parity, engine and acceptance gates are green offline; secrets never render.

## Out of scope

A per-Organization operator capability (the deployment flag is the seam), a custom-judge authoring UI, editing Platform values in the app, Conversation scoring outside the Scoring tab's rubric/weights fields (the instrument itself is built per [ADR-0036](./adr/0036-conversation-assessment-instrument.md) and [conversation-scoring-rubric.md](./conversation-scoring-rubric.md)), and any change to the employee surface beyond the naming and certificate copy.

## Risks and their mitigations

| Risk | Mitigation |
|---|---|
| Fixture/parity drift from the seed migration | Land the seed byte-identical first; run `test:parity`, `test:engine` and the G5 journey before deleting the runtime directories |
| Readiness refactor regresses the gate | Phase 2 changes the pass rule on the old model first, so Ready's new meaning is tested before storage changes |
| Two sources of truth during migration | Repository material is removed from runtime in the same release that seeds the database; no permanent override layer |
| Self-certification weakens governance | Execution certificate, drift flag, immutable versions, actor, rollback and the read-only Platform page carry the governance claim the full-marks gate used to carry |
| Operator powers leak to future tenants | Console flag checked server-side on every operator route |

## Material-title identifiers (tickets #215–#216; ADR-0055)

A system prompt (Conversation or Single prompt) may reference the reserved runtime variables (`{{problemStatement}}`; the legacy `{{questionContext}}` alias still resolves, and `{{materials}}`) and one identifier per Material Item disclosed in the Agent's context. The identifier is the Material's **exact title** — `{{Vendor policy}}`, `{{Renewal offer}}`. Substituting one renders the item's title header plus its content (a `--- <title> ---` line above the text or extracted-file contribution); the combined `{{materials}}` variable keeps its existing byte-identical rendering, so committed fixtures replay unchanged.

A title is a usable identifier only when it is non-empty, unique across the Question's Material Items, free of `{` and `}`, and not a reserved variable (`problemStatement`, `materials`, and the legacy `questionContext`) or the hidden positional-alias form (`material_N`). The Materials editor flags a violating title inline; save and the Ready gate refuse it with the same words. The old positional `{{material_1}}` form is a **hidden legacy alias**: an already-saved prompt that uses it validates, stays Ready and resolves to the same titled value, but it is never offered as a chip or listed as available.

A Conversation Rubric Field's **Assessment criteria** may reference the same identifiers (for example "the Submission must use the facts in `{{Vendor policy}}`"). The Scoring tab offers the same one **Insert** picker (Materials + Question variables) with its hover/focus preview, the stored criteria keep the authored identifier text, and save/Ready validate them with the same contract. When the Conversation assessor payload is assembled from the pinned configuration, each referenced identifier resolves to the same titled value the system prompt substitution produces; criteria without a reference render unchanged and an unresolvable token is left untouched rather than fabricated. A Single prompt's criteria now share the same identifier contract: a save normalises the legacy alias, and the judge receives each field's resolved instructions with the open-ended payload shape unchanged.

The allowed set is one pure contract (`src/lib/conversation-template.ts`) consumed by save validation (`src/lib/question-configuration.ts` and `src/lib/configuration-service.ts`), the Ready gate (`src/lib/readiness.ts`), the workbench preview and the shared chip component (`src/components/config/`), the runtime harness (`src/lib/engine/defaults.ts`) and the assessor payload (`src/lib/judge/conversation-payload.ts`). Identifier availability follows the Disclosure: toggling an item out of the Agent's context removes its identifier without renaming later items. Save and Ready refuse an unknown, unavailable or not-in-context reference and list the titles the author can use; an invalid prompt or criterion is therefore never stored as Ready.

The workbench surfaces the identifiers without memorising them: the Agent tab's system prompt and the Scoring tab's Assessment criteria each open the same **Insert** picker — Material titles and the reserved Question variables — which inserts the chosen identifier at the textarea caret and previews exactly what it inserts on hover or focus; the live preview renders what the Agent will receive, and a reference that no longer resolves is flagged before save (the backend rule still refuses it).

### Manual verification steps

1. Open an Admin → Configuration → a Conversation Question → **Question** tab. Add two text Material Items with distinct titles, for example *Vendor policy* and *Renewal offer*.
2. Confirm a title that is blank, duplicated, contains braces or uses a reserved/`material_N` name is flagged inline with the words save uses.
3. Toggle **In Agent context** off on the second item; confirm it leaves both the Agent tab's and the Scoring tab's Insert picker.
4. Open the **Agent** tab. Click `{{Vendor policy}}` and confirm it inserts at the textarea cursor; move the cursor and click again. With the textarea unfocused, a chip click appends at the end.
5. Open the Scoring tab, expand a rubric field, and click a Material-title chip in **Assessment criteria**; confirm it inserts at the criteria caret and its hover/focus preview shows the titled value.
6. Type `{{material_3}}` (or reference the item toggled out in step 3) in the system prompt and in a criterion; confirm each inline warning lists the available titles; press **Save** and confirm the backend refuses with the same list.
7. Restore valid references, press **Save & validate** and confirm the Question returns to Ready after the replay; rename a referenced Material title and confirm the next save (and the Ready gate) refuses until the reference is updated. `npm run test:materials`, `npm run test:configuration` and `npm run test:conversation-assessment` cover the same rules offline.

## Image Material Items (tickets #43–#44)

A Conversation Material Item may be a PNG or JPEG image. It uploads through the same route, validation (extension + declared MIME + magic bytes + size cap) and scan-before-record contract as a document, and is stored as the same immutable content-addressed Question Asset — but no text is extracted (`extractedText`/`extraction` stay null). The Materials editor shows a thumbnail from a signed Asset URL; the problem screen shows it when **Shown to examinee** is on (displaying an image mints a short-lived capability URL; the explicit download stays governed by **Allow download** and the viewer's **Attach to prompt** action by **Attachable to prompt**), and the signed download route serves the original bytes under the clean-scan rule.

When **Shared with agent** is on, the image is delivered to the Agent natively on every model call from the Session's pinned configuration: the rendered `{{materials}}` gains a one-line note naming the file, and the bytes travel as base64 image parts in one leading user message. This requires the Question's Model to declare vision — save, Ready and Session start refuse the configuration otherwise with a clear reason. Text and document Materials render exactly as before.

### Manual verification steps

1. Open a Conversation Question → **Question** tab → **Upload file** and choose a PNG. Confirm the row shows a thumbnail, filename, MIME type and size, and that no "extracted text" disclosure is offered.
2. Toggle **Shared with agent** on, leave **Shown to examinee** on, and turn **Allow download** and **Attachable to prompt** on (both default off); save. Confirm the save succeeds on the vision-capable default Model; open **Preview the rendered system prompt** and confirm the **Rendered system prompt** box shows the image note inside `{{materials}}` (the Material-title identifiers stay insertable from the picker, and there is no separate Agent-context box).
3. Switch the Model to a non-vision catalog entry and save. Confirm the save is refused with a message naming the vision requirement.
4. In an Examinee View (admin preview), confirm the image appears on the problem screen and downloads through the signed link when **Allow download** is on; send a Turn and confirm the transcript shows it was delivered.
5. With **Files In** and **Images In** enabled, attach the forwardable image to the prompt and confirm the composer lists it before sending, the Agent replies, and the Session report prints the forwarded image's Asset/Material provenance. If the image is also **Shared with agent**, confirm the request carries it once (the standing image delivery is suppressed for that Turn). **Allow download** and **Attachable to prompt** work independently: a forwardable image with download off still attaches, and a downloadable non-forwardable image still downloads.
