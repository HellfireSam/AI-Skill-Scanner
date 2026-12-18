# Frontend skeleton

A static, click-through extraction of the shipped **AI Skill Scanner** interface. Open
`index.html` in Chrome and use it like the product: header tabs, breadcrumbs, list rows, report
links and back links navigate between captured screens; in-screen tabs switch between the captured
tab states.

It needs **Chrome only** — no server, Node, npm, bundler, framework, package install or network
connection. Everything is plain HTML, CSS, a classic JavaScript file, local fonts and local images
loaded from disk over `file://`.

---

## Open it

1. In Chrome, open `frontend skeleton/index.html` (double-click it, or drag it into a Chrome tab).
2. Use the screen list, or start with **Admin dashboard**, **Employee home** or **Sign in**.
3. Click around. Chrome's Back button works like normal history.

Do not move `index.html` or `pages/` out of this folder: the pages reference `../assets/` and,
after link rewriting, sibling pages. The whole folder can be copied or zipped as one unit.

---

## What is in here

| Path | What it is |
| --- | --- |
| `index.html` | Static launcher and screen inventory (new; not part of the product UI) |
| `pages/` | All 27 captured product screens — **verbatim copies** of `docs/review/src/pages/` |
| `assets/captured.css`, `assets/fonts/`, `assets/media/` | Shipped compiled CSS, self-hosted fonts and media — **verbatim copies** |
| `assets/mock.js` | The only adapted file: the source capture's interaction adapter, changed to navigate locally instead of posting messages to the review shell |
| `manifest.json` | Copy of the captured screen inventory (`docs/review/src/manifest.json`) for reference |

`pages/` is byte-for-byte identical to the source capture, so no screen was redrawn, reworded or
restyled during extraction. Only `assets/mock.js` differs from the source tree; `index.html`,
`README.md` and this layout are additions.

---

## Where the screens come from (and why this is the current UI truth)

The screens are copied from the **Wireframe Reworker source tree**, `docs/review/src/`, not from the
ticket board and not from the rework space:

- **Source tree** (`docs/review/src/`) — captures of the **shipped** application. Authoritative for
  what the UI actually is; refreshed with `npm run review:capture-src` after a `src/` change ships.
- **Ticket board** (`docs/review/tickets/`) — proposals. Unconfirmed tickets are not the UI.
- **Rework space** (`docs/review/rework/`) — confirmed changes only. At extraction time it contained
  no captured rework pages (only its shell and manifest), so there is no confirmed-but-unshipped UI
  to include.

Capture metadata recorded in `manifest.json`:

- **Captured from:** the shipped app at `http://127.0.0.1:3100`
- **Source commit:** `670d9c9`
- **Captured at:** `2026-12-17T22:15:57.022Z`

Freshness check run at extraction time: between `670d9c9` and the checkout HEAD (`9ac513d`), the
shipped UI directories (`src/app`, `src/components`, `src/styles`) had **no changes**. The only
later `src/` changes were seed content (`src/lib/seed*`, `legacy-seed-content.ts`,
`classification-taxonomy.ts`, `prompting-advice.ts`), plus the docs-only capture refresh in
`7152b02`. In other words, this capture is the newest recorded capture of the current UI.

### Data caveat

The capture's demo data is the **`legacy-pilot` review fixture**, not a live database — and
`docs/review/SOURCE-CAPTURE.md` notes the source-tree inventory has not yet been migrated to the
supplied nine-Question seed pack that the current `npm run seed` creates. The **screens and
interactions are truthful to the shipped UI**, but names, counts, scores and assessment IDs are the
captured fixture's data and may differ from a fresh app run. Nothing here connects to the backend.

---

## What works

| Interaction | Behaviour |
| --- | --- |
| Header/brand/nav tabs, breadcrumbs, row links, report links, back links | Navigate to the matching captured page. Links are rewritten to local `.html` files on load, so normal Chrome navigation, new-tab clicks and keyboard activation work. |
| In-screen tabs (Dashboard status tabs, Question config tabs, Assessment builder tabs, Session report tabs, Assessments list tabs) | Swap to the captured state for that tab, exactly as in the source capture. |
| `?tab=completed` / `?tab=outstanding` on the employee Assessments list | Opens the matching captured tab state (used by "Return to Assessments" and "All Assessments →"). |
| Native controls (`<select>`, checkboxes, radios, `<details>`) and token tooltips | Work from the captured DOM/stylesheet, as in the source capture. |
| Unknown screen links and backend links | Stay on the current page and show a short notice explaining why. The notice links back to `index.html`. |
| Forms (e.g. Sign in) | Never submit; a notice explains that the static skeleton does not authenticate or write. |
| Buttons that need the backend or a product dialog (Save, Publish, Submit, Export, Invite, account menu, briefs/materials dialog, drag handles) | Inert, exactly as in the source capture. No fake success, no fake data. |

Backend-facing links (`/api/...` exports/downloads and similar) are never followed.

---

## Route map

The adapter maps the shipped app routes recorded by the capture to local pages:

