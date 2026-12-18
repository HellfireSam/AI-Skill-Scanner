# AI Skill Scanner

An enterprise platform for assessing employees' AI prompting fluency across business functions. Administrators author and monitor Questions; employees answer them in Sessions that are single-turn or multi-turn.

**Authoritative for:** the domain vocabulary used across the product, code and docs. For product intent see [PRODUCT.md](PRODUCT.md), for the visual system [DESIGN.md](DESIGN.md), for decisions the generated [ADR index](docs/adr/README.md), and for current status, gates and seed counts the generated [STATUS.md](STATUS.md). Start at the [documentation map](docs/README.md).

## Language

### Organization and people

**Organization**:
The tenant that owns Functions, Departments, Questions, Employees and their Sessions and Attempts. Every record belongs to exactly one Organization.
_Avoid_: company, customer, account

**Function**:
An organizational unit within an Organization that Employees are grouped under. Assessments are no longer delivered to Functions: an Assessment's audience is its selected named **Examinees**. The demo Organization has exactly two, **Business** (order 1) and **IT** (order 2); the retired Sales, Finance and Operations Functions folded into Business (#175). A **Question Key** that names a retired Function stays immutable — `finance-vendor-invoice-audit` and `operations-…` keys keep their names; only the organizational grouping changed. A Function contains one or more **Departments**, and an Employee belongs to a Department under exactly one Function. Function remains on the Employee and in the dashboard's Department / Function / Company comparisons.
_Avoid_: team, category

