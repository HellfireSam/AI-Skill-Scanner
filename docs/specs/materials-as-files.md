# Materials as files (draft)

**Status:** draft · 10 December 2026 · related UIUX ticket **T-20261210-003**
(three-column Conversation workspace: file-only brief, tabbed material viewer).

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

## Open questions

- Filename rules for authored text materials (uniqueness, extension-to-type validation,
  collision with Material titles).
- Whether conversion of legacy text items happens on save, on migration, or lazily on
  first view (the ticket assumes save/version).
- Whether large spreadsheets need a row/column paging strategy in the viewer.
