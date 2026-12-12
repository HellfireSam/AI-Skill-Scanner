# T-20261210-001 — Site header: full-bleed, left-aligned

**Ticket:** `T-20261210-001` · confirmed · target `uiux` · issued by HellfireSam.

**Decision:** Issuer selected **A · Left cluster** on 2026-12-10. B and C remain in the proposal for reference only; implementation follows A.
**Surface:** [`proposal/header.html`](proposal/header.html) — one product surface, three page contexts and three header directions, selected by `?context=admin|employee|login&direction=A|B|C` and by the review bar.
**Open it:** `npm run review:serve`, then the ticket board → T-20261210-001, or
`http://127.0.0.1:4175/docs/review/tickets/T-20261210-001/proposal/header.html`.
Add `?chrome=0` to hide the review bar and screenshot the product surface alone.

## Implementation (2026-12-11)

Direction A shipped on `main` in `548cb66` (`feat(ui): full-bleed, left-aligned site header`,
included in `86e9b96`). The product change is one rule in `src/app/globals.css`:
`.site-header-inner` no longer sets `max-width: var(--container)` / `margin: 0 auto`, so the shared
header row spans the viewport while the content below keeps the 1280px measure. No markup changed —
`AppTopbar` and `PublicShell` already render brand + nav + utilities in the direction-A row.

Verified against the running app at 1440: `.site-header-inner` computes `max-width: none`, is
1440px wide, and the brand starts at x=40 (the 40px gutter) instead of x=120; 1024/1023/390 keep the
shipped gutters, nav wrap and no horizontal overflow. `npm run typecheck` and `npm run lint` pass;
`npm run review:sync-css` / `review:check-css` are in sync.

The source tree was recaptured from the running app at `86e9b96` (`npm run review:capture-src`);
`docs/review/src/` now shows the shipped full-bleed header on all 24 captured surfaces. The confirmed
proposal stays in the rework space. **Board action outstanding:** the issuer marks the ticket
**implemented** on the ticket board (agents leave the status to the issuer).

## What the ticket changes and why

The shipped `.site-header-inner` is `max-width: 1280px; margin: 0 auto`, so the whole header row sits inside the centred content container. On a 1440px screen the brand starts around 120px from the viewport edge and the bar reads as centred; on wider screens the dead space on both sides grows. The request is a header that is **left-aligned and uses the entire screen width**.

Every direction in this proposal keeps the bar and its 1px bottom rule **edge-to-edge** and drops only the container constraint from the header row:

- the 72px bar height, white ground and hairline;
- the PwC lockup (2025 wordmark + momentum mark) · hairline divider · serif **AI Skill Scanner** wordmark;
- primary navigation **Dashboard · Question log · Manage Accounts**, with the 3px orange active underline flush with the bar edge;
- 40px desktop gutters (`--pad`), 28px tablet and 20px phone;
- Settings + account menu on the right (admin), account menu only (employee), brand only (signed out).

The **page content below the bar is unchanged**: it stays on the 1280px centred container. The review bar's **Show 1280 content grid** toggle draws two dashed vertical guides at that container's edges, so the reviewer can see the header now ignoring a container the page still uses.

## The three directions

### A · Left cluster (recommended)

Brand and primary navigation form one left-aligned cluster: brand at the 40px gutter, nav immediately 40px after it; Settings and the account menu flush right at the 40px gutter. This is the literal reading of "left aligned, full width" with the least visual change — only where the row starts moves. Risk: on very wide screens the nav sits far from the right side, leaving a long empty middle; that is the intent, but some reviewers may read it as unbalanced.

### B · Spread

Brand hard left, primary navigation **absolutely centred in the viewport**, Settings and account hard right. This is the classic three-zone app bar and uses the full width deliberately. The nav is centred against the bar, not flex-pushed, so it does not drift when the brand width changes. Risk: the eye lands in the middle rather than on the mark; below 1100px it degrades to A-like spacing so it never collides with the brand or utilities.

### C · Rail-aligned

