# Specification: Question ownership and Assessment authoring (#394, #395, #396)

**Status:** implemented 16 December 2026. Decision:
[ADR-0070](../adr/0070-strict-question-ownership-assessment-authoring-and-question-log-retirement.md).

## Ownership

`questions.owner_assessment_id` (`integer NULL`, FK `assessments(id) ON DELETE CASCADE`, indexed).
Every new Question belongs to exactly one owning Assessment: the creation API
(`POST /api/questions`) requires `assessmentId`, refuses an ownerless request with
`422 INVALID_INPUT`, and treats a missing or cross-tenant owner as
`404 ASSESSMENT_NOT_FOUND` (the same response as the Assessment Question route). Sharing is refused
by `updateAssessmentDraft` with a message naming the owning Assessment. Only historical rows may be unowned, and an unowned historical Question may be claimed
once. Detaching an owned Question with no recorded Attempts/Sessions deletes it; with history the
save is refused and the Assessment itself must be deleted. Forced Assessment deletion removes its
owned Questions' direct Attempts/Sessions before deleting the Questions and the Assessment.
Creating a Question inside an Assessment (`ownerAssessmentId`) appends it to the ordered membership.

## Authoring flow

- Assessments list **New assessment** creates the draft immediately (`Untitled assessment`,
  default type) and opens the builder on Details; the old `/admin/assessments/new` form redirects
  to the list (#424).
- Assessment builder **Questions**: **Add question** (choose type only) → POST
  `/api/admin/assessments/[id]/questions` → creates a real draft owned by the Assessment titled
  `New {Question type} question`, Not ready, appended to the ordered membership, and the Questions
  tab appends it in place without navigating or dropping unsaved builder edits (#424). The row
  title / pen opens Config View; Config, Preview and Sessions are icon actions with tooltips and
  accessible names. **Import config** parses the file, clones Assets, validates reference
  attachments, creates the Question owned by the Assessment and opens Config View.
- Config View, Preview and per-Question Sessions are reachable from the owning Assessment; the
  Config View breadcrumb links to Assessments. The old Question picker, `/admin/questions` list and
  global `/admin/questions/new` page are retired (both redirect to `/admin/assessments`).
- The legacy employee direct-Question route (`/employee/questions/<key>` with no `assessmentId`)
  redirects to `/employee/assessments`; the same route still serves the delivered Attempt journey
  when `assessmentId` is present. No new direct Sessions are created by the app; existing direct
  Sessions remain admin-readable.

## Operator gate

Question create/edit/validate/preview/configuration/export/import/materials routes and Config View
require an Admin session but not the operator-console flag. The operator console still gates
Platform record, Usage & cost and Configuration register.

## Clean reseed

Every seeded Question is assigned to exactly one seeded Assessment before creation. Drafts publish
only when every owned Question is Ready. Pilot: Prompt foundations (Conversation),
Vendor spend audit (Single prompt), Incident response essentials (Multiple choice) and Meeting notes
to action list (Conversation), plus the Q3 draft. Full: Prompt foundations (3 Single prompt),
Vendor spend audit (9 Conversation), Incident response essentials (4: 2 MCQ + 2 Conversation),
Meeting notes (1 Conversation), plus the Q3 draft (2 fixture Questions including the not-ready one
and the lease Single prompt). No direct Sessions; all seeded Sessions are Assessment Attempts.

## Meeting notes (#396)

`meeting-notes-to-action-list`: Using AI Skills, Business named cohort in both profiles. The seed
carries the authored v31 configuration (`meeting-notes-to-action-list-config-v31.json`): the Mandy Ho
email statement, the 600-second stored Question limit, the v31 harness/system prompt, three Reference
Turns, and the v31 five Prompting rows and six Deliverable rows (labels, criteria, targets and
guidance) with retired source references removed and the proposed Behaviour tags retained
(English only → Audience and purpose; two separate Tasks for Kelvin → Prompt structure; correct
owner → Evidence discipline; concise wording → Audience and purpose; ordered by due date → Prompt
structure; structure and correct dates → Prompt structure). The Meeting notes Material is created as
a file Asset from the v31 material text (`m1-meeting-notes.md`), titled **Meeting notes**, shown to
examinee and in the Agent context, **Forwardable on with Allow download off** (#399); it is
forwarded on Reference Turn 1 with Files In on. Golden replay, reference-replay verdicts and
scored-attempt verdicts are recorded-shape and aligned to v31. Root v1 config deleted.
