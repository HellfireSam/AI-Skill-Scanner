# Wireframe Reworker — workflow instructions for people and AI agents

Read this file before creating, editing or confirming any review artefact. **Wireframe Reworker** is
the name of this UI rework workflow in this repo; this file is its contract. The older round-1 flow
and design revisions are retired from the working tree and preserved on the `repo-archive` branch
(see [`ARCHIVE.md`](ARCHIVE.md)); they are not a working surface.

**Starting up?** Read [`BOOTUP.md`](BOOTUP.md) for the direct (no-proxy) boot, the VS Code
web / code-server proxy boot, and the everyday loop. This file defines the rules; the bootup guide
gets the surfaces running.

## The three surfaces

| Surface | Path | Contains | Does not contain |
| --- | --- | --- | --- |
| **Source tree** | `docs/review/src/` | Current shipped implementation snapshots and flow | Any proposal, sketch or unmerged change |
| **Rework space** | `docs/review/rework/` | Source truth plus **confirmed** tickets only | Unconfirmed proposals |
| **Ticket board** | `docs/review/tickets/` | Every ticket and every proposal, whatever its state | A second copy of the source truth |

The home page is `docs/review/index.html`. Run the server with `npm run review:serve` and open
`http://127.0.0.1:4175/docs/review/`. No proxy is required, on macOS or Windows.

## Invariants

1. **The source tree is the truth.** It is refreshed only after an implemented src rework lands. Never
   put a proposal in `docs/review/src/`, and never update it from a ticket that has not shipped.
2. **A rework is a ticket.** Every tree-flow change and every UI/UX or interaction change is logged
   as a ticket under `docs/review/tickets/<id>/`.
3. **Unconfirmed means not in rework.** The rework manifest is generated. A ticket enters it only
   after a person confirms it on the ticket board.
4. **Raise a ticket from a clean, current board.** Before creating a ticket, run `git pull` and check
   the ticket board for an existing ticket or a conflicting owner. After creating it, commit and push
   the ticket directory and generated indexes so everyone sees the new board state.
5. **Confirmed is not implemented.** Confirmation moves a proposal into the rework space. The source
   tree changes only when the corresponding change has been implemented in `src/` and the source
   snapshot is refreshed.
6. **AI agents never confirm, reject or mark implemented.** Those are user actions on the ticket
   board. An AI may create a proposal, update it after feedback, and report it ready.
7. **Review artefacts never become product code.** Approved decisions become implementation tickets
   and then `src/` changes; the HTML under `docs/review/` stays review-only.
8. **Stay in the ticket directory.** While working on a ticket, the only files an AI writes are under
   `docs/review/tickets/<id>/`. It must not edit `docs/review/rework/**`, `docs/review/src/**` or
   `src/**`.

### Legacy round-1 tickets

The round-1 reviews (`T-R1-228` … `T-R1-273`) and the surfaces they pointed at are **archived** on the
`repo-archive` branch, together with the implemented site-header ticket and the legacy round-1 flow.
They are not on the current board and must not be re-added; the live board contains current tickets
only. If a past proposal is needed as reference, open the archive branch ([`ARCHIVE.md`](ARCHIVE.md))
and cite it from the new ticket's notes — never copy the legacy artefacts back into the live tree.

## Ticket lifecycle

```
 consideration ──(user confirms)──▶ confirmed ──(src change merged + snapshot refreshed)──▶ implemented
       │                                  │
       └────────(user rejects)────────────┴──▶ rejected
```

- **consideration** — proposal under review; visible on the board, not in rework.
- **confirmed** — user has approved the design; `review:build-tickets` now includes it in rework.
- **implemented** — the change has shipped in `src/` and the source tree snapshot has been refreshed.
- **rejected** — not pursued; visible on the board, never in rework or source.

The board can move a ticket back to consideration (reopen) if review continues.

## Directory contract

```
docs/review/
  src/
    manifest.json              current source tree; paths relative to src/index.html
  rework/
    manifest.json              generated from src + confirmed/implemented tickets
  tickets/
    index.json                 generated board index; do not hand-edit
    ticket.html                generic ticket detail viewer
    T-YYYYMMDD-NNN/
      ticket.json              ticket state and proposal registration
      notes.md                 human/AI working notes
      proposal/                proposal screens and optional captures
```

### ticket.json

