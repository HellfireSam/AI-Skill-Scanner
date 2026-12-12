# Review round 1 — design and prototype artefacts

Throwaway review material for the first design-approval and prototype-review batch. Nothing here
ships: the PNGs are the review artefact, the HTML is the source they were rendered from, and the
notes say what each artefact asks the client to approve. Implementation tickets consume the
approved decision, not these files.

Tickets covered: **#228, #236, #242, #263, #269, #271, #273**.
The review-round workflow (one safe + two bold directions, proxy review, iterate, post tickets on
confirmation) is documented in [docs/review/README.md](../README.md).

## Open it

```bash
npm run review:serve      # http://127.0.0.1:4175/docs/review/  (Flow + Design revisions)
npm run review:capture    # regenerate every PNG (playwright/chromium must be installed)
npm run review:capture 228 263   # regenerate one ticket's PNGs
```

Through the code-server / VS Code web proxy (the server binds every interface for this):

```
http://<the-host-you-use-for-vscode-web>:8080/proxy/4175/docs/review/
```

The home has two features: **Application flow** (a left tree of nodes with dummy data; buttons inside
each screen follow the flow) and **Design revisions** (this round, node by node). The round index is
also at `/proxy/4175/docs/review/round-1/`.

Open an artefact's `surface.html?view=…` in the browser at the width it ships at; the review bar
at the top of the page names the ticket and the view. Each folder's PNGs are the rendered product
surface only (the review chrome is cropped off).

The surfaces use the shipped design system: `assets/app.css` is a copy of the repo's
`src/app/globals.css`, `assets/fonts/` the self-hosted Charis SIL/Arimo faces, and
`assets/chrome.js` reproduces the current header, Settings menu and icon set. `assets/review.css`
adds only the components the proposed surfaces need.

## The artefacts

| Ticket | Kind | Artefact | What approval settles |
| --- | --- | --- | --- |
| #228 | PNG | [`228-rubric-rule-row/`](228-rubric-rule-row/) | The rubric rule row: title left, **Direction A inline metadata** right, criteria aligned under the title; drag reorder |
| #236 | Wireframes + ADR + vocabulary | [`236-platform-defaults/`](236-platform-defaults/) | **Configuration templates** portal — selected default at the top, rest alphabetical, drag disabled, Make default moves the row top (no promoted indicator/tag/column/inspector); full-width rows with Edit/Export/Remove; search under the type tabs. Editor revamped to the question-config pattern: left navigator, one long page, validation moved into a page section with end/top/header options; import/export |
| #242 | Wireframes + ADR + taxonomy + vocabulary | [`242-assignment-spike/`](242-assignment-spike/) | The delivered item is called **Assessment** (searchable list, edit-icon actions, one separator under the filter row, New assessment builder); **Light · ruled sections** chosen; **Publish at the top**; compact Examinee rows; assessment-level Attempt policy; full static **Preview report** (not yet granularity-driven); Assessment import/export |
| #263 | PNG | [`263-mcq-workbench/`](263-mcq-workbench/) | Multiple Choice question config with the shared vertical left panel: one long page; product-style draggable Materials (no Shown-to-examinee control); draggable options; no Function config; **Enable multiple selection**; rationale merged into Answer options (no visibility helper) |
| #269 | Clickable prototype + ADR amendment | [`269-guardrails-prototype/`](269-guardrails-prototype/) | Guardrails on Single prompt Questions: shared vertical config navigator and one long page; Materials with Shown to examinee / Shared with agent; Validation moved into a page section; full-screen conversation-style Take screen |
| #271 | Clickable prototype | [`271-single-turn-session-prototype/`](271-single-turn-session-prototype/) | The unified single-turn session using the whole screen: Question with Materials below it on the left, the answer surface on the right, focus-mode header, one submit action, direct finish to the report |
| #273 | PNG | [`273-material-picker/`](273-material-picker/) | One floating Insert control: Materials and Question variables grouped in the window; the problem statement variable shows the problem statement content and `{{materials}}` shows the full Material content; click-to-insert; session-token hint hidden as a tooltip |

## What each review asks for

- **#228** — approve the row structure with **Direction A inline metadata** (chosen), criteria aligned
  after the grip, and drag reorder. Browse defaults has been removed from the Scoring tab.
- **#236** — selected default at the top, rest alphabetical; Make default moves the row; no promoted
  indicator/tag/column/inspector; full-width rows with Edit/Export/Remove; search under the type tabs.
  The editor uses a left navigator and one long page; choose the validation **end section**
  (recommended), **top section** or **header strip**.
- **#242** — the interface uses **Assessment** for the delivered item; confirm whether the model also
  collapses to one Assessment entity or keeps an internal Assignment term. **Light · ruled sections**
  is chosen; Publish is at the top; the list has one separator and edit-icon actions. Confirm the
  static preview caveat and import/export scope.
- **#263** — approve the shared vertical left-panel layout and one long page. Materials use the
  conversation cards (no Shown-to-examinee control), Materials and options drag to reorder, the
  Function config is removed, **Enable multiple selection** is the control, and the rationale is
  merged into Answer options with no visibility helper.
- **#269** — run the prototype: authoring with the shared vertical navigator and one long page
  (Validation moved to a page section) → blocked submission → safe submission → report evidence.
  Approve **block before the agent executes** and the amendment consequences.
- **#271** — run both Question types in preview and employee modes on the full screen: Question with
  Materials below it on the left, the answer surface on the right, select or write, submit through
  the shared confirmation, land directly on the report; then try **Time is up**. Approve the
  focus-mode shell and the retirement of the inline result view and its New attempt / View report
  pair.
- **#273** — approve the single **Insert** button and floating picker. The window groups Materials and
  Question variables; the **problem statement** content window shows the statement, `{{materials}}`
  shows the full Material content the agent sees. Click a row to insert; no Enter/Esc. The Session
  token hint is an info tooltip.

## Conventions

- One decision per artefact; where a ticket asks a question, the artefact shows the recommended
  answer and the notes record the alternative.
- Copy follows `CONTEXT.md` and `DESIGN.md`: sentence case, no terminal full stops on interface
  labels, state as a word plus the square marker, no invented claims.
- The artefacts do not change product code, the database, the seed or the test suites. ADR drafts
  live here until approved, then move to `docs/adr/` with the next number.
