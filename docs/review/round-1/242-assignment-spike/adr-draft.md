# ADR draft — Assessments, assignments, Examinees and report granularity

**Status:** draft for review (ticket #242). Number to be assigned on acceptance (the next free
number after ADR-0056). Amends ADR-0017 (Attempt Policy ownership) and ADR-0036's use of the noun
"Assessment"; it does not change any stored score, Session or Attempt.

**Naming revision (review):** the interface now uses **Assessment** for the delivered item — the
list, builder, breadcrumbs and report no longer say Assignment. This draft's **Assignment** noun is
retained as the internal delivery entity; the vocabulary rewrite to reconcile the two is a
follow-up. Do not present both words in the UI.

**Decision in one line:** the multi-Question container is an **Assessment**; an **Assignment**
publishes it to Examinees with one shared Attempt Policy; the report-granularity taxonomy is the
five areas and their ordered levels below, configured per report and snapshotted onto Attempts.

## Context

Today a Question is the only unit of assessment: a per-Function Question is taken on its own, a
per-Question Attempt Policy decides retries, and the Session report is the only report. The roadmap
needs to assign several Questions together, to Examinees or to whole Functions, with one attempt
policy for the set, and to decide how much evidence the Examinee-facing report shows. Three names
were on the table for the container — assessment, pack, bundle — and the report-granularity levels
do not exist yet.

The ticket fixes the container name, the assignment interface, the shared policy, the granularity
taxonomy and the vocabulary that every later ticket consumes.

## Names

1. **The container is an Assessment.** It is the named, ordered set of Questions an Examinee is
   assessed on. Pack and bundle are rejected: a pack is logistics and a bundle is a purchase; both
   describe bundling rather than measurement. "Assessment" is also what the L&D team already
   says.
2. **The delivery is an Assignment.** An Assignment publishes one Assessment to Examinees with one
   shared Attempt Policy. The two nouns are not interchangeable: an Assessment can be assigned more
   than once, to different cohorts and with different policies, and every report is read against an
   Assignment.
3. **The existing "Assessment" noun is renamed to "Assessor judgement".** `CONTEXT.md` currently
   defines **Assessment** as "the judged result of a Conversation Attempt under its Question's
   instrument". That meaning is now the **Assessor judgement** (the stored judged result, unchanged
   in shape and fields), and **Assessment** is the container. The interface already called the
   authoring tab **Scoring**, never "Assessment", so no visible label changes; the docs, the
   assessor protocol notes and the existing CONTEXT entry do. Avoid lists: `pack`, `bundle`,
   `test`, `quiz`, `campaign`, `course`.

## Decision

### 1. Two entities

- **Assessment** — Organisation-scoped, named, with an ordered set of Questions and the
  assessment-level report-granularity settings. Reusable; it is content, not delivery.
- **Assignment** — publishes one Assessment to Examinees with one **Shared Attempt Policy**, a
  status (**Draft · Published · Closed**), a published-at actor/time and a snapshot of the resolved
  Examinee set and the report-granularity settings at publish. It is the delivery and the unit an
  Examinee sees.

An Assessment may be assigned many times; an Assignment belongs to exactly one Assessment. The
admin's assignment list is the list of Assignments.

### 2. Questions are referenced, not copied

An Assessment references its Questions in order, and a Question may belong to many Assessments.
Publishing requires every referenced Question to be **Ready**; the rail names every Question that is
not, with its reason. After publish, if a Question drops out of Ready, new Sessions for it are
blocked by the existing Session-start gate and the Assignment shows the block; Sessions already
running resume under their pinned configuration. Editing a Question never rewrites a stored Attempt:
the configuration version pinned at Session start is the record. The alternative — copying the
Question into the Assessment at publish — was rejected because it forks content and drifts.

### 3. The Examinee set is a snapshot

Targets are Examinees and/or Functions. At publish, a Function target expands to the Examinees in
that Function at that moment; the Assignment records both the chosen targets (for display and
reporting) and the resolved set (the Examinee snapshot). An Examinee reached by a Function and
named individually is counted once. Later joiners, movers and leavers do not silently join a
published Assignment: reaching them takes a new Assignment. Dynamic membership was rejected because
a cohort that changes under measurement changes the report denominators and the audit trail.

### 4. One shared Attempt Policy per Assignment

The Assignment carries one **Shared Attempt Policy**: a typed non-negative maximum (or
**Unlimited attempts**) and the aggregation that resolves a Final Score (**First / Latest / Highest /
Average attempt**). It applies uniformly to every Question in the Assessment:

- each Question is still attempted in its own Session, and the maximum counts that Examinee's
  finished Attempts at that Question;
