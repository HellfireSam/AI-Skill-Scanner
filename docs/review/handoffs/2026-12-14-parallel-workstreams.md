# Parallel workstreams — 2026-12-14

Lead handoff from the 2026-12-14 session. It coordinates **three parallel AI agents** in the
Wireframe Reworker review workflow plus the **production changes the Lead is making in `src/`** at the
same time. Every prompt below is self-contained: paste one block into one fresh agent session.

Read [`../WORKFLOW.md`](../WORKFLOW.md) and [`../AGENT-POLICY.md`](../AGENT-POLICY.md) before you edit
anything here; this page only adds the parallel-safety rules the prompts rely on.

## Streams at a glance

| Stream | Ticket(s) | Agent | Writes (exclusive) | Everything else is read-only |
|---|---|---|---|---|
| **S1 — Config page** | `T-20261214-001` | config-page agent | `docs/review/tickets/T-20261214-001/**` | everything else |
| **S2 — Dashboards** | `T-20261211-001`, `T-20261211-002` | dashboard iteration agent | those two ticket directories only | everything else |
| **S3 — Examinee report** | `T-20261214-002` | examinee-report agent | `docs/review/tickets/T-20261214-002/**` | everything else |
| **Lead** | `T-R1-271` + production | this session | `src/**` production files, `docs/review/tickets/index.json`, `docs/review/rework/manifest.json` (one rebuild) | the three agent scopes |

The three review streams are **file-disjoint and node-disjoint**: S1 owns the three config nodes and
`assessment-builder`; S3 owns the three session-report nodes; S2 owns the two dashboard nodes and
their existing tickets. No two agents may touch the same file, the same ticket directory, or the same
rework node.

## Rules shared by all three prompts (already repeated inside each block)

These deliberately override two instructions in `WORKFLOW.md` / `AGENT-POLICY.md`, for parallel-safety:

1. **No `npm run review:build-tickets` from an agent.** `tickets/index.json` and
   `rework/manifest.json` are generated shared files; concurrent rebuilds overwrite each other. Agents
   preview their proposal by opening the direct HTML URL; the **Lead runs the rebuild once** after all
   proposals land. Until then the board may not list a brand-new proposal — that is expected.
2. **The review kit is read-only this round.** Three agents adding kit snippets at once would collide
   on `kit.css` / `kit/index.html`. Agents compose from the existing `kit/snippets/` and the captured
   stylesheet; where a component is genuinely missing they build it with *proposal-local* CSS/JS (the
   precedent is `tickets/T-R1-271/proposal/session.html`) and report it as a kit-promotion candidate.
   A later Lead pass can promote it into the kit.

Also common: no `src/**` writes, no ticket-status changes, no ticket-title edits, no git commands that
change state (paralells exist in the working tree and must not be stashed, reverted or committed), no
second review server (the one at `http://127.0.0.1:4175` is already serving this checkout).

---

## Launch and finish sequence

1. **Create nothing else on the board** — tickets `T-20261214-001` and `T-20261214-002` were raised for
   S1 and S3 by the Lead; S2 already has its tickets. Prompts reference them. The two ticket
   directories and this handoff file are **uncommitted** in the checkout they were created in: if the
   parallel agents run in a different clone or worktree, commit and push them (plus the regenerated
   `tickets/index.json`) first, or the agents will not find their ticket directory.
