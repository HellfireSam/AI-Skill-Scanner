# Shipped-app gap inventory — `src/` (2026-12-14)

Analysis only: this handoff raises no ticket, changes no status and writes no product code.

**Baseline.** Shipped app at captures `docs/review/src/manifest.json` (`sourceCommit a2bdd35`,
2026-12-14 08:18) plus the working tree at ~10:00 UTC. The tree is being worked on concurrently
(T-20261214-001 config, T-20261214-002 employee result, T-20261214-005 sizing are landing
uncommitted and `HEAD` moved during the audit), so re-verify a finding before raising it. Findings
are grounded in shipped `src/` code and the static captures, not in a live navigation run, because
the app at `:3100` was unstable during the sweep.

**Method.** All 26 source-tree nodes reviewed at 1440×900, 1280×800, 1366×768, 1024×768, 768 and
390/375 with Playwright measurements (document width/height, control rectangles, table overflow);
shipped code read for states the seed data never shows (empty, pending, failed, exhausted,
long-list, unsaved); judged against `PRODUCT.md`, `DESIGN.md` and the open ticket board. Five
surface clusters were audited in parallel; merged below and de-duplicated. Roughly 110 raw
observations were merged into the 10 groups; the issuer's 2026-12-14 list added groups 11–14 and
expanded 2, 3 and 5 (see the mapping table below).

## Issuer-reported gaps — coverage check (added 2026-12-14)

