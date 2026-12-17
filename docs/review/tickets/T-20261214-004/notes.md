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

**File:** `proposal/manage-accounts.html` — one page: the directory-led default state, the opened add-account workflow in three switchable placements, and the invite-link result state.

### What changed

- The page now opens on the **Directory**: the always-expanded "Employee access" band is gone from the default state. The shipped page head keeps its title and lede and gains one primary action, **New account**, in the `page-actions` slot — the Question log's "New question" pattern — followed by the orange rule.
- The Employee access workflow (heading, shipped copy, the five real fields, `Create account & invite`) now lives in one workflow surface behind that button.
- The Directory leads and borrows the Question log treatment: Function and Department filter links plus a Keyword search and Search button, then the same `table.data` (`Name / Email / Job title / Function / Department`) with all 66 captured people unchanged. The filters and search work; a status line reports "Showing n of m people" and there is an empty state for a no-match combination.
- The shipped invite-link result is designed as a state of the same page. Creating shows the result inside the open workflow (`Invite links to pass on out of band`, the "No email is sent by the platform…" copy, name · email, expiry, URL, `Copy link`); **Done** dismisses the workflow and leaves the link in the shipped invite-links list above the Directory, so "copy the link and send it to the employee yourself" survives hiding the form. The created account is appended to the Directory (marked row) and the count updates.

### Variants (review bar or URL)

| Variant | Placement / opening | URL |
|---|---|---|
| **A · Drawer (recommended)** | `New account` in the page head opens a right-hand drawer over the Directory; page state preserved; X / Cancel / Escape (and backdrop) dismiss; focus returns to the button | `?variant=A` |
| **B · Modal** | the same workflow centred in a modal using the shipped `dialog-backdrop` / `dialog-panel` language, page behind dimmed | `?variant=B` |
| **C · Inline panel** | the workflow expands in place under the page head, no overlay, Directory still visible below | `?variant=C` |

A is recommended: it keeps the Directory — and the page's place — visible, gives the five-field form a full column at 1440 that scans top-to-bottom, and is the only placement that does not cover the whole register for the length of the form. The drawer stays inside the shipped visual language (flat surface, hairlines, 2px ink top rule, no shadows) rather than inventing a new surface.

### How to open / switch

- Direct URL: `http://127.0.0.1:4175/docs/review/tickets/T-20261214-004/proposal/manage-accounts.html`
- Add `?variant=A|B|C` to preselect a placement; the review bar switches instantly, including while the workflow is open.
- States: default → click **New account** → form; press **Create account & invite** → invite-link result; **Done** → closed page with the persistent invite list. Convenience URL states for review/evidence: `?state=open` and `?state=result` (combine with any `?variant=`).
- Demo values are prefilled (Jordan Lee, Business/Finance; then Priya Nair, IT) so the result state is one click away — the shipped form opens empty. `Cancel`, the X, `Escape` and (A/B) a backdrop click dismiss without creating; focus returns to **New account**; Tab is trapped in A/B. Clicking **Copy link** works (with a `Copied` state and a screen-reader status).
- `?chrome=0` hides the review bar for clean captures (`?chrome=0&variant=A&state=open`, etc.); the product layout is unchanged.

### What to look at

- Default at 1440: does the Directory now lead the page, and does **New account** read as the page's one action?
- The opened workflow in A vs B vs C: how much Directory stays visible, how the five fields read, one primary action, obvious dismissal and focus return.
- The invite-link result: is the hand-off copy + link + **Copy link** the right result state, and is keeping the link on the page after **Done** right?
- A filtered Directory (Business, Finance, keyword) and the created row: the filter/search treatment is the Question log one.

### Decisions taken without asking

- **Button label `New account`** — matches the Question log's `New question`; the brief allowed "Add account" / "New account".
- **The invite result stays on the page after dismissal** as the shipped invite-links list instead of disappearing with the surface — this preserves the shipped "copy the link yourself" semantics. Inside the open workflow the same result is shown as a state (same shipped copy); both are the shipped treatment.
- **Directory filter/search added** — the captured page has no filter, but the ticket brief and this round's handoff ask for "the Directory, its search/filter" and for the Question log's style, so the Directory got the Question log's Function / Department / Keyword treatment. It is additive and easy to drop if the issuer wants the captured page exactly.
- **Representative demo data** — Jordan Lee / Priya Nair and a 43-character base64url token with a 72-hour expiry are prefilled/mocked so the result state is reachable without a backend; creation, directory append and copy are page-local mock JS, no API call.
- Focus model: first field on open, Tab trapped inside A/B, **Done** focused in the result, focus returned to **New account** on close; Escape closes all three variants.

### Gaps / open questions

- **Post-create copy is taken from `src/`, not from the review source tree.** `src/components/config/EmployeeAccessManager.tsx` renders the invite result, so its headings, sub-copy and list structure are used verbatim. The `…/invite/<token>` URL, the specific token and the expiry timestamp are illustrative — the captured source has no post-create state and no URL to reuse. The proposal annotation strip labels this a representative state.
- The `Creating…` submit label and the `role="alert"` inline error exist in `src/` but are not part of this decision; the shipped page's error handling would still sit inside the workflow.
- The capture is static, so the Function → Department narrowing, creation, filters and search are proposal-local mock interactions; the shipped page would submit to the admin employee-invite API (`POST` to `employees/route.ts` under `src/app/api/admin`).
- The A drawer animation and the A/B focus trap are review-mock implementations; in implementation the shipped `Dialog` primitive would carry the B behaviour.
- Open for the issuer: where the action belongs (page head vs. a Directory toolbar row; A puts it in the page head) and whether invite links should keep their own page section after a create or become a transient result only. A is recommended; B is the most familiar if an overlay is preferred.
- No `docs/specs/` page was needed: this is a UI/interaction decision only (no assessor protocol, storage model or migration change).

