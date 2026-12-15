# Employee walkthrough — backend spec handoff (2026-12-14, revised after round 1)

Draft backend decisions for the employee Assessment walkthrough live in
[`docs/specs/employee-assessment-attempt-and-result.md`](../../specs/employee-assessment-attempt-and-result.md)
(status **draft**, revised 14 December 2026; do not implement until the round-2 decisions are confirmed).
UIUX tickets **T-20261214-006** (employee walkthrough), **T-20261214-007** (admin preview) and
**T-20261214-008** (Course Library). Functional gaps:
[`2026-12-14-employee-walkthrough-gaps.md`](2026-12-14-employee-walkthrough-gaps.md), with round-1
revisions noted there.

## Settled by the issuer (round 1)

- **Attempts are Assessment-level**: an Attempt is one journey through the Assessment; the Attempt
  Policy (max Attempts, aggregation) and the time limit belong to the Assessment; a Question run is
  a Session, not an Attempt.
- The employee report is the **Assessment report** (T-20261214-002); no per-Question report for
  examinees (a one-Question Assessment's report is the closest analogue); the Session report is admin.
- **Delivery** stays snapshot-frozen; adding a newly-created Employee to a published Assessment is
  done by publishing a new version.
- **Due date is display-only** (Assessment field + snapshot; no enforcement, no window).
- **No demo labels/wording client-facing**; the four home analytics cards stay approved static
  figures, unlabelled.
- First cut includes the **Course Library UI** (T-20261214-008, simple list, no per-course detail);
  admin preview is the immediate fast follow.

## Settled in round 2 (14 Dec 2026)

- One Attempt = one pass through the Questions, each once; no per-Question retries (retake = new Attempt).
- Each Question finishes before the next; Submit on the last Question; deadline auto-submits; in-progress resumes.
- Attempt Policy counts finished Attempts per employee per Assessment across versions; one in-progress Attempt at a time.
- One **Assessment report per finished Attempt** (answer B); Final Score = Assessment-level aggregate.
- Time limit **required** (default 1800 s, 300–10800 s); one clock per Attempt.
- 0-rule (A), full result package (A), legacy direct delivery retired (A), admin labels (A), Course Library rows/links (A).

## Remaining shape (round-3 confirmations in the spec)

- Stored **`assessment_attempts`** rows: one per Attempt (employee + Assessment + attempt number),
  anchored to the published version; policy snapshot, deadline, Submit, state. Proposed: one Attempt
  = one pass through the Questions in order, each Question once (no per-Question retries inside it);
  a retry is a new Attempt within `maxAttempts`/Unlimited.
- Explicit **Submit assessment**; deadline auto-submits; unanswered Questions count 0; one live
  Session at a time.
- **Assessment-level time limit** replaces the Question field (one deadline per Attempt; each
  Session's limit = remaining seconds). **Due date** display-only.
- **Result derived** per Attempt from its Sessions + pinned snapshot (equal Question weight, MCQ one
  share, dimension rows mean weighted Questions, unscorable = 0 pending the No-score decision);
  **Final Score** aggregates finished Attempts under the policy; **Assessment report** presents it.
- Preview Runs never create Attempts, results, cohorts or monitoring counts.

## Implementation slices (order; each has acceptance checks in spec §11)

1. Read models: Assessments list, Attempt state, Assessment report state, home data.
2. Attempt anchor, policy, time limit, due date and snapshot (additive schema/migration; builder;
   retire Question time-limit authoring; enforce maxAttempts at Attempt start).
3. Journey progression, Submit, deadline auto-submit, Retake as a new Attempt.
4. Attempt result, Final Score and the Assessment report (aggregation, 0-rule, peer/label/gaps/
   courses).
5. Home data (real outstanding/report/next-work; static cards stay, no demo label).
6. Provisioning/delivery (its own slice; T-20261214-004 is the Manage Accounts UI only): invite an
existing Employee, reissue a link, publish a new version to add a newly-created Employee, real
`startedCount`.
7. Admin preview (T-20261214-007): no Attempt/report rows, in-memory preview report.
8. Course Library + copy pass (T-20261214-008 + T-006): static catalogue list, report course links,
   remove client-facing "demo" wording and update "Assessment result" → "Assessment report" copy.

## Blocked on round-3 decisions

Slices 1–3 need: the Final Score surface and label, how the employee reaches other Attempts' reports,
the report context/actions and zero wording, and the clock's start moment. Slice 4 also needs the
time-limit start moment; slices 5/7 need the home due-date/Insights and the preview package. All
recommended defaults are in the spec's **Issuer decisions needed (round 3)**.