```json
{
  "id": "T-20261210-001",
  "title": "Short rework title",
  "status": "consideration",
  "issuedBy": "Your name",
  "target": "uiux",
  "nodes": ["dashboard"],
  "brief": "What should change and what must stay the same.",
  "summary": "One-line summary once a proposal exists.",
  "createdAt": "2026-12-10T09:00:00.000Z",
  "updatedAt": "2026-12-10T09:30:00.000Z",
  "confirmedAt": null,
  "implementedAt": null,
  "proposal": {
    "screens": { "dashboard": "proposal/dashboard.html" },
    "nodes": {},
    "groups": null
  }
}
```

- `target` is `uiux`, `tree-flow` or `both`.
- `proposal.screens` maps a **rework node id** to a proposal HTML file relative to the ticket
  directory. The screen is shown in the ticket viewer and, once confirmed, becomes that node's screen
  in the rework tree. Only current tickets are on the board; archived legacy screens are not
  resolvable from here.
- `proposal.nodes` adds or overrides node entries (`label`, `group`, `parent`, `src`, …) for tree-flow
  changes.
- `proposal.groups` replaces the rework groups array when the tree structure itself changes.
- A confirmed ticket's screen is referenced as
  `../tickets/<id>/<proposal.screens[node]>` from the rework manifest. The file stays in the ticket
  directory; it is copied nowhere.
- Proposal screens must link the captured stylesheet at `docs/review/src/assets/captured.css` and the
  kit's `kit.css` and `kit.js` with relative paths from their own location (the kit's recipe), never
  an archived round-1 asset.

## How a person edits a ticket's title or description

Ticket titles and descriptions are editable from the review UI, behind an **Edit** button so a
stray click cannot rewrite a ticket:

- **Ticket board** — each row has an *Edit* button.
- **Ticket detail** — the actions bar has *Edit ticket*.

The drawer edits **Title**, **Summary** and **Description / brief**. Saving rewrites
`tickets/<id>/ticket.json`, bumps `updatedAt`, rebuilds `tickets/index.json` and
`rework/manifest.json`, and keeps the ticket's `notes.md` heading in step when it follows the
standard `# <id> — <title>` first line. Status, target, affected nodes and proposal screens are
**not** editable there: status is the confirm/reject action, and proposals are registered by the
agent inside the ticket directory. Commit and push the ticket directory plus the two generated
files to publish the edit.

## How a person raises a ticket

1. Run `git pull` and open the ticket board. Check for an existing ticket on the same node or any
   owner already working that area. Do not create a duplicate or collide with an active ticket.
2. Open the rework space (`docs/review/rework/`).
3. Click **New rework brief**, fill **Issued by**, title, target, affected nodes and brief, then
   **Create ticket & copy AI prompt**.
4. **Commit and push** the new ticket directory, `docs/review/tickets/index.json` and
   `docs/review/rework/manifest.json` immediately. The push publishes the newest board state so
   colleagues can see the ticket. Do not keep a raised ticket only on your machine.
5. Paste the copied prompt into the AI agent that will do the rework. The prompt includes the ticket
   id, issuer, target, brief and file rules.
6. The AI works under `docs/review/tickets/<id>/` and reports the proposal; the ticket owner commits
   and pushes the proposal.
7. Open the ticket board, inspect the proposal screen, ask for iterations, then **Confirm** or
   **Reject**.
8. Confirming changes only your local generated manifests until you commit and push the ticket status
   and regenerated indexes.

## Interference check before raising

A ticket is a work claim. Before raising one:

- `git pull` first;
- check the ticket board for an existing ticket on the same node, and read its `issuedBy`/notes;
- if someone already owns that area, coordinate rather than opening a second ticket;
- branch from the current integration branch, then push the new ticket state.

The ticket board is only a shared view after the push. A locally created ticket is invisible to
everyone else.

## How an AI agent engages

Read [`AGENT-POLICY.md`](AGENT-POLICY.md) before starting. Short version: one decision per
proposal, one writer per file, sketch in ≤20 minutes, candidate in ≤45, no self-QA theatre.

1. Read `docs/review/WORKFLOW.md`, `docs/review/AGENT-POLICY.md`, the ticket's `ticket.json`
   and `notes.md`, and [`kit/README.md`](kit/README.md).
2. Load the relevant source screen from `docs/review/src/manifest.json`. The source screen is the
   starting truth; do not restyle it unless the brief asks.
3. Compose the proposal from the **review kit**, not from scratch: link
   the captured stylesheet at `docs/review/src/assets/captured.css`, the kit's `kit.css` and
   `kit.js` (with relative paths from the proposal file), and copy
   the components you need from `docs/review/kit/snippets/`. Use the real product copy. If a
   component is missing, add it to the kit (snippet + `kit-` styles) before using it. If a design
   decision is not in the brief or the current source, ask first.
