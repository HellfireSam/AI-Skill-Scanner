# ADR-0062: Published-Assessment delivery

**Status:** accepted (13 December 2026; T-R1-242 implementation, issue #334). Spec:
[docs/specs/assessment-owned-scoring-and-attempt-policy.md](../specs/assessment-owned-scoring-and-attempt-policy.md)
(accepted). Consumes the publish freeze from [ADR-0059](0059-assessment-container-owned-scoring.md)
and amends the per-Question Attempt Policy / Final Score model of
[ADR-0017](0017-attempt-policy.md) for delivered Sessions. Amended by
[ADR-0065](0065-assessment-level-attempt-model.md) (delivered work runs inside Assessment-level
Attempts with one Assessment clock and a per-Attempt Assessment report). Amended by [ADR-0069](0069-peer-comparison-and-assessment-type-named-audience.md) (named Examinees replace Function targeting) and [ADR-0070](0070-strict-question-ownership-assessment-authoring-and-question-log-retirement.md) (strict Question ownership).

## Context

The Assessment container (schema, list, builder, publish freeze) shipped in #328–#333. Its
scoring weights and Attempt policy were authored and frozen in `assessment_versions`, but no
Session ran under them: delivery still resolved both from the Question's mutable columns.
#325 cannot remove the per-Question authoring until something consumes the frozen version.

## Decision

1. **Nullable delivery link.** A Session and its Attempt may reference an Assessment and the
   published `assessment_versions` row it ran under. Existing Sessions and Attempts stay null
   and keep today's Question-level behaviour exactly. The link is written inside the Session's
   `session_started` Event snapshot, so projection rebuild preserves it.
2. **Resolve at start, freeze in the version.** `startSession` resolves the Assessment's latest
   published version, requires the Question to be in that frozen version and the Employee to be
   in its frozen Examinee snapshot, and runs the Session with the version's weights and Attempt
   policy. A draft edit after publish cannot affect a delivered Session; a draft question
   removal does not rewrite the published version. The Question's Function check is replaced by
   the Assessment's published Examinee assignment for a delivered Session.
3. **Snapshot on the Attempt.** The Attempt stores the Assessment/version link and the effective
   policy on its existing columns (`max_attempts`, `unlimited_attempts`,
   `attempt_aggregation`), and the effective weights inside its immutable rubric snapshot
   (`dimension_weights`). Stored totals are never recomputed. Scoring (`questionForScoring`)
   already reads the rubric snapshot, so judged results use the frozen weights even when the
   judge lands later.
4. **Attempt counting is delivery-scoped.** A delivered Session counts Attempts under the same
   Assessment (not every attempt on the Question). A direct Session keeps the question-level
   count. This lets one Question be attempted under several Assessments independently.
5. **Final Score reads the Attempt snapshot.** The stored per-Attempt aggregation is the source
   for a Question's Final Score facts; the employee workspace now prefers it over the Question's
   current column. Attempt weighted totals were already stored, so no history is rewritten.
6. **A Question may belong to many Assessments.** This resolves the open question ADR-0059 left
   open. Membership does not have to be exclusive: the Attempt's `assessment_version_id` is the
   source of truth for its weights and policy, and no Question needs duplicating to appear in
   two instruments. The per-Question Final Score remains a Question-level view of its Attempts;
   an Assessment-level roll-up and the employee Assessment delivery screen are later surfaces
   (#325 consumes this delivery contract, including resolving a Function from the Assessment's
   Examinee context).

## Consequences

- #325 can remove the per-Question authoring while historical configurations remain readable:
  a direct Session still uses the stored Question values, a delivered Session uses the frozen
  version.
- The runtime read path gains one Assessment lookup at Session start and one at finish; both
  are Organization-scoped and fail closed if the pinned version disappeared.
- No delivery UI starts an Assessment Session yet; the engine and HTTP start route accept
  `assessmentId`, and the delivery suite exercises the contract end to end.
- The employee-visible Assessment screen, multi-Question roll-up and report granularity display
  remain separate tickets; this ADR fixes only the delivery/scoring contract they must consume.

## Implemented delivery surface (13 December 2026, #336)

The employee-visible surface now consumes this contract. The employee home lists **My
Assessments**: every published Assessment whose latest frozen Examinee snapshot includes the
employee directly or through a Function. Each is shown with the published Attempt policy and
scoring weights, its Questions in delivery order, and the employee's Attempts and Final Score
scoped to that Assessment (a Question in several Assessments is listed under each). Starting a
Question from there passes `assessmentId` to the HTTP start route, so the Session and its
Attempt pin the published version, and the take surface names the Assessment and its context. A
delivered Session's report resolves its Function row from the frozen Examinee snapshot. The
legacy Function-grouped direct-delivery workspace stays until that path retires. An Assessment
edited after publishing keeps delivering its latest published version while the new draft is
unpublished; the multi-Question roll-up, report-granularity display and an Assessment-level
single score remain follow-ups.
