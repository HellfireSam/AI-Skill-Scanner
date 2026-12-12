# Wireframe Reworker — design review rounds

This folder is how design work is brainstormed and approved before it becomes implementation
tickets. Nothing in `docs/review/` ships. The artefacts are throwaway: the PNGs are the review
evidence, the HTML is the source they were rendered from, and the notes record what each round asks
the client to decide. Implementation tickets consume the approved decision, not these files.

## Wireframe Reworker: source tree → ticket → rework → source

The repo uses **Wireframe Reworker**, a ticket-gated UI rework workflow. The authoritative,
AI-readable contract is [`WORKFLOW.md`](WORKFLOW.md); read it before touching anything under
`docs/review/`. Start with [`BOOTUP.md`](BOOTUP.md) to serve the surfaces directly or through the
VS Code web / code-server proxy.

- **Source tree** (`docs/review/src/`) — static captures of the current shipped implementation, with
  real visuals and dummy data. See [`SOURCE-CAPTURE.md`](SOURCE-CAPTURE.md).
- **Rework space** (`docs/review/rework/`) — source truth plus **confirmed** tickets only.
- **Review kit** (`docs/review/kit/`) — copy-paste proposal components (review bar, header, rubric rows,
  pickers, session shell, file viewers) so a mock is composed in minutes, not rebuilt from captured pages.
- **Bootup guide** (`docs/review/BOOTUP.md`) — the official start-up guide: prerequisites, direct boot
  without a proxy, the VS Code web / code-server proxy path, the everyday loop and troubleshooting.
- **Agent policy** (`docs/review/AGENT-POLICY.md`) — one writer, one decision per sketch, timeboxes, no
  iframe hacks, no self-QA theatre.
- **Backend-shaped decisions** (`docs/specs/`) — one-page spec drafts reviewed outside the UIUX loop and
  linked from the ticket notes.
- **Ticket board** (`docs/review/tickets/`) — every proposal, including unconfirmed ones. Ticket
  titles and descriptions are editable there behind an **Edit** button; status changes stay separate.
  The legacy round-1 reviews are imported as consideration tickets (`T-R1-228` … `T-R1-273`).

Unconfirmed tickets never enter rework. Confirmed tickets do not enter the source tree until the src
change is implemented and the source snapshot is refreshed. Every ticket records **Issued by**.
Before raising one, `git pull` and check the board for an existing ticket or conflicting owner; after
creating it, commit and push the ticket and generated indexes so the board state is published. The
old `flow/` and `round-1/` pages are kept as legacy review material.

## Running locally without the proxy (macOS, Windows, Linux)

The review server is a plain Node static server; the VS Code proxy is only one way to reach it.
Node 20+ is the only prerequisite. From the repository root:

```bash
npm install
npm run review:serve
```

Then open `http://127.0.0.1:4175/docs/review/`.

- **macOS:** `open http://127.0.0.1:4175/docs/review/` (or just paste it into the browser).
- **Windows PowerShell:** `Start-Process http://127.0.0.1:4175/docs/review/`.
- **Linux:** `xdg-open http://127.0.0.1:4175/docs/review/`.

The server stays in the terminal; stop it with `Ctrl+C`. Use `REVIEW_PORT` to change the port
(`REVIEW_PORT=4176 npm run review:serve` on macOS/Linux,
`$env:REVIEW_PORT=4176; npm run review:serve` in PowerShell). Set `REVIEW_HOST=127.0.0.1` if the OS
firewall prompts. Capture PNGs with `npx playwright install chromium` once, then
`npm run review:capture`; `REVIEW_BASE_URL` can point the capture script at another host/port.
Review links are relative and the persistent review navigation resolves the `/docs/review/` root
from the current URL, so the same pages work under the proxy and on plain
`http://localhost:4175`.

## Reconciling two workstreams

Use one owner per layer, and keep the seam explicit:

| Workstream | Owns | Does not edit |
| --- | --- | --- |
| Review/design | `docs/review/**` — surfaces, notes, ADRs, PNGs | `src/**` |
| Product UI | `src/**` — components, pages, design tokens | `docs/review/**` |

The seam is the stylesheet: `src/app/globals.css` is canonical. The review copy at
`docs/review/round-1/assets/app.css` is generated from it:

```powershell
npm run review:sync-css    # product globals.css -> review asset copy
npm run review:check-css   # fail if the copy has drifted
```

Rules that keep the two branches mergeable:

- **Do not hand-edit the generated review CSS.** Change `src/app/globals.css`, run
  `review:sync-css`, recapture the affected surfaces, and commit the review asset separately.