The brand occupies a fixed **336px column** after the leading gutter — the same width as the Conversation case-file rail — closed by a subtle 1px vertical hairline; the nav starts at that column edge and utilities sit on the right gutter. This ties the header to the session shell's brief-rail geometry. Risk: a 336px brand column is a lot of identity area on a 1280px laptop; it is credible but the most structural of the three.

## What is identical across all three

- Full-bleed bar, 1px bottom rule, 72px bar height, 40/28/20px gutters.
- Logo lockup, wordmark, nav labels and typography, 3px orange active underline (unchanged placement under the active item).
- Settings + account on the right; account menu semantics unchanged.
- Narrow-screen behaviour: at ≤1023px the nav wraps to its own full-width row with 24px gaps and horizontal scroll, and all three directions converge to the same layout. At ≤639px the logo drops to 27px and menu labels collapse to icons.
- Page content stays on the 1280px container; no page content is restyled.

## Sub-decisions settled

- **Active underline unchanged** — still a 3px orange rule flush with the header's bottom edge, under the active nav text.
- **Settings and account stay right** — they are utilities, not part of the primary cluster.
- **Signed-out shell included** — login, invite and 404 share `PublicShell`; the proposal proves the signed-out header (brand only) at the full-bleed gutter.
- **Focus-mode session header untouched** — the Conversation session header has no brand or nav and is already full-bleed; this ticket does not touch it.
- **Mobile wrap unchanged** — the shipped wrap is preserved; all directions degrade to it.
- **Page content container unchanged** — 1280px centred, as shipped.

## What to look at

1. Switch **A / B / C** in the review bar and compare where the brand, nav and utilities land on the admin dashboard.
2. Switch **Context** to Employee home and Signed out — the nav disappears and the layout should still read correctly (brand left / account right; brand only).
3. Toggle **Show 1280 content grid** — the header ignores the guides while the page content sits inside them.
4. Resize the window — confirm the nav wraps at ≤1023px and all directions converge.
5. The 390px capture (`?chrome=0&context=admin&direction=A`) confirms the wrapped mobile header has no horizontal overflow.

## Open questions

1. **Which direction?** A · Left cluster is the recommendation; B · Spread if the bar should feel composed across the whole width; C · Rail-aligned if the session rail geometry should become the site's chrome.
2. **Gutter alignment** — should the header gutter match the page gutter exactly (40px at desktop, currently the case), or should the header keep its own slightly tighter gutter when the page uses a 1280px measure?
3. **B's centred nav** — accept the centred middle group, or keep A and move only the utilities?
4. **Content full-bleed later?** Should the page content container eventually go full-bleed too, or stay at 1280px? The recommendation is to keep 1280 for the content measure and let only the chrome span the screen.
5. **Explore vs rail** — is the 336px brand column in C a permanent identity block, or should it collapse below 1280px? (It already converges to the wrapped mobile header at ≤1023px.)

## Files

- `proposal/header.html` — the standalone proposal: review bar, three contexts (captured shipped markup), three directions, content-grid guides, `?chrome=0` capture mode.
- `notes.md` — this note.

Verification captures (kept in `/tmp`, not committed to the ticket): 1440×1000 for A/B/C across admin/employee/login, and 390×844 for direction A with `chrome=0`. All loads reported zero horizontal overflow and no JS errors.

Implementation is shipped (`548cb66`, in `86e9b96`) and the source tree is refreshed at that commit;
marking the ticket **implemented** on the ticket board is the issuer's action.

## Evidence captures

Desktop evidence lives beside this note (captured from the final proposal with `?chrome=0`,
1440×900): `T-20261210-001-direction-a-admin-1440.png`, `-direction-b-admin-1440.png`,
`-direction-c-admin-1440.png`, `-direction-a-employee-1440.png`, `-direction-a-signed-out-1440.png`,
and `-direction-a-admin-390.png` for the narrow wrap. Re-capture with
`node /tmp/lead-final-evidence.mjs` or by opening each URL with `chrome=0`.
