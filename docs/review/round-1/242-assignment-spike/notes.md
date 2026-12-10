# #242 — Assignment, assessment and granularity design spike

**Ticket:** design spike for assigning work; wireframes + ADR + taxonomy + vocabulary, no
implementation.
**Files:** `surface.html` · `adr-draft.md` · `taxonomy.md` · `vocabulary.md` · PNGs:
`242-assignments-list-1440.png` · `242-assignment-builder-1440.png` ·
`242-question-picker-1440.png` · `242-audience-picker-1440.png` ·
`242-audience-picker-employees-1440.png` · `242-granularity-editor-1440.png` ·
`242-assignment-builder-390.png`

## The decisions this spike settles

1. **The container is an Assessment.** The existing **Assessment** noun (the judged Conversation
   result) is renamed **Assessor judgement** to free it. The delivery is an **Assignment**: one
   Assessment, one Audience, one Shared Attempt Policy. This is the name every later ticket uses.
2. **The audience is snapshotted at publish.** Targets are Functions and/or employees; a Function
   expands to its employees at publish. Later joiners are not silently added; a new Assignment is
   needed.
3. **One Shared Attempt Policy per Assignment.** Maximum attempts + aggregation, uniform across
   every Question. The per-Question policy is retired from authoring (#245).
4. **The Assessment score** is the unweighted mean of the Question Final Scores, shown only when
   every Question has one; otherwise **In progress**.
5. **Published assignments are immutable** (name and Closed status only); duplicate to change.
6. **The report-granularity taxonomy** (five areas, ordered levels) and its defaults are frozen in
   [taxonomy.md](taxonomy.md), with two scopes: the Assessment report and each Question report.

The full reasoning and alternatives are in [the ADR draft](adr-draft.md); the exact vocabulary is
in [vocabulary.md](vocabulary.md).

## What each wireframe settles

| View | Settles |
| --- | --- |
| `list` | Where assignments live: **Assignments** enters the primary navigation between Question log and Manage Accounts. A flush list of Assignment · Reaches · Questions · Started · Status · actions, with status and Function filters. An Assessment can appear more than once (different audiences), which is why the row title is the assessment and the sub-line the audience |
| `builder` | One creation page with the summary rail: Assessment name, ordered Questions with per-Question Ready state and the not-ready reason, Audience chips, shared Attempt policy, report granularity. The rail shows publish state, reach, Questions/Ready/Not ready, attempts and aggregation; **Publish** is disabled while one Question is not Ready and the rail says why |
| `questions` | The **Add Questions** picker: search, Function filter, only Ready Questions addable, every not-ready Question showing its reason |
| `audience` / `audience-employees` | The **Add audience** picker with Functions and Employees tabs; functions include their employees at publish, named employees are added on top; the reach count and selected count are stated |
| `granularity` | The granularity editor as a detail view: the five areas × the Assessment report and each Question report, with the employee-view preview beside it updating to show what the chosen levels disclose |
| narrow (390) | The list and builder stack; the granularity columns keep their **Assessment report / Question reports** labels |

## Why the design looks like this

- **The rail is the builder's accountability.** The page's one question is "who does this reach and
  can I publish it"; the rail answers both while the admin edits, without a separate review step.
  The reach bar is split by Function (charcoal/orange, labelled with counts), and the not-ready
  warning names the blocking Question from the list rather than repeating a generic error.
- **Ready-only is visible, not hidden.** The picker disables Add on a not-ready Question and shows
  its reason; the builder keeps a not-ready Question visible with its reason rather than silently
  dropping it. That is the same governance language as the Question log.
- **One policy, stated once.** The shared attempt policy is a two-field section with the line that
  it applies to every Question; the rail repeats it as a fact ("Attempts per employee · Final
  score") rather than as a second control.
- **Granularity is a matrix, not five separate forms.** The two report scopes sit side by side so
  the admin can see that the consolidated report is a summary while the per-Question report is the
  deep record. The employee-view preview is the honesty check: a level that is off simply is not in
  the preview.
- **The list has no KPI band.** Assignments are a register like the Question log: one table, filters
  in the URL, no summary cards.

## Revision after the #236 review

- **Attempt policy is configured here, at assignment time.** It is removed from Question configs and
  from Configuration templates (#236); this builder's shared attempt-policy section is the only place
  it is authored. The section stays singular: **Attempt policy**.


- **Question ordering uses a drag grip, not up/down arrows.** The builder's ordered Questions now
  carry the same drag affordance as the template library; the app-wide reorder convention is a drag
  grip with a keyboard alternative (ADR draft in #236). The narrow builder shows it. The up/down
  buttons are retired from the design.

## Open questions for the client

- **Feedback block / Tips defaults.** The Question report default is **Tips per field**, which is
  today's Feedback block; the Assessment report default is **Overall tip**. If the client wants
  either off by default, it is a one-line change in the defaults table.
- **Assessment report access before completion.** The draft shows **In progress** until every
  Question has a Final Score. Should the employee be able to read a partial consolidated report
  (with no score) earlier? The recommendation is no, or the consolidated report would become a
  different report before and after completion.
- **Function membership at publish** — confirm the snapshot rule; the alternative (dynamic
  membership) is rejected in the ADR but changes the employee experience for new joiners.
- **Audience additions after publish.** The draft requires a new Assignment (duplicate). If a
  "add people" action is wanted after publish, it becomes a new status transition and a new audit
  event; not in this spike.
- **Attempt scoping.** The design counts attempts per Question under the shared policy. If the
  client expects one attempt at the whole Assessment (all Questions in one sitting), that is a
  different Session model and must be decided now; the ADR assumes attempts remain per Question.
- **Where Assignments live.** The mock adds **Assignments** to primary navigation (four items). The
  alternative is under the dashboard or behind the Question log; the ticket's "admin assignment
  interface" should settle it before #244.
