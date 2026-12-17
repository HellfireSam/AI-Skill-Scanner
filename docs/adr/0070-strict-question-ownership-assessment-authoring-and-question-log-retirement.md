# ADR-0070: Strict Question ownership, Assessment authoring and retirement of the Question log

**Status:** accepted (16 December 2026; tickets #394, #395 and #396). Amends
[ADR-0062](0062-published-assessment-delivery.md),
[ADR-0063](0063-function-free-questions.md) and
[ADR-0065](0065-assessment-level-attempt-model.md). Spec:
[Question ownership and Assessment authoring](../specs/question-ownership-and-assessment-authoring.md).

## Context

The pilot allowed one Question to be shared across Assessments and delivered directly outside any
Assessment, and kept a global **Question log** plus a global New question page. That made ownership,
history and reporting ambiguous: a Question could sit in two Assessments with different weights,
a seeded Question could be borrowed by a newly authored Assessment, and an Employee could still
open an Assessment-less direct Question route. The operator-console flag also gated authoring even
though Organization Admins were meant to author Questions inside their Assessments.

The clean reseed needed one rule: every seeded Question belongs to exactly one seeded Assessment,
with no direct Sessions left behind.

## Decision

1. **One owning Assessment per Question.** `questions.owner_assessment_id` is a nullable FK to
   `assessments.id` with `ON DELETE CASCADE` and an index; new Questions created inside an
   Assessment store it, and the creation API refuses a request without `assessmentId` (ownerless
   `422 INVALID_INPUT`; missing or cross-tenant owner `404 ASSESSMENT_NOT_FOUND`). The repository
   write seam keeps the owner optional only for historical/direct-Session fixtures. The Assessment
   draft save claims historical unowned Questions once, refuses
   any Question owned by another Assessment (sharing is impossible), and refuses detaching an owned
   Question that has recorded Attempts/Sessions. Deleting an Assessment cascades its owned Questions
   and their history under the existing force-delete rule.
2. **Create inside the Assessment.** The builder is the only authoring entry point: **New question**
   asks only for the Question type, creates the draft owned by the Assessment (auto-title), joins the
   ordered membership and opens the Config View; **Import config** parses the file, clones Assets and
   creates a Question owned by that Assessment. Config, Preview and per-Question Sessions stay
   reachable from the owning Assessment. The old choose-from-Question-log picker and global New
   question page are gone.
3. **Question log retired; authoring opens to Organization Admins.** `/admin/questions` and
   `/admin/questions/new` redirect to `/admin/assessments`; the primary nav drops Question log. The
   operator-console gate is removed from Question create/edit/validate/preview/configuration/export/
   import/materials routes and the Config View; any Admin may author inside an Assessment. The
   operator console keeps Platform record, Usage & cost and Configuration register. The legacy
   employee direct-Question route redirects to `/employee/assessments`; no new direct Sessions are
   created by the app, and existing direct Sessions stay admin-readable.
4. **Clean reseed with partitioned ownership.** Every seeded Question is planned into exactly one
   seeded Assessment; Question creation sets its owner; drafts publish only when every owned Question
   is Ready. No seeded Question is unowned, shared or delivered direct. Seeded history is entirely
   Assessment-level Attempts. The Q3 draft holds the not-ready/undelivered fixture Questions.
5. **Meeting notes joins the pilot.** `meeting-notes-to-action-list` is added to both profiles in a
   new Using AI Skills Assessment (named cohort of Business Employees), carrying the authored v31
   configuration: the Mandy Ho email statement, v31 harness/system prompt, five Prompting rubrics
   with their v31 guidance, six Deliverable fields with their v31 labels, criteria and targets and
   the proposed Behaviour tags, and the three-Turn Reference Conversation. Its Meeting notes Material
   is created as a file asset from the v31 `m1-meeting-notes.md` text, Forwardable on with Allow
   download **on temporarily** until #399 is finalised, and forwarded on Reference Turn 1 with Files
   In on. Its golden replay and scored fixtures are recorded-shape from the v31 config; the
   root v1 config is deleted.

## Consequences

- Question deletion, history and reporting have a single owner; sharing is impossible rather than a
  convention.
- Admins author without an operator deployment flag, while the retained operator views stay behind
  the console flag.
- The seed produces 71 pilot / 268 full scored Sessions (71 / 76 Assessment-level Attempts) with no
  direct or unowned seeded Questions.