4. Keep the proposal to **one decision with 2–3 switchable variants** (`data-kit-set` buttons)
   and wire only the interactions that are the decision.
5. Register the proposal in `ticket.json` only when it is a candidate or the issuer asks for it:
   - UI/UX or interaction change → `proposal.screens[nodeId] = "proposal/<file>.html"`.
   - Tree/flow change → `proposal.nodes` and/or `proposal.groups`.
   - Update `summary`, `updatedAt` and `notes.md`.
6. Run `npm run review:build-tickets`. This regenerates `tickets/index.json` and the confirmed-only
   `rework/manifest.json`; it does not confirm anything.
7. Report the ticket URL and what changed. If the user asks for revisions, repeat steps 3–6. Never
   change the ticket status yourself.
8. After the user confirms, the ticket appears in the rework tree. If the user asks for
   implementation, make the `src/` change on a separate product branch, then update the source tree
   snapshot and ask the user to mark the ticket implemented (or mark it only if explicitly asked and
   the src change has actually merged).

## Review kit — build from components, not from scratch

[`kit/`](kit/) holds the reusable review components: review bar, full-bleed app header, page and
config shells, rubric field rows (designs A/B/C), material-insert picker, three-column session
shell, standard file viewers, icon chat actions and annotations. The live gallery is
`/docs/review/kit/`.

- Every proposal links the captured stylesheet at `docs/review/src/assets/captured.css` and the kit's
  `kit.css` and `kit.js` with relative paths, and copies its structure from `kit/snippets/`.
- The kit only grows: if something is missing, add a snippet and its `kit-` styles, and add it to
  the gallery. Never fork the kit into a ticket.
- The product chrome is the captured shipped CSS, not a reimplementation.

## Review rendering is full width — do not design for the iframe

The ticket viewer renders a proposal across the full review shell (~1400 px at desktop), and
`Open screen` opens it 1:1 in a tab. The proposal must be a normal 1440 desktop page:

- **No iframe-specific CSS or JS.** No body zoom, no `in-frame` classes, no breakpoint
  neutralisers, no scaled screenshots. Those are a maintenance tax and they lie about the layout.
- Design at 1440 in a real tab; responsive states are checked by resizing the tab.
- `?chrome=0` hides the review bar for clean captures; it must not change the product layout.

## Backend-shaped decisions live in `docs/specs/`

A UIUX ticket is a visual/interaction proposal. If the decision also defines an assessor
payload/protocol, a storage model, a migration, validation semantics or a deployment change, that
part is a **separate one-page spec** under [`docs/specs/`](../specs/README.md):

- Write the spec first (decision, constraints, alternatives, implementation consequences).
- Link it from the ticket's `notes.md`; the proposal shows the UI surface only.
- Do not put protocol versions, fixture plans or migration steps in the proposal or its notes as
  the decision of record — the spec is the record until an ADR supersedes it.

## Agent policy

[`AGENT-POLICY.md`](AGENT-POLICY.md) governs assignment and effort: one writer per file, cold
context for mocks, 20-minute sketch / 45-minute candidate timeboxes, no evidence or index work in
exploratory rounds, one final write, and promotion handled by the Lead.

## Source tree capture

The source tree is a static capture of the shipped UI, not a live application. The capture requires
the app and seeded login only at refresh time; reviewing it requires neither. See
[`SOURCE-CAPTURE.md`](SOURCE-CAPTURE.md) for credentials, the command, the Admin/Employee split and
the interaction adapter. The reviewed template-settings pages were design-only and are archived with
the round-1 flow, not part of the live rework space.

## Source tree refresh (after implementation)

The source tree is not generated from rework. Once a confirmed rework has been implemented in `src/`
and merged:

1. Capture or render the shipped screen(s) from the running application.
2. Update `docs/review/src/manifest.json` and add the corresponding snapshots under
   `docs/review/src/` (or point at the shipped static source screen).
3. Update `updatedAt` and `sourceCommit` in the manifest.
4. Mark the ticket **implemented** on the board.
5. Run `npm run review:build-tickets`; the rework tree keeps the confirmed screen, and the source tree
   now shows the shipped version.

Only step 2/3 make a change visible in the source tree.

## Commands

Getting started (direct or proxy) is documented in [`BOOTUP.md`](BOOTUP.md).

