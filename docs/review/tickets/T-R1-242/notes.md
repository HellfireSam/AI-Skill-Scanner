# T-R1-242 — Assessments builder and Question config: one settled panel

**Ticket:** T-R1-242 · consideration · target `both` · issued by Review round 1.
**Surface:** [`proposal/assessment-builder.html`](proposal/assessment-builder.html) — one file, four screens and two
content layouts.
**Open it:** `npm run review:serve`, then Ticket board → T-R1-242, or
`http://127.0.0.1:4175/docs/review/tickets/T-R1-242/proposal/assessment-builder.html`.
Add `?chrome=0` to see the product surface without the review bar.

## Round 2 scope change (2026-12-11)

The issuer split the two tickets to stop them claiming the same rework node:

- **This ticket owns the Assessments list, the builder and the Index panel design.** That is the
  settled contribution here.
- **The Question configuration page, and the vertical Index panel as its navigation, moved to
  T-R1-273.** This ticket no longer claims `question-config-conversation` in
  `proposal.screens`; the three config screens still in `proposal/assessment-builder.html` are a
  **reference implementation of the panel**, not this ticket's deliverable. T-R1-273 owns the config
  page's field surfaces, its Insert control and its navigation.
- Reason: the rest of the config UI in this file is not refreshed, so only the vertical panel feature
  is taken from here. T-R1-273 already has the current field surfaces and the Insert work.

## Where the proposal landed

The panel question is settled: **Safe · The Index** is the left vertical panel and the shell for the
assessment builder. The same panel design is adopted for Question configuration by **T-R1-273**, which
owns that page (round 2 scope change above). The two bold directions from the
previous round (The Spine, The Dossier) are gone from the file; their screenshots are in
`proposal/archive/` and are superseded — they are not referenced by the current surface.

Three changes since the previous round:

1. **The panel rows are label-only.** Every `span.abp-meta` (the small state/meta text: `Not ready`, `3`,
   `43`, `Set`, `Custom`) is removed, together with its CSS. A row is a section name and nothing else. Section
   state now lives where it can be acted on: the persistent bar (`1 Question not ready`), the identity line of
   the panel (`Draft · not visible to Examinees`), the page itself (Publish summary, Question readiness) and,
   for a Question, the Validation destination.
2. **The panel is synced to Question configuration.** Question, Scoring, Agent, Reference conversation
   (Conversation), Reference Prompt (Single prompt) and — for MCQ — Question, Scoring. Validation is a panel
   destination and its content renders in the main area instead of a right-hand rail.
3. **The content area has two layouts.** A · Expanded and B · Centred, switchable at any time; only the main
   column changes, never the panel.

## Decision 1 — Content layout A · Expanded vs B · Centred

Both variants change **only** the right-hand content area; the 288 px panel, the bar and the section model are
identical. Switch them in the review bar (**Content · A · Expanded / B · Centred**) or by URL
(`?content=expanded` / `?content=centred`); the choice holds as you move between sections and screens.

| | A · Expanded | B · Centred |
| --- | --- | --- |
| Width at 1440 | fills the remaining width — 1024 px in a tab, 974 px inside the ticket viewer | a 900 px column centred in the remaining space — 62 px gutters in a tab, 37 px in the viewer |
| Best for | the Examinees table, the Questions list, the Publish summary, wide rubric and materials rows | long single-column reading, wide monitors, a fixed measure while editing |
| Cost | lines get long unless prose is capped (it is: ledes, notes and callouts keep a 72–76 ch measure) | loses ~124 px of table width at 1440, and the right-hand space is spent on symmetric whitespace |

**Recommendation: A · Expanded**, with the prose caps that are already in the file. The builder is a working
surface, not a document: the Examinees table, the Questions list and the Publish summary all gain readable
width, and the panels of the config views stretch without any control becoming unusably wide (form fields keep
a 900 px measure). B · Centred is the right choice only when the author works on a monitor much wider than
1440, where an expanded column would push related values too far apart. Both are built, so the issuer can pick
per surface at confirmation.

## Decision 2 — The panel design adopted for Question configuration (implemented in T-R1-273)

The shipped configuration pages are a main column with a **Validation rail on the right**. The Index panel
takes over the navigation there; T-R1-273 implements this, while the screens in this file stay as the
reference design:

| Question type | Panel items | Validation |
| --- | --- | --- |
| Conversation | Question · Scoring · Agent · Reference conversation | Validation destination (pipeline certificate) |
| Single prompt | Question · Scoring · Agent · Reference Prompt | Validation destination (pipeline certificate) |
| Multiple choice | Question · Scoring | Validation destination (answer key; no pipeline) |

- The panel groups are **Configuration** and **Review**; Validation sits under Review so the destination is
  visibly not another editing section. It is still a peer item: selecting it renders only the Validation page
  in the main area, and Previous/Next move through it like any other section.
