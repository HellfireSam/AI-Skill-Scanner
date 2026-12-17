# Specification: Question and Assessment config files with embedded Materials (#426, #427)

**Status:** **implemented** for the Question config file (#426, 17 December 2026);
the Assessment config file (#427) follows on the same embedded-asset shape.
Decision: [ADR-0084](../adr/0084-versioned-config-files-with-embedded-materials.md).

## Question config file (`pfe-question-config/2`)

The file keeps its provenance (`format`, `questionKey`, `questionType`, `version`,
`createdAt`, `actor`, `hashes`) and immutable `snapshot` (`shell` and, for weighted
Question Types, the configuration document). It adds a top-level `assets` array:

```json
{
  "format": "pfe-question-config/2",
  "questionKey": "…",
  "questionType": "conversation",
  "version": 3,
  "createdAt": "2026-12-17T09:00:00.000Z",
  "actor": { "userId": 1, "name": "Admin" },
  "hashes": { "configHash": "…", "harnessHash": "…", "materialHash": "…" },
  "snapshot": { "shell": { }, "configuration": { } },
  "assets": [
    {
      "assetId": 42,
      "contentHash": "<sha256 hex of the bytes>",
      "filename": "brief.xlsx",
      "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "sizeBytes": 12345,
      "base64": "<standard base64 bytes>",
      "extractedText": "…",
      "extraction": { "extractor": "ooxml-xlsx", "extractorVersion": "1", "format": "xlsx", "…": "…" }
    }
  ]
}
```

- `assets` has one entry for every referenced file Material, image Material and
  reference upload (`referencePromptAttachments` / Reference conversation Turn
  uploads). `assetId` is the source Asset id the snapshot references.
- `extractedText` and `extraction` preserve the exported Asset's metadata; they
  are optional in a hand-authored v2 file and are re-derived from the bytes when
  absent. Images have `null` extraction.
- Export is the last saved version; the filename stays
  `<key>-config-v<version>.json`; deterministic ordering is content hash, filename,
  source id. Export refuses missing, unclean or hash-mismatched stored bytes.
- The file cap is **10 MiB**, checked before parsing.
- Import decodes base64, verifies SHA-256 and byte size, validates the accepted
  file type/signature and the Harness `maxFileBytes` limit, stores at the existing
  Organization content-addressed Question Asset key, records new immutable Asset
  rows with `scanStatus: "clean"`, and remaps Material Item and reference upload
  `assetId`s. It needs no source Question or source storage.
- Duplicate embedded entries with the same content hash + filename share one new
  Asset row; identical content under another filename stays a separate Asset
  sharing the stored object (Question + hash + filename identity, ADR-0076).
- No new tables: the existing `question_assets` rows and object-storage paths are
  reused.

## Legacy `pfe-question-config/1`

- No `assets` array; a v1 file carrying `assets` is refused. v1 never embeds bytes.
- Import remains supported when every referenced Asset id resolves on the source
  Question named by the file in the same Organization; Assets are cloned as before.
- If the source Question or an Asset id is missing, import fails with a clear
  message naming the source/Asset and pointing at `pfe-question-config/2`.
- A legacy answer-key file with top-level Materials still imports without
  retaining them (#421).

## Answer-key files

Multiple choice and Ordering v2 files carry `assets: []` and no Materials. A v2
answer-key file embedding Assets is refused. Legacy v1 answer-key files with
top-level Materials import without retaining them.

## Entry points and errors

`POST /api/questions` (`importedFile`) and
`POST /api/admin/assessments/[id]/questions` (mode `import`, `text`) share the same
parser and import preparation. Admin auth, Organization scoping, Origin /
Sec-Fetch-Site protections, JSON limits and refusal statuses (`422 INVALID_INPUT`)
are unchanged. Malformed v2 files name the offending part: the missing `assets`
array, the asset index/filename, invalid base64 or size, duplicate/missing/extra
Asset ids, or a content-hash mismatch at import.

## Assessment config file (`pfe-assessment-config/1`, #427)

Follows in #427: Assessment name, type, description, due date, scoring weights,
Attempt policy, time limit and ordered Questions with their full configuration
snapshots and the same embedded `assets` shape; no named Examinees; 25 MiB cap;
import creates a new draft Assessment and fresh Question keys with cloned/reused
Assets. Not implemented by #426.
