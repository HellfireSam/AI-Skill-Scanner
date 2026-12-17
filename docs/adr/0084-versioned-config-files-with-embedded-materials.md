# ADR-0084: Versioned Question and Assessment config files with embedded Materials

**Status:** accepted (17 December 2026; tickets #426 and #427, parent #413). Spec:
[Config files with embedded Materials](../specs/config-files-with-embedded-materials.md).
Extends [ADR-0028](0028-material-items-assets-and-pinning.md) (immutable Question
Assets) and [ADR-0076](0076-repeated-material-content.md) (Asset identity is
Question + content hash + file name). Question config files are implemented by
#426; Assessment config files are implemented by #427 under the same
embedded-asset shape.

## Context

The Question configuration file (`pfe-question-config/1`) was a pure snapshot of
the saved instrument with File Material Items and reference uploads referencing
Question Assets **by id**. Import resolved those ids on the source Question in the
same Organization and cloned the Assets. That meant a Question file could not be
imported into another deployment or after the source Question was gone, and the
new Assessment config file would have had the same limitation. The wave also
raises the config-file cap so real Materials can travel with the file.

## Decision

1. **The Question config file advances to `pfe-question-config/2` and embeds its
   referenced Assets.** A v2 file carries a top-level `assets` array with one
   entry for every referenced file Material, image Material and reference upload:
   the source `assetId` the snapshot names, the SHA-256 `contentHash`, `filename`,
   `mimeType`, `sizeBytes`, standard base64 bytes, and (when the exported Asset
   carries them) `extractedText` and extraction provenance. The snapshot shape and
   provenance fields are otherwise unchanged, and the filename stays
   `<key>-config-v<version>.json`. Export remains the last saved version, never the
   editor, composed server-side and deterministic (assets sorted by content hash,
   filename and source id). Export refuses a referenced Asset whose stored bytes
   are missing or do not match its recorded hash/size, or whose scan is not clean.
2. **The Question file cap rises to 10 MiB.** The cap is checked before parsing
   and applies to both formats. A v2 file over the cap or malformed receives a
   readable refusal naming the offending part (missing `assets` array, an invalid
   asset entry and its index/filename, a base64/size mismatch, a duplicate or
   missing/extra embedded Asset id).
3. **Import recreates content-addressed immutable Question Assets and needs no
   source Question.** Import decodes the embedded bytes, verifies the content hash
   and declared size, re-validates the file type/signature against the Question's
   Harness `maxFileBytes` limit, stores the bytes at the existing Organization
   content-addressed Question Asset key, and records new immutable Asset rows on
   the new Question. References are remapped: Material Item `assetId`s and
   Reference prompt / Reference conversation upload `assetId`s. Duplicate embedded
   entries with the same content hash and filename deduplicate to one new Asset
   row (the existing Question + content hash + filename identity, ADR-0076);
   identical content under a different file name remains a separate immutable
   Asset sharing the content-addressed storage object. No new backend table is
   introduced; the existing `question_assets` rows and object-storage paths are
   reused.
4. **Embedded Assets are treated as already scanned at export origin; extraction
   metadata is preserved.** Export only carries clean Assets. Import records the
   recreated Assets with `scanStatus: "clean"` without a second malware scan,
   preserving the exported `extractedText` and extraction provenance when the file
   carries them; when a hand-authored v2 file omits that metadata, import derives
   it from the bytes (never extracting an image). Malformed or forged bytes are
   still refused by the content hash, type signature and size checks.
5. **`pfe-question-config/1` remains importable, without embedded bytes.** A v1
   file has no `assets` array (a v1 file carrying one is refused). When every
   referenced Asset id resolves on the source Question named by the file in the
   same Organization, import clones those Assets as before. When the source
   Question or an Asset id does not resolve, import fails with a clear reason
   naming the source Question/Asset and pointing at v2 embedding. v1 files never
   carry bytes.
6. **Answer-key files never carry Materials in v2.** Multiple choice and Ordering
   export `assets: []` and no Materials; a v2 answer-key file embedding Assets is
   refused, while a legacy answer-key file with top-level Materials still imports
   without retaining them (#421, ADR-0082).
7. **Both Question import entry points share the contract.** `POST /api/questions`
   and `POST /api/admin/assessments/[id]/questions` (mode `import`) both parse the
   same v1/v2 file contract and use the shared import preparation, so v2 embedded
   Assets, v1 compatibility, capability/eligibility gating and error messages stay
   identical. Existing admin auth, Organization scoping, Origin/Sec-Fetch-Site
   checks, JSON parsing limits and refusal messaging are unchanged.
8. **The Assessment config file shares the embedded-asset shape.** The
   `pfe-assessment-config/1` file (#427) carries the Assessment's name, type,
   description, due date, scoring weights, Attempt policy, time limit and its
   ordered Questions, each a complete Question configuration file (`v2` with the
   same embedded `assets` shape, or a legacy `v1` entry resolved as above) plus
   the Question's display `title` and `desiredAnswer`. The cap is 25 MiB, checked
   before parsing; each nested Question entry still obeys the 10 MiB Question-file
   cap, and refusals name the offending part (`assessment.*`, `questions[n]`,
   nested `assets[n]`). Nested Questions use the shared Question parser for
   weights, rubric fields, capabilities, Skills, Allow copying and Rationale while
   retaining the builder's draft tolerance for incomplete titles, statements and
   answer-key options (Ready remains the delivery gate). Export composes server-side from the saved
   Assessment and each Question's latest saved version, never the editor, and the
   filename is `<sanitised name>-assessment-config.json`. Import creates a new
   **draft** Assessment (published state is not imported) and new Question rows
   with fresh keys, recreating and deduplicating content-addressed Assets without
   the source deployment, with no overwrite of an existing Assessment and no
   named Examinees in the file. The Assessment entry points —
   `GET /api/admin/assessments/[id]/configuration/export` and
   `POST /api/admin/assessments/import` — keep the same admin auth, Organization
   scoping, Origin/Sec-Fetch-Site checks, JSON limits and `422 INVALID_INPUT`
   messaging as the other admin configuration routes.

## Alternatives rejected

- **Keep Asset ids and require the source Question / deployment.** The file is
  meant to move a Question or Assessment between deployments; requiring the source
  Database defeats import.
- **Add a separate asset archive or new table.** The immutable Question Asset row
  and content-addressed object-storage path already carry every invariant; a new
  store would duplicate them.
- **Trust the embedded bytes without validation.** The bytes are admin-supplied
  and travel as JSON; the content hash, size, base64 shape and accepted file
  signature are re-checked before storage, and the export/import test seam covers
  tampering.
- **Drop v1 support.** Existing exports must keep importing when their Asset ids
  still resolve; refusing them would break saved files.
- **Deduplicate only by content hash across file names.** Asset identity is
  Question + content hash + file name (ADR-0076); collapsing different file names
  would lose the filename a Material Item shows. Identical bytes still share one
  stored object.

## Consequences

- A Question config file is self-contained: importing a v2 export where the source
  Question and its storage do not exist recreates immutable Assets on the new
  Question and remaps every material and reference upload.
- The 10 MiB Question cap and 25 MiB Assessment cap accommodate embedded
  Materials while the existing upload bounds and Harness per-file limit still
  apply to individual Assets.
- An Assessment config file moves a whole Assessment between deployments: a new
  draft Assessment and its ordered Questions come back with fresh keys and their
  embedded Materials, without the source deployment or its named Examinees.
- Existing v1 exports import unchanged while their Asset ids resolve, and fail
  with an actionable message otherwise.
- Answer-key exports gain the v2 envelope with no Materials or embedded Assets.
- The contract module remains pure/client-safe; the server-only export/import
  Asset helpers own storage, hashing, extraction and the database rows.
