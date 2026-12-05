---
version: 3
slug: "admin-dashboard"
primary_target: "admin/dashboard"
related_targets: ["admin/questions","admin/questions/[key]/config","admin/questions/[key]/examinee","admin/questions/new","admin/configuration","admin/platform","admin/people","admin/cost","employee","evidence/[sessionId]","login","invite/[token]"]
---

# Surface brief — PwC-HK-themed application and chatbot Examinee View

## Scope and mode

Whole Admin View (dashboard, Question log, People, config workbench, new question, examinee preview, read-only Configuration Register, read-only Platform Record, Usage & cost) plus the Employee View and the Examinee View. **Operate mode:** the visitor completes a task; familiarity and scanability outrank expression. The operating scene is a screen-shared demo to client executives, so the surface must read credibly from a metre away and hold up under scrutiny.

This brief replaces the Evidence Plate direction (version 2). The visual world is replaced; product truth, content, routes, behaviour and governance facts are preserved. `DESIGN.md` still describes the retired world and is rewritten from the built result at finish.

## Audience, job, action

- Consultant driving an AI-readiness demo; client executives judging whether the assessment is rigorous.
- Admin authoring a Question, configuring its harness and reference material, running Validation, reading the Question Log and People.
- Examinee taking a Question under a timer in a conversation, then reading full evidence.
- Action: understand that every score is measured and governed, then configure a Question or drill into its evidence.

## Content, proof, constraints

- Real seeded data: 62 scored Attempts (including four instrumented Conversation Attempts), 4 Functions, proficiency bands, five Scoring Dimensions, execution certificates, Test Cases and Reference Answers.
- Governance proof preserved: **Ready** requires a settled execution certificate for the current configuration; a low Reference Answer score is a displayed baseline with a drift flag, never a pass line; every instrument change is an immutable configuration version with an actor; Preview Runs are never Attempts; judging code and scoring constants are developer-owned.
- Constraint: routes, behaviour, terminology and synthetic-data labelling are preserved. No invented claims. The PwC Hong Kong theme is emulated; no PwC logo, wordmark or trademark asset ships without licensing confirmation. No marketing hero patterns, no mega-menu, no gamification, no KPI-card grid, no shadows, no rounded data surfaces.

## Chosen direction and memorable moment

**"A PwC-built instrument, and a chat that happens to be governed."** The app wears PwC Hong Kong's measured visual system — white ground, grey bands, Charter-like serif headings, Arial-metric sans, flat hairline surfaces, orange used for exactly four jobs — while the Examinee View becomes a familiar LLM chat: a full-height scrollable transcript, sticky composer, markdown replies, icon actions, attachments inside their message, inline system messages, and the brief/materials/submission in a persistent case-file rail.

Memorable moment: opening a Question as an examinee, seeing a chat that looks like the tools you use every day — then noticing the timer, the Turn budget, the working steps and the submission, always present, never interrupting, with every fact still traceable to evidence.

## Chat surface direction (Variant A, "case file")

Focus mode: 2px orange rule and session header (back, Question title + harness/model line, one preview disclosure, time remaining, Turn count, Session details popover, Exit); 336px left rail holding the Question brief, Materials and the Submission editor; independently scrolling transcript (≈820px); sticky composer. Markdown GFM replies; agent copy/regenerate icons; edit icon on the examinee's own Turns; per-message attachments and deliverable cards; collapsible tool-activity timeline; live working state derived from Session events (no token streaming); inline system messages with no Turn number; silent reconnect with no connection UI; no branch navigation (active path only, branch explained by a system message). On mobile the rail becomes a full-screen sheet with a close control.

## Config workbench direction

Keep the four task tabs (**Question**, **Assessment**, **Agent**, **Validation**) and the fixed-aside execution certificate. Group headings render only with their content — the current build renders each heading unconditionally, stranding three or four label-plus-rule pairs per tab. Version, readiness reason and model appear once each. Education prose becomes page/helper copy rather than permanent warning callouts. Action errors stay beside their action.

## Build status (Wave 1 shipped; Wave 2 pending)

**Shipped:** the visual world (tokens, self-hosted Charis SIL/Arimo, icon set), the conventional chrome (utility strip, wordmark header, `Dashboard · Question log · People`, Settings menu, account menu, footer), the People surface with the permanent `/admin/employees` → `/admin/people` redirect, the restyled Dashboard, Question Log, Configuration Register, Platform Record, Usage & cost, login, invite and 404 surfaces, and a token/typography pass over the Wave 2 surfaces (no uppercase, tracking, shadows or rounded corners remain). The not-yet-restructured surfaces inherit the new tokens and typography but keep their incumbent composition.

**Remaining (Wave 2):** the chatbot Examinee View (Variant A), the config workbench cleanup, the Evidence Plate and Employee surfaces, the cross-cutting badge sweep, the `DESIGN.md` rewrite from the built world and the finish review/captures.

## Unresolved decisions

- Resolved: PwC theme pins the visual world (serif display, flat geometry, four-job orange); Variant A wins the chat layout; markdown renderer dependency family accepted; token streaming deferred.
- Open: licensed PwC font faces (free stand-ins ship); whether the configuration register gains reference-score-drift sorting later.

## Direction contract

THESIS: A PwC-built instrument, not a bespoke lab report — white paper, Charter-like serif headings, Arial-metric sans, flat hairline surfaces and orange doing four jobs — while the Examinee View is a familiar chatbot with governance that never interrupts; the badge-and-annotation apparatus that made every static fact look like state is refused.

OWN-WORLD: White `#FFFFFF` ground with `#F5F7F8` bands; black/charcoal `#2D2D2D` type; PwC orange `#FD5108` only as primary CTA (black label, hover inverts to black fill), 2px section rules, 3px active-nav underline and link/action hover; error `#DC2626`; success `#059669`; zero border-radius, zero shadow, 1px `#DFE3E6` hairlines; Charis SIL serif display + Arimo (Arial-metric) UI/body; sentence case, no uppercase, no tracking; one drawn 24px SVG icon set; state as a word plus a 9px square swatch.

STORY: The executive recognises a serious firm's tool and trusts the instrument in ten seconds; the Admin navigates by name, reads only marked state, and audits provenance from one Session-details disclosure; the Examinee opens a Question and finds a chat they already know how to use, with the timer, Turns, evidence and Submission always present and never interrupting.

FIRST VIEWPORT: Utility strip carrying the synthetic-data disclosure and Organization; 72px white header with the chevron wordmark, `Dashboard · Question log · People`, Settings menu and account avatar; serif page title and lede with the orange "New question" primary action and secondary "Question log"; a 2px orange rule; a flat `#F5F7F8` summary band stating four measured facts with units and n; then the measured bar chart (60/80 cut-lines, n, function swatches) beside the readiness gate. The chat first viewport: session header with timer and Turn count, case-file rail, transcript opening with a system message and the first Turns, sticky composer.

FORM: Code-led Operate surface; pinned world, no roll. seed: none (pinned) — "please use the PwC HK's website style and their color scheme" and "you don't have to follow exactly the layouts, just recognise the general theme of the website"; chat layout pinned to Variant A ("use A") of the approved prototype at `.impeccable/mocks/ui-revamp/`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
