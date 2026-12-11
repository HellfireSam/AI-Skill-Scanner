# T-20261211-001 — Employee home: AI-fluency portal, assessment workspace and learning plan

## What this ticket asks

Replace the placeholder Employee home. The shipped page is a Ready-Questions list plus an empty
Attempt table; it says nothing about the employee's fluency, shows no assignment, no learning and no
next step. This ticket designs the home **from scratch** as the employee's AI-fluency portal, using
the shipped product tokens, chrome and vocabulary and a dummy-data shell for the parts the product
does not model yet (assignments, courses, recommendation rules).

**The one decision for this round:** which structure and emphasis the home should have — **A The
Brief** (recommended), **B The Profile** or **C The Plan**. All three carry the same modules and the
same data; only the arrangement and hierarchy change, so the issuer compares direction, not scope.

## Why the current page is replaced (evidence)

- Captured source: `docs/review/src/pages/employee-home.html` — "Ready Questions" table + "Your
  Attempts" table + "How a Session works" rail. No fluency summary, no position, no learning, no
  recommendation, no assignment concept.
- Related GitHub issues #260–#262 (design the employee training portal; v1 assigned assessments and
  attempt history; v2 personal proficiency summary and next steps) were closed in the bucket-4
  backlog cleanup as "not planned" — not rejected. This ticket revives the intent against the
  current product state.
- `DESIGN.md` §10 and `CONTEXT.md` define the employee surface today as Ready Questions only. The
  vocabulary in this ticket deliberately stays inside the existing domain words (Assessment,
  Question, Attempt, Session report, Function); "Course" is new and is called out as a spec
  dependency.

## Brainstorm — what belongs on the page

Priority is for the first build; the prototype shows every **Must** module.

| Priority | Module | What it shows | Why it earns its place |
| --- | --- | --- | --- |
| Must | **Fluency summary** | Overall AI-fluency score out of 100 derived from stored Final Scores, the period it covers, and a signed change | The employee's first question is "how am I doing" — answer it before any task |
| Must | **Position in distribution** | Company and Function score distribution (ordered buckets) with the employee's own position marked, the median and `n` | "Where do I place?" is a benchmark, not a leaderboard; the distribution keeps it honest and non-punitive |
| Must | **Outstanding assessments** | Assigned assessments with Question mix, due date, progress (Questions finished), attempts left, Start/Resume/Continue | The portal is the assessment workspace; work due must be actionable above the fold |
| Must | **Attempt history** | Finished Attempts with score, Question type, finished date and a link to the read-only Session report | Proof of progress and the route into existing evidence |
| Must | **Strengths** | 2–3 demonstrated strengths drawn from dimension/field evidence, each with the evidence that supports it | Self-review needs a "keep doing this" statement, not just a deficit list |
| Must | **Main gaps** | 2–3 skills to improve, ranked by impact, each with plain-word evidence and a link into the related course or practice | The honest counterpart to strengths; the source of the recommendation |
| Must | **Recommended next steps** | Ordered actions: finish the due assessment, take a short course, re-attempt a Question | The page must end in a decision the employee can act on today |
| Must | **Learning progress** | The current learning path or programme: overall completion, modules completed/in progress, next module | The portal is also the learning portal; progress is the motivation loop |
| Should | **Skill-dimension profile** | Bars for the four framework dimensions (Delegation / Description / Discernment / Diligence) or the assessed dimensions | Explains the score and connects it to the 4D framework the rubric catalogue already uses |
| Should | **Catalogue / what else can I take** | Other assessment types and learning resources available, not just the three pilot prompting Questions | Signals the platform branches beyond AI prompting assessments |
| Could | **Upcoming windows** | Assessment windows opening, deadlines, recommended order | Useful once assignments have windows and cohorts |
| Could | **Manager or peer benchmark** | Team percentile or anonymised peer comparison | Higher privacy risk; hold until the peer-comparison rules are decided |
| Won't (this round) | Leaderboards, rankings, badges, gamification, AI-generated coaching chat | — | Not the measured-instrument voice; not needed to settle the layout |

### Candidate content additions worth debating with the issuer

1. **Percentile vs rank vs department position.** Rank (e.g. "14th of 46 in Business") is concrete
   but risky with tiny cohorts; percentile is smoother but reads as a competition. The prototype
   shows rank *and* median so the issuer can react.
2. **One score or a profile.** A single 0–100 number is comparable but compresses four dimensions.
   The prototype keeps the score as the headline and the dimension bars as the explanation.
