# T-20261210-003 — Three-column Conversation workspace: file-only brief and tabbed material viewer

**Ticket:** `T-20261210-003` · consideration · target `both` · issued by HellfireSam.
**Surfaces:**
- [`proposal/session-workspace.html`](proposal/session-workspace.html) — the Conversation session.
  `?mode=employee` (default) or `?mode=preview`; `?chrome=0` hides the review chrome.
- [`proposal/material-authoring.html`](proposal/material-authoring.html) — the Config View, **Question**
  tab, Materials plate: text authored as a real file (filename + file type + content) and the file list.

**Open it:** `npm run review:serve`, then the ticket board → T-20261210-003, or
`http://127.0.0.1:4175/docs/review/tickets/T-20261210-003/proposal/session-workspace.html`.
Add `?chrome=0&controls=0` to see the product surface alone; add `?mode=preview` for the admin preview.

Both pages are built from the captured source tree (`docs/review/src/pages/` → `captured.css`) so the
product chrome, transcript, composer and config workbench are the shipped markup, not a re-invention.
The review bar and its control strip are the only review-only chrome. The page is a normal 1440
desktop surface: the ticket viewer renders proposals at full width in the review shell, and `Open
screen` shows it 1:1 in a tab. There is no iframe-specific zoom, in-frame class or breakpoint
neutraliser — the narrow layout is the real ≤1100px product behaviour.

**Backend-shaped decisions:** the materials-as-files storage/authoring model and the `{{materials}}`
contract are specified separately in [`docs/specs/materials-as-files.md`](../../../specs/materials-as-files.md).
This ticket reviews the UI surface only; the spec is the decision of record until implemented.

## Client review round 2 — the five comments and how each was addressed