- The bar is persistent and mirrors the builder's: back to Question log, the surface name
  (`Question configuration`), the Question type and readiness, then **Save**, **Save & validate** and
  **Archive / delete**. The panel identity block carries the record: question title and `Business ·
  Conversation · Ready`.
- **Import config / Export config moved to the bottom of the Question section** (a "Configuration file" plate),
  the same place the builder keeps its Assessment file. They are record-level actions, not working actions;
  keeping them in the bar crowded it at 1440. Flagged as an open question below.
- Content is representative and compact, drawn from the shipped captures: Question design fields, Materials,
  Attempt policy; Scoring dimensions and rubric fields; Agent model, temperature and system prompt; the five
  reference turns or the two Reference Prompt test cases; the Validation certificate (result, issued, assessor
  model, reference score, replay log). Capabilities and Guardrails plates are omitted — the decision is the
  shell, not the field-level configuration.

## What is wired

- **Screen switcher** in the review bar: **Builder only** (round-2 scope). The three config screens stay
  reachable by URL (`?screen=config-conversation|config-single|config-mcq`) as the panel reference for
  T-R1-273; they are no longer this ticket's deliverable.
- **Content layout** switch: A · Expanded / B · Centred (`data-kit-set="content:…"`, reflected as
  `body[data-content]`, `?content=…`).
- **Sections** in the left panel (and Previous/Next, and in-page links): one section page at a time, no
  scroll-spy. Deep links: `#publish`, `#examinees`, `#validation`, and so on; back/forward and hand-edited
  hashes land on the matching page.
- **Builder behaviours kept:** search filters the Examinee rows and reports the count, the empty state offers
  Clear search, Add examinee and Add question append a row (Publish counts follow), Save draft shows
  "Saved just now", granularity radios update the draft, Preview report opens the report preview and returns to
  Report granularity, and name edits in Details update the panel identity.
- Static by design: the drag-reorder grips, Import/Export, Import Examinees, the config bar actions and the
  disabled Publish. Publish is disabled because one Question is not ready.

## What to look at

1. **Builder → Publish**, then switch A → B: the rule, the summary and the callout move from filling the width
   to a centred 900 px column; the panel does not move.
2. **Builder → Examinees** in both layouts: the table is the clearest test of A vs B.
3. **(Reference only, owned by T-R1-273)** `?screen=config-conversation`: the same panel, now Question /
   Scoring / Agent / Reference conversation, with Validation under Review; select **Validation** and confirm it
   renders in the main area. T-R1-273's proposal is the surface to review for that page.
4. **(Reference only)** `?screen=config-mcq`: the panel drops Agent and Reference and keeps Question ·
   Scoring · Validation; the Validation page is the answer-key case, not a replay certificate.
5. **The panel rows**: labels only. `document.querySelectorAll('.abp-meta').length` is `0`; no state text is
   left in the panel.

## Open questions

1. **Layout:** is A · Expanded right as the default, or should B · Centred win on the config views only?
   (The switch is global today; it could become per surface.)
2. **Panel state:** the removed spans were the per-section state (`Not ready`, `3`, `43`, `Set`, `Custom`).
   The panel identity line still carries the record's own state (`Draft · not visible to Examinees`,
   `Conversation · Ready`), as the Index panel always has. If "no state in the panel" is meant literally, that
   line can go too — say so and it is a two-line change.
3. **Validation grouping:** Validation sits under a `Review` group heading. Should it instead be a peer item
   with a divider, or fold into Scoring?
4. **Validation page content:** the page shows the certificate and the replay log entry point. Should it also
   show the last replay's pass/fail detail, or stay a one-line status plus the log?
5. **Config bar actions:** Import config / Export config now live on the Question section. Keep that, or return
   them to the bar (it crowds the bar at 1440)?
6. **Attempt policy placement:** the builder keeps it as its own section; the Question config keeps it on the
   Question page (as shipped). Is that asymmetry correct for a Question inside an Assessment?
7. **Reference turns:** the conversation reference is rendered as read-only rows for compactness. Should the
   product keep editable turn inputs?
8. **Section model (unchanged from the previous round):** one page per panel item rather than one page per
   group. The shell supports either.

## Ownership note

`question-config-conversation` is **no longer registered by this ticket** (round 2 scope change).
T-R1-273 owns the Question configuration page, the vertical panel as its navigation and the field surfaces.
This ticket owns the Assessments list, the builder and the Index panel design, and does not change any file
outside `docs/review/tickets/T-R1-242/`. The config screens in `proposal/assessment-builder.html` remain as
the reference for the panel until T-R1-273's proposal supersedes them.

## Files

- `proposal/assessment-builder.html` — the proposal: builder + three config screens + both content layouts.
- `proposal/archive/T-R1-242-panel-*-1440.png`, `...-390.png` — the previous round's Index / Spine / Dossier
  captures. Superseded; kept for history only.

The Assessments list screen is unchanged and still points at the round-1 artefact.
