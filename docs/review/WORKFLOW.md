# UI rework workflow — instructions for people and AI agents

Read this file before creating, editing or confirming any review artefact. It is the contract for the
UI rework workflow; the older round-1 flow remains as legacy and is not the working surface.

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
4. **Confirmed is not implemented.** Confirmation moves a proposal into the rework space. The source
   tree changes only when the corresponding change has been implemented in `src/` and the source
   snapshot is refreshed.
5. **AI agents never confirm, reject or mark implemented.** Those are user actions on the ticket
   board. An AI may create a proposal, update it after feedback, and report it ready.
6. **Review artefacts never become product code.** Approved decisions become implementation tickets
   and then `src/` changes; the HTML under `docs/review/` stays review-only.
7. **Stay in the ticket directory.** While working on a ticket, the only files an AI writes are under
   `docs/review/tickets/<id>/`. It must not edit `docs/review/rework/**`, `docs/review/src/**` or
   `src/**`.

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
  in the rework tree.
- `proposal.nodes` adds or overrides node entries (`label`, `group`, `parent`, `src`, …) for tree-flow
  changes.
- `proposal.groups` replaces the rework groups array when the tree structure itself changes.
- A confirmed ticket's screen is referenced as
  `../tickets/<id>/<proposal.screens[node]>` from the rework manifest. The file stays in the ticket
  directory; it is copied nowhere.
- Proposal screens must use relative assets that resolve from their own location, normally
  `../../../round-1/assets/app.css`, `../../../round-1/assets/review.css` and
  `../../../round-1/assets/review.js`.

## How a person creates a rework

1. Open the rework space (`docs/review/rework/`).
2. Click **New rework brief**, fill the title, target, affected nodes and brief, then **Create ticket
   & copy AI prompt**.
3. Paste the copied prompt into the AI agent that will do the rework. The prompt includes the ticket
   id, target, brief and file rules.
4. The AI works under `docs/review/tickets/<id>/` and reports the proposal.
5. Open the ticket board, open the ticket, inspect the proposal screen, ask for iterations, then
   **Confirm** or **Reject**.
6. Confirmed → the proposal appears in the rework space. Unconfirmed → it stays on the board only.

## How an AI agent engages

1. Read `docs/review/WORKFLOW.md` and the ticket's `ticket.json` and `notes.md`.
2. Load the relevant source screen from `docs/review/src/manifest.json`. The source screen is the
   starting truth; do not restyle it unless the brief asks.
3. Work only under `docs/review/tickets/<id>/`. Create `proposal/` files. Use the real product copy
   and components (`docs/review/round-1/assets/app.css`, `review.css`, `review.js`) rather than new
   design inventions; if a design decision is not in the brief or the current source, ask first.
4. Register the proposal in `ticket.json`:
   - UI/UX or interaction change → `proposal.screens[nodeId] = "proposal/<file>.html"`.
   - Tree/flow change → `proposal.nodes` and/or `proposal.groups`.
   - Update `summary`, `updatedAt` and `notes.md`.
5. Run `npm run review:build-tickets`. This regenerates `tickets/index.json` and the confirmed-only
   `rework/manifest.json`; it does not confirm anything.
6. Report the ticket URL and what changed. If the user asks for revisions, repeat steps 3–5. Never
   change the ticket status yourself.
7. After the user confirms, the ticket appears in the rework tree. If the user asks for
   implementation, make the `src/` change on a separate product branch, then update the source tree
   snapshot and ask the user to mark the ticket implemented (or mark it only if explicitly asked and
   the src change has actually merged).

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

```bash
npm run review:serve          # http://127.0.0.1:4175/docs/review/ (no proxy)
npm run review:build-tickets  # regenerate ticket index + confirmed-only rework manifest
npm run review:sync-css       # src/app/globals.css -> review app.css copy
npm run review:check-css      # fail if the review CSS copy has drifted
npx playwright install chromium
npm run review:capture        # render the legacy round artefacts to PNG
```

## API used by the board (local review server)

- `POST /api/review/tickets` — create a consideration ticket from `{ title, target, nodes, brief }`.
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
2. **One ticket, one owner.** Create the brief in the rework space, then commit and push the new
   `docs/review/tickets/<id>/` plus the regenerated `tickets/index.json` and
   `rework/manifest.json`. The ticket directory is the lock: do not edit a ticket another person owns.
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
  hand-merge generated JSON.
- `src/app/globals.css` is the canonical stylesheet. Run `npm run review:sync-css` and commit the
  generated review CSS separately; do not hand-edit `docs/review/round-1/assets/app.css`.
- Do not put review HTML into product code. Product changes and review artefacts merge to `main`
  independently.

### Local/proxy differences

Each colleague can run the server on macOS, Windows or Linux without the proxy. A colleague using the
code-server proxy and one using `localhost:4175` see the same artefacts because links are relative.
The proxy only changes the URL, not the workflow or the files.
