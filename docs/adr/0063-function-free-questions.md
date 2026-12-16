# ADR-0063: Function-free Questions

**Status:** accepted (13 December 2026; T-R1-273 implementation, issue #325); the config breadcrumb's Function segment is removed by T-20261214-001 (14 December 2026), leaving **Question log** as the only crumb. Consumes
[ADR-0059](0059-assessment-container-owned-scoring.md) and
[ADR-0062](0062-published-assessment-delivery.md). Spec:
[docs/specs/assessment-owned-scoring-and-attempt-policy.md](../specs/assessment-owned-scoring-and-attempt-policy.md). Amended by [ADR-0070](0070-strict-question-ownership-assessment-authoring-and-question-log-retirement.md) (strict Question ownership and Assessment-only authoring).

## Context

The Question used to carry three settings the Assessment now owns: the dimension
weights, the Attempt policy and a **Function** grouping that decided who could see and
take it. #325 removes the last authoring surface. The Question Console already stopped
authoring the weights and policy; this ADR records what happens to Function membership
and the legacy stored values.

## Decision

1. **A Question is Function-free.** No Question screen authors a Function: the New
   question form has no Function selector, and the Config View's Question design plate
   shows no Function control. Creation works without a Function.
2. **Function membership lives with the Assessment's Examinees.** Delivery is decided by
   the Assessment's published Examinee snapshot (Functions and named Examinees, #334;
   ADR-0062). A Question's reader-facing Function on the admin Question screens (Question
   log, Config breadcrumb) resolves from the published Assessment(s) that deliver it; when
   it is not delivered yet the screen reads **Unassigned**.
3. **The stored `questions.function_id` stays nullable and readable.** It is no longer
   authored, but existing rows keep their value and the column is nullable so a new
   Question can be created without one. It remains the fallback for a historical direct
   delivery (and for the pre-Assessment employee workspace), and it is never rewritten by
   a save that omits it.
4. **Engine behaviour is unchanged for delivered Sessions.** A delivered Session uses the
   published Assessment's Examinees (not the Question's stored Function). A directly
   delivered examinee Session still requires the legacy Function match, which is exactly
   why a Function-free Question is delivered through an Assessment.
5. **The employee Assessment delivery surface is a follow-up.** The current employee
   workspace lists the legacy Function-grouped Questions. Showing an employee their
   Assessment deliveries (and starting a Session with the Assessment context) is a
   separate product surface, raised as issue #336; #325 delivers the Function-free model,
   the resolved admin screens and the runtime contract that surface consumes.

## Consequences

- The Question Console has one less grouping concept; delivery grouping is the
  Assessment's job.
- Historical per-Question Function values stay readable; no migration is forced on seeded
  or direct-delivery data.
- A newly created Function-free Question is visible to admins and deliverable through an
  Assessment via the engine/HTTP contract; it does not appear in the legacy employee
  workspace until #336 ships.

## Implemented delivery surface (13 December 2026, #336)

The follow-up employee Assessment surface shipped. **My Assessments** on the employee home
lists the published Assessments that include the employee (directly or by Function) with their
published context, and a Question starts a Session with `assessmentId` from there — so a
Function-free Question is reachable through its Assessment while the legacy Function-grouped
workspace keeps its direct-delivery Questions. The Session report resolves the Function row
from the delivering Assessment's frozen Examinee snapshot rather than from the Question.
