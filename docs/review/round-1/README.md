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
| #228 | PNG | [`228-rubric-rule-row/`](228-rubric-rule-row/) | The rubric rule row: title left, metadata right, criteria aligned under the title, plus two bold metadata directions (inline ledger / metric stack) to choose from; drag reorder |
| #236 | Wireframes + ADR + vocabulary | [`236-platform-defaults/`](236-platform-defaults/) | **Configuration templates** portal — final Ledger library, reached from the Question log: alphabetical ordering, drag disabled, **Make default** action with a single default line (no tag/column/inspector), full-width rows with Edit/Export/Remove, search under the type tabs; editable editor; import/export; ADR (no versions/history/authors, Browse defaults retired, Attempt policy excluded from templates) |
| #242 | Wireframes + ADR + taxonomy + vocabulary | [`242-assignment-spike/`](242-assignment-spike/) | The delivered item is called **Assessment** (searchable Assessments list, New assessment builder); light navigator in two treatments (ruled sections / serif chapter heads); compact Examinee rows; assessment-level Attempt policy; full **Preview report** (static representative, not yet granularity-driven); Assessment import/export; no standalone granularity page |
| #263 | PNG | [`263-mcq-workbench/`](263-mcq-workbench/) | The consolidated Multiple Choice workbench: one tab, product-style draggable Materials with no Shown-to-examinee control, draggable options, no Function config, **Enable multiple selection**, rationale and ready line |
| #269 | Clickable prototype + ADR amendment | [`269-guardrails-prototype/`](269-guardrails-prototype/) | Guardrails on Single prompt Questions: block before the agent runs, refusal evidence, Ready/validation consequences, the Materials plate with Shown to examinee / Shared with agent, and the full-screen conversation-style Take screen |
| #271 | Clickable prototype | [`271-single-turn-session-prototype/`](271-single-turn-session-prototype/) | The unified single-turn session using the whole screen: Question with Materials below it on the left, the answer surface on the right, focus-mode header, one submit action, direct finish to the report |
| #273 | PNG | [`273-material-picker/`](273-material-picker/) | One floating Insert control for the system prompt and Assessment criteria: Materials and Question variables grouped in the window, hover content window, click-to-insert |

## What each review asks for

- **#228** — approve the row structure (title left, metadata right, criteria aligned after the grip,
  drag reorder) and choose one of the two bold metadata directions: **A inline ledger** or **B metric
  stack**. Browse defaults has been removed from the Scoring tab per the #236 review.
- **#236** — final direction: alphabetical template library reached from the **Question log**;
  drag disabled; Make default action with a single default line (no tag, column or inspector);
  full-width rows with Edit/Export/Remove; search under the type tabs. Confirm the default line and
  the removal of the right-hand inspector.
- **#242** — the interface now uses **Assessment** for the delivered item; confirm whether the model
  also collapses to one Assessment entity or keeps an internal Assignment term. Choose **light · ruled
  sections** or **light · serif chapter heads** for the navigator. Confirm the searchable Assessments
  list, compact Examinee rows, the fact that the preview is static/incomplete for now, and the
  Assessment import/export scope.
- **#263** — approve the single-tab arrangement and the placement decisions, with the review
  changes: Materials use the conversation-question configuration cards (no Shown-to-examinee
  control), Materials and options drag to reorder, the per-Question Function config is removed, the
  answer-options helper line is removed, and the control is renamed **Enable multiple selection**.
  The optional **Why this is correct** rationale replaces Expected output.
- **#269** — run the prototype: authoring cards → blocked submission → safe submission → report
  evidence. Approve **block before the agent executes** and the consequences in the amendment draft.
  The authoring page has Materials with **Shown to examinee** and **Shared with agent**; the Take
  screen is the full-screen conversation layout with Question and Materials on the left.
- **#271** — run both Question types in preview and employee modes on the full screen: Question with
  Materials below it on the left, the answer surface on the right, select or write, submit through
  the shared confirmation, land directly on the report; then try **Time is up**. Approve the
  focus-mode shell and the retirement of the inline result view and its New attempt / View report
  pair.
- **#273** — approve the single **Insert** button and its **floating picker**: the window groups
  Materials and Question variables, overlays the editor rather than taking layout space, and moving
  over a Material opens a floating content window. Rows are clicked to insert; no Enter/Esc
  requirement.

## Conventions

- One decision per artefact; where a ticket asks a question, the artefact shows the recommended
  answer and the notes record the alternative.
- Copy follows `CONTEXT.md` and `DESIGN.md`: sentence case, no terminal full stops on interface
  labels, state as a word plus the square marker, no invented claims.
- The artefacts do not change product code, the database, the seed or the test suites. ADR drafts
  live here until approved, then move to `docs/adr/` with the next number.