| Issuer item | In this inventory? | Where |
|---|---|---|
| 1 — no view for an employee showing all their Assessments | **Yes, expanded** | Group 2 — no Assessments list; the result page's "Return to Assessments" is a disabled span pointing at the missing list |
| 2 — no Course Library view (list of mock-up courses) | **Yes, expanded** | Group 2 — no route; "Course Library / Continue learning" inert; recommended-course links are `href="#"` placeholders; a ten-course mock catalogue already exists in the T-002 notes |
| 3 — the two dashboards are static with no backend | **Partially, expanded** | Group 5 — now recorded as an explicit backend gap (currently framed as approved static demo with misleading language) |
| 4 — admin-view Session reports not refined; examinee report UI revised but backend incomplete | **Partially, expanded** | Group 3 — admin report is explicitly out of T-20261214-002's scope and still unrefined; backend status in Group 12 |
| 5 — read-only admin or examinee view of a Question / Assessment (Question rendered like an assessment report with one question) | **No — new** | Group 11 |
| 6 — no UIUX for doing an Assessment (walk through all Questions, then the Assessment report), for employee attempt and admin preview | **No — new** | Group 12 |
| 7 — the backend of the examinee Assessment report is not yet done | **No — new** | Group 12 (also Group 3) |
| 8 — the Assessment builder UIUX needs revising | **Covered by the board** | `T-20261214-003` (consideration) owns the builder revision; residual shipped defects are in Group 6/7/8, and the shipped builder is missing from the review-set (Group 1) |
| 9 — bug: single-prompt session view does not show Expected output (should follow Conversation) | **No — new** | Group 13 |
| 10 — remove the per-Question time limit from Question config and control it per Assessment in the builder | **No — new (model change)** | Group 14 (T-20261214-003 #4 adds the builder field but does not retire the Question field or the model) |
| 11 — *(message truncated at "the")* | **Unknown** | Awaiting the rest of the item |



**Severity.** `blocking` = a user hits a dead end or reads a false statement on a primary path;
`major` = confusing / unprofessional / trust-eroding, workaround exists; `minor` = consistency or
polish. "Overlap" names an existing ticket that already covers all or part of the finding.

**Revision 14 December 2026:** the issuer has settled that **Attempts and the Attempt Policy are
Assessment-level** (a Question run is a Session, not an Attempt), the employee report is the
**Assessment report** (no per-Question report for examinees), the due date is display-only, delivery
stays snapshot-frozen with a new version to add an Employee, and no client-facing surface labels
anything as demo. Per-Question attempt wording in this inventory is superseded by
[the revised spec](../../specs/employee-assessment-attempt-and-result.md) and
[T-20261214-006](../tickets/T-20261214-006/ticket.json).

**Companion document:** [Employee end-to-end assessment walkthrough — functional gaps and delivery
plan](2026-12-14-employee-walkthrough-gaps.md) turns the employee-walkthrough subset into a build
plan, and the Wireframe Reworker tickets **T-20261214-006** (employee walkthrough) and
**T-20261214-007** (admin preview journey) with the draft backend spec
[employee-assessment-attempt-and-result.md](../../specs/employee-assessment-attempt-and-result.md).

## Group map — one row per candidate ticket

| # | Group | What it covers | Affected nodes | Worst severity | Overlap | Suggested ticket |
|---|---|---|---|---|---|---|
| 1 | **Review-set integrity** | Source tree is still wrong where it matters most: the three Session reports are 404 pages and "Assessment builder" is the create form (the employee-result and single-turn captures were fixed by the 12:55 recapture); controlled form state is lost in snapshots | `admin-session-report-*`, `admin-assessment-builder` | blocking (for the review) | none | *Capture fix + verification* (tooling, not UIUX) |
| 2 | **Employee portal — the way back** | Employee is told their evidence is on the home page; the home has no Attempts, no Assessments list, no Course Library / Insights routes and no visible resuming Session | `employee-home`, `employee-session-*`, `employee-assessment-result` | blocking | T-20261211-001 (home lists deliberately removed); T-20261214-002 in flight | *Employee portal — my Assessments, Attempts and results index* |
| 3 | **Report evidence integrity** | Failed/pending reports show no reason, answer or output; the Single-prompt prompt is never shown; the calibration label is missing; the register drops state markers and lists 46 rows unpaged | `admin-session-report-*`, `admin-question-sessions-*` | blocking | T-20261214-002 (employee report), T-20261214-003 #9 | *Session report — show the evidence behind every state* |
| 4 | **First-run access** | Invite errors destroy the form; expired/used tokens fail only after typing a password; sign-in loses the destination; 404 recovery is admin-only | `auth-login`, invite, `not-found` | blocking | none | *Invite, sign-in and 404 — recoverable states* |
| 5 | **Demo vs live provenance** | "Live assignment progress" over static demo data; the admin dashboard hides its demo disclosure `sr-only`; "Complete (64)" lists 5 rows; demo "Start" rows open different work; inert controls look live | `admin-dashboard`, `employee-home` | blocking | T-20261211-001/002 (approved static), T-20261214-005 (sizing) | *Dashboard provenance — say what is demo and make the seam honest* |
| 6 | **Authoring safety & parity** | Config computes `hasUnsavedEdits` but never shows it and discards drafts on any nav; saving remounts the workbench and resets its section; builder loses drafts and masks "Unsaved" behind "Saved just now"; publish has no confirmation; new question is a 2,593 px page with its action at the bottom and silent type-switch wipes | `admin-new-question`, `admin-config-*`, `admin-assessment-builder` | blocking | T-20261214-001 (config cleanup/reorder), T-20261214-003 (builder), T-20261214-004 | *Authoring flow — one action bar, guard unsaved work, confirm destructive steps* |
| 7 | **Admin data-surface consistency** | Page heads, filter models, table-head casing, row actions, date formats, breadcrumbs and empty states differ across the five admin list surfaces | `admin-question-log`, `admin-assessments`, `admin-accounts`, `admin-question-sessions-*`, `admin-configuration-register`, `admin-usage-cost` | major | T-20261214-003 #1, T-20261214-004 | *Admin data surfaces — one page-head, filter, table and action grammar* |
| 8 | **Manage Accounts & Assessment lifecycle** | Existing employees cannot be invited (4 of 68 seeded staff have memberships); invite links are lost on reload; the directory cannot be searched, sorted or acted on; assessments cannot be deleted or audited before publish | `admin-accounts`, `admin-assessments` | blocking | T-20261214-004 (hide the form; its proposal also adds directory filters) | *Manage Accounts — directory, invite status and account lifecycle* |
| 9 | **Operator console** | `SettingsMenu` is never mounted so the console has no entry; the register clips its "Reference score" column at 1440; Usage & cost is a 6,476 px table with no controls; zero and disabled states mislead | `admin-usage-cost`, `admin-configuration-register`, `admin-platform-record` | major (latent) | none | *Operator console — reachable entry, legible register, usable read-only tables* |
| 10 | **Cross-cutting passes** | (a) Responsive breakage at 390/375 and 768; (b) copy rules drifting (24 terminal full stops, internal jargon, labels) | all | major | T-20261214-003 (assessments mobile) | (a) *Small-screen pass*; (b) *Copy pass* |
| 11 | **Read-only Question / Assessment viewer** *(issuer item 5)* | No admin or examinee read-only view of a Question or an Assessment; a Question should render like an Assessment report holding one Question | new nodes (`view` surfaces) | — (feature gap) | none | *Read-only Question and Assessment viewer* |
| 12 | **Assessment attempt journey & result backend** *(issuer items 6, 7)* | No walk-through of all Questions in an Assessment (employee attempt or admin preview); finishing a Question lands on the Session report; the Assessment result page is demo data with the state pinned to "completed" | `employee-assessment-result`, `employee-session-*`, `admin-demo-*`, new `assessment-attempt` node | blocking (product completeness) | T-20261214-002 (design only) | *Assessment attempt flow — employee and admin preview* + backend spec |
| 13 | **Single-prompt session parity — Expected output** *(issuer item 9)* | Single-prompt session withholds Expected output while working (shown only after finishing); Conversation shows it in the rail throughout | `employee-session-single`, `admin-demo-single` | major | none (DESIGN §9/#226 records the hiding as intended) | *Expected output in the single-prompt session view* |
| 14 | **Assessment-level time limit** *(issuer item 10)* | Time limit is authored per Question; no Assessment-level field exists in the record or version snapshot | `admin-config-*`, `admin-new-question`, `admin-assessment-builder`, session model | major (model/spec) | T-20261214-003 #4 (builder field only) | *Assessment-level time limit — retire the per-Question field* + spec |

Groups 2–6 are the ones that change what a user can do or believe; groups 11–14 are the
issuer-reported capability gaps (read-only viewer, Assessment attempt journey + backend, single-prompt
Expected output, Assessment-level time limit). Groups 7–10 are the polish and consistency layer;
they can be one sweep if fewer tickets are wanted.

---

## 1. Review-set integrity (blocking for this review round)

**Update 12:55 (after T-20261214-001/002 shipped and the source tree was recaptured at `sourceCommit 192a88a`):** the employee single-turn captures and the `employee-assessment-result` node are now **fixed** (the result node is in the tree; `employee-session-mcq/single` show the take surfaces). The three Session-report captures and the `admin-assessment-builder` capture are **still wrong** after the recapture. The remaining findings below stand.

- **[blocking] All three Session-report captures are the shipped 404 page.** `admin-session-report-mcq/single/conversation.html` still contain `<h1>Page not found</h1>`; `scripts/review/src-pages.mjs:19-21` hard-codes `/sessions/8587`, `/sessions/8541`, `/sessions/8607`, which no longer resolve after reseeds. The entire Reports arm of the source tree is missing its truth. Screenshot `/tmp/gap-audit/d/vp-session-report-mcq.png`.
- **[blocking] `admin-assessment-builder` is not the builder.** `scripts/review/src-pages.mjs:24-29` resolves `a[href^="/admin/assessments/"]`; the first match is the **New assessment** button (`/admin/assessments/new`), so the node still contains the create form (`h1` reads "New assessment"). The shipped builder was only inspectable from the live app (`/tmp/gap-audit/c/live-builder-*.png`). Do not base builder tickets on that node.
- **[resolved 12:55] Employee single-turn captures** now show the take surfaces (`employee-session-mcq/single` → JSON incident extraction prompt / Vendor invoice discrepancy audit).
- **[resolved 12:55] `employee-assessment-result`** is now captured (`docs/review/src/pages/employee-assessment-result.html`, group `Employee · Results`), shipped by T-20261214-002.
- **[minor] Static snapshot drops controlled form state.** In `admin-config-conversation.html` the Agent-tab Model `<select>` has no `selected` option, so the snapshot displays `deepseek-chat` while the header stamp and shipped draft are `deepseek-flash` (`APPROVED_AGENT_MODELS` contains both). Reviewers reading the capture see a different selection than the app shows.
- **[major] The smoke test does not catch any of this.** `scripts/review/test-source-tree.mjs` only asserts one app-link navigation (`:39`); it passes on a 404 page, a wrong page and an exhausted state. A page-identity assertion (expected `h1` / not the not-found heading) would have caught 1.1–1.2.

**Suggested fix:** make the report ids resolved at capture time (or use stable seeded id lookup), fix the builder selector to pick a row (not `/new`), fail the capture on a not-found H1, and recapture the report nodes.

---

## 2. Employee portal — no way back to your own work (blocking)

- **[blocking] The take page and the exhausted-attempt plate point at a home that has no Attempts.** Both placeholders say "Your Attempts and their evidence are available from your home page" (`src/app/employee/questions/[key]/page.tsx:135-136`, `:247-248`), and the only action is "Back to Employee home". The home is the single-screen demo dashboard and renders no Attempts list (`src/components/employee-home/EmployeeHome.tsx:25-120`); the previous lists were removed by T-20261211-001 (DESIGN §10:705-716). An employee who exhausts attempts is told to go to a page that cannot show what it promises.
- **[major] No Assessments list, Course Library or Insights.** Three of the four promised nav destinations are non-interactive `span`s (`EmployeeHome.tsx:100-120`) and no employee route exists for them (only `/employee`, `/employee/questions/[key]`, `/employee/assessments/[assessmentId]/result`). The comment is honest ("no shipped route yet… not fake links"), but the design promise stays unmet.
- **[blocking — issuer item 1] No view showing an employee all their Assessments.** The read model can list them (`listDeliveredAssessmentsForEmployee`, `assessment-delivery.ts`), the Assessment result page exists, but there is no index: the home links only the single next-work item, the "Assessments" nav item is disabled text, and the result page's **"Return to Assessments" is a disabled span** with the tooltip "not available yet: the employee Assessments list has not shipped" (`src/components/employee-result/AssessmentResult.tsx:197-207`; result page nav `:156-170`). T-20261214-002's notes assume a "Your Attempts" section on the employee home and a "Return to Assessments" action — neither destination exists.
- **[major — issuer item 2] No Course Library surface.** No route, no mock course catalogue view; "Course Library" and "Continue learning" are inert (`EmployeeHome.tsx:63-78`, `:104-120`), and the result page's "Recommended courses" are `href="#"` links with `preventDefault` (`AssessmentResult.tsx:482-490`) labelled "Placeholder target until the course catalogue ships". The T-20261214-002 notes already supply a **mock catalogue of ten AI-fluency courses** that a mock Course Library could list; the report's "Related course (coming soon)" placeholder (Group 3) belongs to the same missing surface.
- **[major — issuer item 2] No Insights surface either** (fourth nav destination), though no design has been agreed for it; keep it scoped with the nav decision.
- **[major] Only one next-work link; a live Session is invisible.** `buildEmployeeHome` computes `nextWorkHref`/`resuming` (`src/lib/employee-home.ts:38-40`, `:60-66`); no component reads `resuming`, so returning from an in-flight Conversation shows an identical dashboard with no "resume" cue and no Session progress.
- **[major] No results/Attempts index.** The per-Assessment result page exists and the report links to it when a Session belongs to a delivered Assessment (`src/app/sessions/[sessionId]/page.tsx:189`), but nothing lists past results or Attempts; after leaving the report there is no path back to it or to the result page. This is the residual of T-20261214-002 once its uncommitted implementation lands.
- **[note] The take pages still expose the pre-T-002 route only** through the home's one Start link; an employee with several delivered Assessments cannot choose among them.

**Overlap:** T-20261211-001 (removed the lists deliberately), T-20261214-002 (employee result, in flight), `#336` (delivery).
**Suggested ticket:** employee portal index — Assessments, Attempts & results, plus the nav routes, or at minimum an "Attempts and results" section/route linked from the exhausted plate.

---

## 3. Report evidence integrity (blocking)

- **[major — issuer item 4] The admin-view Session report has not been refined.** T-20261214-002 scoped it out in writing ("Out of scope: changing scoring, storage, or the admin report"), so the admin report is still the shared `SessionReport` described in DESIGN §8 — the same page the employee used to land on. It needs its own design pass covering the findings below (evidence on failure, submitted prompt, calibration label, pending state) and the register craft. Note the three `admin-session-report-*` review nodes are 404s (Group 1), so the review cannot currently see the surface at all. This is a new ticket, not residual of T-002 or T-003.
- **[blocking] A failed Assessment report shows nothing but Session details.** When `result` is null, `SessionReport` renders no Scoring section (`src/components/report/SessionReport.tsx:712-739`); the header carries only the stamp (`src/app/sessions/[sessionId]/page.tsx:169-177`). The stored `judgeError` (`src/lib/engine/index.ts` `applyJudgeFailure`; `src/lib/engine/session-report.ts:77`) is rendered nowhere in the report — `grep judgeError src/app src/components` hits only `ExamineeRunner.tsx:430`. No reason, no submitted answer, no agent output; a failed Conversation still shows its transcript, so the three types lose different amounts of evidence.
- **[blocking] The Single-prompt examinee prompt never appears in the report.** `EvaluationResult.prompt` (`src/lib/types.ts:1106`) has no renderer in `src/components/report/**` or the report page; the scored report shows the agent output and rubric quotes only. The live result view does show "Submitted prompt" (`ExamineeRunner.tsx:711-721`), so the evidence disappears exactly when it becomes the record.
- **[blocking] The scored Conversation report drops "Not calibrated — evidence attached".** The constant exists (`src/lib/types.ts:1224`) and has exactly one consumer: the Configuration register (`src/lib/configuration-register.ts:216`). The report header prints type + state only; PRODUCT.md:32 and DESIGN §8 require the label on the report. A governance-bearing number reads as calibrated measurement.
- **[blocking] "Scoring in progress" is a hollow one-tab page.** Pending reports show the stamp, no Scoring section, no "this will update" copy and no refresh/poll (`SessionReport.tsx:712-739`; `app/sessions/[sessionId]/page.tsx` is `force-dynamic`, so only a manual reload re-fetches). T-20261214-003 #9 removes the single-prompt in-run progress screen, which makes this stale page the only pending state an employee sees.
- **[major] The Session register drops pending/failed state markers.** `ScoreValue` renders plain muted text for every non-score outcome (`src/app/admin/questions/[key]/sessions/page.tsx:22-28`), so "Scoring in progress" and "Assessment failed" look exactly like a No-score row, while the report stamps them with tone (`page.tsx:169-177`; `src/lib/vocabulary.ts:56-59`).
- **[major] The register is unbounded and ungrouped.** 46 terminal Sessions = 3,647 px desktop / 6,168 px phone; `listTerminalSessions` has no limit/offset (`src/lib/repository.ts:2308-2366`) and the page has no paging, sort or per-employee grouping. The header counts (`sessions/page.tsx:95-98`) are counts of the filtered arrays, so "N Attempts · M Previews" silently stops being the register total.
- **[major] Employee identity is name-only against an email-matching filter.** Placeholder "Name or email" (`sessions/page.tsx:121-129`); the cell prints the name only though the query selects the email (`:204-206`, `repository.ts:2350`); seeded duplicates read "Daniel Dubois 2" / "Chloe Larsen 2" and cannot be told apart.
- **[major] "Back to Sessions" and the breadcrumb lose the register's filters.** The report receives no return context (`sessions/page.tsx:214`; `app/sessions/[sessionId]/page.tsx:139`, `:150`, `:181-183`), so every round trip drops the URL-held filter (DESIGN §7, #225).
- **[minor] "New attempt" copy on a Preview Session result** contradicts "Preview Sessions are never Attempts" (`ExamineeRunner.tsx:822-826`).
- **[minor] Deliverable tab renders the final response as raw preformatted text** (`SessionReport.tsx:484-488`) while the Transcript renders the same text as sanitised markdown (`:366`).
- **[minor] Prompting breakdown subtitle says "final output submitted by the employee"** for prompt fields (`ReportFieldEvidence.tsx:44`, used for both breakdowns; DESIGN §8 records the shared subtitle).
- **[minor] Report header lacks the examinee, origin and finish time**, and `<title>` is the constant "Session report" (`app/sessions/[sessionId]/page.tsx:16`, `:163-179`); a Preview Session identifies itself only in the Session details tab.

**Overlap:** T-20261214-002 (employee-facing report, includes scoring/failed states), T-20261214-003 #9 (pending hand-off).
**Suggested ticket:** "Session report — show the evidence behind every state" (failed reason, submitted answer/prompt, calibration label, pending refresh), with the register craft as a sibling or a second ticket.

---

## 4. First-run access — invite, sign-in, 404 (blocking)

- **[blocking] An invite error destroys the form.** Any error (password mismatch, weak password, CSRF, expired/used/invalid token) renders the error plus a "Go to sign in" link instead of the form (`src/app/invite/[token]/page.tsx:71-80`). For a recoverable error the invite is still unredeemed and the invitee has no password; the only recovery is re-opening the link, with no in-page retry.
- **[major] Invite tokens are validated only on POST.** `/invite/[token]` does no token lookup on GET (`:47-57`); an expired, unknown or already-used link greets the invitee with a normal "Set your password" form and fails only after they choose and confirm a password (`src/lib/auth/identity.ts:401-414`).
- **[major] Sign-in loses the destination.** Unauthenticated redirects go to a bare `/login` (`src/lib/auth/server.ts:22-33`) and `signInAction` always lands on the role home (`src/app/login/page.tsx:25`, `redirectTo: "/"`); there is no `callbackUrl`/middleware. A Session expiring mid-assessment cannot be resumed by returning to the link.
- **[major] The 404 surface is admin-only.** `src/app/not-found.tsx:19-28` offers only "Open the Question log" and "Back to the dashboard", with copy about a mistyped "Question key"; an employee or invitee is sent through a role redirect and loses the page they wanted.
- **[minor] The invite page never says whose account it is** (email / Organization); a mis-sent link silently re-credentials the wrong account.

**Suggested ticket:** "Invite, sign-in and not-found — recoverable states" (keep the form on recoverable errors, validate the token on GET, preserve the destination through sign-in, role-aware 404 recovery).

---

## 5. Demo vs live provenance on the two dashboards (blocking)

- **[major — issuer item 3] Both dashboards are static with no backend connected.** The admin Organisation overview and the employee home draw every figure from committed demo modules (`src/components/admin-dashboard/demo-data.ts`, `src/components/employee-home/demo-data.ts`); only the identity, the employee's one next-work link and the delivery/attempt read model are real. No level/percentile/cohort model and no assignments/learning-progress model exists to read from; PRODUCT.md:52 records the static cut as approved and says wiring needs a spec. The issuer now counts the absent backend as a gap: the spec (level/percentile/cohort + assignment/learning model) is the prerequisite, then the two read models replace the demo modules.
- **[blocking] "Live assignment progress for the Q4 2026 programme. Scores are the Final Score of a completed assignment."** is the footer of the assigned-work dialog over the static demo assignments (`src/components/admin-dashboard/EmployeesCard.tsx:124`; data `demo-data.ts:317-431`; DESIGN §7:425-436 says static demo screen).
- **[major] The admin dashboard's only demo disclosure is `sr-only`.** `src/app/admin/dashboard/page.tsx:32-34` hides it; the visible head shows the real Organization name and "Q4 2026 · 66 employees" over mock scores (`:39-41`). The employee home labels figures "demo data" visibly (`EmployeeHome.tsx:33`, `demo-data.ts:36`); PRODUCT.md:52 says the admin dashboard discloses it only in the document.
- **[major] "Complete (64)" lists five rows.** `EmployeesCard.tsx:216` renders `tab.count`; `:228-245` renders `tab.employees` (five) with no "showing 5 of 64" and no View all (`demo-data.ts:328-331`).
- **[major] Employee-home demo rows open different work.** The "Responsible AI & Data Handling · 1 attempt left" row links to `nextWorkHref` — whatever the real next Question/Assessment is (`OutstandingWorkCard.tsx:30`; demo data `demo-data.ts:166-174`). Dates, "1 attempt left" and "Next deadline · 22 Dec 2026 (11 days)" are demo text presented as fact, and only one small sub-line says "demo data".
- **[major] Inert controls look fully live.** Employee home: refresh ring, "Q4 2026 cycle" dropdown and two "Start" controls are focusable `aria-disabled` no-ops with no reason (`EmployeeHome.tsx:61-78`; `LearningProgressCard.tsx:19-22`; `FluencyCard.tsx:77-79`; `Dashboard.module.css:201-206` only sets `cursor: default`). Admin dashboard: the Function/team filters and Export have no behaviour and `aria-pressed` is hard-coded (`app/admin/dashboard/page.tsx:46-67`, documented "illustrative" in DESIGN §7).
- **[minor] Heat map says "Team" over Function rows**; row labels are `<td>` without row-header semantics (`DashboardCards.tsx:296`, `:247`).

**Overlap:** T-20261211-001/002 (both static demo screens were approved; the copy and seams above are not covered by those tickets), T-20261214-005 (sizing only).
**Suggested ticket:** "Dashboard provenance — make the demo/live seam honest" (visible demo label on the admin dashboard, remove "Live", reconcile counts to rows, point demo Start rows at the real work or disable them honestly, give inert controls a stated reason).

---

## 6. Authoring safety & parity (blocking)

**New question (`admin-new-question`)**
- **[major] The only action is at the bottom of a 2,593 px page.** "Create question" sits at the end with no page-head action and no save bar (`NewQuestionForm.tsx:465-469`; `new/page.tsx:18-23`) while the edge-case Import plate leads the form (`NewQuestionForm.tsx:216-241`).
- **[major] No Cancel/back** in the action area and no unsaved-change guard (`NewQuestionForm.tsx:465-469`).
- **[major] Changing Question type silently resets the rubric fields** (wiping authored edits) and the time limit (`NewQuestionForm.tsx:98-111`).
- **[major] Rubric rows cannot be removed or reordered**, though the same editor's Config Scoring rows can (`NewQuestionForm.tsx:365-379`; caller-owns-actions contract `RubricFieldEditor.tsx:6-11`).
- **[major] MCQ creation is locked to four options A–D** with no add/remove, while Config supports 2+ (`NewQuestionForm.tsx:57-59`, `:391-439`; `AnswerOptionsSection.tsx:54,67,114`).
- **[minor] Time limit accepts any value; the server silently clamps** to 30–3600 s (`NewQuestionForm.tsx:179`; `src/lib/question-input.ts:211-212`).
- **[minor] A successful Import gives no acknowledgement** (only failures render; `NewQuestionForm.tsx:234-239`).
- **[minor] MCQ option labels are not associated with their inputs** (`NewQuestionForm.tsx:394-419`).

**Config workbench (`admin-config-*`)**
- **[blocking] No visible dirty state and no leave guard — the draft is silently discarded.** `useConfigurationDraft.ts:232,530,929` computes `hasUnsavedEdits` but no component reads it; `ConfigEditor.tsx` shows only a post-action `message`; there is no `beforeunload` in `src/components/config` (sibling `AssessmentBuilder.tsx:211-218` has one) and `config/page.tsx:102-108` links away with no check. Clicking Open examinee view / Reports / Export, or browser back, drops the edits (Export also hands back the last saved file). DESIGN §7 requires the Saved/Not saved state.
- **[major] Saving remounts the workbench and resets the open section.** `config/page.tsx:40,116` keys the editor on `configurationVersion`, which Save bumps (`repository.ts:1352-1354`), so after saving the workbench returns to Question design (Answer options on MCQ) and the "Saved" confirmation is lost; the section is not in the URL, so refresh/back lose it too (`ConfigEditor.tsx:90-92`; `question-config.ts:124-126`). The sibling builder keeps its section in the hash.
- **[major] "Open examinee view" is hidden unless the Question is Ready**, so an admin cannot preview a draft from the config workbench — even though the preview route supports a not-ready plate and the Session register's Preview is always live (`config/page.tsx:104-108`; `examinee/page.tsx:33-35,59-121`). This is the fourth disagreeing preview entry point (see preview gating above).
- **[major] The Single-prompt Materials plate says "0 items" while the examinee preview is shown a legacy fallback Material titled "Materials"** (old test-case input, no download); adding one real Material silently replaces it (`examinee-view.ts:105-108` `materialItemsOrFallback`; `examinee/page.tsx:31`; captures `admin-config-single` vs `admin-demo-single`).
- **[minor] "Runs per evaluation (N)" is offered on Multiple choice** although no MCQ path reads it (`QuestionTab.tsx:73-86` renders it for `type !== "conversation"`; only consumer is `engine/strategies/open-ended.ts:67`).
- **[minor] Conversation-specific helper copy on a Single prompt:** the Rubric fields sub-line says "the conversation or the final output" and Guardrails says "every message on a Conversation, the one submission on a Single prompt" (`scoring-copy.ts:33`; `config-copy.ts:127`).
- **[minor] MCQ Question design subtitle says "what the agent receives"** on a type with no agent (`config-copy.ts:22`; the Materials subtitle correctly says "This Question type has no agent").
- **[minor] Two sections name different file formats:** Capabilities says the agent can produce "DOCX, XLSX, CSV and Markdown" while Files in the deliverable offers CSV / TXT / MD / XLSX — DOCX impossible, TXT omitted (`config-copy.ts:121` vs `src/lib/types.ts:851-856`).
- **[minor] Shipped copy leaks an internal note:** "The session UI for created files is a separate ticket." (`config-copy.ts:43`, on the Agent → Files in the deliverable section).
- **[minor] File-capability disabled state contradicts itself:** with `FILE_CAPABILITIES_ENABLED` off (production default) Add/Upload are disabled, yet the empty state still says "Add a file or upload one" and the reason prints the env-var name in the UI (`MaterialsEditor.tsx:455-464,615`; `config-copy.ts:65-66`; `feature-flags.ts:43-50`).
- **[minor] Agent system-prompt preview closes with a legacy `+`/`–` glyph** while other disclosures rotate a chevron (`globals.css:2820-2828`, `:4196-4201`; DESIGN §6).
- *Covered by T-20261214-001 (do not re-raise):* Index head/footer, Configuration plate and Archive/delete placement, MCQ Answer options head overlap, Conversation lede, Scoring weights note, Test-case section replacement, MCQ examinee-only Materials plate, breadcrumb Function, default-value helper lines, and the app-wide reorder.

**Assessment builder (`admin-assessment-builder`, live + code)**
- **[board — issuer item 8] The builder UIUX revision is `T-20261214-003`'s remit (consideration).** Its brief covers the tab styling, left-Index coherence, reorder, configurable time limit, report-granularity removal, examinee picker, Publish UI, Reports column and add-question picker. The findings below are shipped defects *not* in that brief (safety/state/copy); the builder's review-set node is wrong (Group 1), so the shipped builder is not what the board currently shows.
- **[major] Only `beforeunload`; in-app navigation discards the draft silently** (`AssessmentBuilder.tsx:206-215`; the back link is a Next `<Link>` at `:354-358`; header nav too).
- **[major] "Saved just now" persists and masks "Unsaved changes".** `message` is never cleared when the draft changes, and renders before `dirty` (`AssessmentBuilder.tsx:360-381`, set at `:248`; `dirty` at `:167`), so after one save the bar keeps claiming "Saved just now" while edits are unsaved.
- **[major] Publish has no confirmation**; it auto-saves a dirty draft and POSTs `/publish` in one click (`AssessmentBuilder.tsx:258-287`, `:389-398`, `:1118-1121`), while Archive/delete in Config uses the shared Dialog.
- **[blocking] "Draft · not visible to Examinees" is false for a previously published Assessment with unpublished edits.** Editing a published Assessment flips status to draft (`assessment-repository.ts:489-500`) while the last published version keeps delivering (`assessment-delivery.ts:305-334`). The list's status tabs (`assessments/page.tsx:43-47`) then hide a live Assessment under "Published". T-20261214-003's proposal reuses the same label (`proposal/assessment-builder.html:733`), so the fix must include a "published version N live · draft edits pending" state.
- **[major] The "frozen" Examinees count is recomputed from the live directory.** The builder summary and list "Examinees" figure read the current employee list (`assessment-repository.ts:272-311`, `AssessmentBuilder.tsx:177`, `:454-465`) though presented as what publishing freezes (`:1080`, `:1143`); the real snapshot is only resolved at publish (`assessment-repository.ts:635-661`), and only `publishedVersion` is retained for display.
- **[major] The Publish summary cannot be audited.** It prints only "N included"; there is no list of included examinees before publishing (`AssessmentBuilder.tsx:1090-1101`).
- **[major] Preview gating contradicts itself across four entry points:** the config workbench hides "Open examinee view" unless Ready (`config/page.tsx:104-108`); the Question log disables Preview unless Ready (`src/app/admin/questions/page.tsx:199-205`, `:262-266`); the Session register always enables it (`sessions/page.tsx:107-109`); the examinee page blocks a not-ready Single prompt/MCQ but runs a not-ready Conversation (`examinee/page.tsx:35`, `:59-61`). An admin cannot preview a draft from the surface where they author it.
- **[major] A ready Conversation preview carries no Preview indication** while both single-turn previews show a banner (`ExamineeRunner.tsx:601-608`; no banner in `ConversationRunner.tsx`). Note DESIGN §5 retired the Preview *stamp* (#194); the gap is the cross-type inconsistency, not the retired stamp.
- **[minor] Single prompt submit is gated at ≥10 characters** but the stated reason is always "Write a prompt to submit" (`ExamineeRunner.tsx:549`, `:164`; no minimum stated).
- **[major] Conversation header truncates the question title** with no title attribute or tooltip (240/551 px at 1280, 400/551 at 1440; "Prioritisation of engineering fixes supp…"; `ChatSessionHeader.tsx:165-168`; `globals.css:3163-3176`).
- **[minor] Phone header information loss:** at ≤860 px the "Conversation · <model>" sub-line is hidden, and at ≤560 px Session details and Exit are CSS-hidden, so the model, token limit, tokens used and start time are unreachable on a phone (only the ring's hover/focus tooltip remains); the "Details" mobile label is dead (`globals.css:5004-5006`, `:5045-5048`; `ChatSessionHeader.tsx:199-210`).
- **[minor] Preview return paths differ across the three types:** Conversation has Exit → config plus back to Question log; a ready MCQ/Single preview only has "Question log"; the not-ready preview has a third pair ("Back to config" + "Exit") (`examinee/page.tsx:36-37,59-84,126-151`).
- **[minor] Edits made while a save is in flight are overwritten** when the save response hydrates the draft (`AssessmentBuilder.tsx:232-256`).
- **[minor] A whitespace-only Assessment name silently becomes "Untitled assessment"** on create (`assessments/new/page.tsx:53-60`; `actions.ts:18`).
- *Covered by T-20261214-003's proposal (do not re-raise as new):* bare-number Attempt policy copy ("The current policy is 1."), the publish UI restructure, picker and Reports column, the no-results CTA, and cleared save hints.

**Overlap:** T-20261214-001 (config cleanup), T-20261214-003 (builder restructure, publish UI, picker), T-20261214-004.
**Suggested ticket:** "Authoring flow — action bar parity, unsaved-work guards and destructive confirmations" (New question, Config, Builder), with the builder state/language fixes (`Saved just now`, `Draft · not visible`, publish confirm) in the same or a sibling ticket.

---

## 7. Admin data-surface consistency (major)

The same admin job is done five different ways across the list surfaces.

- **Page heads:** Assessments, Manage Accounts, Usage & cost and Configuration register carry a lede; Question log has none. Primary action is right-aligned on Question log / Assessments but absent on Manage Accounts; the orange rule sits before or after the filter row depending on the page.
- **Filters:** Question log = instant facet links + one keyword field; Assessments = search field + status facet links + "4 assessments" count; Session register = GET form with selects, two date inputs and a **Filter** button; Configuration register = facet links. Five list surfaces, three interaction models.
- **Table headers and row actions:** Assessments uses ALL-CAPS headers (`ASSESSMENT`, `EXAMINEES`, `QUESTIONS`, `STARTED`, `STATUS`); Question log, Session register and Directory use sentence case. Row actions are text links on Question log (Config / Report / Preview), a lone pencil icon on Assessments (`assessments/page.tsx:165-176`), bordered "Report" buttons on Session register, and none on Directory.
- **Date and number formats:** "2 days ago" / "yesterday" (dashboard), "28 Nov 2026", "2026-12-12 08:11 UTC" (Session register), "14/12/2026" (Configuration register), "4 of 46". At least five formats for the same kind of fact.
- **Breadcrumbs disagree:** `Question log / Business / Sessions` links the legacy Function segment to the Config page (`sessions/page.tsx:81-84`) although Questions are Function-free and T-20261214-001 settled "only the Question log parent"; Config itself drops it.
- **Question log's Function filter contradicts its Function column.** The SQL filter joins the legacy `questions.function_id` (`repository.ts:889-899`), while the column is derived from published Assessments (`assessment-delivery.ts:237-244`, `src/app/admin/questions/page.tsx:70-75`). Delivery-derived Functions cannot be filtered; "Unassigned" has no facet.
- **Question log craft:** the search is labelled "Keyword" (`src/app/admin/questions/page.tsx:137`) though DESIGN §7:443 calls it "Search question title"; the disabled Preview is an inert `<span>` with a `title` tooltip only (`:199-205`, `:262-266`); the 1024 px table squeezes Question to 115 px and stacked rows print "Single prompt Business Ready" unlabelled (`:172-179`, `:222-235`).
- **Question log / authoring links 404 when the operator console is off.** "New question", Config and Preview stay live (`src/app/admin/questions/page.tsx:82`, `:191`, `:250`) while their routes `notFound()` (`new/page.tsx:14`, `config/page.tsx:31`); default deployment is flag-off.
- **Empty states differ:** Assessments has a count + "Clear" action; the unfiltered Question log says "No questions in this function yet… Create one" with no create action (`src/app/admin/questions/page.tsx:279-294`).
- **Assessments' no-results state is a dead end when the status filter is the cause.** The copy says clear the search or status filter, but the CTA keeps the status filter (`assessments/page.tsx:110-118`, `:17-23`); T-20261214-003's proposal adds "Clear search and filters".
- **Manage Accounts directory hides columns** at narrow widths instead of stacking (`EmployeeAccessManager.tsx:283-295`), so below 768 px the admin cannot see anyone's Function/Job title/Department and the Function-sorted order looks arbitrary; the Question log restates them under the name (`src/app/admin/questions/page.tsx:222-236`).

**Overlap:** T-20261214-003 #1 (rebuild Assessments on the Question log's filters), T-20261214-004 (Accounts alignment), T-20261214-001 (config).
**Suggested ticket:** "Admin data surfaces — one page-head, filter, table and action grammar" (with the Question log Function-facet bug as the functional must-fix in it).

---

## 8. Manage Accounts & Assessment lifecycle (blocking)

- **[blocking] Existing (seeded) employees cannot be invited through the UI.** The API accepts `employeeId` (the `employees/route.ts` API under `src/app/api/admin`, line 46) but the form only sends name/email/job title/function/department (`EmployeeAccessManager.tsx:110-116`); a duplicate email returns 409 "An Employee with that email already exists; invite the existing Employee instead." (`identity.ts:338`) pointing at a flow that does not exist. The live seed has 4 employee memberships against the 66 seeded Employees plus the two review accounts (`src/lib/seed.ts:885-899`), so most seeded staff cannot be onboarded at all.
- **[blocking] One-time invite links live only in component state.** Reloading or navigating away loses them permanently (`invites` useState, `EmployeeAccessManager.tsx:73`, `:221-262`; token stored only as a hash, `identity.ts:374-380`; no list/resend endpoint). The admin must re-create the account to get a link again — impossible for an existing employee.
- **[major] The 66-row directory cannot be worked.** Page is 4,277 px tall at 1440; no search, filter, sort or pagination in the shipped page (`EmployeeAccessManager.tsx:269-299`; measured 4,277 px). T-20261214-004's proposal already adds Function/Department/Keyword filters (`proposal/manage-accounts.html:292-317`), so only the rest of this group is new.
- **[major] Directory rows carry no account or invite state and no actions.** `EmployeeAccessRow` has profile fields only (`EmployeeAccessManager.tsx:6-14`; `people/page.tsx:17-24`); no invite/resend/edit/deactivate/delete, no "invited / active / uninvited" state — the admin cannot tell who still needs an invite or fix a wrong Function. T-20261214-004 keeps the same five columns and adds no row actions.
- **[major] A failed invite clears the typed Name, Email and Job title** while keeping the selects, so the admin retypes everything to retry (`EmployeeAccessManager.tsx:104-141`; uncontrolled fields `:163-177`, controlled selects `:181-211`; React 19 resets form actions on submit).
- **[major] Assessment delete/archive has no UI.** A cascading `DELETE` endpoint exists (`api/admin/assessments/[id]/route.ts:98-107`); the list exposes only an edit pencil (`assessments/page.tsx:165-176`) and the builder bar has only Save / Publish (`AssessmentBuilder.tsx:1118-1121`).
- **[major] "Started" is a stale placeholder.** `startedCount: 0` is hard-coded with a comment that delivery "does not ship in this slice" (`assessment-repository.ts:312-315`), while delivery has shipped; the column renders "—" for every Assessment forever (`assessments/page.tsx:156-157`). T-20261214-003's proposal already renders real Started/Reports counts — the hardcoded read model blocks it.
- **[major] No way to create Functions/Departments** in the UI, so an empty Organization cannot get past the examinee picker (`AssessmentBuilder.tsx:801-803`); the invite form's Function→Department selects also disable silently when a Function has no Department.
- **[minor] Assessment names are not unique** (`assessment-repository.ts:388-418`) and the list shows only name + Function names (`assessments/page.tsx:146-152`), so same-Function duplicates are indistinguishable (no description, updated date or published version shown).
- **[minor] Copy failure is silent.** `copyLink` swallows errors (`EmployeeAccessManager.tsx:94-101`); there is no message and no manual fallback instruction.

**Overlap:** T-20261214-004 covers hiding the always-expanded Add-account form (not the directory/lifecycle above).
**Suggested ticket:** "Manage Accounts — searchable directory, invite status and re-invite/resend" plus "Assessment lifecycle — delete/archive and started counts" (or fold the second into the Assessment-creation ticket).

---

## 9. Operator console (major, latent)

- **[major] The operator console has no entry point.** `SettingsMenu` is defined (`src/components/NavLinks.tsx:42`) and imported nowhere; `AdminLayout` passes no `settings` prop (`src/app/admin/layout.tsx:10-14`), so the Settings menu never renders and the three views are reachable only by URL. `SETTINGS_PAGES_ENABLED` gates the pages/APIs but nothing can surface them. DESIGN §4:268 promises the menu. At the pilot the pages are hidden by decision (`operator-console.ts:36-45`, `CONTEXT.md:419`), so this is a latent "flag is inert" bug rather than a pilot regression — but enabling the flag does not make the console reachable.
- **[major] The Configuration register clips its last column at 1440.** Table 1,228 px vs wrap 1,200 px with `overflow-x: auto`; the header renders "Reference sc" and the Reference-score values are invisible, with no scroll affordance (`configuration/page.tsx:131-141`; measured; DESIGN §11:728 "No page scrolls horizontally"). The page subtitle promises "Reference Score".
- **[major] Usage & cost is 6,476 px tall** with 46 employee rows and 38 day rows, no date window, sort, filter, search or paging, and breakdown labels are plain text — a cost outlier cannot be traced to its Question, employee or Sessions (`cost/page.tsx:49-73`, `:151-154`; measured).
- **[major] Usage & cost zero state repeats itself five times.** Each of the five panels renders `EmptyState title="No usage recorded" body="No usage has been recorded yet"` (`cost/page.tsx:31-33`, `:88-99`, `:138-147`), plus a zero summary band and static Notes; no next step.
- **[major] Disabled console URLs show the generic 404** ("the Question key may be mistyped") rather than "the operator console is off for this deployment"; the Platform record's "Deployment flag" names only `OPERATOR_CONSOLE_ENABLED` while `SETTINGS_PAGES_ENABLED` is a second, unnamed gate (`platform/page.tsx:26`, `:236-242`; `cost/page.tsx:18` vs `configuration/page.tsx:43`).
- **[minor] Platform record certifies "Configuration: valid"** directly under "Search credential: Not configured" and "Network access: Enabled · live mode"; `valid` covers only limit well-formedness (`platform/page.tsx:171-189`, `:205`; `platform-record.ts:150-173`).
- **[minor] Platform record leaves the right rail empty** for ~1,650 px of a 2,594 px page (`platform/page.tsx:51`); **[minor]** cost tables never stack (`min-w-[720px]`, no `table-stack`; `cost/page.tsx:35`) while the register does (`configuration/page.tsx:131`), scrolling 107–131 px inside the wrapper at ≤768.

**Suggested ticket:** "Operator console — entry point, register legibility and usable read-only tables" (decide reachable-vs-hidden, state the disabled console explicitly, fix the clipped column, add date window/sort/paging and a real zero state).

---

## 10. Cross-cutting passes

### 10a. Small-screen / responsive (major)

- **[major] Employee home at 390 px scrolls horizontally (document width 483 > 390)**: the hero headline paints past its narrow box and collides with the "Course Library" / "Continue learning" controls, "Updated 28 Nov 2026" is clipped, and "Company PwC Hong Kong K…" truncates (`EmployeeHome.tsx:63-78`; measured).
- **[major] Assessments list at 390 px scrolls horizontally (document width 496 > 390)**; the table does not stack (T-20261214-003's rebuild covers this).
- **[minor] Admin primary nav clips at 375–390 px**: "Manage Accounts" is cut at the right edge (link right 379 > 375), "Question log" wraps to two lines and the header grows to 107 px; no overflow/menu treatment (`NavLinks.tsx:9-14`).
- **[major] Manage Accounts directory drops columns instead of stacking** at <lg/<md/<sm (`EmployeeAccessManager.tsx:283-295`): below 768 px the admin cannot see anyone's Function, Job title or Department, and the Function-sorted order looks arbitrary (see §7).
- *Not a gap — capture artifact:* the Conversation surface looked clipped at 1280–1366 in the capture because the snapshot carries a 1440 px inline grid; the live runner re-measures with a `ResizeObserver` (`ConversationRunner.tsx:201`). Do not raise it.

### 10b. Copy rules (minor)

- **24 shipped JSX strings end with a terminal full stop**, against DESIGN §12 (#173): e.g. "No employees match." / "No named Examinees yet." (`AssessmentBuilder.tsx:830`, `:859`), "This file has no rendered text." / "Open a material from the brief to view it here." (`MaterialViewer.tsx`), "Share of employees at Practitioner or above." (`DashboardCards.tsx:228`), "Opening the Session." (`ConversationRunner.tsx:758`). A full grep is the ticket's inventory.
- **Internal implementation language on shipped surfaces:** "The Standard harness is starting; no provider call yet." (`ConversationRunner.tsx:758`); **"The session UI for created files is a separate ticket."** leaked into the Agent → Files in the deliverable section (`config-copy.ts:43`); the env-var name `FILE_CAPABILITIES_ENABLED` printed as a user-facing reason (`MaterialsEditor.tsx:455-464`).
- **"Live assignment progress"** (§5), **"Keyword"** instead of "Search question title" (§7), **"New attempt"** on a Preview result (§3), **"final output submitted by the employee"** subtitle on Prompting fields (§3).
- **Label/queue drift:** current report copy still mixes "judge"/"assessor" (DESIGN §12 acknowledges a few older lines).
- **Design-doc drift to reconcile while here:** DESIGN §4 says three primary nav places and a Settings menu (shipped: four places, no Settings); DESIGN §4's provenance footer ships only on the `report is frozen at finish` screen (`app/sessions/[sessionId]/page.tsx:94`); DESIGN §8 says the report header owns the calibration label (it does not); DESIGN §7 describes Manage Accounts as Name · Email · Function with "no header action" (shipped: five columns; T-20261214-004 proposes a page-head "New account" action) and its route list omits `/admin/assessments`.

---

## 11. Read-only Question / Assessment viewer — *issuer item 5 (new feature)*

There is no read-only "view" of a Question or an Assessment for either role. Today a Question is only visible while authoring (config), while taking or previewing (Examinee View), or as an attempt's report; an Assessment is only visible while editing (builder) or after an attempt (result page). No route renders authored content read-only. `src/app` has no view route (only `admin/assessments/[id]` builder, `admin/questions/[key]/config`, `…/examinee`, `…/sessions`, `employee/questions/[key]`, `employee/assessments/[assessmentId]/result`).

- **Requested:** a view mode reachable from admin-view or examinee-view; for a Question it should render like an Assessment report holding only that one Question.
- **Closest existing artefacts:** T-20261214-002's retained per-Question report (`proposal/report.html`) as a drill-down, and `proposal/assessment-result.html`; preview runs are live attempts, not read-only views.
- **Shape to settle in the brief:** does "view the Question" mean the authored content (Problem statement, Materials, Expected output, answer key / rubric) or the Question's attempt report? "Similar to an assessment report with only 1 question inside" reads like the report form. Also whether this is a new tree node/route per Question, or an action from the Question log / Assessments list, and whether examinee-view means the employee's own attempt report.
- **Affected:** new nodes (e.g. admin/examinee Question view and Assessment view); shares a surface with Group 12's Assessment report and Group 13's Expected output.

## 12. Assessment attempt journey & result backend — *issuer items 6 and 7 (new)*

**No Assessment attempt flow exists.** The employee takes one Question at a time via `/employee/questions/[key]?assessmentId=<id>`; finishing a Question goes to the Session report (Group 3), not to the next Question, and nothing tracks position through the Assessment. `src/app/employee` has only `page.tsx`, `questions/[key]` and `assessments/[assessmentId]/result`. The admin has no Assessment-level preview either — only per-Question `…/examinee`. There is no `Question X of N`, no Assessment progress/step indicator, no "continue to next Question / finish Assessment" action, and no Assessment-level timer (Group 14).

- **[design antecedent]** T-20261214-002 designed the result for an Assessment attempt: states `incomplete` ("the Assessment still has a Question to go") and `scoring` ("every Question finished, one still judged") and a question-progress ring. The UI renders those states (`AssessmentResult.tsx:127-140`), but the flow that would produce them does not exist.
- **[backend — issuer item 7]** The result backend is not done. `buildEmployeeAssessmentResult` pins `SHIPPED_RESULT_STATE = "completed"` (`src/lib/employee-assessment-result.ts`); every figure — overall score, peer average/count, percentile, learner label, dimension scores/peers/weights, strengths/gaps, recommended courses — comes from `src/components/employee-result/demo-data.ts`. The module's own header lists the unmodelled rules: per-Assessment aggregation, the peer-cohort/percentile seam, learner labels, the coaching rollup and the course catalogue. `scoring` / `incomplete` / `zero` are UI-only code paths; "one unscorable Question counts as 0" and the Assessment-level finish/attempt rules are not modelled. T-20261214-002's notes record these as backend-shaped questions for a `docs/specs/` page.
- **[related]** "Return to Assessments" is a disabled span (Group 2); the Assessment-level Attempt Policy exists as a model field but nothing enforces it across Questions; the assessment builder still stores report granularity (T-20261214-003 #5 removes it).

**Suggested:** one UIUX ticket for the Assessment attempt journey (employee attempt + admin preview, covering multi-Question order, progress, finish → Assessment report) and one `docs/specs/` page for the attempt/finish/aggregation model behind it.

## 13. Single-prompt session parity — Expected output — *issuer item 9 (bug)*

- **The single-prompt session rail withholds Expected output while the examinee works.** `ExamineeRunner.tsx:627-629` passes `desiredAnswer={phase === "result" ? question.desiredAnswer : ""}` to `ChatRail`; the rail renders the block only when the value is non-empty (`ChatRail.tsx:60-67`). Conversation passes `desiredAnswer` unconditionally (`ConversationRunner.tsx:724`), so the same rail shows Expected output throughout a Conversation.
- **DESIGN §9 records the hiding as intended** ("Expected output is hidden while the examinee is working and appears only once the run is finished (#226)"). The issuer's bug request reverses that for single-turn: decide whether (a) show Expected output in the rail throughout, matching Conversation, or (b) keep the #226 hiding; if (a), #226 and the design record must be updated. The same gate applies to Multiple choice — decide whether it is in scope.
- **Evidence gap:** the captures cannot show the working state — `admin-demo-single` and `employee-session-single` contain no "Expected" text anywhere, and the employee single capture is the exhausted-attempt state (Group 1). Verify in a live tab after fixing the capture.
- **Affected:** `employee-session-single`, `admin-demo-single`, `admin-demo-mcq`, `employee-session-mcq`, the shared `ChatRail` / `ExamineeRunner`.

## 14. Assessment-level time limit — *issuer item 10 (model change)*

- **Time limit is per Question in the shipped model.** `Question.timeLimitSeconds` (`src/lib/types.ts:505`) is authored in Question config (`QuestionTab.tsx:69`, a "Time limit (minutes)" field) and on the New question form (`NewQuestionForm.tsx:280`), then pinned into the Session and counted down by the runner. `AssessmentRecord` (`types.ts:1351-1369`) and `AssessmentVersionSnapshot` (`types.ts:1391-1402`) have **no** time-limit field, and the Assessment builder has none.
- **Requested:** remove the time-limit field from Question config (and the New question form) and control the time limit per Assessment in the builder, for the whole Assessment. T-20261214-003 #4 already adds a configurable time-limit field to the builder, but nothing covers removing it from the Question or defining the model.
- **Backend consequences to spec:** schema + migration and version-snapshot field; freeze/pin semantics at publish; how the Assessment attempt journey (Group 12) enforces one clock across Questions; what a Session stores and displays when a Question no longer carries a limit; compatibility for existing Sessions/Attempts and historical reports; readiness/validation; DESIGN/PRODUCT/ADR updates. Needs a `docs/specs/` page before the UI change.
- **Affected:** `admin-config-*`, `admin-new-question`, `admin-assessment-builder`, the session/engine model.
- **Overlap:** T-20261214-003 #4 (builder field only).

## Recommended sequencing

1. **Review-set integrity (§1)** before the next design round — three report nodes and the builder node are currently untrustworthy.
2. **Employee portal way-back (§2)** and **report evidence (§3)** — the two places an employee or an executive sees a claim without its evidence.
3. **First-run access (§4)** — the invite path is the only way an employee gets an account.
4. **Demo/live provenance (§5)** — the screens executives are shown.
5. **Authoring safety (§6)** then **data-surface consistency (§7)** and **Accounts/lifecycle (§8)**.
6. **Operator console (§9)** — decide reachable-vs-hidden first; the rest follows.
7. **Issuer capability gaps (§11–§14)** — run the two backend specs first (Assessment attempt/finish/aggregation for §12; Assessment-level time limit for §14), then the read-only viewer (§11) and the single-prompt Expected-output decision (§13). The builder revision (item 8) is T-20261214-003's remit; its review is blocked by the §1 capture defect.
8. **Cross-cutting passes (§10)** — can run alongside items 5–6; the copy pass is mechanical and low-risk.

## Not counted as gaps (deliberate, recorded or capture-only)

- **Operator console hidden at the pilot** is a recorded decision (`CONTEXT.md:419`, `operator-console.ts:36-45`); only the inert flag and the missing entry point are flagged (§9).
- **Preview stamp retired** by #194 (DESIGN §5); only the single-turn vs Conversation inconsistency is flagged (§6).
- **"Related course (coming soon)"** is a documented placeholder (DESIGN §8, #180).
- **Static demo dashboards** were approved as static for the pilot (PRODUCT.md:52; T-20261211-001/002). The issuer now counts the absent backend as a gap, so §5 records it as a backend/spec item; the misleading language, counts and seams are flagged separately.
- **Single-turn preview gated by readiness while Conversation previews are not** is an explicit code decision ("only employees are gated by Ready"); only the four-way inconsistency across entry points is flagged (§6).
- **No dark mode, i18n, RTL, marketing layouts** — out of scope by spec #63 (DESIGN §13).
- **Dashboard and Employee home fit one screen** at 1440×900, 1280×800 and 1366×768 (measured; no page scroll). They scroll at ≤1024 as designed.
- **Conversation at 1280–1366** — capture artifact (above); verify in a live tab before reporting.
- **Settings pages absent from the header** — deliberate at pilot; see §9 for the latent bug.
- **`#335` (agent-created files in the Session UI)** — the report's Deliverable tab already lists generated files with signed download links; the live in-session UI gap is tracked separately and not re-reported.
