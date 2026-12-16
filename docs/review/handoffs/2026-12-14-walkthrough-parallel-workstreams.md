# Employee walkthrough — parallel workstreams (2026-12-14, after the grilling rounds)

The issuer's plan is sound with one correction: the **design tickets are not the implementation
spec**. Implementation runs from the **accepted spec**
([`docs/specs/employee-assessment-attempt-and-result.md`](../../specs/employee-assessment-attempt-and-result.md))
and the settled decisions
([`2026-12-14-employee-walkthrough-settled.md`](2026-12-14-employee-walkthrough-settled.md)); the
design tickets **T-20261214-006 / T-007 / T-008** stay in `consideration` for the UI iteration.

## Published implementation tickets (GitHub, 14 December 2026)

Issues **#337–#349** on `HellfireSam/AI-Skill-Scanner`, each labelled `ready-for-agent` and wired with
native GitHub `blocked_by` edges (the body repeats `Blocked by: #…`). Full acceptance criteria and
write scopes are in the issues.

| # | Ticket | Blocked by |
|---|---|---|
| #337 | Attempt data foundation — schema, migration and snapshot fields | — |
| #338 | Attempt lifecycle, policy, read models and the route/API contract | #337 |
| #339 | Provisioning — invite an existing Employee and reissue invite links | — |
| #340 | Course Library — employee course list | — |
| #341 | Admin authoring — required time limit, display-only due date, Question time-limit retirement | #337 |
| #342 | Employee Assessments list and Attempts expansion | #338 |
| #343 | Employee Attempt journey — start, clock, Submit and resume | #338 |
| #344 | Assessment report — real per-Attempt result, Final Score and Attempt context | #338 |
| #345 | Employee home — real Outstanding work, Final Score and navigation | #338 |
| #346 | Admin Assessment preview — walk the version and reach the preview report | #338, #341, #343, #344 |
| #347 | Seed history rebuilt as Assessment-level Attempts | #338, #344 |
| #348 | Walkthrough verification — end-to-end, copy sweep and gates | #341–#347 |
| #349 | Docs & ADR — the Assessment-level Attempt model | #348 |

**Parallel waves:** #337 + #339 + #340 start together → #338 + #341 → #342, #343, #344, #345
together → #346 + #347 → #348 → #349. The review-board design tickets **T-20261214-006 / -007 /
-008** (proposal regeneration + the issuer's UI iteration) and **T-20261214-005** (wide-screen
sizing of the Employee home and Admin Organisation overview) are a separate, file-disjoint stream
and are not GitHub issues. T-005 has no implementation issue in #337–#349: its src pass is raised
after the sizing design is confirmed. The refined-UI implementation pass is raised after the issuer
confirms those designs on the board.

### Finding this workstream

