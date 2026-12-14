# T-20261214-004 — Manage Accounts — hide the add-account workflow behind a button

On Manage Accounts, the add-new-account workflow is currently expanded in the page UIUX; hide it
behind a button.

## Issuer's comment (verbatim, 2026-12-14)

1. currently, the add new account workflow is expanded in the UIUX, i want to hide them behind a
   button.

## Scope and reference hierarchy

- **Affected rework node and screen**: `admin-accounts` → `proposal/manage-accounts.html`.
- **Source truth to start from**: `docs/review/src/pages/admin-accounts.html` (the captured shipped
  page) and the production `src/app/admin/people/page.tsx` plus the account-creation components it
  renders. The page today puts the "Employee access" create form (Name, Email, Job title, Function,
  Department, Create account & invite) above the Directory. The Directory, its search/filter, the
  account row data and the invite-link result are shipped truth — keep them.
- **Style reference**: the other admin tabs — `docs/review/src/pages/admin-question-log.html` (page
  head, filter/action row, table treatment) and the shipped app chrome. The page must read as one of
  those tabs, not a bespoke layout.
- **Compose from the kit**: `docs/review/kit/` snippets + `captured.css` + `kit.css` + `kit.js`.
  Kit edits are forbidden this round (parallel-safety override); proposal-local CSS/JS is allowed and
  a missing reusable component is reported as a kit-promotion candidate. The kit's picker is the
  nearest existing "panel that opens over a page" precedent, but do not force it if a simple drawer is
  cleaner.

## The decision to present

The default page state must lead with the Directory: no expanded add-account form above it. An
"Add account" / "New account" action opens the workflow. Show the open state and the result state
(the invite link with copy) as states of the same proposal, not as new pages, so the issuer can judge
the interaction. The genuinely open choice is **where the button lives and how the form opens** —
offer 2–3 switchable variants and recommend one:

- A · Right-hand drawer (recommended candidate) — button in the page head; the form slides in from the
  right over the directory, page state preserved, one primary action (`Create account & invite`),
  close/cancel, focus management.
- B · Modal dialog — centred, compact, same fields, clear dismissal.
- C · Inline expandable — the form expands in place under the page-head action (keeps the page fully
  visible; no overlay).

Add whatever fourth variant genuinely helps; do not pad. Keep the real copy: "Employee access — Create
the account and the invite link in one step. Every employee belongs to a Function and to a Department
within it. No email provider is required — copy the link and send it to the employee yourself", the
field labels, and "Create account & invite". Design the invite-link result state (the captured page
does not show it — check `src/` for the post-create copy and keep it truthful; if the shipped copy is
unavailable, show a clearly labelled representative state and note it).

## Parallel-safe working agreement (this round)

Two agents work in this checkout at once; T-20261214-003 is the other ticket. Rules override
`WORKFLOW.md` where they differ:

- The only writable path is `docs/review/tickets/T-20261214-004/**`. Everything else is read-only:
  `src/**`, `docs/review/src/**`, `docs/review/rework/**`, `docs/review/kit/**`, the other ticket
  directories (including T-20261214-001/002/003 and their uncommitted work), `docs/review/tickets/index.json`
  and `docs/review/rework/manifest.json`.
- **Do not run `npm run review:build-tickets`.** The Lead rebuilds the shared board index once after
  both proposals land. Preview by direct URL on the already-running review server
  (`http://127.0.0.1:4175/docs/review/tickets/T-20261214-004/proposal/...`). Do not start, restart or
  duplicate the review server.
- Do not run git commands that change state (no add/commit/push/checkout/stash/reset/clean); the tree
  carries other agents' uncommitted work. Do not run production build/dev servers (`npm run dev`,
  `npm run build`, `next`) — the shared runtime is the review server only.
- Never confirm/reject/edit/mark-implemented a ticket; never call the ticket edit API.
- One final write per file; report when done and stop.

## Deliverable

- `proposal/manage-accounts.html`: the default (closed) page, the opened add-account workflow and the
  invite-link result, with the placement/opening variants switchable in the review bar
  (`data-kit-set` + `?variant=`/URL preselect). Real product copy, shipped classes, 1440 desktop, no
  iframe-specific CSS/JS. The field interaction should actually work in the browser (open/close, focus,
  variant switch); account creation itself is mock.
- `ticket.json`: register `proposal.screens = { "admin-accounts": "proposal/manage-accounts.html" }`,
  update `summary` and `updatedAt`. Do not edit fields owned by the issuer (title/brief/status/nodes).
- This `notes.md`: what changed, how to open/switch the variants and states, what to look at, decisions
  taken without asking and any gap (e.g. post-create invite-link copy read from `src/` or flagged).

## Proposal

_Pending AI proposal._
