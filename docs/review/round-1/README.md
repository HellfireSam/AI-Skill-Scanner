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
npm run review:serve      # http://127.0.0.1:4175/docs/review/round-1/
npm run review:capture    # regenerate every PNG (playwright/chromium must be installed)
npm run review:capture 228 263   # regenerate one ticket's PNGs
```

Through the code-server / VS Code web proxy (the server binds every interface for this):

```
http://<the-host-you-use-for-vscode-web>:8080/proxy/4175/docs/review/round-1/
```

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
| #236 | Wireframes + ADR + vocabulary | [`236-platform-defaults/`](236-platform-defaults/) | **Configuration templates** portal: one safe direction and two bold directions (Safe · The Register; Bold 1 · The Studio; Bold 2 · The Ledger), Assessment → Question type → partial template library, default selected with a checkbox that moves the template to the top, editable editor, import/export; ADR (no versions/history/authors, Browse defaults retired, Attempt policy excluded from templates and authored on the Assignment) |
| #242 | Wireframes + ADR + taxonomy + vocabulary | [`242-assignment-spike/`](242-assignment-spike/) | Assessment vs assignment, the builder, audience picker, shared attempt policy, report-granularity taxonomy |
| #263 | PNG | [`263-mcq-workbench/`](263-mcq-workbench/) | The consolidated Multiple Choice workbench: one tab, materials, automatic options, rationale, multi-select placement, ready line |
| #269 | Clickable prototype + ADR amendment | [`269-guardrails-prototype/`](269-guardrails-prototype/) | Guardrails on Single prompt Questions: block before the agent runs, refusal evidence, Ready/validation consequences |
| #271 | Clickable prototype | [`271-single-turn-session-prototype/`](271-single-turn-session-prototype/) | The unified single-turn session: focus-mode shell, one submit action, direct finish to the report, preview parity |
| #273 | PNG | [`273-material-picker/`](273-material-picker/) | The Insert material picker in the system prompt and Assessment criteria, the exact-value preview, insertion at the caret |

## What each review asks for

- **#228** — approve the final row: title left, quiet metadata right-aligned beside the buttons,
  criteria beneath; drag grips reorder the rubric fields (keyboard alternative required). Browse
  defaults has been removed from the Scoring tab per the #236 review. Compare against the
  comparison sheet.
- **#236** — choose a direction: **Safe · The Register** (closest to the current product),
  **Bold 1 · The Studio** (ink assessment rail, editorial library) or **Bold 2 · The Ledger**
  (dense grid + inspector). Approve the revised model: partial configuration templates scoped to
  Assessment + Question type; the default is a **Default checkbox**, checking another moves it to the
  top; no oversized default block; no versions/history/authors; Admin-owned; import/export; Browse
  defaults retired; Attempt policy excluded from templates and authored on the Assignment.
- **#242** — approve the container name **Assessment**, the separate **Assignment** entity, the
  audience snapshot rule, the shared attempt policy, and the granularity taxonomy/defaults. These
  names and values are consumed by every later assignment/report ticket.
- **#263** — approve the single-tab arrangement and the placement decisions; note that the
  generic **Expected output** field is replaced on Multiple Choice by the optional **Why this is
  correct** rationale (the alternative would be two overlapping explanation fields).
- **#269** — run the prototype: authoring cards → blocked submission → safe submission → report
  evidence. Approve **block before the agent executes** and the consequences in the amendment draft.
- **#271** — run both Question types in preview and employee modes: select, submit through the
  shared confirmation, land directly on the report; then try **Time is up**. Approve the focus-mode
  shell and the retirement of the inline result view and its New attempt / View report pair.
- **#273** — approve the Insert material button and inline picker; the **Question variables**
  control beside it is the decision that keeps `{{materials}}` and `{{questionContext}}`
  insertable without re-introducing the always-listed chip row.

## Conventions

- One decision per artefact; where a ticket asks a question, the artefact shows the recommended
  answer and the notes record the alternative.
- Copy follows `CONTEXT.md` and `DESIGN.md`: sentence case, no terminal full stops on interface
  labels, state as a word plus the square marker, no invented claims.
- The artefacts do not change product code, the database, the seed or the test suites. ADR drafts
  live here until approved, then move to `docs/adr/` with the next number.
