# Materials as files

**Status:** **accepted and implemented** · 10 December 2026 · related UIUX ticket
**T-20261210-003** (three-column Conversation workspace: file-only brief, tabbed material
viewer). Implemented by #285, #286, #291 and #293; durable decision:
[ADR-0058](../adr/0058-materials-as-files.md). **Amended (#407, 17 December 2026):**
identical Material content may be stored under a new file name as a separate immutable
Asset — see [ADR-0076](../adr/0076-repeated-material-content.md). **Amended (#421, 17
December 2026):** the answer-key family (Multiple choice and Ordering) carries **no
Materials**; that file lifecycle applies to the weighted Question Types only — see
[ADR-0082](../adr/0082-answer-key-family-no-materials.md). Implementation:
`src/lib/material-authoring.ts`, `src/lib/text-material-assets.ts`,
`src/components/examinee/MaterialViewer.tsx`, `src/lib/material-workspace.ts`; covered by
`npm run test:materials-files` and `npm run test:material-workspace`. The open questions at
the end are resolved below.

## Decision

Every Material Item is a **file** (an immutable Question Asset). The `kind: "text"`
Material Item is retired for new configurations:

- In the Question tab, **Add text material** captures Title, Filename, File type
  (TXT / MD / CSV) and the content, and stores a real immutable asset through the existing
  upload/extraction pipeline (scan, content hash, extracted text, provenance).
- The examinee sees a file list only; the session viewer renders the file read-only
  (CSV/XLSX as a data grid, Markdown as a document, plain text, images, PDF/DOCX as
  extracted text). Expected output remains Question copy, not a Material.
- Legacy text Material Items keep rendering as files in the viewer and remain readable in
  historical pinned configurations. A saved configuration converts them on its next
  version rather than rewriting history.
- The Agent-facing identifier contract is **unchanged in this wave**: `{{materials}}`
  injects every in-agent-context Material's extracted text under a `--- File: name (mime)
  ---` header, and `{{<title>}}` injects one Material. Text-authored files go through
  extraction, so the prompt content is byte-equivalent for the same text.

## Why

1. One storage and disclosure model: the session, the Agent context, the download and the
   viewer all speak about the same immutable asset.
2. The file-only brief removes the duplicate rendering paths (inline markdown for text,
   extracted-text disclosure for some formats, thumbnails for images) that the two-column
   rail carried.
3. Keeping content injection for the Agent means the assessor/Turn/fixture contracts do
   not move in the same wave as the UI change.

## Alternatives rejected

- **File manifest + a `read_material` Tool for the Agent.** More realistic for large
  workspaces and cheaper on prompt tokens, but it adds a Tool, guardrails, tool-loop cost
  and changes what the assessment measures. Recorded as the future direction; not this
  wave.
- **Keep text Material Items and fake a filename in the UI.** Two models to maintain; the
  download and extraction paths would not be the same asset.

## Contract changes (implementation consequence)

- Configuration save accepts a text-material payload that produces a Question Asset; the
  Material Item shape becomes file-only for new versions. The material hash changes for
  Questions whose legacy text items are converted (new configuration version).
- The viewer needs per-format rendering; the implementation should use the standard
  libraries named in the UIUX notes (SheetJS/`xlsx`, TanStack Table or
  `react-data-grid`/`x-spreadsheet`, `pdfjs-dist`, existing `react-markdown`) rather than
  bespoke table/PDF code.
- No change to extraction formats, size limits, scanning, signed downloads or the
  `{{materials}}` substitution in this wave.

## Resolved at implementation

- **Filename rules:** the author picks Title, Filename and File type (TXT / MD / CSV); the
  extension must agree with the selected type, path separators/control characters are
  refused and the name is stored verbatim (`src/lib/material-authoring.ts`). A new
  authored text Material with a taken file name and **different content** is refused as
  a typed collision (`MATERIAL_FILENAME_COLLISION`); the same file name and content is an
  idempotent reuse. A Material **title** is unique server-side
  (`MATERIAL_TITLE_DUPLICATE`) because it is the `{{<title>}}` identifier.
  A converted copy of a legacy item derives a filename from its title (`.md`) and makes it
  unique against the Question's Assets.
- **Repeated content (#407):** Material bytes are content-addressed in storage, but an
  Asset's identity is its Question + content hash + **file name**. Authoring or uploading
  bytes that already exist in the Question under a different file name records a separate
  immutable Asset carrying the new file name (a distinct row/id, sharing the stored
  object); it is neither refused nor silently renamed to the old Asset. Applies to the
  shared authored-text path and the file-upload path on every Question Type. The
  content-duplicate refusal and its `MATERIAL_CONTENT_DUPLICATE` code are gone. A
  content-only `findQuestionAssetByHash` lookup is deterministic (earliest row) while
  idempotency and replacement use the file-name-aware key.
- **Conversion timing:** on the next configuration save, not a migration and not lazily on
  view. The item keeps its id, title and channels; the Asset stores the same extracted
  content; a new material hash and configuration version are recorded, and the pinned
  historical version keeps the inline item. Content edits use an explicit replace flow
  (new immutable Asset under the same filename/title). Replacing an Asset's content with
  bytes that already exist under another file name is accepted: the file name and
  Material identity stay, a new immutable Asset is recorded under that name (or an
  existing same-name Asset with those bytes is reused), and historical pinned versions
  keep pointing at their old Asset.
- **Large spreadsheets:** the viewer pages 200 rows at a time with a truthful row status
  and image zoom / grid range-to-TSV copy; no whole-workbook binary is loaded and no new
  dependency was added.