- **Label:** `employee-walkthrough` — added to all 13 issues alongside `ready-for-agent`. Filter to
  the label; other `ready-for-agent` issues (#268, #272) are unrelated.
- **Range:** #337–#349. **Claim** before starting: `gh issue edit <n> --add-assignee @me`; one agent
  per issue (a claimed issue leaves the frontier).
- **Frontier query** (unblocked and unassigned):

  ```bash
  gh api graphql -f query='{ repository(owner:"HellfireSam", name:"AI-Skill-Scanner") { issues(first:50, states:OPEN, labels:["employee-walkthrough"]) { nodes { number title assignees(first:5){ nodes { login } } issueDependenciesSummary { blockedBy } } } } }' \
    --jq '.data.repository.issues.nodes[] | select(.issueDependenciesSummary.blockedBy == 0 and (.assignees.nodes | length) == 0) | "\(.number)\t\(.title)"'
  ```
- **Design stream** is the Wireframe Reworker board, not GitHub labels: **T-20261214-005**
  (dashboards — wide-screen sizing of Employee home + Admin Organisation overview, existing
  proposals `T-20261214-005/proposal/employee-home-sizing.html` and `admin-dashboard-sizing.html`,
  A/B/C with B recommended), **T-20261214-006** (employee walkthrough), **T-20261214-007** (admin
  preview), **T-20261214-008** (Course Library). Point the design agent at those ticket ids +
  `2026-12-14-employee-walkthrough-settled.md`; it writes only inside
  `docs/review/tickets/T-20261214-00X/` (proposal files). The refined-UI implementation pass is
  raised after the issuer confirms those designs on the board.
  **T-005 × T-006 overlap:** T-005 is a sizing/layout layer; its old "keep the static demo
  copy/data" brief predates the round-1 no-demo decision and is superseded on the employee home by
  the settled T-006 model (real Outstanding work, no demo labels, nav changes). T-005's employee-home
  sizing must apply to the revised T-006 home; the admin dashboard sizing stands alone and keeps its
  static data/copy (the copy sweep is #348).

## The two streams (file-disjoint)

| Stream | Owns (writes) | Read-only / must not touch |
|---|---|---|
| **Implementation agent** | `src/**`, `drizzle/**` (migrations), `tests/**`, `e2e/**`, the relevant `scripts/**`; GitHub issues for the slices | `docs/review/tickets/**`, `docs/review/src/**`, `docs/review/rework/**`, `docs/review/kit/**`, generated indexes; ticket status; source-tree recapture |
| **Design agents** (one per ticket dir) | `docs/review/tickets/T-20261214-006/proposal/**`, `T-007/proposal/**`, `T-008/proposal/**` | `src/**`, `ticket.json`, `notes.md`, indexes/rework, `docs/review/kit/**`; the Lead registers screens and rebuilds the board |
| **Lead / issuer** | ticket status (issuer only), board rebuild, source-tree recapture after src ships, handoffs | product code |

One writer per file; never two agents on one ticket directory. Design agents do not run
`review:build-tickets`; the Lead owns the one rebuild. No agent confirms, rejects or marks a ticket
implemented — that is the issuer's action on the board.

## What the implementation agent builds now

From the accepted spec, in order (spec §11; slices 1–8):

1. Read models — Assessments list, Attempt state, Assessment report state, home data.
2. Attempt anchor, policy (counts Attempts across versions), required time limit, display-only due
   date and snapshot fields; retire Question time-limit authoring.
3. Journey progression, Submit on the last Question, deadline auto-submit, Retake as a new Attempt,
   Ready gate inside an Attempt.
4. Attempt result, Final Score (always labelled with the Attempt context), Assessment report,
   Assessment comparison, learner label, strengths/gaps, courses, 0-rule.
5. Home data (real Outstanding work / report entry; the four static cards stay, no demo label).
6. Provisioning/delivery — its own slice (invite an existing Employee, reissue a link, publish a new
   version to add a newly-created Employee, real `startedCount` and Attempt monitoring). T-20261214-004
   covers only hiding the add-account workflow.
7. Admin preview (T-20261214-007) — Preview Runs never create Attempts/reports/monitoring rows;
   material-valid gate; report in preview mode computed in memory.
8. Course Library static list + the copy pass (remove client-facing "demo" wording; "Assessment
   result" → "Assessment report"; single-turn Expected output throughout).

Frontend: wire the routes and the flow now, using the settled decisions and the T-006 recommended
variants as the **provisional UI**. It is not the design of record; the refined UI replaces those
surfaces on the same routes/components after the issuer confirms the design.

**Do not** implement the unconfirmed `T-20261214-003` (Assessment builder/list redesign),
`T-20261214-004` (hide the add-account form), or `T-20261214-005` (dashboard sizing) as part of this
work.

## Route / contract to pin before the refined UI lands

The implementation agent owns the final route map and publishes it to the design stream before the
refined UI is implemented. Proposed shape (the design is URL-agnostic; only the components/copy are
replaced):

- `/employee/assessments` — Assessments list (expandable Attempts).
- `/employee/assessments/[assessmentId]` — Attempt entry (overview/start/resume); each Question runs
  through the existing Examinee View take route with the Attempt context.
- `/employee/assessments/[assessmentId]/result` — the Assessment report; per-Attempt report needs an
  Attempt identifier (e.g. `?attempt=N` or an attempts sub-route); the bare route opens the
  final/latest Attempt.
- `/employee/course-library` — Course Library.
- `/admin/assessments/[id]/preview` — admin Assessment preview (T-007).

The refined UI must not require backend or route changes; if the design needs one, it is negotiated
with the implementation stream before merge.

## Sequence

1. **Now (parallel):** design agents regenerate the T-006 / T-007 / T-008 proposals from the settled
   model (the screen files currently in the ticket dirs are pre-revision: per-Question attempt copy,
   demo tags, "result" naming); the implementation agent raises the slice issues and starts slices
   1–3 (backend + provisional flow).
2. **Design iteration:** issuer opens the three tickets on the board, switches the variants, and
   gives feedback to the design agent(s).
3. **Approval:** issuer confirms the ticket(s) on the board (the only status change); a follow-up
   agent implements the refined UI into `src/` on the same routes/components, with tests and the
   e2e journey updated.
4. **Ship + recapture:** the src change merges; the source tree is recaptured (fix the three report
   `404` captures and the builder capture defect first); the issuer/Lead marks the tickets
   implemented (only after the src change has merged).
5. **ADR + docs sweep:** the superseding ADR for the Assessment-level Attempt model is offered; the
   docs that still describe the built per-Question model (`DESIGN.md`, architecture, testing,
   pipeline-contract, ADRs, code comments) move with the implementation, and the Expected-output rule
   updates DESIGN §9.

## What each stream must read

- **Implementation:** [settled decisions](2026-12-14-employee-walkthrough-settled.md), the
  [accepted spec](../../specs/employee-assessment-attempt-and-result.md), the T-006/T-007/T-008
  briefs, `CONTEXT.md`, `PRODUCT.md`, the handoff
  [`2026-12-14-employee-walkthrough-gaps.md`](2026-12-14-employee-walkthrough-gaps.md), and the
  shipped code paths (`src/lib/assessment-delivery.ts`, `employee-home.ts`,
  `employee-assessment-result.ts`, `src/app/employee/**`, `src/components/examinee/**`).
- **Design agents:** the settled decisions, the accepted spec, the ticket brief + notes,
  `docs/review/WORKFLOW.md` / `AGENT-POLICY.md` / `kit/README.md`, the captured source pages, and
  the T-20261214-002 report design as the approved reference. For **T-20261214-005**: the ticket
  brief/notes and the agreed T-20261211-001 / T-20261211-002 dashboard mocks, plus the current
  `T-20261214-005/proposal/` files and the settled T-006 home decisions.

## Risk notes

- **Provisional UI ≠ approved design.** The implementation must not present the provisional screens
  as the final design; the design tickets stay in `consideration` until the issuer confirms them.
- **The current source tree is partly untrustworthy** (three Session-report captures are 404 pages;
  `admin-assessment-builder` is the New-assessment form). The recapture after the src change fixes
  them; until then the report and builder surfaces are reviewed from code.
- **Source tree is truth only after src ships.** Do not refresh `docs/review/src/` from a proposal.