- **Do not merge `docs/review/**` into a product implementation branch.** Review artefacts are
  throwaway; the approved decision goes into the issue, then into implementation tickets.
- **Split branches by layer, not by ticket.** A review branch (`review/round-N`) and a product-UI
  branch (`ui/<area>`) can both merge to `main` independently. If a design changes while the product
  branch is open, land the review change first, capture it, and point the product owner at the new
  note/PNGs; rebase the product branch on `main` rather than copying review HTML.
- **Keep one ticket's files in one owner's hands.** If both people need to touch the same surface,
  the review owner writes the mock and the product owner implements from the approved note; they do
  not both edit the same HTML.
- **Share through git, not the proxy.** Push the branch; the Windows reviewer pulls and runs
  `npm run review:serve`. PNGs in the ticket are the visual evidence, so the other person does not
  need the same host or proxy prefix.
- **Before requesting review**, run `npm run review:check-css`; path/line-ending issues are already
  normalised by `.gitattributes` (`eol=lf`).

## Legacy review surfaces (round 1)

The legacy round-1 review server has two features. They are kept for history; the current workflow above is the source/rework/ticket workflow.

1. **Flow — `docs/review/flow/`.** A tree of application nodes with dummy data and no backend. The
   tree selects a screen; buttons and links inside the screen follow the same flow, so the platform
   can be walked end to end. The flow tree is review chrome, not a product design. Each node can
   carry a link to the design revision for that screen.
2. **Design revisions — `docs/review/round-N/`.** The individual designs under focus for this round:
   the surface HTML, the rendered PNGs and the notes/ADR that say what to approve.

Both surfaces always show the review navigation: **Review home · Design revisions · Flow ·
Workflow**. The flow shell carries it in its top bar; every review surface adds it to the sticky
review bar (it is hidden only in captured PNGs, where `chrome=0` hides the review chrome).

`docs/review/index.html` is the home for both. Through the proxy, open
`/proxy/4175/docs/review/` and choose either feature.

### How the flow is wired

- `docs/review/flow/index.html` holds the tree (`NODES`, `GROUPS`), the frame and the hash router.
- A designed screen is the actual review surface, framed with `?chrome=0&controls=0` (no review
  chrome, no design-choice bar). A simple screen is a page under `flow/screens/` using the same
  app.css/chrome.js/review.js and a shared `flow-screens.css`.
- A link navigates the flow by carrying `data-flow="<node>"`. The shared `chrome.js` marks the app
  header links; `review.js` catches `data-flow` clicks inside the frame and posts
  `{ type: "flow:navigate", node }` to the shell. The shell changes the node and the active tree
  item.
- The tree currently covers the page types the application can render in this review: Dashboard;
  Question log; **Question config · Multiple choice, Single prompt and Conversation**; Configuration
  templates and **Template config · Multiple choice, Single prompt and Conversation**; the searchable Assessments list, New assessment and the assessment report preview;
  Examinee home; **Session · Multiple choice, Single prompt and Conversation**; a Session report;
  Manage accounts; and the operator pages (Platform defaults, Usage & cost, Configuration register,
  Platform record). The three Session screens use the product's **conversation session shell**:
  focus header, case-file rail with Problem statement and Materials on the left, and the right-hand
  surface varied by question type (chat transcript/composer for Conversation, answer surface for MCQ
  and Single prompt). Template configuration pages use the same section layout without Validation.
  Similar detail pages are represented by one dummy listed page rather than every row.
- The tree has its own **Filter pages** field and a **Hide panel / Show panel** toggle. Hiding it
  lets the framed screen take the full browser width for an authentic webpage view; the preference
  is kept in local storage. The Settings menu items in the product header are wired to the operator
  nodes; the primary-nav buttons are wired to their pages.
- To add a node: add it to `NODES`/`GROUPS`, add or point to its screen, and give its buttons the
  matching `data-flow` value. New screen pages must set
  `window.__REVIEW_ASSET_BASE = "../../round-1/assets/"` before loading `chrome.js`.
- The flow is dummy-data only. No server state, no database, no backend.

## The loop

1. **Frame the ticket.** Read the issue and the domain docs (`CONTEXT.md`, `docs/adr/`,
   `DESIGN.md`). State the decision the round must settle and the constraints that are not up for
   debate (brand, wording, data model, existing components).
