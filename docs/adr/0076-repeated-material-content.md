# ADR-0076: Repeated Material content under a new file name

**Status:** accepted (17 December 2026; issue #407). Amends
[ADR-0028](0028-material-items-assets-and-pinning.md) (Question Asset identity and
uniqueness) and [ADR-0058](0058-materials-as-files.md) (the authored-text Material
lifecycle). Spec: [docs/specs/materials-as-files.md](../specs/materials-as-files.md)
(amended).

## Context

Materials store their bytes content-addressed and record an immutable Question Asset
row per file. The implementation had made the **content hash alone** unique per Question
(`question_assets_question_content_unique`) and refused an authored text Material whose
content matched another file under a different name (`MATERIAL_CONTENT_DUPLICATE`). The
upload path silently went further: because `insertQuestionAsset` used the content-only
uniqueness key, uploading the same bytes under a new file name reused the old Asset row
and therefore the old file name.

That rule cannot express a real case file: the same policy extract or table may be
attached twice under two reader-facing names, and an explicit content replacement may
legitimately land on bytes another file already holds. Refusing or renaming the Material
also made the row identity depend on whichever file happened to be stored first, not on
the file the author was editing.

## Decision

1. **Asset identity is Question + content hash + file name.** The per-Question unique
   index becomes `question_assets_question_content_filename_unique` on
   `(question_id, content_hash, filename)`; the content-only unique index is dropped.
   The migration preserves every existing row because the old constraint implied the new
   one. Same file name + same bytes still resolves to the same immutable Asset
   (idempotent); the same bytes under a different file name are a distinct Asset with a
   distinct row/id and the new file name.
2. **Authoring and uploading treat repeated content as a new file.** `createAuthoredTextMaterial`
   and `uploadQuestionAsset` record a separate immutable Asset carrying the new file name
   instead of refusing (`MATERIAL_CONTENT_DUPLICATE` is removed from the error contract)
   or returning the old Asset. This applies to the shared authored-text path and the file
   upload path on every Question Type.
3. **The authored-text file-name collision and title rules stay.** A new authored text
   Material whose file name is already taken by **different content** is still refused as
   `MATERIAL_FILENAME_COLLISION`; re-authoring the same file name and content is an
   idempotent reuse. Material title uniqueness (`MATERIAL_TITLE_DUPLICATE`) and the
   server-side title gate are unchanged.
4. **Replace-content accepts bytes that already exist elsewhere.** `replaceAuthoredTextMaterial`
   keeps the Asset's file name and the Material's identity: if the target file name +
   content does not exist, it records a new immutable Asset under that file name (even
   when the bytes exist under another file name); if an Asset with the target file name
   and content already exists (for example an earlier replacement), that Asset is reused.
   Replacing with the current Asset's own content remains idempotent. Historical pinned
   versions keep pointing at their old Asset rows, which are never rewritten.
5. **One stored object, many Asset rows.** Storage remains content-addressed by the
   Question's organization + content hash (`questionAssetStorageKey`), so repeated content
   shares the stored bytes; the Asset row carries the filename, MIME type, extraction and
   provenance used by the download and the Material Item. Downloads stream the row's
   file name and MIME type, so each Asset downloads under its own name.
6. **Lookups are explicit.** `insertQuestionAsset` falls back to the file-name-aware
   content lookup (`findQuestionAssetByHashAndFilename`) when the insert conflicts.
   `findQuestionAssetByHash` is kept for callers that only ask about content and is
   deterministic: it returns the earliest-recorded matching Asset. Callers that mean a
   specific file use the content + file name lookup or the per-Question Asset list.

## Alternatives rejected

- **Keep content-only uniqueness and mutate the existing row's filename.** Breaks
  immutability: a pinned configuration, Session evidence or download would silently
  rename the file behind an id.
- **Refuse repeated content and tell the author to rename the original.** Couples one
  Material's file name to every other Material that happens to share bytes, and makes an
  explicit content replacement impossible when the new bytes already exist elsewhere.
- **Store a new version inside the same Asset row.** Historical pinned versions must
  resolve the bytes they referenced; a mutable row would rewrite history. A replacement
  is a new immutable row, as ADR-0028/ADR-0058 already require.
- **Copy the bytes into a new storage key per file name.** Duplicates storage for no
  behavioural gain; the row's filename/MIME already give each Asset its own download
  identity.

## Consequences

- Existing rows, pinned configuration versions, Session evidence and downloads are
  unaffected; the migration only narrows the index key.
- The same bytes can appear as several Asset rows under different names, each counted in
  the configuration fingerprint through its Asset id/content hash and resolved by its own
  Material Item.
- A typed `MATERIAL_CONTENT_DUPLICATE` refusal and its "This content already exists in
  this Question as …" copy are gone from the API, editor and tests; the only
  content-duplicate refusal left is the authored-text file-name collision.
- Tests: `test:materials` covers the upload path's repeated-content rows, shared storage
  key, idempotent same-name upload and deterministic content lookup; `test:materials-files`
  covers authored text, upload and replace flows for Conversation and Single prompt (plus
  Multiple choice upload) including cross-file replacement and pinned historical versions;
  `test:db` pins the new unique constraint behaviour directly against Postgres.
