# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

An enterprise assessment platform for AI prompting fluency, demoed to executives and operated by real admins and employees during an internal pilot.

- **Admins** (L&D / people analytics) author and monitor Questions, hold Questions to the Ready gate, review Attempt evidence and manage their Organization's employees.
- **Employees** take Ready Questions for their Function in a Session, may retry up to the Question's Attempt Policy limit, and can review their own Attempts.
- **Executives and buyers** are shown the instrument, usually screen-shared: they are judging whether this is a serious, governed measurement system rather than a quiz toy.

## Product Purpose

Assess employees' AI prompting fluency across business functions. Admins author per-Function Questions; employees take them in Sessions that may be single-turn or multi-turn; a shared engine records the evidence and scores single-turn work across three normalised Scoring Dimensions, while multi-turn Conversation work is captured as complete evidence for a later assessment framework. Success means an executive can see a credible, governed instrument, and an admin can author, validate and monitor one without hidden machinery.

## Positioning

**The governance is the product.** A Question is only takeable once its configuration is complete, its harness is valid, and a stored execution certificate has replayed the current configuration: the Reference Answer and every Test Case for Open-Ended Prompt, a deterministic answer key for Multiple Choice Selection, and the Reference Conversation against derived expectations for Conversation. Every examinee on a Question version runs the identical Harness Profile. Every displayed score traces to rubric evidence and the configuration it was scored under, and every instrument change is a versioned configuration with an actor. A neighbouring quiz tool could copy the dashboard; it could not truthfully copy that gate — nor the event log that makes a conversation replayable.

## Operating Context