**Dashboard analytics** (real, with no static course tracking):
The Admin Organisation overview (T-20261211-002) prints **Level** (Foundational → Fluent), **percentile**,
**benchmark**, **company average** and **team** figures agreed with the issuer from its reference
screen; those remain approved static figures. On that screen "team" means a Department and the figures
are not stored domain attributes; client-facing surfaces do not label them as demo data. On the
Employee home every card is real and there are no static course counters. **Your AI Fluency Score**
derives an aggregate score (the unweighted mean of the employee's per-Assessment Final Scores across
all completed Assessments, including answer-key-only Assessments), an aggregate four-band **Learner
label** over that score and the Department percentile shown as **Above X% of peers** (or **No peer
comparison yet**); the home reads the four issuer definitions under the standing ladder with the
repeated label prefix dropped so each starts with the verb, and no longer displays the movement line or
the Department / Function / Organization percentile columns (the model still derives them).
**Learning progress** shows **Upcoming Assessments** (the outstanding not-started / in-progress rows)
and **Assessments completed**, plus the three Assessment types by delivered/completed; the course
counters and course journey are removed. Each **Your assessment journey** row is a link to the
Assessments list on the Outstanding tab filtered to that Assessment type
(`/employee/assessments?tab=outstanding&type=<encoded type>`; ticket #431). **Upcoming Assessments**
lists only upcoming rows (state marker, name, Start or Resume) — completed and scoring rows,
due-date lines and completed meta are gone, and reports live on the Assessments list; its All
Assessments / View Assessments links follow the home state (Outstanding while work remains or
nothing is delivered, Completed once only completed results remain). On the desktop two-column
dashboard the Upcoming list is the one internal scroll region when its rows exceed the card height
(every row reachable, keyboard-focusable, visible scrollbar; short/empty lists centred without a
scrollbar), while the stacked narrow layout scrolls as a normal page (ticket #431). **Your
Performance** compares the employee's average
Final Score with the peer average by Assessment type against the **80** target, showing **Your score**
and the **Score** chart with You / Peer average bars and legend and no per-category meta lines.
**Key takeaways** renders **general prompting advice** from the shared catalogue for the most recent
completed Attempt with scored field feedback, de-duplicated and capped at two strengths and two
improvements, with terminal full stops and source meta dropped, plus a **Next Steps** column of the
three **Foundational AI Skills** courses once the employee has a completed Assessment (the first reads
**Prompting Foundations** on the home); with no result the card shows its honest empty state. The
Employee home's Upcoming Assessments, status strip and Start / Resume actions are real. The level
model for the Admin dashboard, the course enrolment/completion model and the assignment programme
still need a spec. Elsewhere use the canonical words: Department (not team), Final Score (not
percentile).

**Department**:
A unit within a Function that an Employee belongs to. The demo Organization authors five: under Business **Finance**, **Operations** and **Sales** (18, 8 and 20 people); under IT **IT Service Desk** and **IT Infrastructure** (12 and 8 people). An Employee has exactly one Department, and that Department always belongs to the Employee's Function — the pair, with the authored **Job title**, is what Manage Accounts shows. Assessments are delivered to named Examinees, not to Functions or Departments.
_Avoid_: team, group, business unit

**Employee**:
A person belonging to a Function and to a Department within it, who is assessed by taking Questions.
_Avoid_: candidate, user, learner

**Job title**:
The authored role an Employee holds. On Manage Accounts it is shown beside the Employee's Function and Department. It replaced the hidden legacy `seniority` attribute, which is retired (#234); seeded Employees carry demo titles.
_Avoid_: seniority, rank, grade, level

**Admin**:
A member of an Organization who authors and monitors Questions; an admin never takes an assessment as an Employee.
_Avoid_: superuser, owner, tenant admin

**Examinee**:
The person taking a Session: always an Employee in an examinee Session, or an Admin doing a Preview Run. _Examinee_ names the role in the interaction; _Employee_ names the Organization membership.
_Avoid_: candidate, test taker, user

**Operator**:
The platform-side role that owns the deployment and the operator-owned surfaces (the operator console, the Platform record, the Provider/Model catalog). It is a power, not a customer-Organization Admin role.
_Avoid_: platform admin, superuser, tenant admin

**Invite**:
A one-time, expiring credential an Admin creates for an Employee account. The platform sends no email; the Admin passes the link on out of band and the Employee exchanges it for a password.
_Avoid_: invitation email, signup, magic link

### Questions

**Question**:
An assessment item identified by an immutable Question Key and presented to an examinee as a Session. A Question is Function-free and belongs to exactly one **Assessment**: it is created, configured, validated and previewed inside that Assessment, and the Question log is retired. A clean reseed replaces the earlier shared and orphan Questions; there is no shared Question library.
_Avoid_: task, exercise, test

**Pilot bank**:
The nine supplied Questions the default `npm run seed` creates, grouped into four Assessments: **AI Foundations Check** (five Multiple choice Questions and one Ordering Question), **Reusable Prompting Practice**, **Finance April Revenue Review** and **Meeting Notes to Action Items** (one Conversation each). The old 21-item demo catalogue is retired from the shipped seed and remains only as frozen test fixtures. `npm run seed:full` adds the 134-question MCQ bank; no other Question is retained.
_Avoid_: pilot questions, demo bank, trimmed catalogue

**Seed profile**:
The named slice of the demo catalogue a seed run creates: **pilot** (the supplied nine-Question pack in four Assessments; `npm run seed`) or **full** (the same four plus the 134-question MCQ bank as three category Assessments; `npm run seed:full`). The profile is explicit at the seed entry point, and every test suite pins the profile it depends on. A frozen test-only `legacy`/`legacy-pilot` catalogue exists for existing feature fixtures; the shipped npm `seed`/`seed:full` commands never select it (the acceptance stack passes `--profile=legacy-pilot` explicitly).
_Avoid_: seed mode, environment

**Demo data**:
The committed, synthetic, engine-produced Sessions, Assessment Attempts, Session records, Validations and seeded history a run writes into an empty database with no provider key, network or token spend. The term is internal: client-facing surfaces do not label figures as demo data and no client-facing copy mentions "demo". The pilot and full profiles share the same seeded history: 66 AI Foundations Check Attempts plus five Attempts for each of the three Conversation Assessments (81 Assessment Attempts, 411 Sessions); the three bank Assessments carry no seeded Attempt history. Seeded Attempts, Session records and Validations are recorded-shape fixtures and must be re-recorded against a live Provider before a live pilot.
_Avoid_: sample data, fixtures (the repo reserves *fixture* for the recorded provider/judge files)

**Materials**:
The ordered, admin-authored content a Question supplies on its problem screen: one or more Material Items, each a file, each with its own Disclosure. Only a **weighted Question** (Single prompt or Conversation) carries Materials; it may also share them with the Agent Under Test. An **Answer-key Question** (Multiple choice or Ordering) carries no Materials (#421, ADR-0082): its Problem statement and Expected output are its authored content. A new configuration version stores files only; an existing inline text item converts into a text-authored file on its next save (ADR-0058, #291).
_Avoid_: dataset, attachments, assessment data

**Material Item**:
One unit of a Question's Materials: an immutable Question Asset with a title and its Disclosure. A text, CSV or document Material Item keeps its extracted text so the Agent Under Test can receive it as text while the examinee can read it in the viewer; downloading the original requires **Allow download** and attaching it to the prompt by reference requires **Forwardable**, both default off and independent. A PNG/JPEG **image Material Item** is never extracted and, when disclosed in the Agent's context, is delivered natively to a vision-capable Model on every model call (the rendered `{{materials}}` carries only a short note naming it). An older inline **text** Material Item is legacy history: it keeps rendering and saving until the Question's next save converts it (ADR-0028, ADR-0058).
_Avoid_: attachment, resource, document

**Text-authored Material**:
A Material authored in the Question tab as a real file — Title, Filename, File type (TXT / MD / CSV) and content — and stored as an immutable text-authored Question Asset through the same validate, scan, extract, content-address path as an upload (#285). Its content is edited through the **explicit replace flow**: a new immutable Asset is recorded under the same Filename and Title, and the Material Item points at it, so the session, report and downloads keep naming the same Material while the previous Asset stays readable for the pinned historical versions (#291). A legacy inline text Material Item converts into a text-authored Asset on the next configuration save, keeping its id, Title and channels; while the body fits the extraction limits it is stored verbatim and rendered without the file header, so its `{{materials}}` / `{{<title>}}` contribution stays byte-equivalent to the item it replaced (an over-limit body stores the extraction's truncated text and records that).
_Avoid_: text material, inline material, fake file

**Disclosure**:
The per-Material-Item choices: the two channels an item can reach people through — **Shown to examinee** (rendered on the problem screen) and **Shared with agent** (included in the Agent Under Test's context through the Harness Profile's `{{materials}}` variable) — and the item's two independent permissions, **Allow download** and **Forwardable**. Both permissions default **off** and work in either combination: when Allow download is off, the employee Examinee View and admin Preview Sessions render no download action, while the admin Question config view can always download for authoring and the admin Session report can download for review; when Forwardable is off, no **Attach to prompt** action is offered. A weighted Question's item may use either or both channels; an **Answer-key Question** (Multiple choice or Ordering) has no Material Items at all (#421, ADR-0082).
_Avoid_: visibility, downloadable

**Forwardable**:
The per-Material-Item permission, authored on both weighted Question Types (Single prompt and Conversation) as **Attachable to prompt** (default off; with an explanatory info tooltip beside the matching **Allow download** tooltip), that lets the Examinee View, Admin Preview Sessions and admin Reference prompt/Reference Conversation attachments attach the file Material to the prompt by reference. It is independent of **Allow download**; **Attach to prompt** is the examinee/Preview action and it remains by reference with no download or re-upload step. Forwarding still requires a clean file Material shown to examinee and the deployment file-capability gate; a Conversation also requires **Files In**, and **Images In** for an image, while a Single prompt deliberately does not author or require those Capabilities — an image there still needs a vision-capable pinned **Model**. A historical configuration snapshot, export/import or pinned Session that predates the permission resolves it from Allow download (the old rule) without being rewritten. Reference attachments are admin-only and never shown to examinees; historical saved attachments stay readable and re-saving requires Forwardable (ADR-0067, ADR-0068, ADR-0073, ADR-0077).
_Avoid_: forward to prompt, download-implies-forward, downloadable Material

**Allow copying**:
The per-Question settings controlling whether an examinee can select and copy the **Problem statement**, **Expected output** and **Materials** text, each defaulting to **on** and stored in the Question configuration version. An **Answer-key Question** has no Materials, so it authors only the Problem statement and Expected output controls (#421). When a setting is off, the shared Examinee View disables selection and copy/cut/context-menu for that region for employees and admin Preview Sessions; admin Question config surfaces remain copyable. Client-side blocking is deterrence, not a guarantee against screenshots or developer tools.
_Avoid_: copy protection, watermark

**Material identifier**:
The per-Material-Item template variable a Conversation system prompt or a Rubric Field's Assessment criteria may reference: `{{<exact title>}}`, available only while that item's Disclosure includes the Agent Under Test's context. The reserved template variables are `{{problemStatement}}` (the Question statement, the product's word since #322), `{{materials}}` (every in-context Material's agent form, in authored order) and the read-only legacy alias `{{questionContext}}` (still accepted and resolved for saved configurations and pinned templates, never offered or written). Substituting one renders the item's **title header plus its content** (a `--- <title> ---` line above the text or extracted-file contribution), so the resolved prompt names which material it came from; the combined `{{materials}}` variable keeps its byte-identical rendering. A title usable as an identifier is non-empty, unique across the Question's items, brace-free and not a reserved variable (`problemStatement`, `materials`, the legacy `questionContext`) or the hidden positional-alias form; the Materials editor, save and Ready enforce that rule with the same words. A hidden `{{material_N}}` positional alias keeps an already-saved prompt validating, Ready and resolving, but it is never offered or listed (ADR-0055, which supersedes ADR-0028's positional-identifier contract).
_Avoid_: visibility, permission

**Question Asset**:
An uploaded file owned by a Question's configuration rather than by a Session: immutable, content-addressed in storage, carrying its original metadata and its extracted text. Within its Question an Asset is identified by content and file name (unique on Question + content hash + file name): the same file name and content reuse one Asset, while identical content under a new file name records a separate immutable Asset carrying that name (sharing the content-addressed storage object). Configuration versions reference Question Assets, so history and rollback stay truthful (ADR-0076).
_Avoid_: material file, config file

**Question Key**:
The immutable, per-Organization-unique identifier of a Question. It is a plain identifier, not a link to a developer directory.
_Avoid_: slug, ID

**Question Type**:
The interaction model of a Question: Multiple Choice Selection, Single prompt, Conversation or Ordering.
_Avoid_: format, mode

**Answer-key Question**:
The family of Question Types with no Agent Under Test, deterministic scoring and no Materials: Multiple Choice Selection and Ordering (#400, ADR-0074, amended by ADR-0082). Every semantic decision that distinguishes an answer-key Question from a **weighted Question** (Single prompt or Conversation) tests this family, never the concrete type; concrete-type checks remain only for type-specific presentation or answer-key validity — the Answer options editor and Multiple choice key check, the Ordering items editor and Ordering item key checks, Multiple choice wording and answer-key validity. It has no Harness Profile, rubric, Guardrails, Capabilities, Materials or Validation.
_Avoid_: MCQ, deterministic Question (the family also includes Ordering), quiz Question

**Multiple Choice Selection**:
A Question Type in which the examinee selects one or more predefined answers; the selection is the output that is scored. It is an **Answer-key Question**: no Agent Under Test, no rubric, no Validation and no Materials; its Problem statement and Expected output are authored, and its optional Rationale is shown after answering.
_Avoid_: MCQ, quiz question

**Ordering**:
A Question Type in which the examinee arranges predefined items into the order the statement requires; the arrangement is the output that is scored. It is an **Answer-key Question**: no Agent Under Test, no rubric, no Validation and no Materials; its Problem statement and Expected output are authored. The admin's authored top-to-bottom item order **is the answer key**, and the examinee sees the same items in a stable scrambled order that is never the answer-key order; the key is not in the browser payload or page source before submission, and the examinee reads positions 1..N rather than labels from the key. The scramble is seeded by the Question key and the item set, never by the key order; stored item ids are ranked by item text (rotated off the key order when necessary), so neither the presented order nor sorting the payload by id reveals the key. The examinee rearranges by the shared grip drag and keyboard fallback; the submitted arrangement is stored as an **ordered list of item ids** — the answer channel carries the order, not a set — and a pure reorder is a changed answer. The engine rejects duplicate, missing, unknown and non-integer ids and accepts an empty submission as a recorded 0. Scoring is exact order only: the complete sequence matching the answer key scores 100, and any other arrangement (including an empty submission) scores 0; the score explanation names exact order and no judge. The stored result carries the items, submitted order, correct order, correctness and the optional Rationale, shown in the Preview result and admin Session report; the optional Rationale is shown after answering and is never scored. Items are plain text with no correct/incorrect flag; Ready requires at least two distinct non-empty items (ADR-0074).
_Avoid_: sort question, sequence task, quiz item

**Single prompt**:
A Question Type in which the examinee writes a single prompt that the Agent Under Test executes. Its Session has exactly one Turn and no separate Submission.
_Avoid_: open-ended prompt (retired name), free text, essay

**Conversation**:
A Question Type in which the examinee works with the Agent Under Test over multiple Turns and may branch by editing or regenerating earlier Turns. The examinee prompts until the Agent's reply is the output they want and then submits the conversation; there is no separate written deliverable.
_Avoid_: chat, dialogue

**Capability**:
A per-Question permission that enables an optional interaction feature: Files In, Images In, Files Out, Skills, Branching, or Files in the deliverable. A disabled Capability must be enforced by the engine and the upload path, not merely hidden in the interface; Branching, Files Out, Files In and Images In are enforced today (Files Out through the bounded Tool loop and the catalog's Model capabilities; Files In/Images In through the Turn-input upload and request build). **Branching is always available** (#181, ADR-0050): editing and retrying earlier messages is no longer a toggle and is normalised on for a Conversation. **Files in the deliverable** is authored beside the Agent configuration (default off, a non-empty format subset while on); it bounds the `create_document` Tool and the created files are grouped with the deliverable for the assessor and report. The Skills Capability is registered but not exposed in the Config View at the pilot: no Question may whitelist or execute a Skill, while document generation remains a Files Out Tool and is unaffected. **Files in the deliverable** (#324, ADR-0060) is a separate authored capability on both weighted types: when enabled it bounds document generation to the authored CSV/TXT/MD/XLSX subset, and the created files are assessed with the deliverable.
_Avoid_: feature flag, option

**Test Case**:
Historically an admin-authored Single prompt scenario (label, id, input material, Reference Answer and a live-run flag) replayed during Validation. Since T-20261214-001 a Single prompt authors one **Reference prompt**; the internal replay still derives one case from it and the Validation report keeps its per-case shape. Conversation Questions have no Test Cases because their replay is the Reference Conversation.
_Avoid_: fixture, sample

**Reference prompt**:
The one admin-authored prompt a Single prompt Question's Validation inserts and replays; the judge scores the agent response against the Question's rubric. Stored as `referencePrompt` and replayed as one derived internal Test Case whose input is the Question's Materials (ADR-0064, T-20261214-001). It is a suggestive baseline, never shown to examinees and never required to score full marks. The Reference prompt may carry reference-only attachments — local uploads stored as reference-only Question Assets and Question Materials forwarded with **Attachable to prompt** — which live in the configuration version, enter the fingerprint, round-trip through export/import and replay with the prompt during Validation; they are never shown to examinees. Single prompt attachment eligibility is the shown/Forwardable/clean file rule plus the deployment file gate, with no authored Files In / Images In requirement; an image replay needs a vision-capable pinned **Model**. A blank Reference prompt still leaves the Question Not Ready for Validation even if attachments exist (ADR-0077).
_Avoid_: golden prompt

**Reference Answer**:
The legacy stored name for the per-Test-Case answer a Single prompt replays during Validation; a saved legacy document's live/first Reference Answer is the Reference prompt the editor shows until the first re-save. It is a suggestive baseline, never shown to examinees and never required to score full marks. The legacy code name `goldenAnswer` refers to this value (the column and fixture names predate the vocabulary).
_Avoid_: golden prompt

**Reference Conversation**:
The admin-authored ordered sequence of examinee Turn inputs for a Conversation Question, replayed during Validation. Its technical expectations are derived and still gate Validation. A reference Turn may carry reference-only attachments (local uploads and forwarded Materials) when the Question's **Files In** / **Images In** capabilities allow it; they are stored in the Question configuration version and replayed as Turn-input Artifacts during Validation, never shown to examinees. There is no authored reference submission (#145): Validation judges the replay's own final Agent reply plus the Artifacts that replay generated, composed exactly as a live Session's Submission is. The Config View stores it on its own tab, labelled **Reference conversation** with the one line **Validation replays this conversation** (#183); the right-hand panel keeps the name **Validation**. The legacy code name `goldenScript` refers to this document (the developer-material files predate the vocabulary); a legacy document that still carries the retired `submission` field parses and the field is ignored.
_Avoid_: golden conversation, test script, validation tab

**Expected Output**:
The admin-authored worked example attached to a Question and shown to examinees as part of its materials. It is optional in parsing, Ready and publishing, and the authoring label reads **Expected output (optional)**. It is display content, not scoring ground truth, and unlike the Reference Answer it is never replayed. The legacy code name `desiredAnswer` refers to this value; the examinee's brief rail presents it as **Expected output** throughout a weighted Session — Conversation and Single prompt. An answer-key Question (Multiple choice or Ordering) renders the simple single-column card, which has no rail and no Expected output (#422).
_Avoid_: desired answer

**Rubric Field**:
A named, quantifiable attribute declared on a Single prompt or Conversation Question and scored by its Judging Pipeline (for example, number of risks identified). A field carries a Title, Assessment criteria, **Scoring rule** (Yes / No, Full at target or Zero at target; the retired Count at most keeps its historical wording), a **Target Value** where the rule uses one, a weight and a dimension, plus an optional **Behaviour tag** for course classification. The retired source reference is removed from the model, configuration, judge payload and report; the admin Session report's Related course line uses the Behaviour mapping instead. There is no per-field applicability declaration — a field is either in the Question's instrument or it is not. Every configured field is required: Validation requires the Reference Conversation replay to elicit each one. Rubric Fields are admin-editable configuration: both Prompting and Deliverable fields can be edited, and the Conversation default is a documented five-rubric set offered by **Add default rubrics** (see **Default Conversation rubric** and **Behaviour tag**).
_Avoid_: metric, criterion, KPI

**Scoring rule**:
The shape of the value a Rubric Field's assessor returns: **Yes / No**, **Full at target** (the score rises to full at the Target Value), **Zero at target** (a defect count whose score falls to zero at the Target Value; the target must be at least 1) — or **Count at most**, which keeps its historical wording, is retired from new authoring (#207) and is retained permanently for replay (ADR-0054; do not remove) (#205). The current labels read as one set, each name saying what its Target Value means, and each rule carries a one-line hint stating the direction (a Yes / No field needs no Target Value). It determines the score curve and whether a **Target Value** applies; a Yes / No field has no target. (The legacy code name `kind` refers to this value; the earlier interface name "Scoring type" is retired, #182.) The rules, their labels and their validity are defined **once** in the canonical scoring-rule definition (`src/lib/scoring-rules.ts`, #202); every parser, validator, select option and report label derives from it. The database's `rubric_fields_kind_check` is the one intentional duplicate: SQL cannot be derived from TypeScript, so adding a rule also needs a migration (`test:scoring` fails when the two drift).
_Avoid_: kind, field type, scoring type

### Sessions and reports

**Session Engine**:
The server-side component that owns Session lifecycle: it starts, accepts Turns, expires and finishes Sessions, appends the Event log with its projections in one transaction, and queues judging. It is the only writer of Sessions, Turns, per-Question Session records and Assessment Attempts, never a route handler.
_Avoid_: runner, orchestrator, backend

**Session**:
One examinee's run at a Question from start to finish: the container for its Turns, Submission, Artifacts and Events. A Session is one Question's record inside an **Attempt**; it is not an Attempt itself. A Session taken as a Preview Run never becomes part of an Attempt. A Session pins the Configuration Version it started under; later configuration edits do not change what its Turns run against. A Session **delivered inside an Assessment Attempt** links the Assessment and the frozen published version, links its `assessment_attempt_id`, and runs under that version's weights with `time_limit_seconds` set to the remaining Attempt seconds at start; the Attempt's single clock governs the deadline (ADR-0062, ADR-0065). A legacy direct Session (no Assessment link) keeps the Question's stored historical settings and time limit.
_Avoid_: chat, thread, conversation

**Turn**:
One examinee input together with everything the Agent Under Test produces in response to it, including tool calls; it may carry Turn-input Artifacts. It is the unit of branching in a Conversation.
_Avoid_: message, exchange, round

**Refused Attempt**:
A Turn input a Guardrail refused before it could be recorded: the examinee's text verbatim plus the verdict(s) that refused it (rule, outcome, categories, confidence, layer, reason, the guardrail-unavailable marker), kept as one `turn_refused` Event in Event order. It is retained **evidence** of what was attempted and why, never a Turn: no Turn row, no Turn number, no Active Path membership, no Attempt consumption, no token or scoring effect. The Examinee View rebuilds it as an ordinary examinee message followed by the Agent reply **I can't help with that request.** (#177), and the Session report prints it under the label **Examinee · Blocked message** with one **Message blocked** notice (#178). **Blocked message** is therefore the report's label for this evidence, not a separate concept.
_Avoid_: error turn, rejected Turn, failed Turn, blocked Turn

**Interrupted Attempt**:
A Turn the examinee stopped while the Agent Under Test was still replying: the input verbatim, the client request id and how long it ran, kept as one `turn_interrupted` Event. The model run is cancelled; the attempt is evidence but never a Turn — no Turn row or number, no Active Path membership, no Attempt consumption, no stored reply and no scoring — and the Session stays active and resumable. The transcript flags the message **Not counted toward the Attempt** and the Session report lists it.
_Avoid_: cancelled Turn, aborted Turn, stopped Turn

**Active Path**:
The root-to-active-leaf chain of Turns in a Conversation Session. It is the transcript that will be assessed, and the deliverable is confirmed from it: the final Agent reply on the path is the text, and the files the Agent generated on the path are the attachments. Turns displaced by a branch stay in the Event log but leave the Active Path, so their replies and generated files are never submitted.
_Avoid_: branch, thread, current conversation

**Submission**:
The deliverable confirmed at finish for a Conversation Session: the final Agent reply on the Active Path plus the Artifacts the Agent generated on that path. (On the Admin **Assessments** list, **Submission** is also the column counting the named Examinees with at least one submitted Assessment-level Attempt, `N of M`; it is not the Conversation deliverable.) The examinee declares nothing — the Session Engine composes it at finish in one place shared with the judge payload and evidence — and it is fixed once the Session is terminal. It keeps the stored shape of text plus Artifact ids, so a historical Session record keeps the Submission it stored and is never re-composed or backfilled. A Conversation Session becomes a finished Session record only when it has at least one Turn.
_Avoid_: declared answer, final submission, draft

**Artifact**:
Any file or image stored with a Session, identified by a content hash and by what it is for: a Turn input the examinee sent into the conversation, or a file the Agent Under Test generated. In the Chat surface a generated Artifact renders as a **Deliverables** download card inside the agent's Turn, and the generated Artifacts on the Active Path are the files attached to the **Submission** at finish; the **Deliverable** scoring dimension is that confirmed final response, not the download cards themselves. A historical Session may also carry a manual Submission attachment recorded before confirm-and-submit; new Sessions never create one.
_Avoid_: file, attachment

**Event**:
An immutable, ordered record of something that happened in a Session. The Event log is the authoritative account of a Session.
_Avoid_: log entry, message

**Attempt**:
One employee's recorded completion of one **Assessment** — from starting the Assessment to submitting it, or its time limit ending it — holding that run's result and the evidence behind it. An Attempt is pinned to the published version it ran under and to the Attempt Policy that governed it, so a later draft or policy edit never changes history. Its Questions are the Sessions taken inside it; a finished Session of one Question is never an Attempt of its own. An Attempt is one pass through the Assessment's Questions in snapshot order, each Question once; a retake is a new Attempt. A Preview Run never becomes an Attempt.
_Avoid_: question attempt, submission, record, run

**Preview Run**:
An admin's Session of a Question through the Examinee View. It is flagged as a preview and persisted, but never becomes an Attempt. An admin's preview of an Assessment walks its Questions in order as Preview Runs, shows the Assessment time limit without enforcing it, and ends on the Assessment report in preview mode; it never creates an Attempt, a report row or a monitoring count. _Preview Run_ is the preferred term; _Preview Session_ names the persisted Session row it creates (the Session-model term, not a second concept).
_Avoid_: test run, admin attempt

**Session report**:
The admin's read-only record of a stored Session — one Question's record inside an Attempt, or a Preview Run: its operational facts (who took it, the model that answered, the Session status/score, the **Target token usage** the Session pinned and start/finish), the active-path transcript with per-Turn tokens and latency and Artifacts, the confirmed final response with its generated files, and the dimension and field evidence for a scored type. It is sectioned — **Scoring · Transcript · Deliverable · Interrupted attempts · Session details** — with only the applicable sections rendered. A Single prompt Session renders **Scoring** when scored and **Transcript**, with no Deliverable tab: the Transcript shows the recorded Turn's submitted prompt, every Agent Under Test run/reply (each Repeat Count run separately, with its tokens, latency and model) or the stored aggregate reply when per-run evidence is unavailable, file inputs attached or forwarded, generated Artifacts, and guardrail/refused/interrupted facts in Event order; its Scoring section keeps the score and field evidence but no longer repeats the Agent output panel (ADR-0078). A Single prompt with no frozen Turn or Agent-output evidence shows the honest no-transcript note. **Scoring is the default section** (an unscored record opens on its first available section: Transcript for a Conversation or Single prompt): a **Score** plate prints the stored total out of 100 and a **Dimension · Weight · Weighted Score** table closed by a totals row, followed by the per-field breakdowns and the peer comparison; **Overview is retired** (#178) and a stale `#overview` link falls back to the first section. Guardrail **warn** and **block** verdicts and refused prompts are read **inline in the Transcript** where the Event log recorded them — there is no separate guardrail-verdict table, Checks section or Refused attempts section, and Turn tool calls and Skill invocations stay recorded but are not rendered. A refused prompt reads **Examinee · Blocked message** with one **Message blocked** notice. A historical Session shows the Submission it stored. It never recalculates or edits the stored result and is only rendered once a Session is terminal. For an answer-key result it prints the **Answer key** plate: Multiple choice options and the selection, or Ordering's submitted sequence against the answer key with the optional Rationale (Multiple choice and Ordering are scored deterministically, with no judge). The field instruction disclosure shows two labelled markdown blocks — **Assessment criteria** (the stored Rubric Field description) then **Question-specific guidance** (the stored per-field guidance, only when authored), both verbatim with template identifiers unresolved (#418). The Conversation **Deliverable** text renders through the sanitised markdown renderer while its generated Artifact rows stay. The admin-only **Export CSV** download (`session-<id>-report.csv`) lists one row per Rubric Field with the report and Session metadata repeated on every row, the stored criteria/guidance, assessor scoring criteria and short evidence (which may quote a brief excerpt of the deliverable), and no transcript or full Deliverable body; it uses the same admin authorisation and Organization scoping as the page (#418). There is no per-Question report designed for examinees: the employee's report is the **Assessment report** (a one-Question Assessment's report is the closest analogue), and the Session report is an admin surface.
_Avoid_: evidence plate (the retired name), results page, report card, transcript viewer

**Session report read model**:
The one read behind the admin **Session report** page (#359), owned by `session-report-read.ts`: it assembles the frozen **Session report**, the Question resolved at the Session's pinned configuration version with its field Behaviour classifications, the Turn prompt Event anchors, the Single prompt transcript evidence derived from the frozen Turn rows and stored result without fabricating a Conversation evidence record, the peer comparison loaded through an injected loader, and the signed deliverable Artifact and material Question Asset download views. The same read also supplies the pinned Rubric Fields' stored guidance, the delivering Assessment name/version and Assessment Attempt number, and the pinned field list the CSV export reads (#418). A stored Session reads at its pinned configuration version, falling back to the current Question record only where no pinned version row exists; a Preview Session uses the same read path. The page checks access, handles the employee redirect and renders; it does not query the repository or re-fetch Session events.
_Avoid_: report loader, page query

**Assessment report**:
The employee's report for one finished **Attempt** of an **Assessment**: the Assessment's name and Question composition (total, Multiple choice, Ordering, Single prompt, Conversation), the employee's identity, that Attempt's result — overall score and learner label, and the feedback/recommendations the Attempt's makeup calls for — and the way back to the home and the Assessments list. A completed report has two layouts. A **weighted or mixed** Attempt (at least one weighted Question) uses the **Dossier C** design: dimension breakdown with its weighting line (a mixed Attempt shows an Ordering row beside the Multiple choice and weighted rows), field-level **What you did well** / **What to work on** feedback, **Next steps** (up to three recommended courses from the recorded gaps, with category and length; a mixed Attempt's below-full answer-key Question offers the answer-key concept course when the answer-key dimension is active), the **Assessment comparison** in the score rail, and the Attempts selector. A completed **answer-key-only** Attempt (Multiple choice and/or Ordering, with no weighted Question) uses the one-card answer-key layout (T-20261216-001, approved option G): the score wheel with the **Assessment comparison** below it (the same peer average/percentile wording or no-peers fallback), the **Learner label** with all four issuer definitions, and **Next steps** with the **Foundational AI Skills** courses (the catalogue's first category, up to three; currently the three foundation courses) regardless of score. The answer-key-only report has no dimension rows, feedback cards, zero note, Next steps fallback or "no info" explanations; every completed Attempt shows its learner label and both answer-key Question Types (Multiple choice and Ordering) use the same format (#403/#404). The pending and not-applicable states, the Assessment builder and the answer-key-only wording keep saying "answer-key-only" rather than "Multiple choice-only". Feedback is derived per **Rubric Field** from the stored field outcomes through the code-owned **general prompting advice** catalogue: a field short of full marks is a gap and a field met in full may be a strength; each coaching point carries only its one-sentence transferable advice, grouped and de-duplicated by advice, with strengths ordered best-first and gaps worst-first and at most three points rendered per card. No Rubric Field label or key, Question number/title/content, stored per-question overview, separate prompting-tip line or met / not met status appears in the items or their empty and coverage notes. Missing stored commentary no longer withholds advice; the model keeps every recorded gap for **Next steps** and feedback coverage. The employee report is feedback-only: the assessor’s scoring rationale, evidence items, quotes and per-field scores stay in the admin **Session report**; the employee page's client payload carries the rendered advice wording only — coverage counts, field keys and behaviour tags stay server-side. The report has one fixed report granularity (the Assessment setting is retired; T-20261214-003). Each finished Attempt has its own report: the main result is that Attempt's result, and the context line states the Attempt (N of M, the aggregation) and the Assessment's **Final Score** with the Attempt it comes from. The Assessment's **Final Score** aggregates the Attempts under the **Attempt Policy**. Report actions are Back to home and Return to Assessments (the **Attempts** selector opens another Attempt); **Retake** lives on the Assessments list while Attempts remain. The Dossier C layout is the design of record for weighted and mixed Attempts (T-20261214-002 / T-20261214-006); T-20261216-001 is the design of record for the answer-key-only layout. The report is the only report designed for examinees; a one-Question Assessment's report is the closest analogue to a per-Question report, and the admin's per-Question **Session report** is a different surface.
_Avoid_: assessment result, results page, per-question report

**Feedback coverage**:
The Assessment report's honest statement of which Questions and **Rubric Fields** the feedback is based on: scored, unscored, failed and unanswered Questions; fields with or without a stored outcome, not elicited, and unclassified. The report distinguishes "no shortfall" from "coverage incomplete / no feedback computed" and never turns missing coverage into an invented finding. Detailed coverage facts stay available to tests and the admin preview; employee copy uses plain feedback language without Rubric Field labels or keys, Question numbers, titles or content, and the employee page's client payload carries the rendered advice wording without those diagnostics. Missing stored commentary is not a coverage caveat: scored field outcomes produce general prompting advice without it.
_Avoid_: feedback diagnostics (on the employee surface)

**Session register**:
The per-Question admin list of terminal Sessions: **Employee Sessions** and **Preview Runs** in separate sections, each row linking to its Session report, with abandoned Sessions excluded because they carry no frozen record.
_Avoid_: evidence register (the retired name), attempts list

**Attempt Policy**:
The rule that decides how many **Attempts** an employee may take of an **Assessment** and which of them determines their **Final Score**: first, latest, highest or average. The maximum is a typed non-negative whole number or **Unlimited attempts**, an explicit policy value rather than a very large number (#128); only finished Attempts count, and the policy is snapshotted on every Attempt (ADR-0023, ADR-0065). The **Assessment** owns the policy — its published version freezes it (ADR-0059/ADR-0062) and no Question authors one. It governs the Assessment as a whole: an Attempt is a pass through the Assessment, not one Question (ADR-0017's per-Question attempt parts are superseded by ADR-0065). It counts finished Attempts per employee per Assessment across published versions — a republish does not reset them — and one in-progress Attempt may exist at a time; an in-progress Attempt never consumes an attempt.
_Avoid_: retry setting, scoring mode

**Attempt clock**:
The server-side owner of whether an **Attempt** is due and what must happen when it is. It holds the due predicate and the one-clock remainder arithmetic, and its reconciliation hands every live Session in scope to an injected Session-only finaliser before auto-submitting each due Attempt as `time_limit` (#356), then calls the injected scoring port to score the pending Session records of submitted Attempts (#366). The injection seams exist because the Attempt core is Engine-free; the production adapter is the **Session Engine**, whose finaliser abandons a zero-Turn Session and turns a Session with Turns into a `pending` Session record without re-entering reconciliation, and whose scorer (`engineAttemptScorer`) applies the deferred scoring once. Every employee Attempt read surface reconciles once before assembling its pure read model, so no caller or read wrapper expires an Attempt itself. The client countdown shell only displays the clock and never decides the deadline.
_Avoid_: expiry timer, deadline checker

**Attempt result**:
The canonical computed result of one **Attempt**, owned by `assessment-attempt-result.ts` (#357): the equal-question@1 **Attempt score**, each Question's contribution and 0-rule flags, the display dimension scores with their whole-percent weights, the comparison cohort's dimension scores, the per-question result model and the **Final Score** context. The employee **Assessment report**, the Assessment report in preview mode and the **Assessment comparison** cohort all consume this one result; the report renders it and never re-derives its score, zero counts or dimension arithmetic.
_Avoid_: report arithmetic, per-view score

**Report body**:
The one renderer of the **Assessment report** model (#358): for a completed weighted or mixed Attempt, the **Dossier C** report cards (score/comparison/learner-label rail, **Next steps**, **Result breakdown** with its weighting line, and the two-up **What you did well** / **What to work on** feedback); for a completed answer-key-only Attempt, the one-card answer-key layout (score wheel with the comparison below it, learner label with all four definitions, and the three **Foundational AI Skills** Next steps); the Attempts selector; and the scoring, incomplete and answer-key-only not-applicable panels (Multiple choice-only, Ordering-only or mixed answer-key-only). The employee **Assessment report** page frame and the **Assessment report in preview mode** page frame both render it, supplying only page chrome and a presentation context — the Attempt versus Preview Run wording, pending-state copy and actions. The preview therefore keeps no second card implementation, no copied report-card CSS and no note string rewrite; notes come from the model or the presentation context (the preview supplies its Preview Run wording), while the report computation stays read-only.
_Avoid_: report template, preview report card

### Execution

**Agent Under Test**:
The AI agent that executes the examinee's input and produces the output to be scored. Answer-key Questions (Multiple Choice Selection and Ordering) have no Agent Under Test.
_Avoid_: test agent, model

**Provider**:
A deployment-configured AI service the platform calls through one provider adapter, identified by base URL, credential and headers. DeepSeek and OpenRouter are Providers.
_Avoid_: vendor, backend

**Model**:
A Provider's selectable model, identified by its provider model id and carrying declared capabilities, context window and pricing. A Question's Harness Profile selects one Model.
_Avoid_: engine, LLM

**Model Capability**:
A declared property of a Model that a Question's Capabilities must agree with — vision for Images In, tools for the Agent Under Test, reasoning effort for the Harness Profile.
_Avoid_: feature, flag

**Provider/Model Catalog**:
The deployment-owned declarative list of Providers and Models, each Model's capability metadata, context window and prices, plus the Provider credentials' environment-variable names (ADR-0030). The workbench and the Platform record read it; it is not editable through the interface.
_Avoid_: model list, provider config

**Harness Profile**:
The operator-owned, versioned configuration that defines how the Agent Under Test is run for a Question: system prompt (optional on Conversation and Single prompt; absent or empty means no system message is sent), model and sampling, allowed Skills and Tools, and the token and file limits. It authors the **Session token limit**, which caps the whole Session, hidden reasoning included, the **Target token usage** (ADR-0044; the Token Efficiency scoring target, which must not exceed the limit and never blocks anything), and the two **completion allowances** (`completionAllowanceTokens` and `retryCompletionAllowanceTokens`, recommended defaults 4,000 and 8,000, each clamped to the Session tokens remaining; ADR-0043 as amended by ticket #363). Its **reasoning effort** is an authored enum (`none`, `low`, `medium`, `high`; new Questions default `low`; ticket #364). A Question with no recorded goal resolves it to its Session token limit, which is exactly the old single-number budget; there is no Turn cap and no per-Turn token block (ADR-0043). Every examinee on the same Question version runs the same Harness Profile.
_Avoid_: config, settings, prompt template

**Question configuration file** (and **Assessment configuration file**):
The versioned JSON exchange file for one saved configuration: `pfe-question-config/2` carries the immutable snapshot plus an embedded `assets` array with every referenced file Material, image Material and reference upload's content hash, filename, MIME type, byte size and base64 bytes, so an import recreates content-addressed **Question Assets** (deduplicated by content hash and filename, remapped to new ids) without the source Question; the legacy `pfe-question-config/1` remains importable only while its Asset ids resolve and never embeds bytes. Answer-key files carry no Materials or Assets (#421), and a file that puts Materials on a weighted snapshot keeps them in its configuration document. Export is the last saved version named `<key>-config-v<version>.json`; the Question file cap is 10 MiB. The Assessment config file (`pfe-assessment-config/1`, #427) shares the embedded-asset shape and carries the Assessment's saved settings (name, type, description, due date, scoring weights, Attempt policy, time limit) and ordered Questions, each a full Question snapshot with its own embedded `assets`; it never includes named Examinees, has a 25 MiB cap, and imports as a new draft Assessment with fresh Question keys and recreated Assets (ADR-0084).
_Avoid_: config dump, export archive

**Configuration Version**:
One immutable, numbered snapshot of a Question's instrument — its shell and scoring fields, Harness Profile, agent identity, Materials (weighted Question Types only; an answer-key snapshot carries none, #421), Test Cases, Reference prompt attachments and Reference Conversation — saved by an actor. A save that changes an instrument input appends a version; display metadata does not. Rollback appends a new version from an old snapshot rather than rewriting history, and Ready requires a Validation executed against the current version. The retired execution budget (ADR-0041) is not part of the snapshot.
_Avoid_: revision, draft, diff

**Skill**:
A versioned, developer-defined capability package registered in the repository: instructions plus one or more Tools with in-process handlers (synchronous, or asynchronous when the package declares network use) and a content hash. A Question's allowed Skills form its Skill whitelist (`capabilities.skills`), validated against the read-only registry at save and Ready; every invocation is recorded as `skill_invoked` plus `tool_call`/`tool_result` and projected onto the Turn. `SKILL_EXECUTION_ENABLED` gates whitelisting and execution and is snapshotted at Session start. No Skill executes arbitrary code at the pilot (ADR-0016, re-confirmed by ADR-0035). At the pilot the Skill whitelist is not exposed in the Config View and no Skill executes; document generation remains a Files Out Tool and is unaffected.
_Avoid_: tool, plugin

**Networked Skill package**:
A Skill whose manifest declares `network: true` because at least one Tool needs the web. The declaration joins the content hash, the whitelist validation and the Ready gate; only a declared handler receives the governed egress port, and its Tools fail closed with a recorded refusal when network access or the search credential is unavailable (ADR-0037). `web-research` is the first such package.
_Avoid_: online skill, internet skill

**Governed network egress port**:
The single seam (`src/lib/egress/`) through which a Tool may reach the internet, and the only module that opens a network connection. It enforces HTTPS-only transport, DNS resolution with a private/loopback/link-local/metadata denylist and pinned resolution, re-validated redirects, timeouts, byte/character caps, a content-type allowlist, per-Turn/per-Session call budgets and offline fixture replay; every external call is recorded as an `egress_call` Event and one immutable `egress` usage row, and search results/page text are framed as untrusted external data. The guardrail layer on top runs the deterministic prompt-injection rules on every search batch and page, the Question's Prompt-Injection Guardrail classifier when enabled, and the advisory relevance judgement. `NETWORK_EGRESS_ENABLED` (default off) and the credential presence are snapshotted at Session start (ADR-0037).
_Avoid_: proxy, gateway, fetch client

**Egress fixture**:
A recorded external-call response committed under `data/egress-fixtures/` and keyed by the SHA-256 of the normalised request (kind, provider, method, URL), used when `PFE_EGRESS_MODE=fixture` to replay search and page responses with no network, key or token spend. Fixture mode swaps only the transport, so the port's validation and guardrails still run; a missing key is one non-retryable refusal. Recorded with `npm run fixtures:egress` (ADR-0037).
_Avoid_: mock, stub response

**Egress Policy**:
The per-Question relevance policy for networked Tools — whether the advisory relevance classifier runs, its authored scope statement, its confidence threshold and its optional catalog Model — stored on the Question row, excluded from the configuration/material hashes and snapshotted at Session start. A low score records a neutral "source notice" warning for the examinee and in evidence; it can never block. Authored in the workbench, with the scope derived by default from the Question statement and Materials (ADR-0037 decision 4, ticket #54). Not exposed in the Config View at the pilot; the policy is forced off while hidden.
_Avoid_: domain allowlist

**Tool**:
One callable operation offered to the Agent Under Test, with a JSON parameter schema and an in-process handler. Tool calls and their results are recorded as Events. Document generation (`create_document`, with deterministic DOCX/XLSX/CSV/Markdown/TXT builders) is a built-in Tool offered by the Files Out Capability (Conversation) or the Files in the deliverable capability (#324, bounded to the authored CSV/TXT/MD/XLSX subset), not a Skill. A networked Skill's Tools reach the web only through the governed egress port.
_Avoid_: function, action

**Guardrail**:
A policy that constrains what a Session may do — the Session token limit, file limits, rate limits, duplicate/padding detection, and content guardrails — and records a `guardrail_verdict` Event when it fires. A Conversation has no Turn cap (ADR-0043): the next Turn is refused only once the Session token limit is spent, with a notice to finish and submit, and the Session stays resumable. The content guardrails are two independent policies (ADR-0042): the **Prompt injection** guardrail (interface label) blocks prompt injection, jailbreaks, data exfiltration and unsafe content; deterministic rules always block, a classifier hit at or above its threshold always blocks, and a classifier outage blocks closed. The **Relevance check** guardrail judges whether the examinee's typed Turn — or a Single prompt's one submission (#270, ADR-0061) — is unrelated to the Question's pinned Task Scope and always blocks an off-task message. The Config View enforces both for every Conversation and Single prompt Question with no enable toggle and no classifier choice; the engine still honours a historical Session's snapshotted policy, including a stored warn action. A blocked input consumes no Attempt, leaves the Session resumable, and is retained as **Refused Attempt** evidence but never becomes a Turn or an Attempt (ADR-0033 addendum); a Single prompt screens its one submission before the agent runs, keeps the examinee's prompt for revision, and runs the agent only after a pass (#270). duplicate and padding detection is advisory only (ADR-0033).
_Avoid_: screening, filter, moderation

**Guardrail Policy**:
The per-Question settings for the two content guardrails — the stored confidence thresholds and the historical classifier Model, the Prompt injection guardrail and the Relevance check guardrail (ADR-0042). The Relevance check guardrail carries the required **What counts as task-relevant for this question?** statement; when it is blank the classifier uses the derived Task Scope, and an authored value replaces the derived statement for the checked input. The authored statement may use the system prompt's identifiers, resolved against the pinned Question before the classifier reads it (#270). Both are snapshotted with the policy at Session start so a later edit cannot change an in-flight judgement (#125). Since #181 the Config View saves both guardrails enabled and blocking, with no checkbox, action or classifier choice; the stored thresholds and Model round-trip, and a historical Session keeps the policy it pinned. The whole policy is stored outside the configuration and material hashes, like the Attempt Policy, so tuning a guardrail — including its authored statement — never invalidates a Validation record (ADR-0033, ADR-0039, amended by ADR-0042 and #125).
_Avoid_: screening, moderation settings, content filter

**Guardrail Verdict**:
The recorded `guardrail_verdict` for one checked source: outcome, the deterministic rule or classifier layer, categories and confidence, the catalog Model and the classifier's token usage. A `classifier_error` verdict is a fail-closed block marked unavailable, distinct from a detection.
_Avoid_: screening verdict, flag, score

**Task Scope**:
The statement of what a Question is about — its statement plus the titles and leading text of its Material Items — used as the starting scope of the egress relevance policy and as the fallback task context of the Task-Relevance Guardrail. The derived form is resolved from the configuration version a Session pins, so an edit cannot change the judgement of an in-flight Session. Since #125 an Admin may author the Task-Relevance Guardrail's on-task statement; a blank authored value keeps resolving to the derived Task Scope, and the authored value may use the Question's identifiers (ADR-0039, amended by #125 and #270).
_Avoid_: prompt scope, context window

**Rate limit**:
The per-user, sliding-window cap on state-changing API requests (starts, Turns, finishes, uploads, admin writes). Exceeding it is a machine-readable `429 RATE_LIMITED` with `Retry-After`, distinct from a Session Guardrail block.
_Avoid_: throttle, quota

**Usage Record**:
One immutable row in `usage_records` per model usage event (Agent Under Test, judge, guardrail classification or extraction), carrying the Organization, Session, Question, employee, Turn and per-Question Session-record links, token counts, duration and its Cost Snapshot. The cost/token/price fields never change (the Session-record link is filled when the record is created), and the Session/Turn/Session-record projections can be rebuilt without touching it (ADR-0034).
_Avoid_: log entry, meter

**Usage Activity**:
Where a usage event's tokens and cost came from: Agent Under Test, judge, guardrail classification or extraction. The Cost Report splits every total by this dimension (ADR-0034).
_Avoid_: category, bucket

**Cost Snapshot**:
The money cost recorded with a usage event when it happens, using the Model's price at that moment (or a provider-reported cost when the Provider returns one); later price changes never rewrite it. Totals are denormalised onto the Turn and per-Question Session record (ADR-0034).
_Avoid_: spend, billing

**Price Catalog**:
The pricing metadata inside the Provider/Model Catalog, used to compute Cost Snapshots and the read-only Cost Report. Prices are snapshotted when a usage event is recorded, so a later change never rewrites history. There are no budget caps, alerts or gateway.
_Avoid_: rate card, pricing table

**Standard Harness**:
The examinee-facing name for the operator-configured Harness Profile, stamped in the Conversation surface to make the fairness claim visible: the agent is configured by the platform for every examinee on a question version, never by the examinee's own prompt.
_Avoid_: standard config, system prompt

**Judging Pipeline**:
The developer-owned code that scores a per-Question Session record offline: the shared generic judging engine, or a Question's custom `judge.py` when present. It does not run the Agent Under Test.
_Avoid_: scorer, evaluator, pipeline

### Scoring

**Scoring Dimension**:
One of the three axes an Assessment scores a Question on: **Deliverable**, **Prompting** and **Token Efficiency** (ADR-0041, renamed by #325). Which dimensions apply depends on the Question Type: an **Answer-key Question** (Multiple Choice Selection or Ordering) scores its answer key under Deliverable only; Single prompt and Conversation score the confirmed response under Deliverable (`output`), the examinee's input under Prompting (`prompt`) and Token Efficiency (ADR-0036, ADR-0041, ADR-0045, ADR-0074). The Assessment owns the whole-percentage weights; the Question does not author them.
_Avoid_: scoring axis

**Deliverable**:
The `output` Scoring Dimension: the output produced in a run — the Agent Under Test's output for a Single prompt, the answer-key score for an Answer-key Question (Multiple Choice Selection or Ordering), or the examinee's confirmed final response for a Conversation (the last Agent reply on the Active Path plus the files the Agent generated there). Displayed as **Deliverable** on every weighted surface.
_Avoid_: result scoring, output score

**Feedback behaviour**:
One of the classification categories used to turn a Rubric Field shortfall into a course recommendation and to resolve the **general prompting advice** fallback for a custom or unclassified field: currently **Prompt structure**, **AI output validation**, **Evidence discipline**, **Audience and purpose**, **Token efficiency** and **Handling ambiguity**. Feedback behaviours are distinct from **Scoring Dimensions** (Deliverable / Prompting / Token Efficiency): they do not score or weight anything. The feedback-behaviour taxonomy is data-driven together with the Learning categories/Assessment types and their course mapping, so a future behaviour/dimension or category can be added and courses re-mapped as a data change without touching the report or scoring logic.
_Avoid_: scoring dimension, rubric category

**General prompting advice**:
The code-owned catalogue (`src/lib/prompting-advice.ts`) that supplies the employee-facing strength and improvement sentences on the **Assessment report**'s two coaching cards and on the employee home's **Key takeaways** (ADR-0075). Every seeded-bank Rubric Field key maps explicitly to one strength sentence ("What you did well") and one improvement sentence ("What to work on"); a custom or unclassified field resolves through its **Feedback behaviour**, with a safe general fallback. The wording is transferable prompting practice, never a correction about the Question or the submission, and is one sentence per item with no em-dash. Repeated occurrences and different fields sharing one advice collapse to one item; every recorded gap still feeds **Next steps** and feedback coverage. The employee client payload carries only the rendered advice wording; the admin Session report and the judge's stored commentary (`overview`, criteria, evidence, tip) are unchanged.

**Behaviour tag**:
The optional authored classification on a **Rubric Field** (Deliverable or Prompting): one of the feedback behaviours or the explicit **Unclassified** value. It classifies a shortfall for **Next steps** and the admin Session report's Related course line, and supplies the **general prompting advice** fallback when a custom or unclassified field has no explicit catalogue entry; an explicitly mapped seeded-bank field keeps its own advice. It never changes scoring. It is validated, versioned in the configuration and therefore frozen with the immutable Question configuration version that a published Assessment's Question runs under; it round-trips through export/import and is shown in the admin Scoring view. An untagged field falls back to the explicit field-key mapping; a field that is untagged and unmapped is Unclassified. The default five Conversation rubrics keep their key mapping; custom Prompting fields can be tagged.
_Avoid_: behaviour score, course tag, rubric category

**Prompting**:
The `prompt` Scoring Dimension: scoring of the examinee's own input, independent of the agent output — for a Single prompt the authored prompt, and for a Conversation the Turn inputs across the Active Path judged against the process Rubric Fields (ADR-0036). Displayed as **Prompting** on every weighted surface since #325.
_Avoid_: prompt quality, prompt score, Conversation dimension

**Token Efficiency**:
Scoring of the number of tokens consumed when executing the prompt, against the **Target token usage** — the admin-authored target the Harness Profile resolves from its recorded goal, then its Session token limit, then the safe default (ADR-0044). Full marks at or under the target; above it the score falls proportionally (`goal / actual × 100`) with no threshold and no floor (the stored basis wording keeps "goal", which the parity oracle and seeded scores freeze). The Session token limit stays the hard cap the examinee sees and is refused at; the target never blocks, warns or truncates anything.
_Avoid_: token usage

**Dimension Score**:
A single Scoring Dimension's normalised score for a Session, from 0 to 100.
_Avoid_: raw score

**Weighted Total**:
A Session's overall score — one Question's result inside an Attempt: the weighted average of its applicable Dimension Scores, from 0 to 100. Proficiency Bands are retired for now (ADR-0046): the total is reported as a number, never as a per-Question band; the Assessment report's **Learner label** is a separate, Assessment-level label.
_Avoid_: final score, total score

**Peer comparison**:
The Session report's comparison of the viewed Session against other employees' stored **scored** Sessions at the **same Question in the same Organization** (ADR-0048). It shows one 0–100 track per measure — overall, Deliverable, Conversation and each Rubric Field — with a fill, a dashed peer-average marker, the peer Session count and a signed delta line; under **3** peer Sessions it reads **Not enough peer attempts yet** with no marker or delta. The viewed employee's own Sessions are excluded, Preview Runs can never contribute, and a measure the viewed Session did not store shows no comparison. The averages come from what the engine already froze (stored Weighted Totals, Dimension Scores and per-field results); there is no stored benchmark table. Percentile is not part of this per-Question comparison — it belongs to the Assessment-level **Assessment comparison**.
_Avoid_: benchmark, leaderboard

**Final Score**:
The score an **Assessment** resolves to for an employee under its **Attempt Policy**, derived from that employee's stored Attempts. The aggregation is read from each Attempt's snapshot (an Attempt pins its version's policy), so a later draft or policy edit never changes history. Each finished Attempt has its own **Assessment report**; the Final Score is the Assessment-level aggregate across the employee's finished Attempts — always labelled **Final Score** with the Attempt context beside it, and it may change on a retake. It appears on the Assessments list, the home's completed row and each report's context line. On the employee **Assessments** list the column header is **Score** in normal table type with no Attempt or aggregation context; **Final Score** stays the canonical domain term and the report keeps the Attempt context. Each Question's Session keeps its own stored Dimension Scores.
_Avoid_: aggregate score, best score

**Assessment comparison**:
The Assessment report's comparison of the viewed Attempt against other employees' submitted Attempts at the **same Assessment in the same Organization and published version** (the peer average and percentile). The cohort is the other employees' **peer Attempts** on that version; peers are evaluated under the same 0-rule, the viewed employee's own Attempts are excluded, Preview Runs never contribute, and the comparison is aggregate only — no individual peer data. The peer average and percentile are both shown once at least **one** other employee has a completed Attempt; with one peer Attempt the percentile is 0 or 100. There is no small-cell fallback beyond "no peers yet" and no stored benchmark table. The admin Session report's separate peer track uses the same ≥1-peer-Attempt floor.
_Avoid_: benchmark, leaderboard, percentile rank table

**Answer-key-only**:
An **Assessment** or **Attempt** with no **weighted Question** — Multiple choice-only, Ordering-only, or a mix of the two answer-key Types (#403/#404). Its canonical result has makeup `answer-key` and shows no weighted dimension rows. A completed answer-key-only Attempt gets its **Learner label** from its score and its Assessment report uses the one-card answer-key layout (score wheel with the comparison below it, the learner label with all four definitions, and the three **Foundational AI Skills** Next steps); it has no Dossier C breakdown, feedback cards, zero note, Next steps fallback or no-info notes. The employee Assessment report, the Assessment preview report, the **Report body**, **Next steps**, the pending and not-applicable panels and the **Assessment builder** use answer-key-only wording instead of "Multiple choice-only". The answer-key concept course is never a Next step for an answer-key-only Attempt; a below-full answer-key Question in a mixed Attempt offers it only when the answer-key dimension is active.
_Avoid_: Multiple choice-only, MCQ-only

**Learner label**:
The four-band label shown on the Assessment report for a finished Attempt and on the employee home's standing ladder — **Foundational** [0, 40), **Emerging** [40, 65), **Practicing** [65, 85), **Fluent** [85, 100] — with the issuer definitions: Foundational (knows basic AI concepts, experiments with AI tools and understands AI outputs need checking); Emerging (crafts clear, context-based prompts, knows AI's limits, and reviews AI outputs critically); Practicing (plans and evaluates AI outputs carefully, designs safe and reusable AI prompts, and builds simple workflows incorporating human oversight); Fluent (leads responsible AI projects with strong governance, data and access controls, and continually monitors AI performance). On the Assessment report it is shown for every completed Attempt, including an answer-key-only Assessment (Multiple choice and/or Ordering); pending and incomplete states show none. It is computed from this Attempt's result only; the label can move down. On the Employee home's Your AI fluency card, the same four bands label the **aggregate** AI-fluency score across all completed Assessments, including answer-key-only Assessments; that dashboard aggregate band is distinct from the per-Attempt label. The same four bands are the Admin Organisation overview's static level bands. It is not the retired per-Question Proficiency Bands (ADR-0046).
_Avoid_: level, grade

**Repeat Count**:
The number of independent model runs an evaluation executes for a Question. Quality verdicts are the consensus across runs and Token Efficiency sums their tokens. Consistency for Conversations is instead measured across Sessions, by the Conversation Assessment framework (ADR-0036).
_Avoid_: retries, attempts

**Default Conversation rubric**:
One of the five default Conversation Prompting Rubric Fields: **Prompt Clarity**, **Context Sufficiency**, **Instruction Structure**, **AI Output Validation** and **Audience Defined** (the issuer's A1–A5 instrument, #281). One canonical code module owns their default Title, Assessment criteria, Scoring rule (Yes/No), Target Value (1), weight (1) and dimension; **Add default rubrics** adds any that are missing, never overwriting an existing row, and seed/test data derive from that module. When Prompting customisation is enabled, an admin can edit a Prompting Rubric Field's Title, Assessment criteria, Scoring Rule, Target Value, Weight and guidance, and add, remove or reorder Prompting fields; a Behaviour tag can classify them like Deliverable fields. When the deployment's Customisation kill switch is off, the five are locked and a save reduces any submitted Prompting rows to these five (preserving guidance), as before. The **Deliverable** dimension has no platform default: a Question authors its own case-specific Deliverable fields, and a Conversation with configured rubrics but none in the Deliverable dimension is Not Ready (ADR-0057). A stored pre-instrument Question with **no rubric fields at all** is the one documented exception: it keeps ADR-0036's historical unscored path until its next save forces the default model; a Conversation with Prompting fields removed is allowed and its Prompting dimension is unscored, with the weighted total renormalising over the remaining dimensions.
_Avoid_: template rubric, conversation template

**Prompting customisation flag**:
The deployment environment flag controlling whether Conversation Prompting Rubric Fields stay editable; it defaults **on**. When off, the Config View returns to the locked default five with guidance-only editing and the save path reduces submitted Prompting rows to those five, preserving guidance; historical snapshots remain readable. It is the single seam for retiring Prompting customisation later without touching the report or scoring code.
_Avoid_: rubric feature flag, rubric lock

**Question-specific guidance**:
The optional per-Question note attached to a rubric field (#282). Empty means the assessor receives the authored description and the conversation only; when filled, the assessor receives the description followed by that guidance, with `{{problemStatement}}`, `{{materials}}` and exact-Material-title identifiers resolved into that field's instructions. The same shared instruction builder appends it for both weighted Question Types — Conversation and Single prompt (#418). A Deliverable field's equivalent is its authored **Assessment criteria**. In the admin **Session report**, `Instructions given to the assessor` shows two labelled markdown blocks — **Assessment criteria** then **Question-specific guidance** when authored — verbatim with template identifiers unresolved (#418). Guidance is shown only to the assessor, enters the configuration fingerprint (an edit appends a version and drops Ready), and is never shown to the examinee (ADR-0057).
_Avoid_: rubric note, assessor prompt, description override

**Assessor**:
The LLM that evaluates Rubric Fields for Output Scoring and Prompt Scoring, and that judges a Validation replay. Multiple Choice Selection Questions use their answer key instead. The refreshed interface copy says **assessor** — the Validation rail reads **Assessor model**, the replay log's footer **Assessed by** (#183) — while the implementation keeps the code and contract names `judge`, Judge Model and the judging pipeline, and a few older report lines still print "judge" (`Judge warnings`). The Conversation assessor protocol is currently **v5** (ADR-0057): context is per field and opt-in, and the payload carries no global statement or Material list. Its live reply is strict, but the worker retries a transient/incomplete reply and repairs a contract violation with feedback before the assessment fails (ADR-0053); the worker still accepts v2/v4 requests and stored v4 evidence stays readable (ADR-0047, ADR-0057).
**Assessor repair**
A bounded feedback round inside the Conversation assessor: when a live v4 reply breaks the response contract (a missing overview/criteria/evidence item, an unanchored positive counted field, a missing Deliverable evidence note, an omitted field or an occasioned field marked not elicited), the worker sends the model the named violation and asks for a patch containing only the offending fields, then re-validates. A repair may add the missing material and never moves a judged `value`; it also holds the `elicited` state except for an occasioned field, where a `not elicited` mark is corrected to an elicited failing verdict (score 0) because the request gave the assessor material for it. After the repair allowance the attempt records an honest failure and the cached reply is dropped so the queue retry re-rolls (ADR-0053).
_Avoid_: scorer, evaluator

**Assessor agreement**:
The proportion of repeated assessor passes that return the same verdict for a Rubric Field on a Conversation Session, recorded with the result so a score's stability is visible. It is a reliability signal, not a score. (The stored field is `judge.agreement`.)
_Avoid_: confidence score, certainty, judge agreement

**Assessment**:
The admin-owned container for a group of ordered Questions: a name and description, one required **Assessment type** chosen from the three Learning categories (Foundational AI Skills, Using AI Skills, Building AI Skills), the assessment-wide scoring weights, the **Attempt Policy**, the required **time limit** for the whole Assessment (default 1800 s, range 300–10800 s), a display-only **due date** (never enforced; overdue reads "Due 3 days ago"), the selected named **Examinees** it is delivered to, and a `draft` / `published` lifecycle. Function targeting is removed: the selected Examinees are the exact audience. Publishing freezes an immutable version — the Questions and their order, the weights, the Attempt Policy, the time limit, the due date, the Assessment type and the Examinee snapshot — and later edits never rewrite a published version; every Attempt snapshots the policy, weights, time limit, due date and `equal-question@1` result rule it ran under (ADR-0059, ADR-0065). Each **Question belongs to exactly one Assessment**: Questions are created, configured and validated inside it, and there is no shared Question library or Question log. The report-granularity setting is retired (T-20261214-003): the Assessment report has one fixed report granularity, and a stored value on a historical Assessment or published snapshot is inert. Delivery consumes that freeze: a Session started inside the Attempt runs with the version's weights and the Attempt's remaining time limit, and the Attempt stores the link and snapshot. The Assessment owns the settings a Question used to author: the Deliverable / Prompting / Token Efficiency dimension weights (whole percentages totalling 100; Multiple choice and Ordering are scored by their answer keys and take no weight), the Attempt policy and the time limit; Question time-limit authoring is retired and a stored historical value stays readable. One in-progress Attempt per employee; the Assessment's one clock starts at Start and never pauses. Adding a newly-created Employee to a published Assessment is done by publishing a new version; the due date is display-only. An Assessment can be deleted from the Assessments list or its builder: an Assessment with no recorded history deletes after a confirmation, while one with recorded Attempts or Sessions asks for a second confirmation and then permanently removes its Attempts, Sessions, Event log, versions, memberships and its owned Questions with it.
_Avoid_: course, exam, test, question group

**Assessment type**:
One of the three Learning categories, required on every Assessment and frozen in its published version: **Foundational AI Skills**, **Using AI Skills** or **Building AI Skills**. It groups and filters Assessments in the admin and drives the employee dashboard's assessment progress; it does not restrict delivery or which Question types an Assessment may contain. Assessment types share the same data-driven taxonomy as the Learning categories and the course mapping.
_Avoid_: category, Function, track

**Conversation Assessment**:
The judged result of a Conversation Session under its Question's instrument (ADR-0036): the confirmed final response scored under the Deliverable dimension, the examinee's Active-Path Turn inputs scored under the Prompting dimension, and Token Efficiency, with per-field evidence attached. Built (calibration pending); a Question with no rubric fields has no Conversation Assessment and its Sessions stay unscored and read **No score**. The Config View's rubric-and-weights tab that authors the instrument is called **Scoring**, not Assessment. The instrument is the Question's authored Prompting Rubric Fields (starting from the five defaults, with per-Question guidance) plus the Question's authored Deliverable fields (ADR-0057, as amended by the editable-Prompting-rubrics decision). The bare word **Assessment** is reserved for the delivery container above (ADR-0059).
_Avoid_: grading, review, scoring tab

**No score**:
The display state of a finished Conversation Session whose Question has no configured instrument. The Session is stored with its frozen evidence and counted, but never scored, and its DB status stays `unscored` (the API contract does not change). It reads **No score** as plain text with no marker — never a fabricated score and never a promised assessment; **"Not assessed" is retired** (#174). No-score Sessions never enter score distributions, dimension averages or histograms. An instrumented Conversation is instead scored asynchronously — visible as **Scoring in progress** while the v4 assessor runs (it retries a slow/incomplete call and repairs an inconsistent reply, ADR-0053), and as **Assessment failed** (never a zero at the Session level) only if recovery is exhausted. In an Attempt's result a Question with no scored Session — pending, unscored, failed or unanswered — counts as 0; the report adds no per-Question explanation and the Session keeps its own state.
_Avoid_: not assessed, pending score, ungraded, incomplete

**Pending scoring**:
The admin-side Session-record state of a Question answered inside an employee **Attempt** before **Submit assessment**: its answer/transcript/deliverable and evidence are recorded (`attempts.status = pending`), with no score, no answer-key result and no judge job. Every Attempt is the quiz journey: the employee moves with the Previous/Next arrows and the header's one **Submit assessment**; moving (or submitting) saves the answer as a **Pending scoring** Session — the Multiple choice selection, the Ordering arrangement, the Single prompt run, or the finished Conversation — and no Question-finished handoff overlay opens. **Next** always advances when navigation is ready; advancing with no answer is a **skip**: no Session record is created, the Question stays unanswered and counts 0 at Submit under the 0-rule (no skipped state, schema or Session status). An empty Multiple choice, an untouched Ordering scramble, an empty Single prompt and a zero-Turn Conversation skip; a non-empty Single prompt below its 10-character minimum keeps its block; a touched Ordering arrangement saves, and a Conversation with at least one Turn is finished/saved. An unanswered Question can be skipped and reopened later. **Submit assessment** is always available in an in-progress Attempt while not submitting; when unanswered Questions remain it opens one confirmation dialog (**Keep working** primary, **Submit assessment** secondary), otherwise it proceeds directly. Submit saves the current answer first and, before the Attempt becomes submitted, every live examinee Session in it is settled — with Turns it finishes into its pending Session record, with zero Turns it is abandoned. An Ordering arrangement is stored as an ordered list of item ids, and a pure reorder is a changed answer. At Submit or the deadline auto-submit every pending Session record is scored exactly once — Multiple choice and Ordering synchronously (Ordering by exact sequence match, 100 or 0), weighted Questions through their per-Question judge jobs; a repeat Submit is idempotent. The canonical Attempt result counts Multiple choice and Ordering separately in its composition, makes the makeup **answer-key** / **weighted** / **mixed**, exposes cohort `ordering` dimension scores, shows an Ordering row only in a mixed Attempt, and gives an answer-key-only Attempt no dimension rows but the same **Learner label** derived from its score; an unanswered Ordering Question counts 0 under the 0-rule, including at the deadline. A still-pending, unscored, failed or unanswered Question counts 0 under the 0-rule in the finished Attempt. Direct employee Sessions and Admin Preview Runs keep their finish-time scoring.
_Avoid_: awaiting submission, unscored (for the pending state), queue

**Not elicited**:
A Conversation Rubric Field's outcome when the task gave no occasion to perform the behaviour. On a live Session it is recorded with the reason, excluded from the weighted aggregate, and is neither a zero nor a partial score; at Validation a configured field the replay genuinely leaves without an occasion fails the certificate. An unmet criterion where the Conversation or Submission did provide material is **not** "not elicited": it is an elicited failing verdict and scores 0. The five default Conversation rubrics always have an occasion in a Conversation, so a judge marking one not elicited is repaired to an elicited failing verdict, and Validation scores it 0, rather than failing the certificate.
_Avoid_: absent, missed, untested

**Instrument status**:
The calibration state of a Conversation Question's rubric — draft, calibrating or calibrated — shown beside its scores so an uncalibrated instrument is not read as a certified assessment. It is a **documented label, not a computed state**: the phase ships `draft`/“Not calibrated — evidence attached”, and only a completed two-rater study record can advance it. Calibration is a claim-level gate (per-field Cohen's κ ≥ 0.6), never a Ready gate.
_Avoid_: maturity, version

### Readiness and validation

**Validation**:
The end-to-end check that replays a Question's Reference Answer or Reference Conversation and records the result as a Validation record. Validation is triggered from the Config View, runs as a queued worker job through the same Harness Profile and Judging Pipeline as live scoring, and gates Ready. It passes when the replay completes and every Rubric Field is judged; the Reference Answer's score is recorded as a baseline, not a pass line. It is invalidated by any change to the Question's configuration, Harness Profile, provider model string or reference content. A scored Conversation's Validation also judges the replay (protocol v5), requires every configured field to be elicited and records a Reference Score baseline — never a pass threshold (ADR-0036, ADR-0057). The judged deliverable is the replay's own **confirmed final response** — its final Agent reply plus the generated Artifacts on its Active Path, extracted for the judge — composed by the same function a live Session uses; there is no authored reference submission (#145). A Conversation Validation does not exercise file-bearing examinee Turns; when Files In is enabled the stored Validation record notes that accepted gap (Phase 4, #35; ADR-0031). Validation resolves the owning Assessment's current dimension weights at replay time for both weighted Question Types and records the effective weights and their source on the certificate; a Question with no owning Assessment (or an unresolvable Assessment) falls back to its stored Question weights with a clear reason, old records without effective weights read with the recorded Question weights or a clear unknown, and a stored certificate whose Assessment weights later differ shows a visible **Needs revalidation** stale marker without rewriting the result or changing Ready (ADR-0085).
_Avoid_: test, check, pass/fail

**Ready**:
The status of a Question whose settled Validation has executed for the current configuration, provider model string and Harness Profile. Only Ready Questions can be taken.
_Avoid_: active, complete, certified

**Reference Score**:
The score a Reference Answer or replayed Reference Conversation earns during Validation, recorded per Test Case and shown as a baseline with a drift flag. It combines the judged Deliverable and Prompting dimension scores by the owning Assessment's resolved dimension weights (or the Question's stored weights on the explicit fallback), with per-field weights inside each dimension and Token Efficiency outside the score (ADR-0044, ADR-0085). It suggests but never gates.
_Avoid_: golden score, pass mark

### Surfaces

**Question Log**:
Retired. The admin no longer has a global catalog of Questions; each Question is reached only through its owning **Assessment**. `/admin/questions` redirects to the Assessments list; the Config View, Validation, Question preview and Session register remain reachable from the Assessment's Questions, and their existing URLs stay valid.
_Avoid_: question bank, question list

**Admin View**:
The admin surfaces: the **Organisation overview** dashboard, **Assessments** list and builder, **Assessment preview**, Manage Accounts, and each Assessment's Question Config View, Validation and Session register. The Question log is retired. The Organisation overview dashboard stays the approved static screen (T-20261211-002): its 66-employee figures, Foundational–Fluent level bands, percentiles, capability areas and assignment programme are approved static figures, not derived from stored Sessions, and client-facing surfaces do not label them as demo data. The Assessments list carries real monitoring counts: **Submission** is distinct employees with at least one submitted Assessment-level Attempt out of the named Examinees (`N of M`, Preview Runs never count), while the monitoring read model also carries the **Started** distinct-employee count (employees with an Attempt or an examinee Session) and the in-progress and submitted Attempt counts; the Session register separates **Employee Sessions** from **Preview Runs**. The Usage & cost report, Configuration Register and Platform Record are operator surfaces hidden from navigation at the pilot.
_Avoid_: back office

**Manage Accounts**:
The Admin View surface for Employee accounts: a Directory-led page whose **New account** page-head action opens the add-account drawer (the **Employee access** workflow: Name, Email, **Job title**, **Function** and **Department**) and whose Directory lists each Employee's Job title, Function, Department and Account state (Not invited / Invite pending / Active, with the one allowed Invite or Reissue link action). The drawer is a right-hand panel of the shared Dialog primitive with the current shipped copy (including the Account-column guidance) and a secondary **Close** action; Escape / Close / Cancel / backdrop dismiss it, focus is trapped and returned to New account. The Directory uses the shared **List controls** toolbar (#416): a Keyword search over name, email, job title, Function and Department, Function and Department facets (Function narrows Department), `Sort by` Name A–Z / Function / Department / Account state held in the URL with client-side filtering over the loaded Directory, a live `Showing … people` count and an honest empty state; a created account appears in it with its pending invite, and invite links pass on in the band above the Directory.
_Avoid_: people (retired label), employees tab, user management, HR directory

**Config View**:
The label-only Index and staged workbench for one Question, reached inside its owning Assessment: **Question, Scoring, Agent** and, on a Conversation, **Reference conversation** (a Single prompt's fourth tab reads **Reference prompt** and authors one prompt, not a case list), with the current Validation status in the fixed aside. It authors no dimension weights, Attempt policy, time limit or Function (#325, #341): those are Assessment-owned (ADR-0059/ADR-0063/ADR-0065), and a stored legacy value stays readable for historical records. A Question is Function-free; the old Question log breadcrumb is gone. Creation inside an Assessment asks only Question type with an auto-generated title and opens this view; there is no separate Title/Problem statement/Expected output pre-form. The **Question** tab authors the statement, optional **Expected output (optional)**, capabilities (Conversation only), Materials on the weighted Question Types only, and the **Allow copying** settings (Problem statement, Expected output, and Materials on weighted Question Types; default on). An **Answer-key Question** offers no Materials editor and no Materials copy control, and its config surfaces, files, snapshots and read models carry no Materials (#421, ADR-0082). Each Material Item carries its own **Allow download** permission (default off), and on both weighted Question Types (Single prompt and Conversation) the independent **Attachable to prompt** permission (default off), each with an explanatory info tooltip. **Scoring** serves every Question Type: for Single prompt and Conversation it holds the rubric fields under the **Deliverable / Prompting / Token Efficiency** groups; for an **Answer-key Question** it holds the type-specific answer-key editor — **Answer options** for Multiple choice, or **Ordering items** (items authored top-to-bottom, where that order is the answer key) with the shared optional **Rationale** for Ordering. An Ordering Question offers only Question design and Ordering items with its Rationale; no rubric, Guardrails, Agent, Limits, Capabilities, Reference, weighting or Attempt surface appears (ADR-0074). Prompting Rubric Fields are authored like Deliverable fields — Title, Assessment criteria, Scoring rule, Target Value, Weight, guidance and optional Behaviour tag — with Add/remove/reorder and **Add default rubrics** to restore any missing default five; when the deployment's Customisation kill switch is off they return to the locked five with guidance-only editing. **Browse defaults** is retired from the view (ADR-0052's global 4D library is superseded by ADR-0057). **Token Efficiency** authors the **Target token usage**; the Agent tab's Limits section no longer does. Both the Conversation **Reference conversation** and the Single prompt **Reference prompt** may attach local files and forwarded Materials to their replay: the Conversation's when Files In / Images In are enabled, the Single prompt's without authoring those capabilities (eligibility is the shown/Forwardable/clean file rule plus the deployment file gate, with an image replay needing a vision-capable Model), bounded by the Harness Profile's per-Turn file limit. Default-value helpers (guardrail thresholds, Temperature, reasoning effort and the completion allowances) are shown in the field's (i) tooltip, not as visible lines, and the Scoring view carries no weights/Attempt-policy note. **Archive / delete** sits directly below Export / Reports / Open examinee view in the page head; the retired Configuration plate is gone. Every reorderable row — Materials, rubric fields, Reference conversation turns, Answer options, Ordering items and Assessment-builder Questions — uses one grip-only pointer drag with a lifted ghost and FLIP motion on the other rows, plus a keyboard fallback (Alt / Ctrl / Cmd + Arrow, Home / End on a focused grip).
_Avoid_: edit screen

**Configuration Register**:
The read-only, Organization-scoped cross-Question view of the instrument: each Question's effective model and Session token limit, reference-content count, readiness, Validation status and Reference Score. Hidden from navigation at the pilot, with the surface and its code retained.
_Avoid_: config list, settings page

**Platform Record**:
The read-only view of a deployment's operational settings — provider, approved models, judging, queue, HTTP boundary, storage and scanning — that reports secrets only as configured or not configured. Hidden from navigation at the pilot, with the surface and its code retained.
_Avoid_: environment page, admin settings

**Operator Console**:
The operator-owned surfaces available only when the deployment enables the operator flag: the Configuration Register and the Platform Record (with Usage & cost and the other read-only Settings pages hidden behind the default-off settings flag). Question authoring inside Assessments is an **Organization Admin** capability after the Question-log retirement, not an operator power. At the pilot the Settings menu and its read-only pages are hidden from navigation; their code is retained.
_Avoid_: admin panel, back office

**Examinee View**:
The test-taking experience for a Question, identical whether an employee is taking a test or an admin is doing a Preview Run. An answer-key Question (Multiple choice or Ordering) renders the **simple single-column surface**: the Question statement above the options or ordering items in one card, with no case-file rail, Materials viewer, Expected output or Brief/Materials header controls (#422). The **Question-type marker** is the label only (`Multiple choice`, `Ordering`, `Single prompt`, `Conversation`); `single-select` / `multi-select` are no longer type metadata, and single-turn Session headers carry no Question-type sub-line (#423); Conversation keeps its `Conversation · <model>` sub-line. A weighted Question keeps the workspace rail and, on a Single prompt, the Materials viewer and Expected output. Problem statement, Expected output and (on a weighted Question) Materials follow the Question's **Allow copying** settings; an answer-key Question carries no Materials (#421, ADR-0082). Each Material Item's **Download** follows its own **Allow download** permission and its **Attach to prompt** action follows its own **Forwardable** permission, independently. A Conversation's forward also requires its authored **Files In** capability and **Images In** for an image; a Single prompt's forward needs only Forwardable, a shown clean file Material and the deployment file-capability gate, with an image needing a vision-capable pinned Model. The Single prompt renders the same attached-file indicator as Conversation, and an attachment change is part of the saved answer. Admin Question config surfaces can always copy and download; Preview Sessions respect the same restrictions as an employee.
_Avoid_: test view, preview mode

**Session runner**:
The client module that owns the **Examinee View** take surface for all four mounts — the employee's direct Session, the **Attempt** journey, the admin Question preview and the admin Assessment preview — across both Question surfaces (Conversation and single-turn, the latter covering Multiple choice, Ordering and Single prompt): the workspace, transcript and Event-stream recovery, Turns, pending inputs and uploads, Submission, finish routing, the Attempt countdown shell and the Materials workspace, with the simple single-column card for answer-key Questions (#422). The **delivery mode** is which of **direct**, **Attempt** or **Preview** is mounted; one delivery-mode seam carries only what differs (the Session start payload, whether the Attempt countdown applies, resume, where finishing goes and the Preview disclosure), and delivery policies such as time tracking, auto-submit, initial Materials state and the Submit confirmation derive from it. Every Attempt is the quiz journey: the arrows and the one **Submit assessment** save and finish through the shared quiz path; direct Sessions and Preview Runs keep their per-Question finish. It is not the **Session Engine**.
_Avoid_: Session Engine runner, examinee component, test runner

**Chat surface**:
The Examinee View of a Conversation in focus mode: a session header whose sub-line reads **Conversation · <model>** and which carries the Session-token ring (used against the Session token limit, with the exact figures in its tooltip), **Time remaining** on the same line, and on direct and Preview mounts the **Submit conversation** primary action; the case-file rail (Problem statement, Expected output, Materials); an independently scrolling Transcript rendered from the Session's Active Path; and a sticky composer whose accessible name is **Message** and whose placeholder reads **Message the agent…**. In an Attempt the header instead carries the one **Submit assessment** and the Attempt band the Previous/Next arrows: moving or submitting finishes the open Conversation (the quiz journey) and there is no per-Question **Submit conversation** or handoff. A legacy direct employee Conversation returns to the employee home and an Admin Question preview opens the Session report (#344/#366). A refused input renders as an ordinary examinee message followed by **I can't help with that request.** with no Turn number, stamp or label. **Chat** names this interface, never the Question Type, which is **Conversation**.
_Avoid_: chat question, transcript page

**Session details**:
The disclosure of a Session's operational facts: on the chat surface the provider model, the Session token limit and the tokens used against it, and the start time; on the Session report a plain-row block (Question, Department, Question type, Examinee, Job title, Started, Finished, provider model, the **Target token usage** the Session pinned, Score out of 100, and the Attempt policy in words). It states facts, never an explanation of how the system works.
_Avoid_: metadata panel, technical details

**Course Library**:
The employee's list of AI-fluency courses (ticket T-20261214-008): the ten-course catalogue grouped under the three **Learning categories** — **Foundational AI Skills** (3 courses), **Using AI Skills** (5 courses) and **Building AI Skills** (2 courses) — with no per-course detail page; each row shows the course name, length and behaviour tag under its category group, and is inert (or a library anchor) until a catalogue URL exists. The catalogue (`src/lib/classification-taxonomy.ts`) is the one source for the Course Library, the employee home's **Your assessment journey** category names and the Assessment report's **Next steps**; the home shows the three Assessment types with assessment completed/total counts and the Courses-completed stat reads **2 Courses completed (of 10 in the library)** (the course journey section is removed from the layout for now). The employee nav and the home's course actions lead here; the Assessment report's **Next steps** link to their library rows.
_Avoid_: learning library, course catalogue page

**Learning category**:
One of the three groups of the ten-course catalogue that replaced the retired Foundation / Core / Advanced course levels: **Foundational AI Skills** (3 courses), **Using AI Skills** (5 courses) and **Building AI Skills** (2 courses). The same categories group the Course Library, appear on the employee home's assessment journey and label a course in the Assessment report's **Next steps**. They are also the values of **Assessment type**; the shared taxonomy is data-driven so a future category/type can be added and mapped to courses.
_Avoid_: course level, course track, module

**Employee View**:
The employee experience: login; the **Employee home** dashboard (T-20261211-001, revised T-20261217-001) — the confirmed single-screen AI-fluency dashboard whose identity, navigation, status strip, **Upcoming Assessments** rows (upcoming only, Start / Resume), **Your AI Fluency Score**, **Learning progress**, **Your Performance** and **Key takeaways** (with **Next Steps** courses) are real, with no static course counters; **Your AI Fluency Score** aggregates every completed Assessment including answer-key-only ones and shows the four definitions; **Learning progress** derives Assessments by Assessment type; **Your Performance** compares by type against the 80 target; **Key takeaways** render general prompting advice from the shared catalogue for the latest Attempt with scored field feedback and the three Foundational AI Skills Next Steps courses once a result exists; the employee's **Assessments list** (**Outstanding** and **Completed** tabs; Status, Assessment type, Completion date and plain **Score** columns; separate **View report** and **New attempt** columns with greyed disabled states; the shared URL-held toolbar over keyword, Assessment type, Status and Sort by; #417); the **Attempt journey** through the **Examinee View** (one live Session at a time in snapshot order, the session header owning the one Time remaining clock and the Attempt band keeping only the Question position, Previous/Next and Exit assessment; a reload, reconnect or deployment resumes the live Session rather than duplicating it; Assessment/Attempt context stays on the Assessment report and list, not in the session chrome); the employee's own **Assessment report** for each finished Attempt; and the **Course Library** list. There is no per-Question report designed for examinees and no direct per-Question delivery route: the employee's report is the **Assessment report** (a one-Question Assessment's report is the closest analogue), and the admin **Session report** is not an employee surface — an employee visiting its route is redirected to the Assessment report for the Attempt. The employee's own Job title and Function are shown beside their Organization. A live Session whose Question has dropped out of **Ready** stays resumable through the Assessment journey; a Question the journey has not started shows the unavailable plate while the Attempt stays resumable and the deadline runs. An instrumented Conversation Session appears with its score behind the static “Not calibrated — evidence attached” label; a Conversation with no instrument reads **No score**, never with a fabricated score. The **Assessment report** (T-20261214-002) carries the Assessment's real name and Question composition, the employee's real identity, that Attempt's result, the **Learner label**, **What you did well** / **What to work on** general prompting advice from the shared catalogue, **Next steps** (up to three recommended courses with category and length), the **Assessment comparison** and the **Final Score** with its Attempt context, all derived on read from stored Attempts and Sessions ([the Assessment attempt spec](docs/specs/employee-assessment-attempt-and-result.md), ADR-0065). Client-facing copy uses **Assessment report** (never "Assessment result") and contains no "demo" wording.
_Avoid_: candidate view