2. **Make one safe direction and two bold directions.** Every design round produces three complete
   options for the same model:
   - the **safe** direction stays closest to the shipped product and is the low-risk fallback;
   - the **two bold** directions may each make one or two deliberate structural or visual moves
     (a new spatial metaphor, density, an ink surface, a different interaction model) while keeping
     the product's tokens, voice, accessibility and domain rules.
   The options share the same data and the same domain model, so the client can compare direction,
   not scope. Name them (e.g. `Safe · The Register`, `Bold 1 · The Studio`, `Bold 2 · The Ledger`)
   and make the recommendation explicit in the notes.
3. **Build reviewable surfaces, not production code.** Put the artefact in
   `docs/review/round-N/<ticket>-<slug>/` as:
   - `surface.html` — the mock, reusing `docs/review/round-1/assets/` (the app CSS copy, self-hosted
     fonts, chrome and review helpers); review-only components live in `assets/review.css`;
   - `notes.md` — what the round asks, how the options differ, the recommendation and the open
     questions;
   - ADR draft / vocabulary / taxonomy where the ticket needs them;
   - rendered PNGs for desktop and narrow where the surface is responsive.
   These files never become the product implementation.
4. **Render and check.** Run `npm run review:capture [ticket...]` and look at the PNGs. For each
   surface, follow the design review discipline: run the design detector, check the type ramp,
   contrast, focus states, keyboard paths, and mobile wrapping. Capture with `chrome=0` and hide the
   review bar; PNGs show only the product surface.
5. **Host it through the proxy.** Start the review server (`npm run review:serve`) — it binds every
   interface and serves `docs/review/` on port 4175 — then open the review home through the
   code-server / VS Code web proxy:
   `http://<the-host-you-use-for-vscode-web>:8080/proxy/4175/docs/review/`.
   Choose **Application flow** to walk the platform or **Design revisions** to review the current
   round. The flow's tree selects nodes; each node links to its design revision. A round folder's
   `README.md`/`notes.md` says what to approve.
6. **Post the round to the ticket.** Put the options, the recommendation and the raw PNG links in the
   GitHub issue, and link the ADR draft / vocabulary / notes. Say explicitly what is being asked
   (choose a direction, approve a model, confirm a copy line). The comment is the durable review
   record; the proxy server is only the viewing surface.
7. **Iterate in the issue.** Review comments change the artefact, not the product. Re-render, update
   the notes and the ADR draft, and post a short follow-up comment explaining what changed and
   linking the new images; keep the branch commit in the comment when the images need stable raw
   URLs.
8. **On approval, post the tickets.** When the client confirms a direction or model, record the
   approval in the ticket (a comment with the chosen option and the linked commit), then create or
   update the implementation tickets. The design round is done at that point; do not keep polishing
   the throwaway HTML.
9. **Clean up the review branch if asked.** The round artefacts stay on the review branch for
   reference; they are not merged into product source.

## Rules of the round

- **One safe + two bold, always.** The safe option is not a straw man; it must be shippable in the
  current system. The bold options are not cosmetic skins: each must make a clear positional bet
  that can be discussed and rejected.
- **Same model across options.** Do not hide scope differences inside a visual direction; the ADR /
  notes own the model, the options own the expression.
- **Only confirmed design decisions become tickets.** Until the client confirms, work stays in the
  review folder. After confirmation, the ticket links the approval comment and the chosen artefact.
- **No fake production edits.** The round does not change product code, the database, the seed or
  the test suites; the product files stay untouched.
- **Wording is part of the design.** Copy follows `CONTEXT.md` and `DESIGN.md`; every element must
  earn its place. Do not add text just to fill a layout.
- **Review with the real medium.** The client reviews via the proxy and the issue comments; the
  static PNGs are the record. Test the interactive mock in a browser at desktop and narrow widths
  before posting.

## Round index template

```
docs/review/
  README.md              # this workflow
  index.html             # review home: Flow + Design revisions
  flow/
    index.html           # the application flow tree + frame
    screens/             # dummy-data screens that are not a design revision
  round-N/
    README.md            # index: tickets, links, what each round asks
    index.html           # clickable round index
    assets/              # app.css copy, fonts, chrome.js, review.js, review.css
    <ticket>-<slug>/
      surface.html       # reviewable mock (+ ?view= / ?option= / variant states)
      notes.md           # what is asked, options, recommendation, open questions
      adr-draft.md       # when the ticket needs a decision record
      vocabulary.md      # when the ticket introduces or amends domain terms
      <ticket>-<state>-1440.png / -390.png
```

See `docs/review/round-1/` for the first round and `docs/review/round-1/README.md` for its index.