- Admins and employees use the platform through a browser; Sessions stream over SSE, and a Conversation reads like a chat with a materials rail, edit/regenerate controls and a Submission panel.
- Multi-turn questions are like ChatGPT/DeepSeek sessions: text in, branching, a text-plus-files Submission out. Files sent *into* the conversation and generated files are Phase 4 capabilities; the pilot is text-in with Submission attachments.
- Open-Ended Prompt results arrive asynchronously: finishing opens a short "scoring" state while the queued judge worker runs.
- Conversation Attempts are assessed by a **configuration-driven instrument** (ADR-0036, the [default rubric](docs/conversation-scoring-rubric.md), Phase 6 spec #55): it reuses the three Scoring Dimensions (ADR-0041), is configured per Question as admin-editable rubric fields, and judges the declare Submission plus the Active-Path Turn inputs asynchronously. It is **built but not calibrated**: every score and band sits behind “Not calibrated — evidence attached”, with per-field evidence one click away, and the two-rater study runs on the first real pilot data. A Conversation Question with no rubric fields keeps the older behaviour: its Attempts stay unscored and display as **Not assessed**, and stored unscored Attempts are never backfilled.
- Employees may retry up to each Question's Attempt Policy — a typed non-negative `maxAttempts` (default 1) or **Unlimited attempts**; the dashboard uses the aggregated Final Score (default: highest Attempt).
- The platform is multi-tenant by Organization, single deployment, invite-based accounts, no SSO at pilot.
- Seeded demo attempts remain committed fixtures and open offline with no token spend; real employee Attempts are the pilot's data.
- The pilot is internal only: data is retained indefinitely until a retention and deletion policy is written (ADR-0018).

## Capabilities and Constraints

- **Question Types:** Multiple Choice Selection, Open-Ended Prompt, Conversation. **Capabilities** (Files In, Images In, Files Out, Skills, Branching) are **operator/Admin-owned** configuration enabled per Question, separately from type; a disabled Capability must be enforced by the engine and the upload path, not merely hidden. Branching and Files Out are enforced today (Files Out through the bounded Tool loop, gated by the catalog Model's declared tools); the catalog rejects a Capability the selected Model cannot support (#31); Files In/Images In enforcement lands with #35. Skills themselves are developer-defined packages an operator whitelists; nothing entered through the web form is executed.
- **Admin View:** Function-grouped dashboard, Question Log with composable Function, Question Type and keyword filters held in the URL, per-Question Config View (a tabbed workbench for design, scoring, harness, Test Cases and Reference Answers, validation and lifecycle), a read-only Question configuration register, a read-only Platform record, new-question authoring and Preview Sessions.
- **Authoring:** admins author every per-question setting through the operator console, including the Conversation system prompt and harness, the ordered disclosed **Material Items** (text or uploaded documents), the Reference Conversation, and Open-Ended Test Cases with Reference Answers; judging code and scoring constants stay developer-owned. Each instrument save is a versioned configuration that requires revalidation, and a Session pins the version it started under.
- **Employee View:** login, Ready Questions for the Function, take/retry within the Attempt Policy, own Attempt history and evidence.
- **Scoring:** the three Scoring Dimensions (Output Scoring, Prompt Scoring, Token Efficiency) are defined by ADR-0041 and apply to Open-Ended Prompt and Conversation; Multiple Choice Selection carries Output Scoring only. The Conversation instrument (ADR-0036) scores the Submission under Deliverable (`output`), the Active-Path Turn inputs under Conversation (`prompt`) and Token Efficiency, with a default 45/45/10 weighting. Time Spent and Execution Time are retired; session duration, agent latency and the Time Limit remain operational facts.
- **Repeat Count** (1–5) is Open-Ended only: consensus quality, summed tokens and mean agent duration (an operational fact, not a scored dimension).
- **Guardrails at pilot:** the Session token limit (one authored number that caps every Turn and every model call, hidden reasoning included, and is also the Token Efficiency scoring budget), file-size, output-size and per-employee rate limits, one active Session per Question; there is no Turn cap and no per-Turn token cap (ADR-0043), and the provider completion allowance is internal. Blocking LLM-based injection screening and advisory duplicate detection are deferred to Phase 5 (#37). The Provider/Model catalog (#31), document extraction (#32), disclosed Materials/Question Assets with Session pinning (#34) and Files Out (#33) are built; Files In/Images In enforcement lands with #35.
- **Files Out:** a Conversation with the Files Out Capability lets the Agent produce DOCX, XLSX, CSV or Markdown deliverables through the built-in `create_document` Tool and deterministic in-process builders; generated files are downloaded through the same signed links as other Artifacts. PDF output is out of scope.
- **Network access, where an operator enables it, is one governed port.** A Skill package that declares network use (currently the `web-research` search/fetch package) receives only the governed egress port: HTTPS-only transport, private/loopback/metadata address denial with pinned resolution, re-validated redirects, timeouts, size/content-type caps and per-Turn/per-Session call budgets, with every call recorded and every result framed as untrusted external data. `NETWORK_EGRESS_ENABLED` is off by default and is snapshotted at Session start. A per-Question **relevance policy** records an advisory, examinee-visible warning when a source looks off-task and can never block; **untrusted-content screening** runs the deterministic rules on every search batch and fetched page always, and the Question's Screening Policy classifier when enabled, refusing a hostile page as a failed Tool result while the Turn and Session continue. Relevance warnings and refusals are recorded in evidence.
- **No arbitrary code execution, no sandbox, no workspace agent type** in the pilot; generated documents are produced by deterministic builders and a networked Tool reaches the web only through the governed egress port.
- **Out of scope for the pilot:** SSO, per-customer deployments, data residency, Test/cohort assignment groupings, retention controls, calibrated Conversation bands (the instrument ships labelled not calibrated; the two-rater study follows the pilot).
- **Explicit user decision:** keep the product name **Prompting Fluency**; no invented customers, benchmarks, pricing or deployment claims.

## Brand Commitments

- Product name: **Prompting Fluency**. Admin framing stays ("Admin", "Admin View").
- The vocabulary in [CONTEXT.md](CONTEXT.md) is the product's voice — including Organization, Session, Turn, Submission, Artifact, Event, Harness Profile, Reference Answer, Reference Conversation, Attempt Policy and Final Score.
- Synthetic demo data is always labelled as synthetic; no real-client framing.

## Evidence on Hand

- Seeded fixtures and demo database (produced through the engine): 4 Functions, 17 Questions, 110 Attempts (102 scored — including the four instrumented Northwind Conversation Attempts, 16 question-bank demo Attempts and the four file-work Workbook Conversations' 20 scored Attempts — plus 8 unscored pre-instrument Conversation Attempts awaiting assessment), four working Open-Ended Judging material sets plus one Not Ready pending a Reference Answer, three Multiple Choice questions, nine Conversation questions with Reference Conversation replays (four of them file-work Workbooks whose composed Submissions include the Agent-generated XLSX, judged from its extracted cells; Validation judges each replay's own final reply, never an authored submission), and fourteen committed Validation certificates; committed screenshots under `docs/screenshots/`.
- Design of record: [docs/architecture-session-engine.md](docs/architecture-session-engine.md), [docs/implementation-plan.md](docs/implementation-plan.md), [docs/pipeline-contract.md](docs/pipeline-contract.md), ADRs 0001–0027, and the console plan in [docs/question-configuration-console.md](docs/question-configuration-console.md).
- The UI/UX revamp is complete (spec #63): the product wears the PwC-HK-corresponding visual world (flat hairline surfaces, serif display, one meaningful orange, sentence-case labels, state as a word plus a marker), the Examination View is a focus-mode chatbot for Conversations, and the Evidence Plate, Employee and Admin surfaces share one state vocabulary and one provenance-disclosure pattern. The full design record is `DESIGN.md`.
- Phases 1–3 are complete and the pilot cut is landed: the Session Engine, Postgres persistence, Auth.js tenancy, queued Ready/Validation, the container/queue skeleton and the offline engine-produced demo are live, and the legacy path is deleted with a G6 build guard. Phase 3 delivered the Conversation type, chat surface, Submission panel, uploads, authoring/Ready replay, Attempt Policy, pilot dashboard analytics, the read-only Conversation Evidence Plate with the admin evidence register, the Employee workspace, G4 hardening (CSRF, per-user rate limiting and the route-by-route isolation suite) and the G5 acceptance run (one Playwright journey over the fixture-mode compose stack, with G1–G6 wired into CI). The pilot is internal only and retains all data indefinitely until a retention/deletion policy exists (ADR-0018). See the plan's status table.

## Product Principles

1. **Never let governance hide.** Readiness, the execution certificate and the operator boundary are visible where a Question is, not buried in a status sentence.
2. **Evidence over assertion.** A number without its rubric evidence and configuration is a claim, not a measurement; a Conversation without a score still shows its full evidence.
3. **Identical harness, identical measurement.** Every examinee on a Question version runs exactly the same harness; that is what makes a score comparable.
4. **Executive-legible in ten seconds, expert-deep on demand.**
5. **Synthetic is labelled.** Demo data never masquerades as customer evidence.
6. **The instrument, not the game.** Serious assessment software; no gamification, no hype, no mascots.