2. **Launch S1 and S3 together**, and start S2 as an interactive session alongside (it waits for the
   issuer's direction). They do not block one another.
3. Each agent writes inside its own ticket directory, registers its `proposal.screens` in its own
   `ticket.json`, updates its own `notes.md`, and reports **files + direct URL + decisions + gaps**.
4. When all three report, the Lead (or you) runs **one** `npm run review:build-tickets`, then opens
   `http://127.0.0.1:4175/docs/review/tickets/` and reviews. Confirm/reject on the board yourself.
5. Ask for iterations by re-prompting the *same* agent in its *same* ticket directory; never point two
   agents at one ticket.
6. If you want the proposals published for colleagues: commit each ticket directory plus the
   regenerated `tickets/index.json` and `rework/manifest.json`, and push.

---

## Prompt S1 — config page agent (ticket `T-20261214-001`)

```text
You are the config-page agent in the Wireframe Reworker design-review workflow. Two other agents are working in this same checkout in parallel; one writer per path is the rule. Read this whole message before acting.

Repository: /root/Prompting Fluency Evaluation
Read first, in this order: AGENTS.md, docs/README.md, docs/review/WORKFLOW.md, docs/review/AGENT-POLICY.md, docs/review/kit/README.md, then docs/review/tickets/T-20261214-001/ticket.json and notes.md.

YOUR TICKET: T-20261214-001 — "Question configuration — page cleanup and the app-wide drag-to-reorder interaction"
YOUR WRITE SCOPE: docs/review/tickets/T-20261214-001/** ONLY. Everything else is read-only for you, including src/** (read it as shipped truth, never edit it), docs/review/src/**, docs/review/rework/**, docs/review/kit/**, the two other active ticket directories (T-20261211-001, T-20261211-002, T-20261214-002), docs/review/tickets/index.json, docs/review/rework/manifest.json, and every ticket's status/title/brief.

PARALLEL-SAFETY OVERRIDES (deliberate; they differ from WORKFLOW.md):
- Do NOT run `npm run review:build-tickets`. The board indexes are shared generated files; the Lead rebuilds them once after all proposals land. Open your proposal by direct URL instead: http://127.0.0.1:4175/docs/review/tickets/T-20261214-001/proposal/<file>. The ticket-detail page may lag until the Lead's rebuild — that is expected.
- Do NOT run git commands that change state (no add/commit/push/checkout/stash/reset/clean). Other agents' uncommitted work is in the tree; leave it alone.
- Do NOT edit the review kit. Compose from docs/review/kit/snippets/ and the captured stylesheet. If a component is genuinely missing, build it proposal-locally (precedent: docs/review/tickets/T-R1-271/proposal/session.html) and list it in your report as a kit-promotion candidate.
- Do NOT confirm, reject, edit or mark implemented any ticket. Never call the ticket edit API.
- The review server is already running at http://127.0.0.1:4175. Do not start, restart or duplicate it.

WHAT TO DESIGN
The three Question config views (Multiple choice, Single prompt, Conversation) on the shipped three-column workbench, plus the reorder interaction. Start from shipped truth:
- docs/review/src/pages/admin-config-mcq.html, admin-config-single.html, admin-config-conversation.html
- kit/snippets/config-workbench.html and kit/snippets/rubric-rows.html
- a previous config workbench proposal in the same shell (read-only reference): docs/review/tickets/T-R1-273/proposal/material-picker.html
The shipped production components are readable for exact copy/behaviour: src/components/config/ConfigEditor.tsx, QuestionTab.tsx, ScoringTabPanel.tsx, scoring/RubricSection.tsx, MaterialsEditor.tsx, ReferenceTab.tsx, useConfigurationDraft.ts, src/lib/question-config.ts, src/components/assessments/AssessmentBuilder.tsx.

COPY / ACTION CHANGES (exact wording; remove these, do not paraphrase):
1. Conversation config page: remove the lede sentence "Author the problem statement, the materials, the agent and the optional system prompt here." (keep the rest of the lede that precedes it).
2. Left-hand Index, all three config views: remove "On this page" and the "N of M" counter. Keep the grouped section navigation itself.
3. Scoring view: remove "Deliverable / Prompting weights and the Attempt policy are set on the Assessment."
4. Remove the Configuration plate for all three: its "Configuration" heading plus "Export this Question's saved configuration file from the page-head download icon. Importing a configuration file now starts a new Question on the New question page. Archive or delete this Question here." and its Archive / delete button. Move Archive / delete to the page-head actions next to Export / Reports / Open examinee view (variant A · recommended) or into the right-hand Validation rail (variant B). Offer BOTH placements as a switchable variant group so the issuer picks one. Keep the page-head Export download icon and the Reports / Open examinee view actions; archive/delete behaviour and its confirmation dialog are unchanged.
5. Left-hand Index, all three: remove the footer "One section at a time. Save & validate lives in Validation."

REORDER INTERACTION (the app-wide decision; apply to every drag-to-reorder surface):
6. Remove the up/down arrow buttons from every draggable row/card: Materials items, rubric fields, Reference conversation turns, and Assessment-builder Questions. (Locked Conversation Prompting-rubric rows stay non-draggable and keep no arrows.)
7. A drag starts only from a visible grab handle — never from a click anywhere in the row/card. Clicking the row must still behave as it does today (text fields focus, expand/edit actions work). The handle is the affordance; make it obvious on hover/focus.
8. Animate the reorder so the other rows visibly move to their new places (FLIP: measure first rects, reorder, invert transforms, play to identity ~150–200 ms), with a lifted drag ghost and/or a placeholder landing slot. It must feel smooth, immediate and professional at 1440 on desktop. Reference implementation to study (read-only, production): src/components/examinee/MaterialViewer.tsx and src/lib/material-workspace.ts (the Conversation material tab strip already does pointer-drag with a fixed ghost, a landing-slot placeholder and FLIP on the other tabs). You may also reference established public guidance (e.g. the FLIP technique, dnd-kit patterns) in notes.md if useful.
   - Same interaction on: config Materials items, rubric fields, Reference conversation turns (today arrows only, no drag), and Assessment-builder Questions.
   - Accessibility fallback: with the arrows gone there must still be a keyboard path to reorder (e.g. the grip is focusable and Alt/Ctrl/Cmd + Arrow moves the row one slot, as the session tab strip does). Show it or state it clearly in notes; flag it as a decision if the brief does not settle it.
   - Respect prefers-reduced-motion: the move must still be usable without animation.

DELIVERABLE
- One proposal file for the config shell, e.g. proposal/config-workbench.html, composed from the kit, with a config switch (?config=mcq | single | conversation, data-kit-set) and the two switch groups above: "Archive / delete placement" A · Page-head actions (recommended) / B · Validation rail, and "Reorder motion" with 2–3 real variants (A · Lift + FLIP placeholder recommended, B · Ghost follows pointer + FLIP, C · Minimal FLIP only). The drag must actually work in the browser — no screenshots of motion.
- One extra screen for the Assessment-builder Question list with the same reorder interaction, e.g. proposal/assessment-builder.html.
- Register in ticket.json: proposal.screens = { "admin-config-mcq": "proposal/config-workbench.html?config=mcq", "admin-config-single": "proposal/config-workbench.html?config=single", "admin-config-conversation": "proposal/config-workbench.html?config=conversation", "assessment-builder": "proposal/assessment-builder.html" }. Update summary and updatedAt. (`assessment-builder` is here because the app-wide reorder changes that page too; once confirmed, this screen supersedes the implemented T-R1-242 capture for that node — same page, only the reorder affordance and motion change.)
- Update notes.md: what changed, what to look at, the variants, the keyboard/reduced-motion calls, and any open question.

COMPOSITION RULES
Link ../../../src/assets/captured.css, ../../../kit/kit.css and ../../../kit/kit.js from the proposal file and call KIT.init(). Use the real product copy and shipped classes. Design at 1440 in a normal tab; no iframe-specific CSS/JS, no body zoom. Variants switch with data-kit-set and branch CSS on body[data-group="value"]; ?group=value preselects.

ACCEPTANCE CHECK (state it in your report)
- Each config view at 1440: Index has no "On this page", no "N of M", no footer line; page head shows Archive / delete in the chosen placement; no Configuration plate; Scoring view has no weights line; Conversation lede sentence gone.
- Arrows are gone on every listed surface; a drag cannot start outside the grip; rows animate to their new positions; reference conversation turns drag; Assessment-builder Questions drag; locked rubric rows do not.
- Your write scope stayed inside docs/review/tickets/T-20261214-001/.

REPORT FORMAT (short, no implementation essay): files written · how to open/switch variants · what to look at · decisions taken without asking · known gaps/open questions.
```

---

## Prompt S2 — dashboard iteration agent (tickets `T-20261211-001` and `T-20261211-002`)

```text
You are the dashboard iteration agent in the Wireframe Reworker design-review workflow. Two other agents are working in this same checkout in parallel; one writer per path is the rule. Read this whole message before acting.

Repository: /root/Prompting Fluency Evaluation
Read first: AGENTS.md, docs/review/WORKFLOW.md, docs/review/AGENT-POLICY.md, docs/review/kit/README.md, then both tickets and their notes:
- docs/review/tickets/T-20261211-001/ (Employee home — AI-fluency dashboard; six single-screen directions A–F, existing proposal/employee-home.html and proposal/captures/)
- docs/review/tickets/T-20261211-002/ (Admin dashboard — Organisation overview; the agreed template direction, proposal/admin-dashboard.html)

YOUR WRITE SCOPE: docs/review/tickets/T-20261211-001/** and docs/review/tickets/T-20261211-002/** ONLY. Those two directories already contain uncommitted round-7/8 work — that IS the current state; continue from the files on disk and never revert, reformat or stash them. Everything else is read-only: src/** (read as shipped truth, never edit), docs/review/src/**, docs/review/rework/**, docs/review/kit/**, the other active ticket directories (T-20261214-001, T-20261214-002), docs/review/tickets/index.json, docs/review/rework/manifest.json, ticket status/title/brief.

PARALLEL-SAFETY OVERRIDES (deliberate; they differ from WORKFLOW.md):
- Do NOT run `npm run review:build-tickets` — the Lead rebuilds the shared board indexes once after all proposals land. Preview by direct URL: http://127.0.0.1:4175/docs/review/tickets/T-20261211-001/proposal/employee-home.html and .../T-20261211-002/proposal/admin-dashboard.html.
- Do NOT run git commands that change state (no add/commit/push/checkout/stash/reset/clean).
- Do NOT edit the review kit. Compose from existing snippets and proposal-local CSS/JS; report a missing reusable component as a gap.
- Do NOT confirm, reject, edit or mark implemented any ticket; never call the ticket edit API.
- The review server is already running at http://127.0.0.1:4175. Do not start, restart or duplicate it.

YOUR JOB: this is the issuer's ongoing iteration partner workstream on the two dashboards. The issuer (HellfireSam) will send you directions round by round; each round you update the proposal HTML (and the evidence captures under each ticket's proposal/captures/ once a direction has settled) inside the two ticket directories, then report. Current state to preserve: employee home offers six switchable directions (A The Console recommended, B The Instrument, C The Split, D The Record, E The Compass, F The Deck) over the same data, no page scroll at 1440×900, 1280×800, 1366×768 and the ticket viewer's 1390×720 frame; admin dashboard is the full-width single-screen Organisation overview in one aligned 2×2 grid, also without page scroll at desktop sizes. Both are static demo data; courses/assignments/analytics the product does not model yet stay clearly dummy and any model/schema decision must be reported, NOT written as a spec outside the ticket.

If no direction is waiting when you start: re-read both proposals at 1440 and the notes' open questions, list the highest-value refinement candidates (hierarchy, fit-and-finish, density, honest labels, no-scroll compliance) and wait for the issuer to choose. Do not redesign the agreed direction unilaterally.

ACCEPTANCE FOR EACH ROUND: proposal HTML updated and opens with no console errors at 1440; variants/states switch; captures refreshed only when the issuer asks or a direction settles; notes.md carries the round's decisions; the other tickets and src untouched.

REPORT FORMAT (short): round summary · files written · direct proposal URL(s) · captures refreshed? · what to look at · next decisions for the issuer.
```

---

## Prompt S3 — examinee-report agent (ticket `T-20261214-002`)

```text
You are the examinee-report agent in the Wireframe Reworker design-review workflow. Two other agents are working in this same checkout in parallel; one writer per path is the rule. Read this whole message before acting.

Repository: /root/Prompting Fluency Evaluation
Read first, in this order: AGENTS.md, docs/README.md, docs/review/WORKFLOW.md, docs/review/AGENT-POLICY.md, docs/review/kit/README.md, then docs/review/tickets/T-20261214-002/ticket.json and notes.md.

YOUR TICKET: T-20261214-002 — "Examinee report — the result an employee sees when an Assessment finishes"
YOUR WRITE SCOPE: docs/review/tickets/T-20261214-002/** ONLY. Everything else is read-only, including src/** (read as shipped truth, never edit), docs/review/src/**, docs/review/rework/**, docs/review/kit/**, the other active tickets (T-20261214-001, T-20261211-001, T-20261211-002), docs/review/tickets/index.json, docs/review/rework/manifest.json, and every ticket's status/title/brief.

PARALLEL-SAFETY OVERRIDES (deliberate; they differ from WORKFLOW.md):
- Do NOT run `npm run review:build-tickets` — the Lead rebuilds the shared board indexes once after all proposals land. Preview by direct URL: http://127.0.0.1:4175/docs/review/tickets/T-20261214-002/proposal/<file>.html.
- Do NOT run git commands that change state (no add/commit/push/checkout/stash/reset/clean).
- Do NOT edit the review kit. Compose from docs/review/kit/snippets/ and captured.css; if a component is genuinely missing, build it proposal-locally (precedent: docs/review/tickets/T-R1-271/proposal/session.html) and report it as a kit-promotion candidate.
- Do NOT confirm, reject, edit or mark implemented any ticket; never call the ticket edit API. Backend-shaped questions (analytics, percentile, coaching data model) are reported to the issuer — do NOT write docs/specs or src/**.
- The review server is already running at http://127.0.0.1:4175. Do not start, restart or duplicate it.

WHAT TO DESIGN
The employee-facing report an Examinee sees when they finish an Assessment — the moment after Submit & finish. Today the employee lands on the same Session report an admin reads: app chrome, page head, Overview / Transcript / Scoring tabs and the full evidence tables. It is a compliance record, not a result the employee can act on. Design the employee result surface for the three Question types (Multiple choice, Single prompt, Conversation) under a published Assessment.

Start from shipped truth:
- docs/review/src/pages/admin-session-report-mcq.html, admin-session-report-single.html, admin-session-report-conversation.html
- the production components that build them (read-only): src/app/sessions/[sessionId]/page.tsx and src/components/report/{SessionReport.tsx,ReportScoreSection.tsx,ReportSections.tsx,ReportFieldEvidence.tsx,PeerComparisonTrack.tsx}, src/components/EvaluationResultView.tsx, src/lib/score-explanation.ts
- a UIUX precedent for a session shell: docs/review/tickets/T-R1-271/proposal/session.html (read-only)

The report must let the employee answer, without admin chrome: (1) what did I score, on what scale, and what does it mean; (2) how did I score on the dimensions this Question measures (and how the answer key/rubric produced it — evidence: rubric field outcomes, answer-key result, transcript moments, material use); (3) what were my strengths and what are my gaps, in plain words; (4) what is the Attempt context (attempt N of M, the aggregation rule across attempts, the other attempts); (5) what do I do next (retry / next Question / learning) and how do I get back to the employee home. Handle the finish states: scored, scoring (judge still running), failed, and one attempt within a multi-attempt Assessment. Keep every score and number truthful — never invent a score or a percentile; where a comparison is not stored, omit it or label it a gap rather than fabricating it.

Propose 2–3 coherent directions over the same data — for example A · Result-first (score and meaning lead, evidence behind one disclosure), B · Evidence-led (the artefact and the rubric evidence lead, score alongside), C · Coaching-first (strengths → gaps → one next step as the spine) — switchable with data-kit-set, ?direction=A preselecting. One proposal file showing the three Question types via ?type=mcq | single | conversation plus the direction switch. Pick a recommended direction and say why in notes.

DELIVERABLE
- proposal/report.html registered in ticket.json proposal.screens as:
  "admin-session-report-mcq": "proposal/report.html?type=mcq",
  "admin-session-report-single": "proposal/report.html?type=single",
  "admin-session-report-conversation": "proposal/report.html?type=conversation"
  Update summary and updatedAt.
- notes.md: the decision, the directions, what the shipped report contains that moved, the honesty/gap calls, and what is backend-shaped (percentile bands, coaching rules, cross-Assessment aggregation) so the issuer can decide whether a docs/specs page is needed.
- Link ../../../src/assets/captured.css, ../../../kit/kit.css, ../../../kit/kit.js and call KIT.init(). Real product copy, shipped classes, 1440 desktop, no iframe-specific CSS/JS, no screenshots of states that should be interactive.

ACCEPTANCE CHECK (state it in your report): three Question types × the direction switch load with no console errors at 1440; scored/scoring/failed/multi-attempt states are shown or switchable; no invented numbers; the employee has one clear next step and a way home; your write scope stayed inside docs/review/tickets/T-20261214-002/.

REPORT FORMAT (short): files written · how to open/switch type+direction · what to look at · decisions taken without asking · known gaps/open questions.
```

---

## Production changes made by the Lead in this same session

These are **not** review artefacts and are outside every agent scope above. They live in the working
tree, uncommitted:

- `src/components/examinee/ConversationRunner.tsx` — the chat column's "Materials viewer closed. Open
  a file from the brief to bring the workspace back." note is removed (the brief's file rows are the
  reopen affordance). `e2e/session-workspace.spec.ts` updated accordingly: closing the last tab still
  collapses to the centred two-column chat, and a brief row reopens it; the retired note must not
  render.
