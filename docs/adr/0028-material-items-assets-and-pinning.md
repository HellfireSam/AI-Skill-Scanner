# ADR-0028: Disclosed Material Items, immutable Question Assets and pinned Sessions

**Status:** accepted (Phase 4, ticket #34) Amended by [ADR-0067](0067-question-content-controls-and-editable-prompting-rubrics.md) (16 December 2026): Allow download is a per-Material authored setting default off; amended by [ADR-0073](0073-forwardable-material-permission.md) (17 December 2026): Forwardable is a second independent per-Material permission, authored only for Conversation Questions and resolving from Allow download on a historical record.
**Naming note (Session report rename, #147–#152):** the surface this record calls the **Evidence Plate** is now the **Session report**; the decision is unchanged.
**Amended by the UI-refresh wave (#181, #173–#185):** the three Disclosure channels become **two authored channels, Shown to examinee and Shared with agent**; **download is always allowed** and the `downloadable` switch is retired as a stored choice ([ADR-0049](0049-always-downloadable-materials.md)). The `disclosure.downloadable` field stays in the frozen stored shape (a historical configuration still parses and a pinned historical Session keeps the enforcement it started with) but every save normalises it to `true` and the editor no longer authors it. The **View text / Preview text** read-inline action is retired, and the Materials-side prompt preview is gone; the one prompt preview lives on the Agent tab as **Preview the final system prompt**. Materials remain an ordered, pinned, hash-bearing instrument input exactly as this record decides.
**Complements:** ADR-0021 (uploads, scanning and signed downloads), ADR-0026 (database-owned configuration), ADR-0029 (document extraction), ADR-0030 (Provider/Model catalog), ADR-0031 (file capability enforcement, reserved for #35).

## Context

A Conversation's Materials were one plain-text value stored twice — on the `questions` row and inside the configuration document — and the examinee screen and the Agent could read different copies. An operator could not attach a document to a problem statement, choose whether a given piece of background was visible to the examinee, downloadable, or fed to the Agent, and a Session did not pin its configuration: an edit made mid-conversation changed the context the Agent received. Phase 4 needs Materials to become a first-class, disclosed, ordered instrument input without breaking the byte-identical replay of existing text-only Questions, and it needs every stored Session to stay explainable after later edits.

## Decision

**Materials are an ordered list of Material Items.** `QuestionConfigurationDocument.materials` is `MaterialItem[]`:

```
MaterialItem = { id, kind: "text" | "file", title, text?, assetId?, disclosure: { shownToExaminee, downloadable, inAgentContext } }
```

Materials apply to Conversation Questions only; Open-Ended and Multiple Choice documents resolve to `[]`. The id is stable inside a configuration version, the order is authored and significant, and the three Disclosure channels are independent. `src/lib/question-configuration.ts` owns normalisation and validation; `src/lib/material-items.ts` is the client-safe renderer shared by the engine, the console and the problem screen. `{{materials}}` is exactly the `inAgentContext` items in order: a text item contributes its body, a file item its extracted text under a `--- File: name (mime) ---` header with the extraction's page/sheet markers. An existing single Materials string migrates to one text item flagged visible/in-context, so a text-only Question renders byte-identically (proven by `test:acceptance-fixtures`, whose recorded requests still replay).

**File items reference immutable Question Assets.** A new `question_assets` table holds the Organization- and Question-scoped, content-addressed record: storage key, filename, MIME type, size, SHA-256 content hash, scan status, extracted text, extraction provenance and creator. Assets are never edited; a replacement is a new row, so configuration versions, rollback and Session evidence always resolve the exact bytes they referenced. The admin upload route (`POST /api/admin/questions/<key>/materials/assets`) reuses the existing authentication, Admin role, CSRF, rate-limit, upload validation and scan-before-record contract, then extracts through the extraction port (ADR-0029) before recording. Documents and PNG/JPEG images are accepted through this contract; an image Asset stores no extracted text and is delivered to a vision-capable Model natively (see the #43 addendum below). Downloads use the existing app-signed short-lived URL scheme with a **resource-type discriminator** in the HMAC payload, so an Artifact signature cannot verify for a Question Asset with the same numeric id; the download route also enforces the clean-scan rule.

**One source of truth.** `questions.materials` is backfilled into the configuration document by migration `0013` and dropped; the question-input/PATCH contract rejects a `materials` field instead of silently ignoring it. The workbench's Materials editor adds/edits/reorders/removes items, toggles each channel, uploads files immediately and previews the rendered system prompt. The problem screen renders text items as reading plates and file items as filename/MIME/size rows with a signed link when downloadable. The workbench read model carries the items, the Assets and the rendered Agent materials.

**Hashes and Ready.** Material items, their text, their file content hashes and their Disclosure flags enter the configuration and material hashes (order included), so adding, reordering, retitling or re-disclosing an item drops Ready. The Ready reason names the changed material or configuration in words — `Needs revalidation — the configured material changed.` / `Needs revalidation — the question configuration changed.` — with no hash fragment (#167: an admin cannot act on a hash, so the fingerprint stays in the certificate and evidence, not in the copy). The extractor version is provenance only: an extractor upgrade does not by itself invalidate a certificate.

**Sessions pin their configuration version.** Every Turn, finish, upload and evidence read resolves the Question at the Session's pinned configuration version (`getQuestionAtConfigurationVersion`), not the latest. A mid-flight edit therefore cannot change the Materials, Harness Profile or Capabilities the Agent sees, and the Session report renders the Material Items the Session saw (the pinned version and hashes stay in the read model and evidence rather than in the copy; #167/#171). Sessions that predate pinning fall back to the latest version.

**The file pipeline has a deployment flag.** `FILE_CAPABILITIES_ENABLED` gates creating file Material Items and accepting Material uploads; it defaults on outside production and off in production until operations sign off. The per-Question Capabilities remain the real enablement, and the flag affects new saves/uploads only, never an in-flight Session.

**Retention is untouched.** Uploads happen immediately and abandoned draft Assets are tolerated; there is no deletion, retention window or object lifecycle in this batch (ADR-0018).

## Consequences

- `test:materials` (the G7 file-pipeline gate for this slice) proves the contract, migration, upload/download security (including the signature discriminator and clean-scan rule), Ready invalidation, the problem-screen derivation and configuration pinning, offline against real Postgres.
- The seeded material and committed provider fixtures stay byte-identical; a text-only Question's rendered prompt is unchanged.
- A file Material Item's content hash is what enters Ready, so swapping the bytes behind an id is impossible by construction — assets are immutable and referenced, not copied into the document.
- The upload route is admin-only and operator-flagged like the rest of the console; image Question Assets and file-bearing examinee Turns landed in #43–#45 (see the addenda above and ADR-0031).
- Exactly-once extraction is a property of this upload path: extraction runs when the file is uploaded, and saving a configuration never depends on a third-party call.

## Addendum (#41–#42): per-Material prompt identifiers

**Superseded by ADR-0055 (#215/#216) for the identifier form only.** Material titles are now the system-prompt and Assessment-criteria identifiers; the positional `{{material_N}}` form survives as a hidden read-only alias, and the combined `{{materials}}` rendering described here is unchanged. The rest of this addendum records the historical positional contract.

This ADR is **additive**, not superseded. §"Disclosure" gives the Agent context as the combined `{{materials}}` variable; a system prompt may also reference a single disclosed item by authored 1-based position — `{{material_1}}`, `{{material_2}}`, … — and each substitution is that item's exact contribution to `{{materials}}` (a text body, or a file's extracted text under its filename header). The combined variable keeps its existing rendering byte-for-byte, so committed fixtures replay unchanged.

Availability follows the authored position: an item toggled out of the Agent context loses its identifier without renaming later items. Save, the Ready gate and the runtime harness all consume one pure template contract (`src/lib/conversation-template.ts`), which refuses an unknown, out-of-range or not-in-context reference and lists the identifiers the author can use. The workbench labels each Material row with its identifier, offers click-to-insert chips at the textarea cursor and previews the exact rendered prompt; the backend rule remains the enforcement point. No schema or migration change is involved.

## Addendum (#43): image Question Assets

This ADR is **additive**. A PNG or JPEG uploads through the same extension + declared-MIME + magic-byte + size-cap validation and the same scan-before-record contract as a document, and is stored as the same immutable content-addressed Question Asset. An image Asset records `extractedText: null` and `extraction: null` — extraction is explicitly not performed — and joins the configuration and material fingerprints by content hash, so versioning, rollback and Session pinning behave exactly as they do for a document Asset.

The Materials editor shows a thumbnail from a short-lived signed Asset URL; the problem screen shows a shown-to-examinee image through the same capability URL (displaying an image requires reading its bytes, so a shown image gets a preview URL even when the `downloadable` channel is off; the explicit download affordance and the download route stay governed by the `downloadable` channel and the clean-scan rule). Delivering the image into the Agent's context is the subject of the #44 addendum in [ADR-0031](0031-file-capability-enforcement-and-turn-inputs.md).

## Addendum (#265): Materials on answer-key Questions

This ADR is **additive**. Materials are no longer limited to the weighted Question Types: a
**Multiple choice Selection** Question can carry them too, because a supporting document can
matter to the person answering the question even though no model reads it. Every other part of
the contract is unchanged — the same immutable Question Asset pipeline (validate, scan, extract,
content-address), the same Material Item shape, the same authored order and Disclosure.

The one difference follows from the Question Type having no Agent Under Test: a Multiple choice
item keeps only the **Shown to examinee** channel. An authored `inAgentContext: true` is
normalised off on save rather than carried as unreachable content, and there is no
`{{materials}}` rendering for these items. **Download is always allowed** (ADR-0049) and the
clean-scan rule still governs the download route.

Persistence follows the existing answer-key shape: a Multiple choice Question has no
configuration document, so its Material Items are frozen at the top level of the immutable
configuration-version snapshot. They enter the configuration fingerprint through the same
canonical Material form (a text item by its body, a file item by its Asset content hash), so an
edit appends a version exactly as it does for a weighted Question; the Session pins the version
it started under and keeps rendering the frozen list, and the report evidence carries the same
pinned items. Because these items are never inserted into a template, a title is a plain viewer
label — non-empty and unique within the Question — not the template identifier contract of
ADR-0055. The authoring and upload routes accept the Type, and Ready refuses an unusable label but
is otherwise unaffected: Materials cannot make a deterministic answer key ambiguous.
