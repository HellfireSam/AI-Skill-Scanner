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
| #228 | PNG | [`228-rubric-rule-row/`](228-rubric-rule-row/) | The rubric rule metadata row: quiet labels, tabular values, one stable rhythm across rule blocks |
| #236 | Wireframes + ADR + vocabulary | [`236-platform-defaults/`](236-platform-defaults/) | **Configuration templates** portal — chosen direction **Bold 2 · The Ledger**, reached from the Question log: no Contents column, no helper sentence; two choices for the default control (radio / Make default action) and for search placement (inline / full-width); editable editor; import/export; ADR (no versions/history/authors, Browse defaults retired, Attempt policy excluded from templates and authored on the Assignment) |
| #242 | Wireframes + ADR + taxonomy + vocabulary | [`242-assignment-spike/`](242-assignment-spike/) | Assessment vs assignment, one builder with a sticky left navigator (light / ink), compact Examinee rows, shared attempt policy, report-granularity matrix with a full **Preview report**, Assessment import/export; the standalone granularity page and miniature Employee view are removed |
| #263 | PNG | [`263-mcq-workbench/`](263-mcq-workbench/) | The consolidated Multiple Choice workbench: one tab, product-style draggable Materials with no Shown-to-examinee control, draggable options, no Function config, **Enable multiple selection**, rationale and ready line |
| #269 | Clickable prototype + ADR amendment | [`269-guardrails-prototype/`](269-guardrails-prototype/) | Guardrails on Single prompt Questions: block before the agent runs, refusal evidence, Ready/validation consequences, plus the Materials plate with Shown to examinee / Shared with agent |
| #271 | Clickable prototype | [`271-single-turn-session-prototype/`](271-single-turn-session-prototype/) | The unified single-turn session using the whole screen: Materials left, Question + answer right, focus-mode header, one submit action, direct finish to the report |
| #273 | PNG | [`273-material-picker/`](273-material-picker/) | The floating Insert material picker in the system prompt and Assessment criteria, the hover content window, insertion at the caret |

## What each review asks for

- **#228** — approve the final row: title left, quiet metadata right-aligned beside the buttons,
  criteria beneath; drag grips reorder the rubric fields (keyboard alternative required). Browse
  defaults has been removed from the Scoring tab per the #236 review. Compare against the
  comparison sheet.
- **#236** — the chosen direction is **Bold 2 · The Ledger**. Approve the two refinements: the
  **default control** (single-select radio, or a Make default action) and the **search placement**
  (beside the filters, or a full-width bar). It is reached from the **Question log**, the Contents
  column and helper sentence are gone, and there is no oversized default block, Attempt policy,
  history or authorship. Browse defaults remains retired.
- **#242** — approve the container name **Assessment**, the separate **Assignment** entity, the
  **Examinee snapshot** rule, the shared attempt policy, and the granularity taxonomy/defaults; choose
  the **light or ink left navigator**. Confirm the compact Examinee rows, the full report preview and
  the Assessment import/export. These names and values are consumed by every later
  assignment/report ticket.
- **#263** — approve the single-tab arrangement and the placement decisions, with the review
  changes: Materials use the conversation-question configuration cards (no Shown-to-examinee
  control), Materials and options drag to reorder, the per-Question Function config is removed, the
  answer-options helper line is removed, and the control is renamed **Enable multiple selection**.
  The optional **Why this is correct** rationale replaces Expected output.
- **#269** — run the prototype: authoring cards → blocked submission → safe submission → report
  evidence. Approve **block before the agent executes** and the consequences in the amendment draft.
  The authoring page now has Materials with **Shown to examinee** and **Shared with agent**, no
  per-Question Function config and no asterisk on the task-relevant statement.
- **#271** — run both Question types in preview and employee modes on the full screen: Materials on
  the left, the Question and answer control on the right, select or write, submit through the shared
  confirmation, land directly on the report; then try **Time is up**. Approve the focus-mode shell
  and the retirement of the inline result view and its New attempt / View report pair.
- **#273** — approve the Insert material button and the **floating picker**: it overlays the editor
  rather than taking layout space, and moving over a Material opens a floating content window. The
  **Question variables** control beside it keeps `{{materials}}` and `{{questionContext}}`
  insertable without re-introducing the always-listed chip row.

## Conventions

- One decision per artefact; where a ticket asks a question, the artefact shows the recommended
  answer and the notes record the alternative.
- Copy follows `CONTEXT.md` and `DESIGN.md`: sentence case, no terminal full stops on interface
  labels, state as a word plus the square marker, no invented claims.
- The artefacts do not change product code, the database, the seed or the test suites. ADR drafts
  live here until approved, then move to `docs/adr/` with the next number.