### Kit-promotion candidates

- An **overlay offset from the review bar**: overlays have to start under the wrapping `.kit-rb`, which proposal-local JS measures into `--rb-h` here. A `--kit-rb-h` measured by the kit would remove that helper from future overlay proposals.
- A **right-hand drawer surface** for the kit: the kit has the picker popover and the shipped modal (`dialog-backdrop` / `dialog-panel`) but no drawer. The proposal-local `wr-surface` placement rules plus scrim are the reusable component this decision keeps needing.

### Acceptance check (self-checked)

- Opens by direct URL at 1440 with no console errors (checked in Chromium at 1440×900 and 390×844).
- Default state has no expanded add-account form; the Directory leads; 66 rows; shipped page copy intact.
- `New account` opens the workflow; Create shows the invite-link result; Done closes; focus handling, Escape / backdrop / X / Cancel, variant switch and both filters work; `?variant=` and `?state=` preselect.
- Write scope stayed inside `docs/review/tickets/T-20261214-004/`; the review kit, `docs/review/src/**`, `src/**`, the generated indexes and the other ticket directories were read only.

## Implemented (17 December 2026)

The Manage Accounts redesign shipped on `main`: implementation commits `497df4e` and `9d18a77` on top of the previous ticket commit `6d7ad22`. It is recorded in [ADR-0081](../../../adr/0081-manage-accounts-drawer.md); DESIGN, CONTEXT, PRODUCT, the attempt spec and testing docs were updated. The ticket status was explicitly authorised to be updated by the requester.

**What shipped.** The Directory leads `/admin/people`: the page head carries **Manage Accounts**, its subtitle and the single **New account** action; the **Employee access** workflow is no longer in the page flow. **New account** opens the right-hand drawer (variant A, the recommended placement) as a right-hand panel of the shared `Dialog` primitive, which owns the dimmed backdrop, focus-on-open, the Tab trap, Escape/backdrop close and the page scroll lock. The header uses the shared dialog header with a secondary **Close** button (icon plus label, never an icon-only X) and the shipped Cancel; focus returns to **New account** on every close path, including after a backdrop pointer click. The drawer keeps the current shipped **Employee access** copy — “Create a new account and its invite link in one step. To invite someone already in the directory below, use the Account column. … No email is sent by the platform — copy the link and send it to the employee yourself” — the Name / Email / Job title / Function → Department fields, **Create account & invite**, the Creating… state and the shipped inline error. (The ticket brief quoted the older captured copy; the newer shipped copy keeps the Account-column guidance and matches the invite-result copy, so it was preserved as the requester asked.) The invite result is a state of the drawer with the link, **Copy link**, **Done** and **Create another account**; **Done** closes it and leaves the link in the persistent **Invite links to pass on out of band** band above the Directory, and the new row appears with **Invite pending** / **Reissue link**. The Directory keeps its Account column and Invite/Reissue semantics and adds the Question log's flat filter treatment — Function and Department filter buttons on the shared `.filter-link` classes, Keyword search over name, email, job title, Function and Department, a live `Showing … people` status and the empty state. No API, schema, account-state or invite-result semantics were changed; the read-only/security mapping moved to a CSS-free `employee-account-actions.ts` module. Invite links remain page-session state (their persistence is separate provisioning work).

**Verification.** `npm test` 35/35 fast suites; `npm run test:integration` 35/35 (security and boot included); `npm run typecheck`, `npm run typecheck:test`, `npm run lint`, `npm run check:docs`; `npm run build`; full `npm run test:e2e` **30/30** passed after the review follow-up. `e2e/admin-accounts.spec.ts` covers the directory-led default, filters/count/empty state, the shared Dialog's focus trap, Escape / Close / Cancel / backdrop dismissal and focus return, Copy link (button and clipboard), Done / persistent band / pending row / Reissue link, the fresh form after Done, and Create another account returning to a focused empty form. Every employee-creating browser flow now opens **New account** before filling the form.

**Review.** Code review (`6d7ad22...HEAD`) findings were addressed in `9d18a77`: the drawer now uses the shared Dialog primitive with a secondary Close action instead of reimplementing the modal contract or an icon-only X; filters use the shared `.filter-link` treatment and the CSS module no longer sets ad-hoc type sizes or unprefixed global selectors; the shipped copy and focus return after backdrop dismissal were restored (focus is retried on the next frame); the invite-link markup is one shared component; the new coverage above was added. No unresolved review finding remains.

**Source tree.** The `admin-accounts` node is refreshed from the shipped app at `9d18a77` (clean pilot seed): `docs/review/src/pages/admin-accounts.html`, `manifest.json` and `captured.css`. Only the affected node was refreshed; the other source pages remain at their earlier snapshots. Ticket marked implemented 17 December 2026.