| # | Client comment | Addressed |
| --- | --- | --- |
| 1 | Left panel wider by default: brief 340px (resizable 280–480), chat 520px range unchanged, double-click reset to 340 | Brief default **340px**, range **280–480**; chat unchanged at **520px (420–720)**; separators' `aria-valuemin/max/now`, double-click reset and the review-bar copy all updated. `localStorage` now uses a `v2` key so a reviewer with the old 300px value sees the new default. |
| 2 | Two columns when no material is open: hide the centre and its separator, chat takes the freed width, animate ~180–220ms, opening a file restores three columns | The centre column **collapses to two columns** (brief + chat) when the last tab closes: the grid animates from `340 / 12 / remainder / 12 / 520` to `340 / 0 / 0 / 0 / remainder` over **200ms** with the product `--ease`; the chat grows into the freed width. Opening any file row (or the note's button) restores three columns. The brief file rows remain the entry point, and a small note above the transcript says the viewer is closed plus an **Open Job register.xlsx** button. Measured transition: chat 520 → 846 → 1,036 → 1,075 → 1,097 → 1,100px across ~220ms. |
| 3 | Smooth pointer-based tab reorder instead of HTML5 drag: tab follows cursor horizontally, placeholder gap, other tabs animate, keyboard accessible, middle-click/× close | **Pointer events + placeholder + FLIP**: on pointerdown the tab becomes a fixed, horizontally-following ghost (`cursor: grabbing`, text selection disabled); an orange placeholder opens at the landing slot; the other tabs slide into place with a 160ms transform transition; on drop the order commits with no jump. Keyboard: **Alt/Ctrl/Cmd + ArrowLeft/Right** on a focused tab moves it; **Enter/Space** selects; **middle-click or ×** closes. |
| 4 | Professional, standard file renderings with recognisable viewer chrome | Rebuilt the five formats as standard viewers — XLSX spreadsheet grid (column letters, row numbers, 1px gridlines, sticky header, active cell, formula bar with cell reference, sheet tabs, status line "Sheet 1 of 2 · 148 rows · 12 shown"); CSV data grid (same language, lighter: toolbar with dimensions, column letters, fixed header, tabular numerals, status line); Markdown document frame (toolbar naming the file, title block, rendered body); image viewer (neutral canvas, centred image, zoom −/+, percentage, Fit, caption); PDF page viewer ("Page 1 of 3", page sheet with margins and pagination footer, extracted-text mode, zoom/Fit); TXT viewer (line-number gutter + Copy). Read-only and select-to-copy kept; spreadsheet cell/range selection copies **TSV**. |
| 5 | Chatbot actions become icons: edit on each examinee Turn, copy + regenerate on each agent reply | Replaced the worded actions with **icon-only 30px buttons** using the product icon grammar (24px grid, 1.75 stroke, `currentColor`): pencil **Edit Turn 1**, copy **Copy this reply**, refresh **Regenerate this reply**. Each has `aria-label` + `title`, a visible focus ring and a quiet grey→ink hover. The worded "Copy"/"Regenerate" labels are gone. |

**TXT viewer note:** the previous revision had five material rows (PDF, MD, CSV, XLSX, JPG). The client
also requires a TXT viewer state, so a sixth row — `Account notes.txt` (TXT · 2 KB), consistent with the
invoice-clarity case — was added; the original five are unchanged and still in the same order.

## The three-column session

Below the unchanged focus-mode session header, one row holds three columns with two 12px separators:

| Column | Default | Range | Contents |
| --- | --- | --- | --- |
| Left brief rail | **340px** | 280–480 | Problem statement (rendered prose), Expected output (rendered prose), Materials as **file rows only** |
| Centre workspace | remainder (min 260) | — | Browser-like tab strip + read-only standard viewer |
| Right chat | 520px | 420–720 | The shipped transcript and composer, narrower |

- **Files-only rail.** Each material is a file row: file-type badge, filename, `type · size`, download
  icon. There is no inline Markdown, text, table or image preview in this column, and no extracted-text
  disclosure. Clicking a row opens or switches its tab in the centre workspace. The mock materials are
  `Vendor policy.pdf`, `Client email.md`, `Utilisation.csv`, `Job register.xlsx`, `Account notes.txt` and
  `Site photo.jpg`.
- **Expected output stays question copy**, not a Material: it is rendered prose in the brief rail and
  never becomes a file or a tab.
- **Separators** are pointer-draggable and keyboard operable (`role="separator"`; Arrow keys step 8px,
  Shift 24px; Home/End reach the limits) and double-click resets the designed widths. Widths persist in
  `localStorage` for the mock; in the product they would be per-user, client-side preferences, never
  server state.
- **Both audiences.** Employee and admin preview share the same component. Preview mode changes the back
  link to **Question log** / **Exit preview**, and shows the existing **Preview session — not an Attempt**
  label under the sub-line. Nothing else is disabled or different.

## Two-column empty state

The viewer is only useful when a file is open, so the workspace does not keep an empty third column:

- Closing the last tab moves the shell to **brief + chat** and its second separator disappears with the
  column; the chat takes the freed width (animated, not a jump).
- Opening a file row (or the note's button) restores the third column and its separator.
- Discoverability: the brief's file rows are unchanged and remain the primary entry, and a compact note
  at the top of the chat reads *"Materials viewer closed. Open a file from the brief to bring the
  workspace back."* with an **Open Job register.xlsx** button.
- The collapsed viewer is `inert` (not tabbable) while hidden; the state is client-only.

## Tabs and the material viewer

- Three tabs open by default: `Job register.xlsx`, `Client email.md` (**active**) and `Site photo.jpg`.
  Clicking a rail row opens a tab and selects it; `×` or middle-click closes a tab; the strip scrolls
  horizontally when it overflows.
- **Pointer reorder.** A tab follows the pointer horizontally as a floating ghost; a placeholder gap
  marks where it will land; the remaining tabs animate to their new positions (FLIP); the committed
  order has no visual jump. No text selection during drag. Keyboard reorder is Alt/Ctrl/Cmd +
  ArrowLeft/Right on the focused tab. HTML5 drag and drop is not used.
- **Tab state is client-only** for the Session — no Event, no configuration version, no server write.
  The review control strip says so, and the persistence scope is an open question below.
- **Standard viewers, by format:**
  - **XLSX** — spreadsheet-style grid: column letters across the top, row numbers down the left, 1px
    gridlines, sticky header row, active-cell outline, formula/value bar showing the selected cell
    reference and contents, workbook sheet tabs at the bottom (`Job register`, `Value by client`) and a
    status line (`Sheet 1 of 2 · 148 rows · 12 shown`). Click or drag across cells to select a range.
  - **CSV** — the same data-viewer language in a lighter frame: toolbar naming the file and its
    dimensions (`42 rows × 5 columns · comma separated`), column letters, fixed header, monospaced
    tabular numerals, read-only status line.
  - **Markdown** — a document viewer frame with its own head bar (Markdown document · filename ·
    rendered · read-only), a title block, then the rendered document. Copy and Download live in the
    product toolbar above.
  - **Image** — neutral canvas with the image centred, toolbar with zoom −/+, percentage, Fit and a
    caption line; the original downloads from the global toolbar/rail.
  - **PDF** — a page-style viewer: toolbar (`Vendor policy.pdf · Extracted text · 3 pages`, zoom −/+,
    percentage, Fit), a page sheet with page margins, a page chrome line (`Page 1 of 3 · Extracted text
    mode`) and a pagination footer (`— 1 —`). The mock uses the extracted text; it does not render the
    PDF binary.
  - **TXT** — plain-text viewer with a quiet line-number gutter and the text in a monospaced body.
- **Read-only with copy allowed.** The viewer never offers editing. Text selection and spreadsheet cell
  selection work; the product **Copy** copies the current text selection, or a selected cell range as
  **TSV** (the status strip reports *"Copied N cells as TSV"*). Nothing is written back to the Question
  Asset — the original downloads from the rail.
- **Libraries a real implementation should use** (the mock simulates their standard chrome and adds no
  dependencies): **SheetJS / `xlsx`** to parse the workbook (or the platform's extracted sheet text for
  the read-only case); **TanStack Table**, **`react-data-grid`** or a wrapper such as `x-spreadsheet`
  for the spreadsheet-grade grid (sticky headers, selection, virtualised rows); **`pdfjs-dist`** for
  real PDF page rendering with the extracted-text fallback; **`react-markdown`** is already in the
  product for Markdown. CSV needs no library beyond a parser (`papaparse` if not already parsed
  server-side).

## Chatbot actions are icons

The chat column now uses the product's icon grammar for Turn actions:

- Each examinee Turn carries a **pencil** icon button (aria-label *Edit Turn 1*) that edits the previous
  prompt.
- Each agent reply carries a **copy** icon button (*Copy this reply*) and a **refresh/regenerate** icon
  button (*Regenerate this reply*).
- Buttons are 30×30px, inline SVG on a 24px grid at 1.75 stroke with `currentColor`, quiet grey→ink
  hover, a 2px focus-visible ring, and `title` tooltips as well as `aria-label`s. The worded
  "Copy"/"Regenerate" labels are removed.

## Narrow layout (≤1100px)

- The chat becomes full width; the brief rail and the workspace leave the grid.
- The session header shows **Brief** and **Materials** buttons next to Submit conversation. **Brief**
  opens the rail as a left sheet; **Materials** opens the viewer as a full-screen sheet; both close from
  their own ×, by clicking the scrim, or with Escape.
- At ≤560px **Session details** and **Exit** are hidden from the header so the remaining actions stay on
  one row. Turn icon actions stay available.
- The review control strip has a **Narrow (≤1100px)** toggle that applies the same collapse at desktop
  width so reviewers can inspect it without resizing the window. The 390×844 capture exercises the real
  media-query path.

## Materials as files (model)

- **Every Material Item is a file.** The former `kind: "text"` inline body is retired for new
  configuration versions. A text material is authored in the Question tab with a **filename**, a
  **file type** (TXT/MD/CSV) and its **content**, then stored like an upload: an immutable,
  content-addressed Question Asset with extracted text. The extension follows the file type.
- **Uploaded files are unchanged**: original bytes in object storage, extracted text in the database,
  images delivered natively to the Agent.
- **Legacy text Material items** still render as files in the new UI (a text-file badge and the title as
  the displayed filename), and historical pinned configuration versions remain readable and replayable
  exactly as they were. The conversion happens on the next configuration save/version, not by rewriting
  history.
- **Expected output stays Question copy**, not a Material file.
- **Question Assets remain immutable**; editing content creates a new asset and a new configuration
  version with an actor, and returns the Question to Not Ready until revalidation — the same rules as
  every instrument edit.

## `{{materials}}` and the Material identifier contract — decision for this wave

**Keep today's content injection.** The Agent Under Test still receives the extracted text of every file
marked **Shared with agent**, joined under a `--- File: <filename> (<mime>) ---` header for
`{{materials}}`, and `{{<title>}}` still inserts one item exactly as it does now; the hidden
`{{material_N}}` legacy alias still resolves. Making text materials files changes where the text is
authored and how the examinee sees it — **not** what the model receives. No Tool, no token-budget
change, no judge-protocol or fixture impact; `{{materials}}` output stays byte-identical for an
unchanged Question.

**Alternative considered and deferred: file manifest + a `read_material` Tool.** The prompt would list
files by name and the Agent would call a bounded Tool to open contents on demand. It is closer to a real
file workspace and could save prompt tokens, but it adds a Tool to the harness, its guardrails and
screening surface, changes what the assessment measures (fetching versus knowing), and needs its own ADR
plus fixture regeneration. That belongs in a separate ticket, not this UIUX wave.

**Watch-out surfaced by the mock:** `Vendor policy.pdf` is *Shown to examinee* but *not Shared with
agent*. That is a real, useful distinction and the rail must not imply the Agent has read a file that is
only shown to the examinee.

## Question tab authoring (material-authoring.html)

- The config workbench chrome (save bar, Question/Scoring/Agent/Reference conversation tabs, Validation
  rail) is the shipped markup. Only the Materials plate is restructured.
- **Add text material** opens an inline form: File name (the extension follows the selected type), File
  type (TXT · MD · CSV), Title (the `{{<title>}}` identifier), Content, and the two channel checkboxes
  **Shown to examinee** / **Shared with agent**. **Save material** appends the file row and states that
  it creates an immutable Question Asset and a configuration version; **Cancel** discards the draft.
  **Upload file or image** stays for binary files.
- The list is file rows only: badge, filename, `type · size · N characters extracted`, the two channel
  checkboxes, reorder (up/down) and remove. One authored text material (`utilisation-brief.md`, MD,
  channels on), one uploaded CSV and one PDF (Shown to examinee on, Shared with agent off) are shown.
- Two annotation strips state the model in plain words: every material is a file; the identifier
  contract (`{{materials}}`, `{{<title>}}`) and extracted-text injection are unchanged. The identifier
  chips (`{{questionContext}}`, `{{materials}}`, `{{<title>}}`) stay in the product's existing style.

## What the mock wires

- Open a file from the brief; tabs open, close (× or middle-click), pointer-drag reorder with a
  placeholder and animated reflow, overflow, and the empty state when none remain.
- Close all tabs → **two columns** with the animated collapse and the chat note; open a file → three
  columns return.
- Markdown document, CSV grid, XLSX grid with two sheets, formula bar, cell selection, PDF page view,
  TXT line-numbered viewer, image viewer with zoom, Fit and caption.
- Column pointer drag, keyboard resize (Arrow/Shift+Arrow/Home/End), double-click reset; widths
  persisted in `localStorage` (v2 key).
- Toolbar **Copy** copies a cell range as TSV (status: *"Copied N cells as TSV"*) or the text selection.
- Review controls: all six file types, close all tabs, reset layout, employee/preview switch, narrow
  toggle; `?chrome=0` hides the review chrome for captures.
- Narrow sheets open from **Brief** and **Materials**, close with ×, scrim or Escape.
- Text-material form: file type updates the filename extension; **Save material** appends a file row;
  **Cancel** discards.
- Playwright smoke test: open/close/middle-click/reorder tabs (pointer and keyboard), two-column
  collapse animation sampled, separator keyboard resize and reset, XLSX range selection + TSV copy,
  PDF/image zoom, ≤1100px sheets and Escape — no page errors, no horizontal overflow.

Static by design: the material contents are representative dummy data for the retained Conversation (an
invoice-clarity case); Send, Submit, Session details, Exit, Download and the config Save/Upload actions
are visually present but do not run jobs or write anything. Download reports "simulated in this review
mock" rather than starting a file transfer.

## Implementation outline (after confirmation)

1. **Server/model:** add `filename` + authored file type to the Material Item authoring path; create the
   Question Asset from typed content (MIME/extension from the selected type) through the existing upload
   scanning/extraction pipeline; convert legacy text items on next save; keep historical versions
   readable.
2. **Config UI:** replace the text-item textarea with the Add-text-material form and file rows; keep the
   channel toggles and identifier chips; keep immutability, versioning and the Ready rules.
3. **Session read model:** expose each material's original file (signed download), MIME/size, and the
   extracted text only where the viewer needs it; the rail must not fetch content it does not render.
4. **Session UI:** three-column grid with the two-column empty state and a ~200ms grid transition; rail
   file rows; tab strip with pointer reorder (placeholder + FLIP, pointer capture, no text selection)
   and keyboard reorder; standard viewer components (SheetJS/TanStack Table or react-data-grid,
   pdfjs-dist, react-markdown, image and text viewers); ≤1100px Brief/Materials sheets.
5. **Chat actions:** edit/copy/regenerate icon buttons wired to the existing branch/edit and regenerate
   routes, with the same accessible names the wording used to carry.
6. **Copy behaviour:** selection copy; spreadsheet range serialises as TSV; no mutation path.
7. **Tests:** tab open/close/reorder (pointer and keyboard) state, two-column collapse/restore,
   separator clamping and reset, ≤1100px sheets and Escape, read-only enforcement (no write API
   touched), and prompt parity — `{{materials}}` output is byte-identical for an unchanged Question.

## Open questions for the client

1. **Expected output placement.** Stay in the left column as rendered prose (mock), or also become a
   "What good looks like" tab in the viewer?
2. **Tab persistence scope.** Client-only for the Session in the mock (tabs reset on reload). Should the
   open-tab set persist per Question/Session in browser storage, or reset to the first material every
   load?
3. **PDF/DOCX fallback.** Extracted-text page view (mock) or a download-only state for formats without a
   native renderer? Should unsupported formats be marked in the file row?
4. **Drag affordance.** The mock uses a floating ghost and an orange placeholder; does the tab strip also
   need a visible grip icon, and is touch drag required in the pilot?
5. **Column minimums.** 280/260/420 are proposed for a 1440 desktop; confirm the widths at the 1280
   content minimum.
6. **Mobile specifics.** Brief and Materials as sheets (mocked at 390) — should the viewer open
   full-screen over the chat, or in place above it?
7. **Sixth material.** `Account notes.txt` was added only to demonstrate the required TXT viewer — keep
   it, or demonstrate TXT with one of the existing files renamed?

## Verification

Captured with Playwright at `http://127.0.0.1:4175`, product chrome hidden (`?chrome=0`), inspected with
`read_image`; zero horizontal overflow and no console/page errors in every state.

## Evidence captures

Captured from the final HTML; stored beside this note (1440×900 unless noted):

- `T-20261210-003-workspace-1440.png` — employee default; brief 340px, three columns, icon actions.
- `T-20261210-003-two-column-1440.png` — no open tabs: centre column gone, chat widened, reopen note.
- `T-20261210-003-tab-drag-1440.png` — pointer drag mid-reorder: floating tab and placeholder.
- `T-20261210-003-viewer-csv-1440.png`, `-viewer-xlsx-1440.png`, `-viewer-image-1440.png`,
  `-viewer-pdf-text-1440.png`, `-viewer-txt-1440.png` — the standard viewer chrome for each format.
- `T-20261210-003-preview-1440.png` — admin preview session.
- `T-20261210-003-workspace-390.png` — narrow chat with the Brief / Materials buttons.
- `T-20261210-003-material-authoring-1440.png` / `-material-authoring-390.png` — the Question-tab
  material authoring screen (unchanged this round).

Interaction results: keyboard reorder `xlsx,md,jpg → md,xlsx,jpg`; middle-click closes; brief keyboard
resize 340 → 356px and double-click restores 340px; two-column transition sampled at 520 → 846 → 1,036 →
1,075 → 1,097 → 1,100px over ~220ms; cell-range copy reports "Copied 9 cells as TSV"; no console errors
or horizontal overflow in any state.

## Client review round 2 — verification checklist

1. Open the proposal; the brief is **340px** and the chat **520px**; drag both separators and double-click
   to reset.
2. Close all tabs (× on each, or the review strip's **Close all tabs**): the centre column animates away,
   the chat widens, and the "Materials viewer closed" note appears; open a brief file row to restore.
3. Drag a tab sideways: it follows the pointer, a placeholder opens, the other tabs slide; drop to commit.
   Then focus a tab and press Alt+ArrowLeft/Right. Middle-click a tab to close it.
4. Visit each viewer: XLSX (grid, formula bar, sheet tabs), CSV (grid), Markdown (document frame), TXT
   (line numbers), PDF (page sheet, "Page 1 of 3", extracted text), Image (zoom/Fit/caption).
5. Check the chat: pencil on the examinee Turn; copy and refresh icons on the agent reply, each with an
   accessible name and a focus ring.
6. Check `?mode=preview` (not-an-Attempt stamp, Question log/Exit preview) and the 390px narrow layout
   (chat full width, Brief/Materials sheets, Escape to close).

## Files

- `proposal/session-workspace.html` — three-column session (`?mode=employee|preview`, `?chrome=0`).
- `proposal/material-authoring.html` — Question tab, Materials plate authored as files.
- `notes.md` — this file.

## Client review round 3 — decisions applied

1. **Tab reorder smoothness.** The pointer drag now uses a fixed ghost that follows the
   cursor exactly (requestAnimationFrame, pointer offset), a placeholder that opens at the
   landing slot, FLIP reflow on the other tabs, edge auto-scroll, animated drop settle without
   a full re-render, and hover/close transitions. Keyboard reorder and middle-click close are
   unchanged.
2. **Two-column chat cap.** With no material open, the chat stops growing at **720px**; the
   freed width stays empty instead of stretching the conversation across the viewport.
3. **Materials fit the centre column.** The document, data-grid, spreadsheet, image, PDF and
   text frames now fill the centre column (`width: 100%`, images scale down to fit, PDF pages
   cap at the column width) instead of sitting at fixed max-widths.

### Evidence captures (round 3)
- `T-20261210-003-workspace-1440.png` — three columns, default state.
- `-tab-drag-1440.png` / `-tab-drop-1440.png` — mid-drag and committed order.
- `-two-column-1440.png` — no material open, chat capped at 720px.
- `-viewer-csv-1440.png`, `-viewer-xlsx-1440.png`, `-viewer-image-1440.png`, `-viewer-pdf-text-1440.png`, `-viewer-txt-1440.png` — viewers fitting the column.
- `-preview-1440.png`, `-workspace-390.png`.

## Client review round 4 — decisions applied

1. **Dragging a tab focuses it.** A non-active tab becomes the selected panel as soon as the drag starts, so the viewer follows what is being moved.
2. **PDF rendering removed for now.** The materials list is five files (`Client email.md`, `Utilisation.csv`, `Job register.xlsx`, `Account notes.txt`, `Site photo.jpg`); the PDF viewer, its panel and its tab are gone. TXT, MD, XLSX, CSV (and image) remain. A PDF viewer can return later with `pdfjs-dist`.
3. **Two-column chat is centred.** With no material open the chat keeps its 720px width and sits centred in the freed space, not left-aligned.

### Evidence captures (round 4)
- `T-20261210-003-workspace-1440.png` — three columns, five materials.
- `-tab-drag-1440.png` — drag of a non-focused tab (viewer switches to it).
- `-two-column-1440.png` — no material open, chat centred at 720px.
- `-viewer-csv-1440.png`, `-viewer-xlsx-1440.png`, `-viewer-image-1440.png`, `-viewer-txt-1440.png`.
- `-preview-1440.png`, `-workspace-390.png`.

## Client review round 5 — copy removals

- Removed the tab-strip hint “Drag tabs to reorder · middle-click or × closes”.
- Removed the Expected-output helper line “Expected output is question copy, not a material file. It
  stays visible while the session is open.”
- Rendered materials remain TXT, MD, XLSX, CSV and **image**; PDF is still not rendered.

### Evidence captures (round 5)
- `T-20261210-003-workspace-1440.png` — three columns, five materials, hints removed.
- `-two-column-1440.png` — no material open, chat centred at 720px.
- `-viewer-image-1440.png` — image rendering retained.
