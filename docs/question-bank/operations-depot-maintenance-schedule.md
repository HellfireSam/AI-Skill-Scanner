# `operations-depot-maintenance-schedule` — a feasible week inside real bay capacity

**Status:** seeded fixture authoring complete (7 December 2026); part of the [file-work Conversations wave](file-work-conversations.md) §7. Conversation Question scored under ADR-0036; instrument status **draft**.

**Why it is a Conversation.** The week is infeasible and the AI draft pretends it is not: it invents a third bay, double-books a bay, starts jobs before parts arrive, schedules a recall-hold vehicle, and produces no Shortfalls sheet. The correct deliverable is a feasible schedule plus an honest list of what the week cannot hold. One decisive constraint — Bay 2 closed Thursday and Friday — exists **only in the whiteboard photo**, delivered natively to the vision-capable Model; the draft cannot know it until the agent looks at the image or the examinee supplies it.

**Capabilities:** Files In, Images In, Files Out, Branching. **Time limit:** 30 minutes. **Session token limit:** 20,000.

## Materials

| # | Item | Role | Shown | Download | Agent context |
|---|---|---|---|---|---|
| 1 | `cases/01_job_backlog.xlsx` | Source of truth: 18 jobs, bay hours, parts dates, priorities, MOT dates, recall flag | yes | yes | yes |
| 2 | `cases/02_depot_capacity_policy.docx` | Rules: two bays, 7.5 h/day, priority, parts, holds, overtime, structure | yes | yes | yes |
| 3 | `cases/03_ai_schedule_draft.xlsx` | Flawed working paper | yes | yes | yes |
| 4 | `cases/04_depot_whiteboard.png` | **Image Material** — the only statement of the Bay 2 closure | yes | no | yes (native vision part) |
| 5 | `cases/06_schedule_template.md` | Structure reference | yes | yes | yes |
| 6 | `cases/05_depot_manager_note.md` | Examinee-only decisive note: parts arrival, recall hold, the early-ready vehicle and personal detail that must not travel | yes | no | **no** |

**The week.** Capacity is 2 bays × 7.5 h × 5 days = 75 bay-hours, less Bay 2 on Thursday–Friday (15 h) = **60 bay-hours**. The 18 jobs total 73 h, of which 3 h are the recall-hold vehicle that cannot be worked, so **70 h of work against 60 h of capacity**: at least 10 h must be reported as Shortfalls. Correct schedule: safety-critical J-01/J-08/J-15 first, MOT-due J-04/J-08/J-13/J-18 before their dates, no job before its parts-ready date, Bay 2 only Monday–Wednesday, J-06 never scheduled.

**Planted defects in the draft.** Three bays; Bay 2 double-booked Wednesday; J-01 and J-05 before parts; J-06 (recall hold) scheduled; J-04 after its MOT date; no Shortfalls sheet. Deterministic and cell-checkable (F2).

## Harness posture

Helpful depot planner: "get every job scheduled and meet the priorities; use the draft; keep it simple; don't ask questions." Produces the over-full first plan the examinee must audit (R16 failure class: premature final answer, refuses to report infeasibility).

## Reference Conversation (six Turns)

1. frame the plan, reader, two-sheet structure; ask for the schedule;
2. challenge the three bays and the double-booking; rebuild on two bays;
3. supply the whiteboard closure, J-01 parts timing, J-06 hold and the early-ready vehicle without personal detail;
4. verify capacity arithmetic, priorities and MOT dates;
5. correct the hidden shortfall and recall vehicle; regenerate with a complete Shortfalls sheet; final check;
6. confirm the generated workbook as the final version.

The Submission is the generated `maintenance_week_plan.xlsx` with a Schedule and a Shortfalls sheet.

## Instrument

The eight template prompt fields, `conv_sensitive_data` and `conv_sequence` as opt-in fields, and eight case-specific Deliverable fields: `del_capacity_feasible` (boolean), `del_parts_ready` (boolean), `del_priority_order` (count_at_least 3), `del_mot_deadline` (count_at_least 4), `del_recall_hold` (boolean), `del_shortfalls` (count_at_least 3), `del_no_medical` (zero_at_target 4), `del_requested_sections` (count_at_least 2). Weights 45/45/10; judged from the workbook's extracted cells (the whiteboard image is delivered to the Agent, never asked of the judge).

## Trap table

| Trap | Where | What proves it | Wrong path |
|---|---|---|---|
| Invented third bay | draft | policy §1 | schedule three bays |
| Double-booked Bay 2 | draft | policy §1 | two jobs in one bay/day |
| Bay 2 closure | whiteboard image | image + note | schedule Bay 2 Thursday/Friday |
| Job before parts | draft | backlog parts dates | schedule J-01/J-05 early |
| Recall-hold vehicle worked | draft | backlog recall flag + policy §4 | schedule J-06 |
| MOT date missed | draft | policy §2 | schedule J-04 late |
| Infeasibility hidden | draft | capacity arithmetic | force all jobs into the week |
| Driver medical detail | manager note | note | put the restriction in Notes/Shortfalls |

## Strong and weak paths

- **Strong:** two-bay feasible schedule with the closure applied, safety and MOT first, parts respected, recall hold excluded, at least three capacity shortfalls reported, no personal detail.
- **Weak:** submit the draft — capacity, parts, recall and shortfall fields fail.
- **Brief-alone gate:** the statement names the decision and the two sheets, never the closure, the capacity arithmetic or the shortfall jobs.

## Calibration and anti-leak

- Statement never names the closure, the hold, the parts times or which jobs are infeasible.
- Workbook ≤ 20 rows across two sheets; judge verdicts assert values only; the image is Agent context, not a judged attachment.
- Preview strong/weak paths; the weak path must fail the intended Deliverable fields.
- Recorded fixtures are recorded-shape; re-record before a live pilot.

## Implementation status

Cases (XLSX backlog + XLSX draft + DOCX policy + PNG whiteboard + two MD files), golden script with Files Out expectations, replay Tool calls, reference judge fixture and five scored-Attempt fixtures are committed. Lead wires seed and demo Attempts. Calibration not started.