```bash
npm run review:serve          # http://127.0.0.1:4175/docs/review/ (no proxy)
npm run review:capture-src     # refresh the static source tree from the running app
npm run review:test-src        # smoke-test the captured source tree and interactions
npm run review:reset-src-demo  # reset the two demo employees before recapturing sessions
npm run review:build-tickets  # regenerate ticket index + confirmed-only rework manifest
npm run review:check-tickets  # fail if the generated ticket index/rework manifest is stale
npx playwright install chromium
```

The legacy round-1 tooling (artefact capture, round-1 import and the round-1 CSS mirror) moved to the
`repo-archive` branch with the artefacts it produces; see [`ARCHIVE.md`](ARCHIVE.md).

## API used by the board (local review server)

- `POST /api/review/tickets` — create a consideration ticket from
  `{ issuedBy, title, target, nodes, brief }`. `issuedBy` is required.
- `POST /api/review/tickets/:id` — edit a ticket's description from
  `{ title?, summary?, brief? }`. Only the human-facing title/summary/brief change; status, target,
  nodes and proposal are untouched. Used by the board and ticket-detail **Edit** buttons.
- `POST /api/review/tickets/:id/status` — set `confirmed`, `rejected`, `consideration` or
  `implemented`.
- `POST /api/review/build` — rebuild the ticket index and rework manifest.

The server is review-only, local, and has no authentication. Do not expose it beyond the review
network.

## Working with colleagues

The repository is the shared source of truth; `npm run review:serve` is each person's local reader and
the ticket APIs write only to that local checkout. There is no shared review database. A ticket becomes
visible to a colleague when the ticket directory and the generated indexes are committed and pushed.

### The everyday loop

1. **Pull and build locally.** `git pull`, then `npm run review:build-tickets` and
   `npm run review:serve`. Open the source tree, rework space and ticket board from `localhost:4175`.
2. **Check before raising, push after raising.** Check the board for existing tickets on the same
   nodes; create the ticket with **Issued by**; then immediately commit and push the new
   `docs/review/tickets/<id>/` plus the regenerated `tickets/index.json` and
   `rework/manifest.json`. The push is what publishes the board state. The ticket directory is the
   lock: do not edit a ticket another person owns.
3. **The AI works the proposal.** Give it the copied prompt. It writes only under
   `docs/review/tickets/<id>/`, registers proposal screens, runs `npm run review:build-tickets`, and
   reports. The owner commits and pushes the ticket changes.
4. **Everyone reviews the proposal.** Pull the branch, open the ticket board and the detail page. Ask
   for iterations by updating the ticket brief/notes or by prompting the AI again; each iteration is a
   commit on the ticket.
5. **The reviewer confirms.** Confirmation is a person action on the ticket board. It writes
   `ticket.json`, `tickets/index.json` and `rework/manifest.json` locally; the confirmer commits and
   pushes those three changes so everyone's rework space updates. Unconfirmed tickets remain on the
   board and never enter rework.
6. **Implementation is separate.** The product owner implements on a `ui/<area>` branch from `main`.
   After it merges, they refresh the source snapshots, run `review:build-tickets`, and mark the ticket
   implemented. That is the only path into the source tree.

### Example: three people

- **You (review owner):** create/confirm tickets, keep the ticket briefs precise, decide what is in
  scope.
- **Friend A (product UI):** implements confirmed tickets in `src/`, then refreshes the source tree
  snapshots and marks the ticket implemented.
- **Friend B (design/tree):** works proposals with an AI on assigned tickets, pushes the proposal
  commits; you review and confirm.

You can work in parallel on different tickets. Do not run two AIs against the same ticket directory;
assign ticket ownership in the ticket notes or the issue.

### Branching and generated files

- Use a shared integration branch for the review workflow (for example `review/round-N`), with short
  branches per ticket if you want isolated review (`ticket/<id>`).
- `tickets/index.json` and `rework/manifest.json` are generated. If two people change them at once,
  take either side, run `npm run review:build-tickets`, and commit the regenerated result. Never
  hand-merge generated JSON. `npm run review:check-tickets` fails on a stale index and runs from
  `prelint`.
- `src/app/globals.css` is the canonical stylesheet; the source tree's `captured.css` is regenerated
  with `npm run review:capture-src`. Do not hand-edit a captured stylesheet.
- Do not put review HTML into product code. Product changes and review artefacts merge to `main`
  independently. Archived round-1 artefacts are cited from the `repo-archive` branch, never copied
  back.

### Local/proxy differences

Each colleague can run the server on macOS, Windows or Linux without the proxy. A colleague using the
code-server proxy and one using `localhost:4175` see the same artefacts because links are relative.
The proxy only changes the URL, not the workflow or the files.