- the Final Score is resolved per Question under the shared aggregation;
- per-Question policies are retired from authoring (#245); the migration seeds assignment defaults
  from the current Question values so the existing demo Attempts reproduce;
- attempt policy is authored on the Assignment here; it is not a Question config section and never
  appears in a Configuration template (#236). Any default policy for new Assignments (#247) belongs
  to the assignment-time flow, not the template portal.

Per-Question policies inside one Assessment were rejected: the same Assessment would score two
Questions differently for reasons the Examinee cannot see.

### 5. The Assessment score

The Examinee's **Assessment score** is the unweighted mean of their Question Final Scores for the
Assessment's Questions. It is shown only when every Question has a Final Score; until then the
Assessment reads **In progress** with the attempted count, never a partial score. Unanswered
Questions are never excluded from the mean (that would let an Examinee improve the score by
skipping) and rubric weights are never applied across Questions (that would double-count a field's
weight). Rounding is to the nearest integer for display.

### 6. Report granularity

The Examinee-facing report discloses five areas, each at one ordered level. The same taxonomy
applies to the consolidated **Assessment report** and to each **Question report**; the levels are
the allowed values every later report ticket consumes:

| Area | Allowed levels, shallowest → deepest |
| --- | --- |
| **Score** | Overall score · Scores by dimension · Scores by rubric field |
| **Assessor** | Rationale · Scoring criteria · Assessor instructions |
| **Tips** | No tips · Overall tip · Tips per dimension · Tips per field |
| **Courses** | No courses · Course per rubric field · One overall course |
| **Peer performance** | No comparison · Overall · Per dimension · Per field |

Defaults (to be approved as part of this spike):

| Area | Assessment report | Question report |
| --- | --- | --- |
| Score | Overall score | Scores by dimension |
| Assessor | Rationale | Rationale |
| Tips | Overall tip | Tips per field |
| Courses | No courses | No courses |
| Peer performance | Overall | Overall |

- A level that is not configured is **absent**, never replaced by a placeholder or fabricated
  content; where the evidence was not stored the existing "not calibrated / no score" language still
  applies.
- **The admin view always shows every level.** Granularity filters only the Examinee-facing
  rendering; the admin "view as Examinee" preview (#251) shows the filtered result.
- The per-Question setting is configuration (versioned; #250); the assessment-level setting is
  stored on the Assessment and snapshotted onto the Assignment. Both are snapshotted onto an Attempt
  so a historical report never changes when the setting changes.
- **Courses** defaults to **No courses** until the course catalogue and its mappings exist
  (#253/#254). The existing "(coming soon)" related-course placeholder is not a recommendation and
  is not shown as one.
- **Assessor instructions** are the field instructions the assessor was given; **Scoring criteria**
  are the assessor's explanation and counted/found evidence; **Rationale** is the assessor's
  one-line overview. The naming must be fixed here because the report tickets and the assessor
  protocol (#249) both consume it.

### 7. Publishing is immutable

An Assignment may be edited while **Draft**. Publishing freezes its Questions, order, Examinee set and
policy; only the name and the status (**Closed**) may change afterwards. Changing content or policy
means duplicating the Assignment into a new Draft. This is the same governance posture as a
Configuration Version: an instrument must not change under a cohort mid-flight. Closing stops new
Sessions; existing Sessions finish and reports remain readable.

### 8. Permissions and the Examinee surface

- The Organization Admin creates, edits, publishes and closes Assignments inside their Organization;
  no operator power is involved.
- Examinees see only assigned work. Unassigned Ready Questions are no longer startable from the
  Examinee home (#246); the admin Preview Run stays on the Question log and never becomes an Attempt.
- Both seed profiles need at least one Assessment and Assignment to keep the Examinee demo
  meaningful (#257). The spike recommends one pilot Assessment with the three pilot Questions and one
  published Assignment to both Functions, so the existing demo Attempts link to it.

## Alternatives rejected

- **One combined object** (no Assessment/Assignment split). The same content could not be assigned to
  two cohorts with two policies, and the report scope would be ambiguous.
- **Per-Question Attempt Policy kept inside an Assessment.** Uniformity is the point of the shared
  policy; per-Question policies make two Questions in one assessment incomparable.
- **Dynamic Function membership.** The cohort must be stable for the report and the audit.
- **Editing a published Assignment's Questions or policy.** It changes the instrument mid-cohort.
- **A partial Assessment score.** It rewards skipping and misreads as a complete result.
- **A weighted Assessment score using the dimension weights.** The dimension weights already apply
  inside each Question; applying them again across Questions double-counts.
- **Packs and bundles.** Wrong metaphor: logistics and purchase, not measurement.

## Consequences

- Every later ticket uses **Assessment**, **Assignment**, **Examinee snapshot**, **Shared Attempt Policy**,
  **Assessment score**, **Assessment report** and **Report granularity**, and the level names above.
- The Attempt Policy moves off the Question (#245); the Question configuration loses that section and
  the assignment carries it. Existing attempts keep their snapshots.
- The Examinee home becomes assignment-driven (#246) and the "all Ready Questions for my Function"
  list is retired.
- Historical Attempts and the demo seed need a seed-authored Assignment to stay reachable and to keep
  the Examinee demo coherent (#257).
- The report tickets (#248–#255) consume this taxonomy; the prototype for the report variants is
  #248, not this spike.

## Review points for the client

1. **Container name:** Assessment (recommended), with the existing judged-result noun renamed
   **Assessor judgement**. Confirm the collision fix.
2. **Two entities:** Assessment (content) + Assignment (delivery).
3. **Examinee snapshot** at publish; no dynamic membership.
4. **One shared Attempt Policy** per Assignment; the policy leaves the Question configuration.
5. **Assessment score** = mean of the Question Final Scores, shown only when every Question has one.
6. **Immutable after publish**; duplicate to change.
7. **Granularity taxonomy and defaults** as tabled above.
