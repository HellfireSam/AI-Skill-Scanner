# T-20261214-003 — Assessment creation — Admin list, builder, examinees, Publish, reports and question picker

Refine the Assessment creation process for the Admin view, keeping the settled T-R1-242 builder
structure and the T-20261214-001 reorder / left-Index coherence.

## Issuer's comments (verbatim, 2026-12-14)

1. The assessment tab should align with the style of other tabs as well. Currently, it has a slightly
   different styling. Refer to the question log tab for reference.
2. For the reordering element, please refer to T-20261214-001 for more coherence.
3. For the assessment builder's left hand side, please refer to T-20261214-001 for more coherence.
4. Time limit should be set as a configurable field in the assessment builder.
5. For the report granularity, because we have now aligned on the decision that there would only be one
   report granularity to be shared with the examinee, there is no need for this tab.
6. The select examinee for assessment UIUX is currently really bad. Please propose a smoother and more
   professional UIUX for that. I want a list of scrollable employees in case the admin does not know the
   exact names of the employees they want from memory. I want the admin to be able to select all
   employees of a certain function or department all at once, and the admin can add or remove on top of
   that.
7. The current `Publish` UI is too busy and amateur-looking; not all information needs to be shown on the
   tab. Please revise the UIUX.
8. Add a reports column to the assessment list, storing the reports of all attemptees.
9. For the single prompt session, currently the examinee can see the progress of the scoring. However,
   this is not the desired outcome. Please refer to the handling of the conversation questions where the
   session view jumps directly to the report upon submission.
10. For the UIUX of adding new questions: when the user clicks add question, there is a right hand side
    panel that scrolls into place, showing a list of questions where the user can categorise by question
    type, and also search with keywords.

## Scope and reference hierarchy

- **Affected rework nodes and screens**
  - `assessments` → `proposal/assessments-list.html` (points 1 and 8)
  - `assessment-builder` → `proposal/assessment-builder.html` (points 2–7 and 10)
  - `employee-session-single` → `proposal/single-prompt-session.html` (point 9)
- **Source truth to start from**: `docs/review/src/pages/admin-assessments.html`,
  `docs/review/src/pages/admin-assessment-builder.html`,
  `docs/review/src/pages/employee-session-single.html`; the shipped production components
  `src/components/assessments/AssessmentBuilder.tsx`, `src/app/admin/assessments/**`,
  `src/components/config/**`, `src/components/examinee/**`, `src/app/sessions/[sessionId]/**`,
  `src/components/report/**`.
- **Reference designs (read-only, read them before composing)**
  - `docs/review/tickets/T-R1-242/proposal/assessments-list.html` and
    `.../assessment-builder.html` — the settled builder shell (one section per page, Index, builder
    bar, content layout A · Expanded).
  - `docs/review/tickets/T-20261214-001/proposal/assessment-builder.html` — the app-wide reorder
    screen (motion B chosen) and its left-hand Index. **This ticket's builder screen supersedes
    T-20261214-001's `assessment-builder` screen once confirmed; carry its decisions forward rather
    than regressing them.** T-20261214-001's config screens (`admin-config-*`) are untouched.
  - `docs/review/tickets/T-20261214-001/proposal/config-workbench.html` — the settled
    `.abp-index` left-index treatment that point 3 asks the builder to match.
  - `docs/review/tickets/T-20261214-002/proposal/assessment-result.html` — the decided per-Assessment
    examinee report. Point 9's "jumps directly to the report" should land on this result, so keep the
    hand-off coherent with it; do not redesign that report here.
  - `docs/review/src/pages/admin-question-log.html` — the styling reference for point 1.
  - `docs/review/kit/` — compose from the kit snippets and captured stylesheet. Do not edit the kit
    this round (parallel-safety override); proposal-local CSS/JS is allowed, per the T-20261214-001
    precedent, and missing reusable components are reported as kit-promotion candidates.

## Parallel-safe working agreement (this round)

Two agents work in this checkout at once; T-20261214-004 is the other ticket. Rules override
`WORKFLOW.md` where they differ:

- The only writable path is `docs/review/tickets/T-20261214-003/**`. Everything else is read-only:
  `src/**`, `docs/review/src/**`, `docs/review/rework/**`, `docs/review/kit/**`, the other ticket
  directories (including T-20261214-001/002 and their uncommitted work), `docs/review/tickets/index.json`
  and `docs/review/rework/manifest.json`.
- **Do not run `npm run review:build-tickets`.** The Lead rebuilds the shared board index once after
  both proposals land. Preview by direct URL on the already-running review server
  (`http://127.0.0.1:4175/docs/review/tickets/T-20261214-003/proposal/...`). Do not start, restart or
  duplicate the review server.
- Do not run git commands that change state (no add/commit/push/checkout/stash/reset/clean); the tree
  carries other agents' uncommitted work. Do not run production build/dev servers (`npm run dev`,
  `npm run build`, `next`) — the shared runtime is the review server only.
- Never confirm/reject/edit/mark-implemented a ticket; never call the ticket edit API.
- One final write per file; report when done and stop.

## Backend-shaped consequences (record in notes, do not invent in the mock)

- **Assessment time limit** (point 4): the stored model today has a per-Question `timeLimitSeconds`
  (Session time limit); there is no Assessment-level time limit field. Show the field and state what
  it would mean; flag the storage/migration/precedence decision (Assessment default vs Question
  override, what the snapshot freezes) as a `docs/specs/` candidate rather than inventing the schema.
- **Reports column** (point 8): the product already stores one Session report per Attempt. Decide what
  "reports of all attemptees" shows on a list row (count, link to the Question/Session report list, or
  a rolled-up report), and flag any read-model/export gap. Do not invent stored fields.
- **Report granularity removal** (point 5): `reportGranularity` is currently a stored, publish-frozen
  Assessment field with Assessment/Question scopes. The ticket removes the builder surface because the
  decision is one examinee-shared granularity; note the model/API/migration consequence (drop the field
  or fix it to one agreed value) as an implementation/spec follow-up. The proposal should not show the
  removed tab anywhere, including the Publish summary and any preview copy that references levels.
- **Single prompt hand-off** (point 9): match the Conversation behaviour — the examinee should not see
  a scoring-progress view; the session hands off to the report on submission. Check what the Conversation
  flow actually does in `src/` and mirror it (loading/hand-off state, error state, report destination).
  If the Conversation flow still shows a scoring state anywhere, state the exact difference.

## Deliverable

- The three proposal screens above, composed from the kit + captured stylesheet, real product copy,
  1440 desktop, no iframe-specific CSS/JS.
- `ticket.json`: register `proposal.screens` for the three nodes, update `summary` and `updatedAt`.
  Do not edit `ticket.json` fields owned by the issuer (title/brief/status/nodes).
- This `notes.md`: what changed, how to open/switch, what to look at, decisions taken without asking,
  known gaps/open questions (including the backend-shaped list above).

## Proposal

_Pending AI proposal._
