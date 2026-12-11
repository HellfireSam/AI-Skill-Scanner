# ADR-0058: Materials as files, and the authored-text Material lifecycle

**Status:** accepted (10 December 2026; UIUX ticket T-20261210-003, implementation
#285/#286/#291/#293). Spec:
[docs/specs/materials-as-files.md](../specs/materials-as-files.md) (accepted). Amends
[ADR-0028](0028-material-items-assets-and-pinning.md) (the Material Item / Question Asset
model) and supersedes its `kind: "text"` Material Item for new versions.

## Context

The pilot's Materials model had two shapes for the same idea: a legacy inline **text**
Material Item carried its body in the configuration document, while a **file** Material
Item referenced an immutable Question Asset with extracted text, provenance, scanning and a
download path. The examinee-facing consequence was two rendering paths (inline Markdown
versus a file list with per-format viewers), and the Agent-facing consequence was two
sources of context that could drift: the inline text was substituted directly, while a file
was extracted once and substituted under a filename header.

The review ticket (T-20261210-003) confirmed a single model: the examinee sees a file list,
the session renders files read-only, and text Materials are authored as real files. The
project had already built the upload/scan/extract/store pipeline (#285) and the three-column
tabbed viewer (#286); what remained was the lifecycle for legacy content and content edits
(#291), plus finishing the viewer (#293).

## Decision

1. **Every new Material is a file.** A Material Item saved in a new configuration version is
   `kind: "file"` referencing an immutable Question Asset. An author adds a text Material by
   choosing a Title, a Filename, a File type (TXT/MD/CSV) and the content; the server stores
   it through the same validate → scan → extract → content-address → `question_assets` path
   as an upload. No new Material kind is introduced; the editor still appends a file item.
2. **Legacy inline text converts on the next save.** A stored `kind: "text"` item with a
   non-empty body becomes an immutable text-authored Asset on the next configuration save,
   keeping its Material Item id, Title and channels. The file name is derived from the title
   and made unique against the Question's Assets; the Agent context and the exact-title
   identifier keep resolving to the same content. While the body fits the extraction
   limits the original text is stored **verbatim** and, uniquely for a converted item,
   rendered without the file header so the `{{materials}}` / `{{<title>}}` contribution is
   byte-equivalent to the inline item it replaced (a pinned prompt and the committed
   provider exchanges do not move). An over-limit body stores the extraction port's
   truncated text and records that truncation, so the limits still apply. A new material
   hash and configuration version are recorded, so Ready drops until revalidation. Historical pinned versions keep the inline
   item and stay readable — history is never rewritten. An empty legacy item carries nothing
   to store and is left as-is; a deployment with file Materials disabled keeps its existing
   inline items (the conversion is skipped, never faked).
3. **Editing content is an explicit replace flow, not a new filename.** `replaceAuthoredTextMaterial`
   validates, scans, extracts and records a **new immutable Asset under the same file name**,
   and the editor points the Material Item at it. The Material's identity (id, Title,
   Filename) and therefore its appearance in the session, report and downloads is unchanged,
   while the previous Asset remains for the configuration versions that pin it. Replacing
   with identical content reuses the Asset (idempotent); a content edit never rewrites an
   immutable row.
4. **Material titles are unique server-side, not only in the editor.** Because a title is the
   `{{<title>}}` template identifier, the authoring route refuses a title another Material of
   the same Question already uses (`MATERIAL_TITLE_DUPLICATE`, 409) with the same wording the
   editor shows. Re-authoring the same immutable file under the same title is idempotent and
   allowed. The save/Ready path already enforces the shared title rules
   (`firstMaterialTitleError`).
5. **The Agent-facing identifier contract is unchanged.** `{{materials}}` joins every
   in-context item's contribution (a file's `--- File: name (mime) ---` header plus
   extracted text; an image's short native-attachment note), and `{{<title>}}` renders the
   title header plus the item's contribution. **One documented exception:** a legacy inline
   text item converted by a save keeps its exact body and renders without the file header,
   because byte-equivalence is the conversion requirement (decision 2). Text authored as a
   new file goes through the same extraction as an upload, so its prompt content is
   byte-equivalent for the same text. No `read_material` Tool is introduced in this wave.
6. **The viewer stays read-only and file-oriented.** The centre column renders Markdown, plain
   text, CSV and XLSX extraction text as data grids, and images natively; PDF/DOCX and other
   formats are download-only with an explicit "no preview for this file type" fallback. The
   viewer adds image zoom (25–400% with Fit), spreadsheet range selection copied as TSV and
   paged large grids with a truthful row status; it fetches nothing and writes nothing.

## Alternatives rejected

- **Keep text Material Items and fake a filename in the UI.** Two storage and disclosure
  models, and the download/extraction paths would not be the same immutable Asset.
- **Convert legacy text at migration time.** A migration cannot run the scan/extract pipeline
  or author per-Question Assets transactionally with the configuration; converting on save
  uses the same audited path as a manual edit and leaves history untouched.
- **Require a new filename for a content edit.** It makes every typo fix a new Material with
  a new identity, breaks references to the title and clutters the examinee's file list; the
  replace flow keeps identity stable while preserving the old Asset.
- **Check titles only in the editor.** A direct API call would bypass it, and two items
  sharing an identifier make the resolved prompt ambiguous. The server-side gate is
  authoritative and the editor keeps its inline warning so both agree.
- **A file manifest plus a `read_material` Tool for the Agent.** More realistic for very large
  workspaces and cheaper on prompt tokens, but it adds a Tool, guardrails, tool-loop cost and
  changes what the assessment measures. Recorded as the future direction, not this wave.
- **New viewer dependencies (SheetJS/TanStack/react-pdf).** The viewer parses only extraction
  text that already exists and renders it with the product's own table/markdown primitives;
  no bundle growth or vulnerability surface is added for a read-only view.

## Consequences

- Materials have one storage, disclosure, download and rendering model; a saved
  configuration is file-only once its legacy text items have converted.
- Replacing a text Material's content changes the material hash and appends a configuration
  version, then drops Ready until revalidation — the same rule as any material change. The
  old Asset is not deleted, so historical Sessions and configuration versions keep resolving.
- The upload/extraction limits, malware scanning, signed downloads, image-vision gating and
  immutable-asset rules continue to apply to authored text unchanged.
- The seed's demo Materials remain legacy text items until a save converts them; the offline
  demo therefore still needs no object store for its text Materials.
- Tests: `test:materials-files` covers conversion, replace and server-side title uniqueness
  (plus the pre-existing authored-file path and prompt parity); `test:material-workspace`
  covers the viewer's pure zoom/selection/paging arithmetic; the Playwright suite
  (#288) covers the workspace/tab/viewer behaviour and the PDF download-only fallback.