3. **How much learning UI belongs here.** A full course player would swamp the assessment home; the
   prototype shows progress plus deep links, not course content.
4. **Assignments vs Ready Questions.** The shipped model has no assignment container; the prototype
   assumes assignments exist (multi-Question, shared Attempt Policy) per GitHub #243/#244/#246.
   This is dummy data in the mock and a spec dependency for build.

## Dummy data used in the prototype

One Organization (PwC Hong Kong), two Functions (Business 46, IT 20, 66 employees) — the seeded demo
shape. The employee is **Amara Okafor**, Business. Scores are derived from the seeded pilot bank, so
the names and types match the shipped catalogue.

- Employee score **78 / 100**; Business median **72.4**; company median **68**; 14th of 46 in
  Business; company average **66.8**.
- Dimensions: Delegation 82, Description 61, Discernment 74, Diligence 88 (lowest = Description).
- Outstanding: **AI Prompting Fundamentals** (3 Questions, due 19 Dec, 1 of 3 finished);
  **Responsible AI & Data Handling** (2 Questions, due 9 Jan, not started); **Agentic Workflows**
  (opens Jan 2027, not yet available).
- History: "Prioritisation of engineering fixes supported by evidence" (Conversation, 74, 28 Nov);
  "Vendor invoice discrepancy audit" (Single prompt, 81, 12 Nov); "JSON incident extraction prompt"
  (Multiple choice, 92, 30 Oct).
- Learning: "Prompting Foundations" 7 of 10 modules, "Structuring context for AI" 1 of 6,
  "Judgement and verification" not started. Recommended courses: "Writing precise instructions"
  (45 min), "Verifying AI output" (30 min).
- Distribution buckets (assessed employees): 0–19: 2, 20–39: 7, 40–59: 17, 60–79: 24, 80–100: 14
  (n = 64; 2 not yet assessed). Company median 68; Business median 72.4.

## The three directions

- **A · The Brief (recommended).** The safest extension of the shipped page language: a summary band
  of measured facts, then the position chart, outstanding assessments and history as flush tables,
  with strengths/gaps and recommendations below. It is dense, familiar to the admin surfaces and
  ships on the current container/table/band primitives. Risk: it can feel like a report to read
  rather than a portal to act in.
- **B · The Profile.** A portrait-first page: the score and position take the opening half; the
  distribution is one large marked track and the dimension profile sits beside it; strengths and
  gaps are annotated evidence rows; assessments and history move to a quieter "due next" rail and a
  compact record. Makes the self-review the hero. Risk: the work due drops below the fold.
- **C · The Plan.** Action-first: the page opens with a dated next-90-days plan (assessments and
  courses interleaved), with the fluency snapshot, dimension profile and history compressed into a
  side rail. Makes the portal feel like coaching. Risk: the fluency overview is under-weighted.

Recommendation: **A** for this cut — it carries every module at a readable density and reuses the
Ledger/table language the issuer already approved; B and C are kept switchable for the discussion.

## What the mock does not decide (specs needed before build)

- The assignment model (container, shared Attempt Policy, targets, report granularity) — GitHub
  #243/#244/#246; needs a `docs/specs/` draft.
- The course/enrolment/completion model and the mapping from rubric fields or dimensions to
  recommended courses — GitHub #253/#254; needs a spec and an ADR.
- The derivation rule for the employee fluency score (which Attempts aggregate, per Question policy,
  period) and the rank/percentile privacy rule.
- Whether assignments and courses are modelled per Organization or per Function; how an employee's
  learning library is curated.

## Open questions for the issuer

1. Is "position in the distribution" a run at **rank**, **percentile** or **median delta**?
2. Should the home show **one score** or the **four-dimension profile** as the headline?
3. Does the first build include **course content**, or only progress plus deep links to a separate
   learning portal?
4. Should the home surface **other assessment types** now (dummy catalogue) or keep only the three
   prompting Questions until the types exist?
5. Is an **upcoming-window / deadline** model in scope for the first build?

## Proposal

`proposal/employee-home.html` — switch directions with the review bar (or
`?direction=A|B|C`); switch the distribution scope with the review bar (or `?scope=company|business`).
Same data and modules in all three directions. `?chrome=0` hides the review bar for a clean capture.

## Captures (1440, clean chrome)

- A · The Brief — `proposal/captures/employee-home-A.png`
- B · The Profile — `proposal/captures/employee-home-B.png`
- C · The Plan — `proposal/captures/employee-home-C.png`