- `T-R1-271` ("Single-turn session views") — **fully promoted on the issuer's behalf (2026-12-14)**:
  the old two-pane MCQ / Single-prompt design is retired and both single-turn views move onto the
  Conversation three-column focus shell (rail + materials viewer + answer column), with the approved
  copy removals, header Submit with its disabled reason, and the closed-viewer two-column state. The
  retired layout's now-unused `MaterialList` component is deleted, and `src/lib/chat-view-model.ts`
  gains the `singleTurnSubline()` helper (pinned in `scripts/test-chat-view-model.ts`). Confirmed on
  the board, merged to `main` from `ui/single-turn-session` (`e5c4a03`, `5ae9a41`), source tree
  recaptured (`e9cfe6f`) and the ticket marked implemented (`implementedAt`
  2026-12-14T05:27:00Z); `main` pushed to `origin` (`739e0a6..e9cfe6f`). Verified with
  `npx tsc --noEmit`, `npm run lint` (incl. the docs/status/ticket gates), `npm run test` (25/25 fast
  suites), `npm run build` and `npm run review:test-src`; the Playwright e2e suite was not run because
  it needs the compose stack and a seeded database on :3100.

## Things only the issuer can settle

1. **S1 choices:** Archive / delete placement (page-head vs Validation rail) and the reorder motion
   variant, plus the keyboard-reorder fallback wording.
2. **S3 direction:** Results-first / Evidence-led / Coaching-first, and which of its gaps need a
   `docs/specs/` page.
3. **S2:** keep iterating the two dashboards.
4. **Gate the board:** after all three report, run `npm run review:build-tickets` once, review, confirm.
5. **T-R1-271:** confirm the ticket, then after the `src/` change merges refresh the source tree and
   mark it implemented.
