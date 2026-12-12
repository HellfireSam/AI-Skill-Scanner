# #242 — CONTEXT vocabulary proposal: assessments and assignments

**Naming revision (review):** the interface now uses **Assessment** for the delivered item. This
draft retains **Assignment** as the internal delivery entity pending the vocabulary rewrite; the
user-facing noun is Assessment only.

Proposed additions and amendments to `CONTEXT.md` for the ticket's "container name is decided and
used by all later tickets" and "CONTEXT vocabulary" acceptance criteria.

## The collision, resolved

`CONTEXT.md` currently defines **Assessment** as *the judged result of a Conversation Attempt under
its Question's instrument*. Later tickets need **Assessment** for the multi-Question container. The
resolution:

- **Assessment** becomes the container (the product noun the L&D team already uses).
- The existing judged-result meaning is renamed **Assessor judgement** (shape unchanged).
- The authoring tab is already **Scoring**, so no visible label moves; ADR-0036's prose and the
  assessor protocol notes change their noun where they mean the judged result.

## Additions

**Assessment**:
A named, Organisation-scoped, ordered set of Questions that an Examinee is assessed on, together
with the Assessment report's report-granularity settings. It is content: reusable, assignable more
than once, and not visible to an Examinee until an Assignment publishes it. The multi-Question
container whose name this ticket settles.
_Avoid_: pack, bundle, test, quiz, campaign

**Assignment**:
The publication of one Assessment to Examinees with one Shared Attempt Policy. It is the delivery
and the unit an Examinee sees; it has a status (Draft · Published · Closed), a publishing actor and
time, and an immutable snapshot of its Questions, order, Examinee set, policy and report granularity once
published. Changing the content or the policy means duplicating it into a new Draft Assignment.
_Avoid_: test, campaign, course, deployment

**Examinee**:
A person who takes an Assignment: either named individually or included through a Function. The
individual; the resolved set is the **Examinee snapshot**.
_Avoid_: audience, employee, user, candidate, learner

**Examinee snapshot**:
The resolved set of Examinees an Assignment reaches at publish: the named Examinees plus the
Examinees the chosen Functions contained. One Examinee reached twice is counted once. The chosen
Functions and Examinees are the Assignment's **targets**; the Examinee snapshot is the resolved
result, stored on the Assignment.
_Avoid_: audience, cohort, group, class

**Shared Attempt Policy**:
The one Attempt Policy an Assignment carries and applies to every Question in it: the maximum
number of finished Attempts at each Question (or **Unlimited attempts**) and the aggregation that
resolves each Question's Final Score. It replaces the per-Question Attempt Policy (#245) and is
snapshotted onto every Attempt.
_Avoid_: per-question policy, test settings

**Assessment score**:
The unweighted mean of an Examinee's Question Final Scores for an Assessment, shown only when every
Question in the Assessment has a Final Score. Until then the Assessment reads In progress; a
missing Question's score is never fabricated and never silently excluded from the mean.
_Avoid_: overall grade, aggregate percentage

**Assessment report**:
The Examinee-facing consolidated report for one Assignment: the Assessment score, and the Score,
Assessor, Tips, Courses and Peer performance content at the Assignment's report-granularity levels.
The per-Question **Session report** remains the deep record for each Attempt, and the admin always
sees every level.
_Avoid_: dashboard, results page, overview

**Report granularity**:
The Examinee-facing disclosure setting for a report, chosen per area: Score, Assessor, Tips, Courses
and Peer performance, each at one ordered level from the taxonomy. It has two scopes — the
**Assessment report** and each **Question report** — and is snapshotted onto an Attempt so a
historical report never changes when the setting changes. The admin view is never filtered.
_Avoid_: verbosity, detail level, hiding, redaction

**Assessor judgement**:
The judged result of a Conversation Attempt under its Question's instrument (ADR-0036), previously
the **Assessment** entry: the confirmed final response scored under Deliverable, the Active-Path
Turn inputs under Conversation and Token Efficiency, with per-field evidence attached. Renamed to
free **Assessment** for the container; the stored shape, the assessor protocol and the "Not
calibrated — evidence attached" labelling are unchanged.
_Avoid_: assessment, grade, grading result

## Amendments to existing entries

**Attempt Policy** — replace the ownership sentence: an Attempt Policy now belongs to an
**Assignment** as its **Shared Attempt Policy**; a Question no longer authors one (#245). The
per-Question values in existing data seed assignment defaults during migration. The maximum
(typed non-negative or **Unlimited attempts**) and the aggregation (**First / Latest / Highest /
Average attempt**) are unchanged; only the owner and the consumption change.

**Attempt** — append: an Attempt belongs to the Examinee's Session at one Question inside an
**Assignment**; it stores the Shared Attempt Policy it was taken under and the Question's
Configuration Version, and it is reported through the **Assessment report** as well as its own
Session report.

**Final Score** — append: the Final Score is resolved per Question under the Assignment's Shared
Attempt Policy; the **Assessment score** aggregates the Question Final Scores as defined there.

**Examinee View** — append: an Examinee starts work from an **Assignment**; a
Ready Question that is not assigned is not startable by an Examinee (#246). The Examinee View
itself is unchanged.

**Question Bank / Question Log** — append: the Question log stays the authoring catalogue; it does
not replace the Assignment list. An admin Preview Run stays on the Question log and never becomes an
Attempt.

## Wording rules this establishes

- The container is an **Assessment**; the delivery is an **Assignment**. Never use them
  interchangeably.
- Say **published** to Examinees; never "sent" or "released".
- Say **Examinee snapshot** for the resolved Examinees and **targets** for the Functions/Examinees chosen.
- Say **Shared Attempt Policy** for the one policy; never a per-Question policy.
- Say **Assessment score** for the mean; **Final Score** stays per Question.
- Say **Report granularity** for the setting and the level names exactly as the taxonomy lists them;
  never "hide" a level in Examinee-facing copy.
- The admin view always shows every level; the setting is **Examinee-facing only**.