| Captured app route | Local page |
| --- | --- |
| `/` | `pages/auth-login.html` |
| `/login` | `pages/auth-login.html` |
| `/admin/dashboard` | `pages/admin-dashboard.html` |
| `/admin/assessments` | `pages/admin-assessments.html` |
| `/admin/assessments/1332` | `pages/admin-assessment-builder.html` |
| `/admin/people` | `pages/admin-accounts.html` |
| `/admin/cost` | `pages/admin-usage-cost.html` |
| `/admin/configuration` | `pages/admin-configuration-register.html` |
| `/admin/platform` | `pages/admin-platform-record.html` |
| `/admin/questions/it-json-incident-extraction/config` | `pages/admin-config-mcq.html` |
| `/admin/questions/it-json-incident-extraction/examinee` | `pages/admin-demo-mcq.html` |
| `/admin/questions/it-json-incident-extraction/sessions` | `pages/admin-question-sessions-mcq.html` |
| `/admin/questions/finance-vendor-invoice-audit/config` | `pages/admin-config-single.html` |
| `/admin/questions/finance-vendor-invoice-audit/examinee` | `pages/admin-demo-single.html` |
| `/admin/questions/finance-vendor-invoice-audit/sessions` | `pages/admin-question-sessions-single.html` |
| `/admin/questions/operations-fix-prioritisation-evidence/config` | `pages/admin-config-conversation.html` |
| `/admin/questions/operations-fix-prioritisation-evidence/examinee` | `pages/admin-demo-conversation.html` |
| `/admin/questions/operations-fix-prioritisation-evidence/sessions` | `pages/admin-question-sessions-conversation.html` |
| `/sessions/23488` | `pages/admin-session-report-mcq.html` |
| `/sessions/23447` | `pages/admin-session-report-single.html` |
| `/sessions/23442` | `pages/admin-session-report-conversation.html` |
| `/employee` | `pages/employee-home.html` |
| `/employee/assessments` | `pages/employee-assessments.html` |
| `/employee/assessments/1329/result` | `pages/employee-assessment-result.html` |
| `/employee/assessments/1331` | `pages/employee-session-conversation.html` |
| `/employee/questions/it-json-incident-extraction` | `pages/employee-session-mcq.html` |
| `/employee/questions/it-incident-response-order` | `pages/employee-session-ordering.html` |
| `/employee/questions/finance-vendor-invoice-audit` | `pages/employee-session-single.html` |
| `/employee/questions/meeting-notes-to-action-list` | `pages/employee-session-conversation.html` |

`/employee/assessments/1331` (with or without `?action=start`) redirects in the real app to the
Meeting notes to action list Question; the capture records that Question as
`/employee/questions/meeting-notes-to-action-list?assessmentId=1331&attempt=1`, so its captured
page is the conversation session.

Query strings other than the employee list's `tab` are not read by the static pages. A mapped path
with an unrelated query still opens the captured page.

---

## Known gaps (reported, not faked)

These routes are linked from real captured screens but were **not part of the source capture**.
Clicking them shows a notice; no substitute page is invented.

- **Course Library** — `/employee/course-library` and its section anchors.
- **Assessment details** other than the captured builder — `/admin/assessments/{1327,1328,1329,1330,1331}`.
- **Assessment previews** — every `/admin/assessments/<id>/preview` link in the Assessments list.
- **Question configs** for `it-incident-response-order` and `meeting-notes-to-action-list`
  (linked from the Configuration register).
- **Session reports** other than `/sessions/23488`, `/sessions/23447` and `/sessions/23442`
  (the Question sessions tables link every row, but only the first row of each captured table has
  a captured report page).
- **Filtered Configuration register views** — `/admin/configuration?function=…` and
  `/admin/configuration?readiness=…`; only the unfiltered register was captured. Use "All
  functions" or "Any" for the captured view.
- **Prompt foundations start link** — `/employee/assessments/1327` (the captured conversation
  session is for Meeting notes to action list, assessment `1331`).
- **Vendor spend audit report link** — `/employee/assessments/1328/result?attempt=1`; the captured
  report page is for Incident response essentials (`/employee/assessments/1329/result`).
- **Export/download endpoints** under `/api/` — backend actions, never followed.
- **Product dialogs and write actions** — account menu, New account, New assessment, Import config,
  Save draft, Publish, Submit, Invite, Archive/delete, answer selection, briefs/materials drawers,
  Exit assessment and similar controls are inert because the capture does not include their
  client-side behaviour or backend.

There are also shipped routes that no captured screen links to (for example `/invite/[token]`,
`/admin/questions/new`, `/admin/assessments/new`) and therefore were never in the source-tree
inventory. They are not part of this extraction.

---

## Refreshing from a newer source capture

When the shipped UI changes, refresh the review source tree first (see
`docs/review/SOURCE-CAPTURE.md`), then re-extract:

1. Copy `docs/review/src/pages/*.html` over `frontend skeleton/pages/`.
2. Copy `docs/review/src/assets/captured.css`, `fonts/` and `media/` over `frontend skeleton/assets/`.
3. Copy `docs/review/src/manifest.json` to `frontend skeleton/manifest.json`.
4. Re-check the route map in `frontend skeleton/assets/mock.js` against any changed links/routes,
   and regenerate the screen list in `index.html` (and the date/commit facts) from the manifest.
5. Re-run the offline Chrome check described below.

If `docs/review/src/assets/mock.js` itself changes (tab behaviour, tooltips, form handling), compare
it with the adapted copy here and port the non-navigation changes instead of overwriting the
standalone navigation layer.

---

## Verification

Extraction was checked in headless Chromium (Playwright, from the repo's dev dependencies — not
needed to use this folder) with the browser context **offline**, opening the pages through
`file://`:

- all 27 pages load, render product content, load the local fonts, and produce no console/page
  errors, failed requests or non-`file://` requests;
- every captured route in the table above resolves to an existing page; every residual internal
  href is one of the documented gaps or an `/api/` endpoint;
- the index links all 27 screens and launches the Admin dashboard;
- navigation flows and all tab states work (admin nav, Assessments → builder, config → sessions →
  report → examinee, register → configs, employee nav, home/start links, result → Assessments with
  `?tab=completed`, session back links, login staying inert);
- uncaptured links, filtered register links, `/api/` links and form submission show the notice and
  do not navigate;
- all pages are byte-identical to `docs/review/src/pages/`.
