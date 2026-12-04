# Hand-off — Prompting Fluency Evaluation Platform (Session Engine design)

A single document for the engineer taking this repository over: what the platform is designed to be, how the pieces fit, the data and scoring rules, the invariants that must hold, how to run and repair it, and what is unfinished. It replaces the pre-migration hand-off, which is preserved in git history at commit `b4020ea`.

---

## 1. Snapshot and how to read this

**Design status:** settled. **Code status:** the admin path runs on **Postgres with Organization-scoped persistence** — the repository, analytics, validation and demo seed no longer touch SQLite, and the SQLite client is deleted. The deployment skeleton is in place: one image run as `web` and `worker`, a pg-boss queue with retries/backoff/dead-letter, structured redacted logs and health checks. The **provider adapter** (streaming, tool loop, retries/timeouts, offline fixture replay) is built and contract-tested. **Auth.js login** is built too: self-hosted invite-based credentials, admin/employee roles, Organization scope derived from the session on every request, and an admin employee-invite surface. The **Session Engine is the live path for both existing Question Types**: Sessions, Turns, an append-only hash-chained Event log, projections written in the same transaction and rebuildable from the log, Attempt creation rules, guardrail verdicts, a strategy registry, authenticated Organization-scoped session endpoints, persisted Preview Sessions, time-limit expiry and one-active-Session enforcement. Multiple Choice Selection scores synchronously at finish (#9). Open-Ended Prompt runs N Agent Under Test runs from the Harness Profile through the provider adapter, creates a `scoring` Attempt and enqueues the judge in the same transaction, and the worker applies the moved scoring math and records `judging_started`/`judging_completed` Events; the Examinee View shows an explicit scoring state and polls until the result lands (#12). Python runs only behind the queue, never in a request; the legacy `POST /api/evaluate` route is deleted. **Ready and Validation also moved onto the queue (#14)**: Ready is derived per Question Type from the current config hash, developer-material hash, Harness Profile version and model string plus a settled passing Validation; the Config View trigger inserts a `queued` run and publishes a `validation.run` worker job that replays every Golden Answer through the same harness and judge worker as live scoring; archiving a Question stops new Sessions without touching recorded evidence. **The Phase 2 cutover is complete (#15)**: the legacy surface is deleted, a G6 build guard fails `npm run build`/CI if a legacy route, interactive runner, protocol-v1 call, SQLite import or local-disk artifact reappears, and the offline demo seed now produces every Attempt as a real engine Session and every Validation through the validation pipeline from the committed recordings (no key, network, Python or token spend). **The Conversation Question Type and its SSE session API are built (#16)**: N Turns form a tree with a derived single active path, branching (edit/regenerate) is gated by the Question's `branching` Capability and the Session's capability snapshot, Turn submission is idempotent per client request id, the SSE endpoint streams the Event log with sequence ids and resumable reconnect, the Harness Profile Turn/session-token/output caps are enforced with recorded guardrail verdicts, the Submission is editable until finish, and a finished examinee Conversation stores an **unscored Attempt** with the frozen evidence JSON (ADR-0020). The Artifact pipeline is built (#18): an `ObjectStorage` port with an in-memory adapter (offline demo/tests) and an S3-compatible SigV4 adapter on `fetch`, multipart uploads through the app server with extension/MIME/magic-byte and size/count validation, a `MalwareScanner` port (deterministic EICAR offline, ClamAV INSTREAM in production) that scans before anything is recorded and fails closed, content-addressed objects with per-Session Artifact rows and `artifact_added` Events, app-signed short-lived download URLs (no bucket credentials or presigned S3 URLs in the browser), Submission Artifacts, and the Artifact projection in G3 (ADR-0021). **The Conversation chat surface is built (#17)**: record-style transcript plates with a composer (Enter/Shift+Enter, sticky on small screens), a measurement strip with the countdown and turn counters, edit/regenerate controls on active Turns when branching is enabled, an explicit active-path indication after a branch, tool-call/Artifact evidence rows, the Standard-harness stamp and guardrail limit messages, all projected by a pure idempotent reducer that reconnects from the last Event sequence. **Conversation authoring and readiness are built (#20)**: the Config View authors the shell, Materials, desired answer and Capabilities (including branching), shows the Harness Profile and Golden Script read-only with a replay action, the queued replay certificate stores its declared expectations, and an admin can preview a structurally valid but not-Ready Conversation while employee starts stay gated. **Attempt Policy is built (#21)**: `maxAttempts` and the aggregation are admin-editable and excluded from the config hash, only finished Attempts count, every Attempt snapshots the policy, and the Final Score is derived per employee per Question (the dashboard consumes the derived rows) while Conversation Attempts stay unscored. **The Conversation Submission panel is built (#19)**: the examinee writes the deliverable, attaches files through the scanned Artifact pipeline, revises (every revision is a `submission_updated` Event), removes or replaces attachments before finish, and finishes into an unscored Attempt; the engine's finish rule and the plate share one pure declared-answer/blocker predicate (`src/lib/submission-draft.ts`), a Submission with neither text nor a file is refused with a clear message, and the stored Submission plus signed attachment links are shown read-only as evidence for Attempts and Preview Sessions. **Pilot dashboard analytics are built (#23)**: the dashboard separates 58 scored Attempts from the 8 seeded Conversation Attempts awaiting assessment, groups by Function with attempt counts, derived Final Scores and Proficiency Bands, adds a per-Question record with attempt/scored/awaiting counts, Final Score bands and recorded Agent Under Test token usage, excludes Preview Sessions from every analytic (including token usage), and the offline seed now produces 66 Attempts through the engine with no provider key. **The Conversation Evidence Plate and admin evidence views are built (#22)**: a shared read-only plate over a new evidence read model (`getSessionEvidence`) prints the frozen provenance for every stored Attempt and Preview Session — Question/Function/examinee/Session, Harness Profile version, config and material hashes, provider model id, Attempt id/status/policy, start/finish — plus the Conversation active path with per-Turn tokens, latency and model id, tool-call and Artifact evidence rows, guardrail verdicts, and the stored Submission with app-signed download links; scored Attempts reuse the measurement certificate so dimension and rubric-field evidence explain the result. A Preview Session reuses the same plate flagged `Preview · not an Attempt` (deriving the Conversation evidence from the projection because it never creates an Attempt), the admin evidence register separates Employee Attempts from Preview Sessions and excludes abandoned work, and the shared route lets an employee read only their own examinee evidence while an admin reads the Organization's. **The Employee View is built (#24)**: the employee signs in, sees only the Ready Questions for their Function with finished-attempt counts, remaining attempts and derived Final Scores, starts or resumes a Session (one live Session per Question, resumed after reload/reconnect/deployment from the last Event), takes Multiple Choice, Open-Ended and Conversation Questions on the shared Examinee View, finishes under the Attempt Policy (including a clear attempt-limit refusal), and reads their own Attempts and evidence back — Conversation Attempts appear as awaiting assessment with no fabricated score, a Zero-Turn expiry consumes no attempt, and expiry with Turns becomes an Attempt. **G4 hardening is built (#25)**: every state-changing route passes a CSRF origin check and a per-user sliding-window rate limit (`403 CSRF_FAILED` / `429 RATE_LIMITED` with `Retry-After`), authentication, role, ownership and Organization checks are proven route by route with cross-tenant records returning 404 without leaking existence, and every error follows one `{ ok, code, error }` contract; the G4 HTTP-boundary suite (`npm run test:security`) runs in CI. **G5 acceptance and the pilot cut are landed (#26)**: one Playwright journey over the containerised stack in fixture mode (no provider key, network or token spend) covers admin login and a persisted Preview Run, an admin configuration edit dropping Ready, the queued Golden Script replay restoring Ready, employee invite/login, the Ready list, a not-Ready Question being unavailable, a branching Conversation with streamed replies, an attachment upload, a text-plus-files Submission, the awaiting-assessment Attempt and the admin evidence view; the journey's provider exchanges are committed under `data/provider-fixtures/` and verified offline by `test:acceptance-fixtures`; G1-G6 all run in CI; and the pilot's internal-only retention stance is documented. **The pilot cut is complete.** The **G2 parity oracle** is captured and checked offline by `npm run test:parity`, the **G2 engine replay** (`npm run test:engine-parity`) reproduces the Attempt and Validation fixtures, both warning-order edges and all Repeat Count cases through the engine byte-for-byte offline, and the **G3 projection-rebuild gate** is green for Multiple Choice, judged Open-Ended, Conversation and Artifact projections through `npm run test:engine`, `npm run test:conversation` and `npm run test:storage` (see [docs/testing.md](docs/testing.md)). The migration sequence and gates are in [docs/implementation-plan.md](docs/implementation-plan.md).

**Phase 4 complete (tickets #33, #34, #35); Phase 5 Skills built (#36).** Materials are an ordered list of **Material Items** (text or uploaded immutable **Question Assets**, each with independent shown/downloadable/in-Agent-context Disclosure) inside the configuration document, authored through a workbench editor with a rendered-system-prompt preview and rendered on the problem screen with signed download links; the admin Material upload route reuses authentication, Admin role, CSRF, rate limits and scan-before-record, extraction runs through ADR-0029, downloads carry a resource-type signature discriminator, `questions.materials` is backfilled then dropped, and Sessions pin their configuration version so every Turn resolves the Materials/Harness/Capabilities the Session started under. `FILE_CAPABILITIES_ENABLED` gates file Material saves/uploads (ADR-0028, G7 `test:materials`). **Files Out** offers the built-in `create_document` Tool through the provider adapter's bounded Tool loop only when the Capability and the catalog Model's tools allow it; deterministic in-process DOCX/XLSX/CSV/Markdown builders turn structured model output into generated-kind Artifacts with `artifact_created`/`tool_call`/`tool_result` Events, signed downloads, Evidence Plate rows, Turn provenance and G3 rebuild coverage; failures become recorded Tool results, the Harness step limit blocks with a `tool_step_limit` verdict, and the G6 guard fails on any process/Sandbox in the file path (ADR-0032, `test:tools`).

**Phase 4 foundations built (tickets #30–#32).** The P0 documentation truth pass reconciled README, the architecture document, this hand-off, the pipeline contract and the tech-stack walkthrough with the shipped operator console, the retention deferral and Capability ownership. A declarative **Provider/Model catalog** (ADR-0030, #31) now owns which Providers and Models exist, each Model's declared capabilities/context window/pricing and its credential, resolved through one function for the Agent Under Test, the judge path and the fixture generator, validated at boot and on every configuration save, with a Model/Capability mismatch rejected as `INVALID_INPUT` and surfaced as a Not-Ready reason; the Platform record shows the catalog read-only with credentials masked. A local **document extraction port** (ADR-0029, #32) turns validated PDF/DOCX/XLSX/CSV/TSV/TXT/MD/JSON bytes into text with extractor provenance, page/sheet counts, truncation and a failure code for every case — including an explicit needs-OCR rejection for image-only PDFs — with committed offline fixtures and the `test:extraction` suite.

**Operator console built (tickets #27, ADRs 0024–0027).** Question configuration now lives in the Admin View and the database: a read-only **Configuration Register** and masked **Platform record** behind the `OPERATOR_CONSOLE_ENABLED` deployment flag; an **execution-certificate** Ready gate (the replay completes and every Rubric Field is judged, with the Reference Answer's score recorded per Test Case and a drift flag rather than a full-marks oracle); and a database-backed, immutable **configuration version** per instrument save with its actor, resolved by the runtime and edited through the four-tab workbench (Question, Assessment, Agent, Validation) with `Save` / `Save & validate`, history and rollback. The shared generic judging engine is the default and `questions/<key>/judge.py` is an optional override; the seeded repository material migrates byte-identically into version 1. Plan: [docs/question-configuration-console.md](docs/question-configuration-console.md).

| Fact | Value |
|---|---|
| Repository | `Prompting Fluency Evaluation` — Next.js app + operator-configured assessment material + developer-owned judging engine |
| Design of record | [docs/architecture-session-engine.md](docs/architecture-session-engine.md) |
| Plan | [docs/implementation-plan.md](docs/implementation-plan.md) with phases, gates and a status table |
| Vocabulary | [CONTEXT.md](CONTEXT.md) |
| Decisions | [docs/adr/](docs/adr/) — 0001–0007 legacy, 0008–0036 current (ADR-0033 screening, ADR-0034 cost reporting, ADR-0035 Skills, ADR-0036 designed Conversation assessment) |
| Product truth | [PRODUCT.md](PRODUCT.md) |
| Visual system | [DESIGN.md](DESIGN.md) |
| Developer material contract | [docs/pipeline-contract.md](docs/pipeline-contract.md) |
| Current runtime | Node 24 + Postgres (Drizzle schema/migrations at `src/lib/db/`, `drizzle/`, repository scoped by Organization); `DATABASE_URL`, `db:migrate`, `/api/health`, `npm run worker`; Python 3 only for the judge-only worker (protocol version 2) |
| Built deployment skeleton | One Docker image run as `web` (Next.js) and `worker` (pg-boss); compose stack with a one-shot migration service; structured JSON logs; health checks; graceful shutdown |
| Built provider layer | `src/lib/provider/` — OpenAI-compatible streaming adapter, tool loop with a step cap, retries/timeouts, offline fixture mode |
| Built Provider/Model catalog (#31, ADR-0030) | `src/lib/provider/catalog.ts`: declarative Providers/Models with capabilities, context window and pricing; one resolution function for Agent/judge/fixtures; boot + save validation; masked Platform record; `test:config` + `test:provider` |
| Built document extraction (#32, ADR-0029) | `src/lib/extraction/`: local PDF/DOCX/XLSX/CSV/TSV/TXT/MD/JSON adapters with provenance, limits, truncation and explicit needs-OCR failure; committed fixtures + `test:extraction` |
| Built Materials/Question Assets/pinning (#34/#43, ADR-0028) | `question_assets` immutable content-addressed table for documents and PNG/JPEG images; Material Item configuration contract + hashes; admin upload route (document extraction, image no-extraction) and resource-discriminated signed downloads; workbench Materials editor + preview + image thumbnail; problem-screen plates, image preview and file rows; image-in-context vision gate; `questions.materials` backfilled and dropped; pinned-configuration Turns and evidence; `FILE_CAPABILITIES_ENABLED`; G7 `test:materials` |
| Built Files Out (#33, ADR-0032) | built-in `create_document` Tool with the bounded adapter Tool loop; deterministic DOCX/XLSX/CSV/Markdown builders; generated-kind Artifacts with `artifact_created`/`tool_call`/`tool_result` Events, Turn provenance, signed downloads, Evidence Plate rows and G3 rebuild; `tool_step_limit` guardrail; G6 guard extension; `test:tools` |
| Built screening (#37, ADR-0033) | per-Question `ScreeningPolicy` resolved from `questions.screening_policy` and excluded from the config/material hashes (Attempt Policy precedent, no version/Ready drop); deterministic high-confidence rules then a catalog-resolved LLM classifier; fail-closed `classifier_error` block; `guardrail_verdict` categories/confidence/layer; blocked Turn records no Turn/no Attempt and stays resumable; Material-save and Tool-argument screening; advisory duplicate/padding at finish; screening usage attributed to the screening activity; G9 `test:screening` |
| Built cost visibility (#38, ADR-0034) | per-token catalog pricing surfaced read-only in the Platform record; immutable `usage_records` with the price snapshot in force (provider-reported cost precedence); denormalised token/cost totals on Turns and Attempts (judge usage on judge completion); read-only `/admin/cost` + `/api/admin/cost` by Question/Function/employee/day split by activity, Preview excluded, no caps/alerts/gateway; `test:cost`; manual `load:cost` |
| Built Skills (#36, ADR-0035) | repository-defined versioned Skill packages with deterministic in-process Tools and a content hash; read-only registry and per-Question whitelist validated at every write path and Ready; `SKILL_EXECUTION_ENABLED` flag snapshotted at start; tools offered through the existing bounded Tool loop; `skill_invoked`/`tool_call`/`tool_result` Events, Turn `skills_json` projection, G3 rebuild, frozen evidence and transcript/Evidence Plate rows; failure-as-result; G6 guard extension; G8 `test:skills` |
| Built Files In/Images In (#35/#44/#45, ADR-0031) | `turn_input` Artifacts linked to a Turn; upload route with capability/flag/type/size/count enforcement, scan and extraction at upload; documents as extracted text, images as native data-URL parts on a vision-capable Model; in-Agent-context image Materials delivered natively on every model call (leading user message, `{{materials}}` note only) with a save/Ready/start vision gate; downloadable document and image Materials forwarded by reference; `turns.inputs_json` evidence, `user_prompt` Artifact snapshots for G3, transcript/Evidence Plate rows (including delivered images), signed downloads and the execution certificate's accepted-gap note; `test:files` (G7) |
| Built engine spine | `src/lib/engine/` — Session facade, hash-chained Event store, projections + rebuild, strategy registry, guardrail chain, async judge application, authenticated `/api/sessions` endpoints |
| Built async judging | Open-Ended Prompt: N agent runs, `scoring` Attempt, same-transaction pg-boss dispatch, worker-applied scoring, terminal failure recording, credential-free queue payloads |
| Built queued Ready/Validation | Derived Ready with the exact reason, config/material/harness/model invalidation, `validation.run` pg-boss job with retries/dead-letter, stored per-case results and hashes, read-only Harness Profile + replay action, evidence-preserving archive (#14) |
| Built Artifact pipeline | ObjectStorage port (memory + S3 SigV4 on fetch), multipart upload validation, scanner port (deterministic + ClamAV), content-addressed Artifacts + `artifact_added`, app-signed short-lived download URLs, Submission Artifacts, G3 Artifact rebuild (#18, ADR-0021) |
| Built Conversation engine | `conversation` strategy; orthogonal Capabilities; Turn tree + derived active path; edit/regenerate branches with `branch_created`; client-request-id idempotency; harness Turn/token/output caps; editable Submission; unscored evidence Attempts; SSE tail with resumable sequence ids (#16, ADR-0020) |
| Built Conversation surface | Record-style transcript, composer, branch controls gated by `branching`, active-path indication, timer, Standard-harness stamp, guardrail limit messages, pure reconnect-safe reducer (#17) |
| Built Conversation authoring + Ready gate | Shell/Capabilities authoring, read-only Harness Profile + Golden Script with replay action, queued replay certificate with stored expectations, admin preview of structurally valid not-Ready Conversations (#20, ADR-0022) |
| Built Attempt Policy | `maxAttempts` 1–5 + first/latest/highest/average, excluded from the config hash, start-time enforcement, per-Attempt policy snapshots, derived Final Score surfaced by the dashboard (#21, ADR-0023) |
| Built Submission panel | Shared declared-answer/finish-rule predicate, text + scanned file revisions as Events, remove/replace before finish, clear blocked-finish reasons, read-only stored Submission evidence for Attempts and Previews (#19) |
| Built pilot dashboard analytics | Function grouping with scored/awaiting splits, derived Final Scores and Proficiency Bands, per-Question attempt counts, Final Score bands and token usage, Preview exclusion, 8 seeded Conversation Attempts (#23) |
| Built Evidence Plate | Shared read-only Attempt/Preview record: provenance, active-path transcript with per-Turn tokens/latency/model, tool calls, Artifacts with signed downloads, guardrail verdicts and Submission; scored Attempts reuse the measurement certificate; Preview flagged; admin register separates Attempts from Previews; employee-own/admin-org read authorisation (#22) |
| Built Employee View | `src/lib/employee-workspace.ts` Ready-only Question list with attempt counts/remaining/Final Score and lazy expiry; `/employee` Start/Resume + own Attempt history; `/employee/questions/<key>` takes/resumes on the shared Examinee View with resume-aware runners; own-evidence read authorisation; `test:workspace` (#24) |
| Built G4 hardening | `src/lib/auth/csrf.ts` origin verification on every state-changing route (wired into `requireSession`); `src/lib/rate-limit.ts` per-user sliding window with `429 RATE_LIMITED` + `Retry-After`; `src/lib/api-error.ts` one `{ ok, code, error }` contract; route-by-route auth/role/ownership/tenancy proof with cross-tenant 404s; `test:security` G4 suite in CI (#25) |
| Built G5 acceptance / pilot cut | `e2e/pilot.spec.ts` + `playwright.config.ts`: one Playwright journey over the compose stack in fixture mode (admin Preview Run, config edit dropping Ready, queued Golden Script replay restoring Ready, employee invite/login, Ready list, not-Ready refusal, branching Conversation with streamed replies, attachment upload, text-plus-files Submission, awaiting-assessment Attempt, admin evidence); committed provider exchanges in `data/provider-fixtures/`, re-recorded with `fixtures:acceptance` and proven offline by `test:acceptance-fixtures`; G5 CI job seeds the offline demo and runs the journey; internal-only retention statement documented (#26) |
| Built operator console (#27, ADRs 0024–0027) | `src/lib/operator-console.ts` deployment flag; `/admin/configuration` register and `/admin/platform` masked record; `src/lib/configuration-service.ts` + pure `question-configuration.ts`; `question_configurations` immutable versions with actor; four-tab workbench with `Save` / `Save & validate`, history and rollback; execution-certificate Ready with Reference Score/drift; generic judging fallback; DB-resolved Sessions/Attempts provenance; `test:operator-console` + `test:configuration` |
| Target runtime | Node 24 + Postgres (Drizzle) + object storage + pg-boss web/worker + Python judge worker |

**Reading paths**

- **10 minutes:** sections 1–6, then the plan's status table.
- **Half a day:** this document, the architecture doc, ADRs 0008–0030 in order, and the plan.
- **Before touching scoring:** sections 9–10, `src/lib/scoring.ts`, `src/lib/engine/open-ended-scoring.ts` and `src/lib/engine/strategies/`; then run `npm run test:scoring`, `npm run test:engine` and `npm run test:engine-parity`.
- **Before building any phase:** section 14 and the plan's gates.
- **Before writing developer material:** section 11 and [docs/pipeline-contract.md](docs/pipeline-contract.md).

> **Security note.** `.env.local` exists locally and may contain a live-looking `LLM_API_KEY`. It is gitignored, but treat the key as exposed and rotate it before the pilot. Authentication, roles, Organization tenancy (ADR-0010), CSRF origin verification on every state-changing route and a per-user rate limit are built (#25). The limiter is process-local (it resets on restart and does not span replicas), and state-changing requests must carry a same-origin Origin matching `AUTH_URL`/`APP_BASE_URL`; set those to the exact public origin before exposing the app. `.env.local` also holds the local `AUTH_SECRET`; production must inject one from the platform secret store.

**Contents:** 1 Snapshot · 2 Product · 3 Architecture · 4 Repository map · 5 Domain model and invariants · 6 Data model · 7 Session lifecycle · 8 Event log · 9 Scoring · 10 Readiness and validation · 11 Developer material · 12 Configuration · 13 Security, tenancy and retention · 14 Runbook and operations · 15 Tests and quality gates · 16 Migration · 17 Known limitations and deliberate deferrals · 18 Sharp edges · 19 Next steps · 20 Reference index

---

## 2. What the product is

An enterprise assessment platform for **AI prompting fluency across business functions**. Admins author per-Function Questions; employees take them in Sessions; a shared engine records evidence and scores single-turn work. Governance is the product: a Question is only takeable when its execution certificate is settled for the current configuration version — the replay completes with a judgement for every Rubric Field (Open-Ended Prompt; the Reference Answer's score is a baseline, not a pass line), the answer key is deterministic (Multiple Choice Selection), or the Reference Conversation replay meets its derived expectations (Conversation) — and every examinee on a Question version runs the identical Harness Profile.

**Question Types:** `multiple_choice`, `open_ended`, `conversation`. **Capabilities** (files in, images in, files out, skills, branching) are a second, orthogonal field, enabled per Question.

**Conversation Questions are unscored in the pilot.** Their Attempts store the transcript, per-Turn tokens and latency, Artifacts, guardrail verdicts and the Submission as evidence for the assessment framework; they are excluded from band analytics and shown as "awaiting assessment". This is deliberate (ADR-0011), not an omission. **The assessment instrument is designed in [ADR-0036](docs/adr/0036-conversation-assessment-instrument.md) and [docs/conversation-scoring-rubric.md](docs/conversation-scoring-rubric.md) — configuration-driven rubric fields, the five existing dimensions, protocol v3 — but not built.**

---

## 3. Architecture

### 3.1 Runtime topology

```
Browser (chat UI, SSE, uploads, artifact download)
      |
Next.js (UI + thin route handlers; Auth.js sessions)
      |
Session Engine (TypeScript domain layer)
  - QuestionStrategy per type: start / handleUserTurn / finalize
  - Guardrail chain: pre-call, post-call
  - Event store (append) + projections (same transaction)
      |
Provider Adapter -> OpenAI-compatible endpoint (thin fetch-based adapter, ADR-0019)
      |
pg-boss queue -> Node workers -> Python judge worker
      |
Postgres (Drizzle migrations)   Object storage (Artifacts)
```

The interactive path is TypeScript. Python owns developer-owned **Judging Pipelines** and the future assessment framework, and never runs in a request.

### 3.2 The engine

One lifecycle for all types. A **Session** is the durable container for a run; it holds a tree of **Turns**, an optional **Submission**, **Artifacts**, and an append-only **Event** log. A **QuestionStrategy** implements `start`, `handleUserTurn` and `finalize` per Question Type; strategy selection is by Question Type. `evaluateQuestion` and the `/api/evaluate` route are deleted; all three types run through the strategy registry, the Open-Ended strategy returns a deferred judge request for the engine to enqueue, and the Conversation strategy replays the active Turn path as chat history and returns an unscored outcome. Repeat Count executes in the engine. Existing scores must not change — the fixture-parity gate is the proof.

### 3.3 Key components

- **Event store** — append-only, per-Session sequence, hash-chained; authoritative for replay and assessment; projections written in the same transaction and rebuildable (ADR-0008).
- **Harness Profile** — operator-owned, per Question, stored in the database inside the immutable configuration version and hashed into the question config hash; system prompt template, catalog Model id and sampling, allowed skills, limits. The repository `questions/<key>/harness.json` file is only the seed-migration source (ADR-0024 and ADR-0026 supersede ADR-0013). The catalog resolves the Model id to the Provider's wire model; the provider's exact reported model string is recorded per Session (ADR-0030).
- **Provider Adapter** — the only provider-aware component; a thin OpenAI-compatible adapter on `fetch` (ADR-0019); normalised event stream; tool loop with step limit; retries/timeouts are events; fixture mode replays recorded responses offline.
- **Judging worker** — Python, queued via pg-boss; protocol version 2 is judge-only (no agent execution); the engine owns Repeat Count aggregation (ADR-0012, ADR-0015).
- **Guardrail chain** — per-call policies with `allow | warn | throttle | block` verdicts logged as events; pilot scope is caps and rate limits.
- **Attempt Policy** — admin-editable `maxAttempts` and `attemptAggregation`, producing the derived Final Score (ADR-0017).
- **SSE session API** — `GET /api/sessions/<id>/events` tails the Event log; the Event sequence is the frame id and the Event kind is the frame type, with `?after=`/`Last-Event-ID` resume and a terminal close (ADR-0020).
- **Object storage** — every Artifact, content-addressed objects, malware scanning and app-signed short-lived download URLs; the S3-compatible adapter is built (#18, ADR-0021); encryption at rest is the bucket's responsibility.

### 3.4 Preview Sessions

An admin Preview Run is a real Session with `origin = preview`: persisted, flagged, guardrailed, visible to admins, never an Attempt and never in analytics (ADR-0014).

---

## 4. Repository map

**Current code** (Phase 2 cut over: the engine is the only path, the demo is engine-produced, and a build guard protects the deletion):

```
src/app/                     Next.js App Router (admin dashboard, question log/authoring, examinee preview, /api/sessions incl. SSE events + submission, /api/questions/<key>/validate, /api/health)
src/lib/                     types, Organization-scoped Postgres repository, analytics (scored vs awaiting assessment, Final Scores, per-Question usage), scoring, readiness, developer-material loader, fixture replay, judging client, repeat-count policy, validation, seed (engine-produced Attempts incl. Conversation), logging
src/lib/engine/              Session Engine: facade (lifecycle/Attempts/async judging/Submission), hash-chained Event store, projections + rebuild, strategies (Multiple Choice, Open-Ended, Conversation), conversation active-path/evidence helpers, guardrails (Turn/token/output caps), ports, open-ended scoring, session repository
src/lib/auth/                Auth.js session resolution, guards, scrypt passwords, identities, one-time invites
src/lib/db/                  Drizzle schema, Postgres client, migration runner, typed boot config
src/lib/provider/            Provider adapter: OpenAI-compatible streaming, tool loop, retries/timeouts, offline fixture mode
src/lib/storage/             Object storage port: in-memory adapter, S3-compatible SigV4 adapter on fetch
src/lib/scanner/             Malware scanner port: deterministic EICAR scanner, ClamAV INSTREAM client
src/lib/artifact-validation.ts + artifact-url.ts   upload validation and app-signed download URLs
src/components/examinee/ConversationRunner.tsx + SubmissionPanel.tsx + src/lib/conversation-transcript.ts + submission-draft.ts   chat surface, Submission plate and their pure reducers/rules
src/components/evidence/EvidencePlate.tsx + src/lib/engine/evidence.ts   read-only Evidence Plate and its read model; src/app/evidence/[sessionId]/ + src/app/admin/questions/[key]/evidence/   shared evidence record and admin register
src/components/config/GoldenScriptPanel.tsx + src/lib/attempt-policy.ts   read-only replay material and Final Score derivation
src/lib/queue/               pg-boss client, demo job, judge queue and the queued Validation job/handler
drizzle/                     Versioned SQL migrations + journal (generated by drizzle-kit)
infra/                       Dockerfile, compose stack (postgres, migrate, web, worker, demo-profiled seed), Postgres init scripts
e2e/                         G5 acceptance journey (`pilot.spec.ts`) and its shared inputs; `playwright.config.ts` at the root
data/provider-fixtures/      committed provider exchanges replayed offline by the acceptance/demo stack
.github/workflows/           CI (Postgres service container, all gates G1-G6, fixture-mode acceptance job, container build)
questions/<question-key>/    developer material: manifest.json, harness.json, judge.py (Open-Ended), golden-script.json (Conversation), cases/
scripts/test-storage.ts      Artifact pipeline: validation, scanning, S3/clamd stubs, HTTP uploads/downloads, G3
scripts/test-transcript.ts   pure Conversation transcript reducer unit tests
scripts/test-attempt-policy.ts   Attempt Policy enforcement, snapshots and Final Score derivation
scripts/acceptance-fixtures.ts   G5 journey flows, deterministic provider-fixture recording and offline replay check
scripts/record-acceptance-fixtures.ts / scripts/test-acceptance-fixtures.ts   `fixtures:acceptance` / `test:acceptance-fixtures`
workers/judge/               Python 3 judge-only worker (protocol version 2) + shared judge helpers
data/fixtures/fixtures.json  committed run outputs (12 attempt fixtures, 2 validation fixtures), replayed through the engine by seed
data/parity/                 frozen G2 parity oracle and Repeat Count case inputs; `scripts/parity/legacy-scoring.ts` is the out-of-app frozen scoring reference
scripts/                     seed, worker, fixture generation, validation refresh, doctor, unit/contract/integration tests, parity, DB migrate
docs/                        architecture, plan, pipeline contract, testing, deployment, ADRs, screenshots, research
```

**Target layout** (created during migration, per the plan):

```
src/app/                     routes: admin views, employee views, session endpoints (SSE), uploads
src/lib/engine/              Session, Turn, Event store, guardrail chain, strategies (created)
src/lib/provider/            Provider Adapter over the OpenAI-compatible API (ADR-0019)
src/lib/db/                  Drizzle schema + migrations
src/lib/queue/               pg-boss jobs and handlers
src/lib/storage/             object storage adapter
src/lib/extraction/          local document extraction port (PDF/DOCX/XLSX/text), ADR-0029 (#32)
src/lib/tools/               Files Out Tool definition, deterministic DOCX/XLSX/CSV/Markdown builders, ADR-0032 (#33)
src/lib/question-assets.ts   Material upload (validate/scan/extract/store) and Asset records, ADR-0028 (#34)
src/lib/material-items.ts    client-safe Material Item rendering shared by engine/console/screen (#34)
questions/<question-key>/    seed material: harness.json, judge.py, manifest.json, golden-script.json, cases/ (migrated into database configuration versions)
workers/judge/               Python judge worker (protocol version 2)
infra/                       docker-compose, deployment manifests
```

---

## 5. Domain model and invariants

```
Organization 1--* Function 1--* Question
Question 1--* Session            Session 0..1 Attempt
Question 1--1 Harness Profile    (operator-owned, versioned by hash)
Session 1--* Turn                (tree via parentTurnId; one active path)
Session 0..1 Submission          (Conversation only)
Session 1--* Event               (append-only, ordered, hash-chained)
Turn 1--* Artifact
Question 1--1 Attempt Policy
```

**Invariants that must hold**

1. **`questions.key` is immutable** after creation; it is a plain per-Organization-unique identifier, not a link to a directory.
2. **Only Ready Questions can be taken**, enforced server-side in the engine, not just by hiding UI.
3. **Ready is derived, never stored.** It is a pure function of the Question, its current hashes and the latest stored Validation.
4. **The Event log is authoritative.** No session mutation bypasses it; relational rows are projections and must be rebuildable from zero (ADR-0008). Every Session and Attempt snapshots the configuration version, harness hash, effective prompt and live Test Case it ran (ADR-0026).
5. **Every examinee on the same Question version runs the identical Harness Profile.** The configuration version, harness hash and model string are part of the Ready fingerprint (ADR-0026).
6. **Question configuration is admin-owned and versioned.** The Admin configures the harness, Test Cases, Reference Answers and Reference Conversation through the operator console; every save is an immutable version with an actor, enters the Ready fingerprint and requires revalidation. Judging code and scoring constants remain developer-owned.
7. **Validation gates Ready and is invalidated** by any change to configuration, harness, Judging Pipeline, shared judge helpers, or the provider's model string.
8. **Stored Attempt scores are never rewritten.** Each Attempt stores its rubric snapshot; the Final Score is a derived view under the Question's current Attempt Policy (ADR-0017).
9. **Preview Sessions never become Attempts** (ADR-0014).
10. **Conversation Attempts are unscored in the pilot**; no Dimension Scores, Weighted Total or Proficiency Band for them (ADR-0011).
11. **At most one Submission per Session**, editable until finish; for a Conversation, finishing requires text or at least one attached file.
12. **One active Session per employee per Question**; a finished Session is an Attempt until `maxAttempts` is reached; abandoned Sessions do not consume attempts.
13. **Python never runs in a request path.** Both live scoring paths queue judging and the legacy `POST /api/evaluate` route is deleted; Validation is a queued `validation.run` job that replays the Reference Answer through the harness and the judge worker, never in a request (#14). A Question with no custom `judge.py` uses the shared generic judging engine.
14. **Existing scores must not change** while `multiple_choice` and `open_ended` are ported — proven by the fixture-parity gate.
15. **The offline fixture replay path is preserved** so demos and tests need no provider key and spend no tokens.
16. **No arbitrary code execution in the pilot** (ADR-0016).
17. **Tenant scoping is enforced in the repository layer**, not per route (ADR-0010).
18. **The pilot is internal only** until a retention/deletion policy exists (ADR-0018).

**Superseded decisions:** ADR-0013 (developer-owned harness) is superseded by ADR-0024 and ADR-0026; ADR-0004 (full-marks validation) is superseded by ADR-0025. Phase 4 decisions: ADR-0029 records the document extraction port and ADR-0030 records the Provider/Model catalog. Implementation plan: [docs/question-configuration-console.md](docs/question-configuration-console.md).

---

## 6. Data model

Target tables (grouped). The existing domain, Organization scoping and tenancy roots have landed in `src/lib/db/schema.ts` as `drizzle/0000_init.sql` + `drizzle/0001_*`; the rest arrive with their tickets:

- **Tenancy and identity:** landed as `drizzle/0002_auth_identity.sql`: `organizations`, `functions`, `employees` (every root row carries `organization_id`; `functions.slug` and `employees.email` are unique per Organization), `users` (login identity, scrypt password hash nullable until invite exchange), `memberships` (Organization, role admin/employee, optional `employee_id`) and `invites` (hashed single-use token, expiry, used_at).
- **Questions:** `questions` (key, title, statement, materials, type, time_limit, archived, config_hash, harness_version, model_id), `question_capabilities`, `mc_options`, `rubric_fields`, `attempt_policies` (`max_attempts`, `aggregation`) — `question_capabilities` and `attempt_policies` arrive with Phase 3.
- **Developer material metadata:** `validations` — one row per run: `question_id`, `config_hash`, `pipeline_hash` (material hash), `harness_version`, `model_id`, `status` (`queued | running | passed | failed`), `passed`, `results_json`, `error`, `created_at`, `completed_at`. A partial unique index allows one in-flight run per Question; settled rows are append-only history.
- **Sessions:** landed as `drizzle/0003_session_engine_spine.sql`: `sessions` (question, employee, origin `examinee|preview`, status `active|finished|expired|abandoned`, harness version, config hash, model id, time limit, start/end timestamps, result_json, last_event_seq; a partial unique index enforces one active examinee Session per employee per Question), `turns` (session, parent_turn_id, seq, examinee_input, selected_options, status, timeSpentMs, timestamps), `events` (session, seq, kind, actor, payload_json, prev_hash, hash, created_at; unique on `(session_id, seq)`; deliberately **no** foreign key to `sessions`, so the log outlives the projection it rebuilds). `attempts` gained `session_id`, `status` (`scored|scoring|failed|unscored`) and `scored_at`.
- **Asynchronous judging:** landed as `drizzle/0004_open_ended_async_judging.sql`: `sessions.material_hash/token_budget/execution_budget_ms/judge_status/judge_error`, `turns.runs_json/aggregated_json/agent_output/tokens_json/agent_duration_ms/model_id/judge_duration_ms/warnings_json`, and `attempts.result_json`/`weighted_total` become nullable with an `error` column while an Open-Ended Attempt is in `scoring`. `submissions`, `artifacts`, `question_capabilities` and `attempt_policies` arrive with their Phase 3 tickets.
- **Scoring:** `attempts` (session 1:1, question, employee, rubric_snapshot, dimension scores, weighted_total, attempt_policy_snapshot, scored_at); an Open-Ended Attempt exists in `scoring` with null totals until the judge result is applied. Only `scored` Attempts enter score distributions, bands and dimension averages; `unscored` Conversation Attempts are counted as awaiting assessment and keep their frozen evidence.
- **Queue:** pg-boss internal schema (do not hand-write).

There is **no** `ready` column and **no** `band` column: Ready is derived and the band is computed from the Weighted Total. Conversation Attempts have null dimensions and no band by design.

---

## 7. Session lifecycle

1. **Start** — creates a Session (origin, status `active`, question config hash, harness version, model id). Does not consume an Attempt, and readiness is checked server-side. **Built.**
2. **Turns** — each examinee input creates a Turn (`parentTurnId` = active leaf); tokens, latency, tool calls and Artifacts are recorded as events; the UI reads the Event log over SSE and projects it through the pure transcript reducer. **Built for all three types; the Conversation Turn replays the active path as chat history and records `model_request`/`model_response`/`usage`.**
3. **Branching** — when `branching` is on: editing an earlier Turn or regenerating one creates a new sibling Turn under its parent and moves the active chain; the displaced subtree stays in the log but inactive; no branch-navigation UI in the pilot. **Built (#16 engine, #17 surface):** the active path is derived as newest-root/newest-child, and the chat surface shows `Edit`/`Regenerate` only when the capability is on with an explicit active-path indication after a branch.
4. **Submission** — Conversation only: one per Session, text plus optional Artifacts; revisions are events; last one at finish wins. **Engine/API (#16), Artifact uploads (#18) and the Submission panel (#19) are built**: the examinee revises text and scanned files, removes/replaces them before finish, and the stored Submission is read-only evidence afterwards; a Submission with no text and no file is refused.
5. **Finish** — explicit, or automatic on the time limit through the injected clock. Conversation requires a non-empty Submission (text or ≥1 file). A finished examinee Session with ≥1 real Turn becomes an Attempt; an expiry with zero Turns is `abandoned`; preview Sessions never become Attempts. **Built for all types**; Open-Ended finish commits the `scoring` Attempt and the judge job in one transaction, and a Conversation finish requires text or an artifact (an expiry with Turns but no Submission is abandoned).
6. **Attempt Policy** — the admin-editable `maxAttempts`/aggregation is snapshotted on every Attempt; a start beyond the limit is rejected; the Final Score is derived per employee per Question (#21).
7. **Result** — `multiple_choice`: synchronous deterministic score (built). `open_ended`: Attempt in `scoring`, queued judge job, the worker applies the moved scoring math, and the result view polls until the score lands; a terminal judge failure is recorded on the Attempt (built, #12). `conversation`: unscored Attempt with the frozen evidence JSON (#16), rendered read-only by the Evidence Plate (#22) together with guardrail verdicts, the active path and the Submission.
8. **Abandon** — an active Session past its window becomes `abandoned`; no Attempt and no attempt consumed; the employee may start again. **Built (lazy expiry on read).**

---

## 8. Event log

Append-only per Session: `seq`, timestamp, actor, kind, payload, `prev_hash`, `hash`. Written in the same transaction as projections; projections rebuildable; no bypass. Kinds: `session_started`, `user_prompt`, `artifact_added`, `skill_invoked`, `model_request`, `model_response`, `tool_call`, `tool_result`, `artifact_created`, `usage`, `guardrail_verdict`, `branch_created`, `submission_updated`, `judging_started`, `judging_completed`, `session_finished`, `session_expired`.

**Evidence contract for unscored Conversation Attempts** (frozen so assessment needs no migration): full prompt text per Turn; active path ids; per-Turn token usage and latency; tool calls and Artifacts; guardrail verdicts; the Submission; harness version, config hash and model id; start/end timestamps. It is stored as `attempts.evidence_json` at finish (#16) **and** every field remains in the Event log, which is authoritative; the Assessment framework (ADR-0036) reads the event log only.

**SSE tail.** `GET /api/sessions/<id>/events` streams Events with the sequence as the frame `id` and the kind as the frame `event`, supports `?after=`/`Last-Event-ID` resume, and closes on a terminal status (ADR-0020)

---

## 9. Scoring

Preserved for existing types; frozen by the parity gate. Full formulas live in `src/lib/scoring.ts`, the Open-Ended application lives in `src/lib/engine/open-ended-scoring.ts`, and Multiple Choice lives in `src/lib/engine/multiple-choice-scoring.ts`. The independent pre-cutover reference lives outside the app at `scripts/parity/legacy-scoring.ts` so G2 remains a real comparison.

- Five dimensions, per-type applicability: Open-Ended Prompt uses all five; Multiple Choice Selection uses Output Scoring and Time Spent.
- Default weights: Open-Ended **35 / 25 / 15 / 15 / 10**; Multiple Choice **80 / 20**. Admin-editable, must sum to 100 over applicable dimensions.
- `fieldScore`: `count_at_least` = `min(value/target, 1) × 100`; `count_at_most` = 100 at target then −25 per excess, floored at 0; `boolean` = 0 or 100; a missing judgement is `null` and is excluded from the aggregate — weights renormalise over surviving dimensions (a missing judgement inflates rather than penalises; the judge must return every field).
- Dimension aggregates are weighted means of their fields. Token Efficiency = `clamp(budget / actual, 0, 1) × 100`. Time Spent and Execution Time = `clamp(2 × (1 − ratio), 0, 1) × 100` (full marks at ≤ half the budget).
- Weighted Total = weighted mean over applicable dimensions, 1 dp. Bands: ≥80 Advanced, ≥60 Proficient, else Developing.
- Multiple Choice: single-select 100/0; multi-select `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, floored at 0 (negative marking).
- Repeat Count (Open-Ended only): N agent runs; consensus counts (median), majority booleans, mean Execution Time, summed agent tokens, output closest to consensus. Aggregation is engine-owned and reproduces the legacy `_shared/runs.py`.
- **Asynchronous judging:** an Open-Ended finish inserts the Attempt in `scoring` and enqueues the protocol v2 judge job in the same transaction (pg-boss `db` option). The worker judges the recorded runs, the engine aggregates Repeat Count evidence and applies the scoring math (`applyJudgeOutcome`), appends `judging_started`/`judging_completed`, and stores the result on the Attempt and Session. The queue payload never contains the provider credential. Reportable failures retry with backoff; after the retries the terminal failure is recorded on the Attempt (`failed` + error) and Session (`judge_status = failed`).
- **Conversation:** no Dimension Scores, Weighted Total or Band in the pilot.
- **Attempt Policy:** `maxAttempts` (default 1) and `attemptAggregation` (`first | latest | highest | average`, default `highest`) are excluded from the config hash, so changing them never invalidates Ready. Only finished Attempts count against the maximum (opening/abandoning consumes nothing; an unscored Conversation Attempt does count). Stored Attempt scores are untouched and the policy in force is snapshotted on each Attempt; `src/lib/attempt-policy.ts` derives the Final Score per employee per Question (#21, ADR-0023).

---

## 10. Readiness and validation

- **Multiple Choice Selection:** Ready when the answer key, applicable dimensions and weights are valid. No validation run.
- **Open-Ended Prompt:** Ready iff the configured Harness Profile and at least one Test Case with a Reference Answer exist and a settled Validation has executed the current fingerprint — the configuration hash, material hash, configuration version, harness hash, Harness Profile version and model string. The replay must complete and every Rubric Field must return a judgement; a low Reference Answer score does **not** block Ready, while an execution error or a missing judgement does. The Reference Score is recorded per Test Case and compared with the previous run at the same fingerprint to flag drift.
- **Conversation:** Ready iff the configuration is valid (Harness Profile with a system prompt, Reference Conversation with a declared Submission, supported template variables) and a settled Validation replays the Reference Conversation within limits with its derived expectations holding — no tool calls/Artifacts in the pilot, a declared Submission, no guardrail block. The replay runs as the same queued `validation.run` job as Open-Ended (admin-triggered from the workbench) and the seeded demo uses a committed recorded replay fixture so it stays offline. Admins can still preview a structurally valid but not-Ready Conversation; employees cannot take it.
- Validation is triggered explicitly from the workbench (`Save & validate` or the certificate's replay action), runs as a queued `validation.run` job and stores per-case results, the Reference Score and the fingerprint it covered. Any instrument change appends a configuration version and returns the Question to Not Ready with a reason; display-metadata edits do not. A terminally failing run is recorded `failed` with its error instead of leaving the Question stuck in `queued`; the queue retries, backs off, times out and dead-letters like judging.
- A Question with a Not Ready status cannot be taken, even by direct API call. Archiving stops new Sessions but keeps Sessions, Attempts, Events and Validations intact.

---

## 11. Configuration material

The database is the source of truth (ADR-0026). Repository `questions/<question-key>/` now holds **only** the seed migration source and the optional custom judging seam:

```
questions/<question-key>/
├── manifest.json        seed migration source: budgets, Test Cases, Reference Answers, best-agent identity
├── harness.json         seed migration source: Harness Profile
├── judge.py             optional custom Judging Pipeline (generic engine is the default)
├── golden-script.json   seed migration source: Reference Conversation
└── cases/               seed migration source: Test Case inputs
```

The seed converts those files into configuration **version 1** (`src/lib/configuration-service.ts#configurationFromDeveloperMaterial`), preserving the effective harness, Materials, Test Cases with Reference Answers, Reference Conversation and budgets; the runtime resolves the same `DeveloperMaterial` shape from the database through the pure builder in `src/lib/question-configuration.ts`. The shared generic judging engine (`workers/judge/judge_engine.py#judge_request`) judges any configured Rubric Field when no `judge.py` exists; a custom directory, when present, overrides and its content participates in the material hash. Python remains judge-only protocol version 2 behind the queue, and Repeat Count aggregation stays in TypeScript. See [docs/pipeline-contract.md](docs/pipeline-contract.md).

---

## 12. Configuration

**Postgres (landed):** `DATABASE_URL`, `TEST_DATABASE_URL` (integration suites only; its database name must end in `_test`), `DATABASE_POOL_MAX`. Validated at boot by `src/lib/db/config.ts` and required before `npm run dev` / `npm run worker`; `npm run db:migrate` applies `drizzle/`.

**Worker and logging (landed):** `WORKER_HEALTH_PORT` (default 3101), `LOG_LEVEL` (`debug | info | warn | error`).

**Provider (landed):** `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, plus the offline `PFE_PROVIDER_MODE=fixture` and `PROVIDER_FIXTURES_DIR` for recorded-response replay. Judge worker settings: `LLM_REASONING_EFFORT`, `LLM_MAX_CALLS`, `LLM_TIMEOUT_MS`, `LLM_CACHE`/cache dir (judge response cache) and `PYTHON_BIN`.

**Judging queue (landed):** `JUDGE_RETRY_LIMIT` (3), `JUDGE_RETRY_DELAY_SECONDS` (2) and `JUDGE_TIMEOUT_SECONDS` (120).

**Auth (landed):** `AUTH_SECRET` (required when `NODE_ENV=production`), `AUTH_URL`, `APP_BASE_URL`, `INVITE_TTL_HOURS` (72), `SESSION_MAX_AGE_HOURS` (12), and the demo-seed `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`. Login is invite-based with no outbound email; `HttpOnly`/`SameSite=Lax` cookies are always set and `Secure` follows an https `AUTH_URL`.

**Artifacts (landed, #18):** `OBJECT_STORAGE` (`memory` default; `s3` in deployment), `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `MALWARE_SCANNER` (`deterministic` default; `clamav` in deployment), `CLAMAV_HOST`/`CLAMAV_PORT`/`CLAMAV_TIMEOUT_MS`, and `ARTIFACT_URL_SECRET` (falls back to `AUTH_SECRET`). Secrets live in the platform secret store, never in the repo.

**Operator console (landed, #27):** `OPERATOR_CONSOLE_ENABLED` (off unless set; gates the per-Question workbench, Configuration Register and Platform record server-side) and `APPROVED_AGENT_MODELS` (comma-separated allowlist for the harness model; the default `LLM_MODEL` is always included). The Platform record reports provider, allowlist, judge model/effort, queue retries/timeouts, rate-limit window, storage backend, scanner mode, judge protocol version and secret state (never values).

**Target additions:** queue concurrency. `.env.example` is updated per phase.

---

## 13. Security, tenancy and retention

- **Auth:** self-hosted Auth.js, invite-based accounts (admin-created one-time link, no email provider), roles admin/employee, Organization-scoped everything (ADR-0010). Every page and API route is authenticated except `/login`, `/invite/<token>`, Auth.js's own endpoints and the operational health probes; role checks happen at the route/layout boundary. Session cookies are encrypted JWTs; the server re-resolves the membership row per request so a revoked role takes effect immediately. No SSO at pilot; OIDC/SAML adapter is the documented path.
- **Transport and API:** CSRF origin verification and a per-user sliding-window rate limit on every state-changing route, authentication/role/ownership/tenancy checks on every session, upload, evidence and admin route, and one `{ ok, code, error }` contract; SSE endpoints authorise the Session owner. All built (#25) and covered by `npm run test:security`.
- **Files:** MIME and size validation, malware scan before use, object storage encryption at rest, short-lived signed URLs.
- **Keys:** rotate the exposed legacy `LLM_API_KEY` before pilot; no secrets in logs. Queued judge payloads are persisted without the provider credential (the worker rehydrates it from its own environment), and the queue test proves it.
- **Retention:** the internal pilot retains all data indefinitely (ADR-0018). A documented policy plus per-Organization and per-employee deletion and object lifecycle rules are a Phase 5 exit condition, required before any external customer's employee data is stored.

---

## 14. Runbook and operations

**Host development (works today):**

```bash
npm install
docker compose -f infra/compose.yml up -d postgres   # Postgres 16: pfe_dev + pfe_test
cp .env.example .env.local                           # DATABASE_URL, AUTH_SECRET, AUTH_URL (LLM_API_KEY only for live agent calls)
npm run db:migrate                                   # versioned Drizzle migrations (repeatable deploy step)
npm run seed                                         # rebuilds the demo through the engine from committed recordings — offline and free
npm run dev                                          # http://127.0.0.1:3100
npm run worker                                       # second terminal: queue consumer + asynchronous judge application, health on :3101
curl http://127.0.0.1:3100/api/health                 # 200 {"status":"ok","database":"up"}
curl http://127.0.0.1:3101/health                     # 200 {"status":"ok","worker":"up"}
```

Windows: PowerShell `Copy-Item .env.example .env.local`; cmd `copy .env.example .env.local`. `npm run doctor` checks Node, env, Postgres configuration/connectivity, the seeded Postgres dataset, fixtures, Python, developer material and the judge worker. `npm run db:migrate` is required once per database and after pulling a migration; boot refuses to start without a valid `DATABASE_URL`. The seed is scoped to the demo Organization and is safe to re-run.

**Container stack (the pilot shape):**

```bash
docker compose -f infra/compose.yml up -d --build   # postgres + migrate (one-shot) + web + worker
curl http://127.0.0.1:3100/api/health                # web readiness
curl http://127.0.0.1:3101/health                    # worker readiness
# Sign in at http://127.0.0.1:3100/login with the seeded demo admin
# (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD, default admin@northstar-demo.com / northstar-admin).
# Admin → Employees creates employee accounts and shows the one-time invite link.
```

**Offline acceptance stack (G5, no provider key):**

```bash
PFE_PROVIDER_MODE=fixture AUTH_SECRET=<secret> \
  docker compose -f infra/compose.yml up -d --build
docker compose -f infra/compose.yml --profile demo run --rm seed   # rebuild the offline demo dataset
npm run test:e2e:install                                         # once: Chromium
npm run test:e2e                                                 # the acceptance journey
```

See [docs/deployment.md](docs/deployment.md) for secrets, migrations, health checks, worker scaling and graceful shutdown.

Operational procedures as they are built: replay a dead-lettered judge job (`npm run judge:replay -- --job <id>`, add `--now` to run it from the recorded payload; a replayed job for an already-judged Session is a no-op); rebuild Session projections from the Event log (`rebuildSessionProjections`, covered by G3); re-run validation after a harness or model change; regenerate fixtures after developer material changes (`npm run fixtures:generate`, real calls, then re-seed); rotate model keys via the secret store. The `web` process owns a lazily started producer-side pg-boss client for transactional judge enqueue and drains it on shutdown; the `worker` process consumes and applies results. Still planned: a CLI wrapper for the projection rebuild and `usage`-event reconciliation against provider billing.

---

## 15. Tests and quality gates

- **G1 unit baseline:** `npm run test:scoring` (39), `npm run test:questions` (16) — unchanged by the port.
- **G2 fixture parity:** the legacy oracle is **frozen** at `data/parity/oracle.json` — 12 attempt fixtures (Dimension Scores, Weighted Totals, bands, field values and order, warnings), 2 validation fixtures (pass/fail plus per-case outcomes), 2 explicit warning cases (missing judgement and pipeline-warning ordering) and 9 explicit Repeat Count cases (median/majority/mean semantics, including Python's round-half-to-even); `data/parity/multiple-choice-cases.json` freezes 10 Multiple Choice answer-key cases. `npm run test:parity` reproduces both byte-for-byte with no network, key, database or Python; regenerate deliberately with `npm run parity:generate`. **The engine now replays the committed G2 evidence** — `npm run test:engine-parity` runs the 12 Attempt fixtures through real Session/Turn/finish + recorded judge application, both Validation fixtures through the engine's field-scoring path, both warning-order scoring edges, and all 9 Repeat Count cases through the engine aggregation, matching the oracle byte-for-byte with no provider key, network or Python. See [docs/testing.md](docs/testing.md).
- **Persistence foundation:** `npm run test:config` proves typed boot configuration offline; `npm run test:db` resets a `_test` Postgres database, applies the migrations twice, exercises schema types/checks/cascades and asserts `GET /api/health` reports the database up; `npm run test:boot` starts the real production server, waits for a healthy `/api/health`, and proves an invalid `DATABASE_URL` aborts boot.
- **Conversation surface reducer:** `npm run test:transcript` (pure, no browser/database) proves idempotent Event application, the derived active path and branch movement, streaming lifecycle, guardrail notices, reconnect/replay state, Submission draft and terminal close.
- **Attempt Policy:** `npm run test:policy` (real Postgres) proves the admin-editable policy and its config-hash exclusion, maxAttempts enforcement (with abandoned/open Sessions consuming nothing), per-Attempt policy snapshots with immutable stored scores, the first/latest/highest/average Final Score derivation, and that Conversation Attempts stay unscored with no Final Score.
- **Submission panel rules:** `npm run test:submission` (pure) proves the shared declared-answer predicate (trimmed text or at least one Artifact), the ordered finish blocker (declare an answer, then record a Turn), attach/remove/replace de-duplication, and the editable-draft copy; `test:storage` covers the HTTP revision round trip including remove-and-re-attach and the file-only finish.
- **Pilot dashboard analytics:** `npm run test:analytics` (real Postgres over the offline seed) proves the 58 scored / 8 awaiting split, Conversation Attempts excluded from bands, histograms, Final Scores and dimension averages, the derived per-Question Final Score bands and token usage, the not-ready Question appearing with zero Attempts, and Preview Sessions changing no analytic.
- **Artifact pipeline:** `npm run test:storage` (real Postgres; memory storage, deterministic scanner, local S3 and clamd stubs) proves upload validation kinds/size/count with machine-readable codes, background scan outcomes (clean/infected/error, fail closed), content addressing and deduplication, the S3 SigV4 adapter and credentials never appearing in URLs, signed download URLs (valid/tampered/expired), the HTTP 401/403 boundary, Submission artifact validation, a file-only Submission finishing, the stored evidence, and the Artifact projection rebuild.
- **Persistence port:** `npm run test:persistence` proves the demo seed rebuilds 4 Functions, 66 Employees, 5 Questions, 3 Validations and 66 Attempts (58 scored + 8 unscored Conversation Attempts) offline from committed fixtures, that every Attempt is a real engine Session with a verifiable Event log and every Validation is a settled pipeline run, that each seeded Conversation Attempt carries its Submission in the frozen evidence, that re-running it does not duplicate data, that dashboard/Question-log/readiness reads resolve from Postgres, that another Organization's data is invisible and unwritable, and that no `node:sqlite` import remains.
- **Queue and logging:** `npm run test:queue` runs the real pg-boss client against `_test` Postgres and proves enqueue → consume → complete, retry with backoff → success, retry exhaustion → dead letter with the payload visible, and that structured log lines are JSON with credential-shaped fields redacted. The worker process exposes `GET /health` and shuts down gracefully on `SIGTERM`.
- **Provider contract:** `npm run test:provider` drives the adapter against a local OpenAI-compatible stub and covers streaming/usage, tool loop and step cap, 429/5xx retry, timeout, terminal failure and fixture record/replay.
- **Auth and tenancy seam:** `npm run test:auth` invokes the real route handlers in-process with a real signed Auth.js cookie and proves seeded-admin login, invite creation/exchange (single-use, weak-password rejection), `401` on every protected route, `403` for employee role denials, session-derived Organization scope with cross-tenant `404`s, tampered-cookie rejection and the public health probe.
- **Session Engine:** `npm run test:engine` (real Postgres, scripted clock) proves Session start/read/turn/finish through the engine and the authenticated `/api/sessions` endpoints, the append-only hash chain and tamper evidence, G3 projection rebuild from zero (including judged Open-Ended Sessions), Multiple Choice parity against the frozen cases, Open-Ended async judging (N agent runs, `scoring` Attempt, same-transaction dispatch, `judging_started` before the result, rubric-snapshot scoring, judge application, idempotency, terminal failure, stale-scoring sweep, rollback of a failed dispatch, expiry with Turns), explicit finish/expiry/abandonment, one active Session per employee per Question, Preview Sessions never becoming Attempts or analytics, an unauthorised read never expiring a colleague's Session, evidence-preserving Question deletion, and not-ready/Function/tenancy refusals.
- **Evidence Plate:** `npm run test:evidence` (real Postgres, no provider key, network or Python) proves the frozen Conversation evidence shape (active path, per-Turn tokens/latency/model, tool calls, Artifacts, guardrail verdicts, Submission, provenance), the scored Attempt's dimension/field/answer-key evidence, artifact download signing, blocked guardrail verdicts, Preview Sessions deriving the same evidence without becoming Attempts, the admin register's Attempt/Preview separation and abandoned-work exclusion, and the employee-own/admin-Organization read authorisation.
- **Conversation engine and SSE:** `npm run test:conversation` (real Postgres, scripted clock, injected Agent Under Test, one-exchange provider fixture for the HTTP boundary) proves the seeded Conversation's material/readiness, branching edit/regenerate with retained displaced Turns, capability gating, client-request-id idempotency, Turn/token/output caps with recorded verdicts, Submission revisions and the Submission-less finish refusal, the unscored evidence Attempt, expiry/abandonment semantics, Preview Sessions, the SSE sequence ids/resume/terminal close, the HTTP 401/403 boundary and G3 rebuild of the Conversation projection.
- **Queued Ready/Validation:** `npm run test:validation` (real Postgres + real pg-boss, offline) proves Ready is derived per type with the exact reason, config/material/harness/model changes invalidate the certificate, the Config View trigger returns 202 with a `queued` run and conflicts on a second trigger, the worker settles `passed`/`failed` with per-case results and all four hashes, a terminally failing run is recorded `failed` with its error, a lost/timed-out run is reconciled by the stale sweep, and archiving stops new Sessions without destroying evidence.
- CI runs all of the above (including `test:conversation`, `test:storage`, `test:submission` and `test:analytics`) against a Postgres service container, alongside `npm run typecheck`, `npm run lint`, the production build and `G1`/`G2`, plus a container image build job.
- **Operator console read models:** `npm run test:operator-console` (real Postgres) proves the deployment flag is off by default, the Platform record reports secrets only as configured/not configured, the Configuration Register shows one row per Question with effective model, budgets, Test Case count, readiness, certificate and Reference Score, filters by Function/readiness, and never leaks another tenant's Question; `test:security` covers the register/Platform/config routes' auth, CSRF, rate limit, role and cross-tenant 404 contract.
- **Database-backed configuration:** `npm run test:configuration` (real Postgres) proves the seed migrates into version 1 with the Demo seed actor, the runtime resolves harness/Test Cases/Reference Conversation from the database, an instrument save appends a version with the acting Admin and drops Ready, a display-only save does neither, unapproved models/unknown template variables/Open-Ended harness prompts are rejected, a type change clears incompatible configuration, a new Question can be configured and given a Reference Answer with no developer directory, rollback appends a new version and requires revalidation, and the HTTP workbench routes enforce the flag/role/scope.
- **G3 projection rebuild:** drop the projections, rebuild from events, identical state. **Built for Multiple Choice, judged Open-Ended and Conversation Sessions** — `npm run test:engine` and `npm run test:engine-parity` drop the whole projection (including the `sessions` row itself; the Event log has no foreign key to it, and judging evidence is replayed from `judging_completed`), replay the verified hash chain and assert byte-identical state; they also prove a tampered log refuses to rebuild and that a rebuild never appends or removes Events.
- **G4 isolation:** `test:auth` proves login/invites/route-level tenancy and `test:security` proves CSRF (including Sec-Fetch-Site and host-origin cases and the invite Server Action), per-user rate limiting, roles, ownership, cross-tenant 404s and evidence read authorisation on every route with the error contract — both in CI.
- **G5 acceptance:** `npm run test:e2e` runs one Playwright journey (`e2e/pilot.spec.ts`) against the compose stack with `PFE_PROVIDER_MODE=fixture` — no provider key, network or token spend. It covers admin login and a persisted Preview Run, a config edit in the workbench dropping Ready, a rollback to the previous configuration (still requiring revalidation), the `Save & validate` replay restoring Ready, an admin creating and configuring a new Question with no developer directory and validating it, the employee taking that created Question, employee invite/login, the Ready list, a not-Ready Question being unavailable, a branching Conversation with streamed replies, an attachment upload, a text-plus-files Submission, the awaiting-assessment Attempt and the admin evidence view. The harness and replay requests resolve committed exchanges in `data/provider-fixtures/acceptance.json`; `npm run test:acceptance-fixtures` proves offline that every journey Turn still resolves, and `npm run fixtures:acceptance` re-records deterministically. The G5 job in CI boots the stack in fixture mode, seeds the offline demo with `docker compose --profile demo run --rm seed`, runs the journey and uploads failure traces.
- **G6 no legacy path:** `scripts/guard-legacy.ts` scans `src/` and `workers/` (and the deleted paths) for the legacy evaluate route, interactive runner, protocol v1, `node:sqlite` and the legacy evaluation module; `prebuild`, `pretypecheck` and `prelint` run it, so `npm run build`, `npm run typecheck` and `npm run lint` all fail on reintroduction, and CI runs it as the G6 gate. `npm run test:legacy` proves the guard passes on the cut-over tree and catches each reintroduction. Typecheck, lint and build green.
- **G7 file pipeline:** `npm run test:materials` (Materials, Question Assets, signed downloads and Session pinning), `npm run test:files` (Files In/Images In Turn inputs, extraction, vision, forwarding, evidence and G3) and `npm run test:tools` (Files Out builders and the bounded Tool loop) run offline against real Postgres and a local provider stub; all three join the G4 `test:security` route contract where they add routes.
- **G8 Skills:** `npm run test:skills` proves the repository-defined package registry and content hash, the per-Question whitelist and the `SKILL_EXECUTION_ENABLED` flag (save, start and in-flight pinning), the recorded `skill_invoked`/`tool_call`/`tool_result` Events, the Turn projection, G3 rebuild, frozen evidence and failure-as-result, offline against a local OpenAI-compatible stub.

CI runs G1–G6 plus the G7 file suites and G8 Skills on every PR — G5 in its own fixture-mode compose-stack job. `test:judge` covers the protocol v2 worker and the queue offline (real Python, local stub, `_test` Postgres).

---

## 16. Migration

Six phases, each with exit criteria and gates: 0 design lockdown (done), 1 foundations (done: Postgres runtime, persistence port with Organization scoping, demo seed, containerised web + worker, pg-boss queue, structured logging, health checks, provider adapter, CI baseline, Auth.js login/tenancy/roles and object storage), 2 engine core and parity (done: Session Engine spine, hash-chained Event log, projections + G3 rebuild, Multiple Choice, Open-Ended with async judging, Repeat Count, queued Ready/Validation and the #15 strangler cutover with the G6 build guard), 3 Conversation MVP (pilot cut: object storage + upload/scan/signed downloads landed (#18), Conversation engine/branching/SSE/Submission/unscored evidence landed (#16), chat surface (#17), authoring/read-only material/replay expectations/preview allowance (#20), Attempt Policy/Final Score (#21), the Submission panel (#19), pilot dashboard analytics (#23) and the Evidence Plate with admin evidence views (#22); the Employee View (#24) and G4 hardening (#25) landed, and G5 acceptance plus the pilot-release documentation (#26) closed the phase; the operator console (#27, ADRs 0024–0027) then moved configuration into the database and the console without changing the employee path), 4 files and tools, 5 skills and hardening, 6 Conversation assessment (later). Cutover is a strangler release per phase: build beside, pass gates, swap and delete the legacy path in the same release. No production data exists; the demo database is re-seeded from committed fixtures, so there is no data migration. See [docs/implementation-plan.md](docs/implementation-plan.md).

---

## 17. Known limitations and deliberate deferrals

- **Conversation scoring is designed, not built (ADR-0036).** The instrument is configuration-driven: admin-authored rubric fields over the five existing dimensions (Submission as Output Scoring, Active-Path Turn inputs as Prompt Scoring, the three computed dimensions), conversation judge protocol v3, and a Validation that judges the Reference Conversation replay and records a Reference Score baseline (never a threshold gate). The whole-tree question is resolved: the Active Path plus the declared Submission are assessed. The evidence contract is frozen, so the phase needs no schema migration beyond two nullable `rubric_fields` authoring columns. Full design: [docs/conversation-scoring-rubric.md](docs/conversation-scoring-rubric.md).
- **Same model generates and judges** for Open-Ended Prompt (self-grading bias); separating the judge model re-baselines validation and is post-pilot.
- **Open-Ended results are asynchronous.** Finishing returns a `scoring` state; the result appears when the worker's judge job lands (target under 15 s). The worker process must be running. A terminal judge failure is recorded on the Attempt, and a worker-side stale-scoring sweep fails Sessions whose job was lost or hard-killed, so nothing stays silently in `scoring`. Validation is queued too: the Config View polls the run row and shows queued/running, and a terminally failing run is recorded `failed` with its error.
- **Retention is deferred** and the pilot must stay internal (ADR-0018). There is no Artifact deletion endpoint; removing a file from a Submission only edits the Submission, and uploads cannot be purged.
- **Artifact storage defaults are not production settings.** `OBJECT_STORAGE=memory` loses uploads on restart and `MALWARE_SCANNER=deterministic` implements only the EICAR test signature. A deployment must set `OBJECT_STORAGE=s3` and `MALWARE_SCANNER=clamav`; the app-signed download URL is a short-lived capability, not an access-control replacement.
- **No sandbox or code execution**; files out are documents from deterministic builders (ADR-0016).
- **Operator console scope:** the console is a deployment flag (off unless `OPERATOR_CONSOLE_ENABLED` is set), the model choice is limited to `APPROVED_AGENT_MODELS`, the certificate aside stacks below the form on narrow screens instead of becoming a disclosure, and Product values are not editable from the Platform record.
- **No custom-judge authoring UI**, no editing of Platform values in the app, and no per-Organization operator capability: the deployment flag is the seam for that.
- **No gateway, budget caps or threshold alerts.** Skills, blocking screening and cost reporting are built (ADR-0033/0034/0035), but there is no LiteLLM-style gateway and no enforcement on spend: `/admin/cost` reports only. Screening defaults **off per Question**; a deployment enables it on the Conversation Questions it guards. Multi-currency catalogs report only one currency (other rows are excluded and named).
- **No SSO, no per-customer deployment, no data residency, no Test/cohort entity.**
- **No branch-navigation UI**; the Turn tree is preserved and the active path is exposed, and the chat surface shows the active path with edit/regenerate controls, but displaced Turns are not navigable. The Submission panel is built (#19).
- **The Conversation chat surface streams at Event granularity.** The reply lands when `model_response` is recorded; token deltas are not persisted as Events (ADR-0020/0022), so the surface shows a progress bar rather than live tokens.
- **Attempt Policy is enforced, derived and surfaced on the dashboard** (#23). The Employee View (#24) consumes the same derived rows for its per-Question Final Score.
- **Conversation validation is fixture-seeded offline.** The seed's Conversation certificate comes from `data/fixtures/conversation-replays.json`, a committed recorded-shape replay fixture (no live model call), and must be regenerated against a live provider before the pilot release, like the Open-Ended fixtures. Live validation uses the provider through the queued validation worker.
- **SSE is Event-granular.** The stream tails the Event log; per-token deltas are not persisted as Events, so a reply appears when its `model_response` lands. Per-token streaming can be added at the chat surface without changing the frame contract.
- **The Employee workspace is built (#24).** `/employee` lists only the Ready Questions for the employee's Function with finished-attempt counts, remaining attempts under the Attempt Policy, the derived Final Score and Start/Resume, then the employee's own Attempts read-only linking to the shared `/evidence/<Session id>` record (own-record access enforced); `/employee/questions/<key>` takes or resumes a Session on the shared Examinee View, with `ExamineeRunner`/`ConversationRunner` resuming the live Session (and the Conversation Event stream from its watermark) instead of duplicating it; a reload that lands between the single Turn and Finish finishes the stored Turn rather than stranding it, and a live Session on a Question that has dropped out of Ready is listed resume-only so revalidation or a deployment cannot strand work. The read model in `src/lib/employee-workspace.ts` lazily expires due Sessions on read, so a closed tab cannot block a fresh start; `npm run test:workspace` covers the list, attempt arithmetic, start/resume, attempt-limit refusal and the expiry rules. The admin evidence register and plate are built (#22), and CSRF, per-user rate limiting and the route-by-route isolation suite are built (#25).
- **CSRF, rate limiting and the error contract are built (#25).** Every state-changing route verifies the request origin (`Sec-Fetch-Site`/`Origin` against `AUTH_URL`/`APP_BASE_URL`) and passes a per-user sliding window (default 60/60 s); the limiter is process-local, so a multi-replica deployment needs a shared store before the limit is global. Cross-tenant records are 404, roles and ownership are checked at the route boundary, and every failure is `{ ok, code, error }`. The legacy evaluate path is deleted.

---

## 18. Sharp edges

- **Screening is recorded policy, not invisible enforcement.** The deterministic rules always block when screening is enabled (a match is treated as certain), and the classifier action/threshold govern the classifier layer only. A blocked Turn records the verdict, consumes no Attempt and leaves the Session resumable; an outage must stay `unavailable` so it is never mistaken for a detection. The policy is excluded from the configuration/material hashes and resolved from `questions.screening_policy`, snapshotted on the Session: do not fold it into `computeConfigHash` or read it live for an in-flight Session. The fixture-mode classifier is a deterministic rules stand-in, like the recorded Conversation certificate.
- **Cost is snapshotted, never recomputed.** `usage_records` rows are immutable in their cost/token/price fields and carry the catalog price in force at the moment; provider-reported cost wins. The only later write is `attempt_id`, filled when the Attempt is created. Do not recompute stored cost from current prices, do not move usage rows inside the Session/Turn FK graph (a G3 rebuild must not delete cost evidence), and do not add caps/alerts/gateway to the dashboards — reporting only. Judge usage lands asynchronously on judge completion, so an Attempt's cost is final only after judging.
- **Artifacts are scan-before-record and fail closed.** Never write an Artifact row or `artifact_added` Event before the scanner returns `clean`; never treat a scanner error as a pass. Identical bytes are content-addressed and deduplicated per Session, but the same bytes in another Session are a new Artifact row sharing one storage object — keep the per-Session uniqueness index.
- **Download URLs are app-signed capabilities.** The HMAC covers Artifact id, Organization and expiry and the app streams the object; do not switch to S3 presigned URLs (they expose the bucket endpoint) and do not log the signature/secret. Rotating `ARTIFACT_URL_SECRET`/`AUTH_SECRET` invalidates outstanding links.
- **The client transcript reducer is the view authority.** It applies Events idempotently by sequence and derives the active path exactly as the server does; do not compute transcript state ad hoc in components, and never fast-forward the Event watermark from a POST response (the stream owns it).
- **Admin preview may start a structurally valid not-Ready Conversation.** Employees still require the full Ready gate; do not relax `startSession` for examinee starts, and do not allow preview when the material gate itself fails.
- **Attempt Policy is excluded from the config hash on purpose.** Do not fold `maxAttempts`/`attemptAggregation` into `computeConfigHash`: a policy change must not invalidate the stored Validation. Policy is snapshotted on each Attempt; stored Attempt scores/results are never rewritten. A finish creates the Attempt (and therefore consumes an attempt) even when it is unscored.
- **The Conversation active path is derived, not stored.** Newest root / newest child wins at every level; editing a displaced Turn replays that Turn's own parent chain. Do not add an `active_child_id` column; a rebuild must stay deterministic from `turns.parent_turn_id` + `seq` (ADR-0020).
- **An append must hang under the active leaf at insert time.** If another request recorded a Turn while the model was generating, the engine returns `409 TURN_CONFLICT`; do not fall back to silently branching. The check is inside the Session-lock transaction, after the idempotency lookup.
- **Turn submission is idempotent only with a client request id.** The partial unique index on `(session_id, client_request_id)` is the safety net; a duplicate before the model call returns the Session, and unique-race losers return it too. Do not add a second idempotency path.
- **Conversation finish never creates an Attempt without a Submission.** Explicit finish returns `SUBMISSION_REQUIRED`; expiry with Turns but no Submission abandons the Session. Keep the two rules together or the pilot will store unattributable evidence.
- **The SSE frame contract is frozen**: `id` = Event `seq`, `event` = Event kind, resume from `?after=`/`Last-Event-ID`. It must close on a terminal status or clients will poll forever. The endpoint works across web instances because it tails Postgres, not an in-memory bus.
- **Capabilities are operator/Admin-owned configuration.** They are parsed/normalised by `parseQuestionBody`, stored in `questions.capabilities`, folded into the config hash and snapshotted on the Session (in the rubric snapshot) like the rubric: a mid-flight config change returns the Question to Not Ready but does not retroactively change an in-progress Session's interaction rules. Do not read live capabilities for turn handling. `branching`, `filesOut`, `filesIn` and `imagesIn` have interaction enforcement points (Files Out through the bounded Tool loop and the catalog Model's declared tools, ADR-0032; Files In/Images In through the Turn-input upload and request build, ADR-0031); the catalog rejects a saved Capability the selected Model cannot support (Images In needs vision, Files Out/Skills need tools — ADR-0030); `FILE_CAPABILITIES_ENABLED` gates the file Material and Turn-input upload paths (ADR-0028, ADR-0031). Skills remain developer-defined packages whitelisted by an operator, never code entered through the web (Phase 5, #36).
- **Per-Type guardrail chain.** `guardrailChainFor(question)` adds the session-token cap only for Conversation; Multiple Choice and Open-Ended Sessions must keep their frozen Event log (the session token verdicts would otherwise change historical evidence).
- **Async Open-Ended results.** Finishing no longer returns a score immediately; the UI must show a `scoring` state and tolerate a failed/timed-out job. Do not reintroduce a synchronous judge call.
- **The legacy `preview: true` flag** was hard-coded and even appears inside seeded `result_json`; it is not a discriminator. The new model uses Session `origin`.
- **Legacy question writes had no transaction boundary** and refresh `config_hash` as a side effect; the new engine writes event plus projections in one transaction. Do not port the side-effect pattern.
- **Missing judgements renormalise weights**; a judge that fails to return a requested field inflates the score rather than failing. The protocol v2 client validates one judged entry per output and records a warning for every missing requested field; the engine must decide whether to warn or fail the job.
- **Model drift is real.** Providers can change the model behind an id. Each Validation stores the model string it requested plus the provider-reported string per case, Ready drops when the requested model string changes, and every Session snapshots the model id it runs. Provider-side drift behind an unchanged id is visible in the stored evidence; gating it automatically needs a live probe, which the pilot does not do.
- **Fixture parity is the safety net, not the unit tests.** The 39/16 tests cover pure functions; they cannot catch a moved end-to-end behaviour.
- **Event-log writes are on the request path.** Keep the transaction small, index `(session_id, seq)`, and never serialise a large projection rebuild inside a request.
- **The Event log is the root of the projection graph.** `events.session_id` deliberately has no foreign key to `sessions`, so the Session/Turn/Attempt projections can be dropped and rebuilt from zero; deleting a Question with recorded Sessions is refused unless forced, and the forced path is the only place that deletes Events explicitly. Do not add a cascading FK or a silent delete path.
- **Queue jobs must be idempotent** keyed by Session/Turn and retried with backoff; a duplicate judge result must not double-write a score.
- **The offline demo depends on committed fixtures**, not on a mock fallback (the legacy ADR claimed a fallback that never existed). The provider's fixture mode is the recorded-replay seam for the engine; the demo seed injects the committed recordings as engine agent/judge seams, so every Attempt is a real Session and every Validation runs the real pipeline.
- **Windows Python handling** lives only in the judge worker client (`src/lib/judge/worker.ts`, `PYTHON_BIN` override). The worker runs in a container in deployment; do not add another Python entrypoint.
- **Tenancy is enforced in the repository, not the route.** Every repository function takes an `organizationId`; requests derive it from the Auth.js session (`src/lib/auth/session.ts` / `server.ts`), never from the caller. `src/lib/tenancy.ts` is CLI/seed-only. Do not add route-level unscoped queries, and do not import the demo resolver into a route handler.
- **The seed is scoped, not global.** It deletes and rebuilds only the demo Organization's rows; another Organization's data survives a re-seed.
- **Queue jobs must be idempotent and dead-lettered, not silently dropped.** The worker owns pg-boss consumption; the judge queue (`judge.run`, `stately` policy per Session/Turn singleton key) dead-letters poison jobs with the whole protocol v2 payload, and `npm run judge:replay -- --job <id>` re-runs them.
- **There is no legacy evaluate path.** `/api/evaluate`, `evaluateQuestion`, the Python interactive runner, protocol v1, SQLite and local-disk artifacts are gone; the G6 guard (`prebuild` + CI) fails the build if any reappears. New Question Types go through the strategy registry in `src/lib/engine/strategies/`, and Validation is the queued `validation.run` job (#14) — the validation route must never call Python or the provider synchronously.
- **Judge `judging_started` is written when the worker starts the job** (`beginJudging`), not when the result lands, so the Event log shows judging in progress. `judging_completed` is appended by `applyJudgeOutcome`/`applyJudgeFailure`.
- **Stale scoring is swept.** The worker periodically fails Sessions still `judge_status = pending` past twice the judge timeout (`sweepStaleJudging`); this covers jobs hard-killed by the queue timeout or a worker restart, where the handler's catch cannot run.
- **Judge dispatch is transactional.** `finishSession` inserts the `scoring` Attempt, updates the Session, appends `session_finished` and publishes the pg-boss job through the pg-boss `db` option so they commit or roll back together. Do not move the enqueue outside the transaction or add a second enqueue path; the web process lazily owns a producer queue client (`src/lib/queue/client.ts`) for exactly this. **Validation dispatch follows the same rule** (`sendValidationJobInTransaction`): the `queued` run row and its job commit together, so a crash cannot leave a run row without a consumer.
- **Stale validation runs are swept.** A validation job that is hard-killed at its expiry never reaches the handler's catch. The worker fails runs still `queued`/`running` past twice `VALIDATION_EXPIRE_SECONDS` (`failStaleValidations`), so the Question shows a timeout instead of blocking every retrigger with `VALIDATION_IN_FLIGHT`.
- **Queue payloads never contain the provider credential.** `sendJudgeJob*` sanitises `request.llm.apiKey`; the worker and replay tool rehydrate it from their environment. Keep it that way — the payload is persisted and dead-lettered as evidence.
- **A judge application is idempotent.** `applyJudgeOutcome`/`applyJudgeFailure` no-op unless the Session is `judge_status = pending`; a retried or replayed job must never double-score or overwrite a terminal failure.
- **The provider adapter is the engine/worker boundary.** Requests start Sessions and judging is queued; no request runs the agent's judge or Python. Fixture mode must keep the demo and tests free and offline.
- **The provider adapter is deliberately hand-written on `fetch` (ADR-0019), not the AI SDK core.** Do not add a second provider stack beside `src/lib/provider/`; extend the existing adapter and its contract tests instead.
- **The web container runs `scripts/web.ts`, not `next start` directly.** It owns the structured lifecycle logs and the graceful shutdown/pool drain; `npm start` remains only for simple single-process deployments and the boot smoke test.

---

## 19. Next steps

1. Phases 1–3 are complete and the pilot cut is landed: the G5 acceptance journey over the fixture-mode stack, all gates G1–G6 wired into CI and the pilot-release documentation (including the internal-only retention statement) shipped in #26.
2. Phase 4 is complete and Phase 5 has started: the P0 documentation truth pass (#30), Provider/Model catalog (#31, ADR-0030), document extraction port (#32, ADR-0029), Materials/Question Assets with Session pinning (#34, ADR-0028), Files Out with deterministic builders (#33, ADR-0032), Files In/Images In with Turn-input Artifacts (#35, ADR-0031), the Skill registry/whitelist/recorded invocations (#36, ADR-0035), blocking fail-closed screening (#37, ADR-0033) and usage/cost visibility (#38, ADR-0034) are built. The remaining Phase 5 item is retention and deletion (deferred, ADR-0018). Conversation assessment is Phase 6: designed in ADR-0036 and [docs/conversation-scoring-rubric.md](docs/conversation-scoring-rubric.md) as a configuration-driven instrument (protocol v3, Reference Score baseline, no threshold gate), not built; the frozen evidence contract needs no schema migration for it beyond two nullable `rubric_fields` authoring columns.
3. G1–G9 are green in CI; G7 (`test:materials`, `test:files`, `test:tools`), G8 (`test:skills`) and G9 (`test:screening`) join them, alongside `test:cost`, `test:conversation`, `test:storage`, `test:config`/`test:provider` and `test:extraction`. `npm run load:cost` is the manual fixture-mode load/cost run. Scaling beyond one web replica should not be planned until that run has been executed against the deployment's own catalog prices.
4. Rotate the exposed model key before any live pilot use.
5. Retention and deletion remain deferred under ADR-0018: retention hooks are explicitly **not** implemented by the Phase 4 file slices, the pilot stays internal only, and a retention/deletion policy remains a Phase 5 exit condition before any external customer data.

---

6. Post-Phase-5 operator batch landed (#40–#42, #46–#48): the Conversation system prompt now has one pure template-variable contract shared by save validation, the Ready gate, the workbench preview and the runtime harness, and it exposes a per-Material `{{material_N}}` identifier for every item disclosed in the Agent's context (authored position, so later items keep their names when an earlier one leaves the context); the workbench labels each Material row with its identifier, inserts identifiers at the cursor, previews the rendered prompt and flags an unavailable reference before save. Three deterministic sample Skill packages are registered read-only: `table-analysis` (summary/group-by/top-N/compare over JSON rows), `business-dates` (working-day offsets and counts, week/month/quarter/year boundaries on UTC dates with holidays) and `data-extraction` (CSV/JSON parsing, bounded regex extraction and Markdown tables). The image-Material chain landed next (#43–#45): PNG/JPEG Question Assets with no extraction and preview/download channels; in-Agent-context images delivered natively on every model call from the pinned Assets (one leading user message of labelled data-URL parts, a `{{materials}}` note only, with the vision gate at save/Ready/start, the delivery decision recorded as addenda to ADR-0028 and ADR-0031, and the token-cost implication stated); and forwarding a downloadable image Material into a Turn by reference with provenance, no duplicated bytes and explicit refusals. Next: the governed-egress decision record (#49, human-owned) which blocks the Skill egress contract and web-research packages (#50–#52). Conversation assessment remains Phase 6 (ADR-0036), designed not built.

## 20. Reference index

| Topic | Where |
|---|---|
| Design of record | [docs/architecture-session-engine.md](docs/architecture-session-engine.md) |
| Phases, gates, status | [docs/implementation-plan.md](docs/implementation-plan.md) |
| Tests and gates | [docs/testing.md](docs/testing.md), `scripts/parity/`, `data/parity/oracle.json` |
| Postgres schema and migrations | `src/lib/db/schema.ts`, `drizzle/`, `src/lib/db/config.ts`, `src/lib/db/client.ts` |
| Organization-scoped repository and session-derived tenancy | `src/lib/repository.ts`, `src/lib/auth/`, `src/lib/tenancy.ts` (CLI/seed only) |
| Auth.js login, invites and roles | `src/auth.ts`, `src/lib/auth/`, `src/app/login/page.tsx`, `src/app/invite/`, `src/app/api/admin/employees/`, `scripts/test-auth.ts` |
| Demo seed (Postgres, offline) | `src/lib/seed.ts`, `src/lib/seed-content.ts`, `scripts/seed.ts` |
| Provider adapter and fixture mode | `src/lib/provider/`, `scripts/test-provider.ts` |
| Developer material, judge worker and judging queue | `questions/<key>/`, `workers/judge/`, `src/lib/developer-material.ts`, `src/lib/judge/`, `src/lib/queue/judge.ts`, `scripts/replay-judge.ts`, `scripts/test-judge.ts` |
| Queue, worker, logging | `src/lib/queue/`, `src/lib/logging.ts`, `scripts/worker.ts`, `scripts/test-queue.ts` |
| Queued Ready/Validation | `src/lib/readiness.ts`, `src/lib/validation.ts`, `src/lib/queue/validation.ts`, `src/app/api/questions/[key]/validate/route.ts`, `scripts/test-validation.ts` |
| Artifact storage, scanning and signed downloads | `src/lib/storage/`, `src/lib/scanner/`, `src/lib/artifact-validation.ts`, `src/app/api/sessions/[id]/artifacts/route.ts`, `src/app/api/artifacts/[id]/download/route.ts`, `scripts/test-storage.ts`, ADR-0021 |
| Conversation chat surface and transcript reducer | `src/components/examinee/ConversationRunner.tsx`, `src/lib/conversation-transcript.ts`, `scripts/test-transcript.ts` |
| Attempt Policy and Final Score | `src/lib/attempt-policy.ts`, `src/lib/repository.ts` (`countAttemptsForEmployee`, `listAttemptScoreFacts`), `scripts/test-attempt-policy.ts`, ADR-0023 |
| Conversation authoring and replay expectations | `src/components/config/ConfigEditor.tsx`, `HarnessProfilePanel.tsx`, `GoldenScriptPanel.tsx`, `ValidatePanel.tsx`, `validations.expectations_json`, ADR-0022 |
| Conversation engine, branching, Submission and SSE | `src/lib/engine/strategies/conversation.ts`, `src/lib/engine/conversation.ts`, `src/app/api/sessions/[id]/events/route.ts`, `src/app/api/sessions/[id]/submission/route.ts`, `questions/sales-northwind-client-brief/`, `scripts/test-conversation.ts`, ADR-0020 |
| Phase 2 cutover and G6 guard | `scripts/guard-legacy.ts`, `scripts/test-legacy-guard.ts`, `src/lib/fixture-replay.ts`, `src/lib/seed.ts` |
| Provider/Model catalog and capability enforcement | `src/lib/provider/catalog.ts`, `src/lib/platform-record.ts`, `docs/deployment.md`, `scripts/test-config.ts`, `scripts/test-provider.ts`, ADR-0030 |
| Document extraction port and fixtures | `src/lib/extraction/`, `data/extraction-fixtures/`, `scripts/generate-extraction-fixtures.ts`, `scripts/test-extraction.ts`, ADR-0029 |
| Materials, Question Assets and Session pinning | `src/lib/question-assets.ts`, `src/lib/material-items.ts`, `src/lib/question-configuration.ts`, `src/app/api/admin/questions/[key]/materials/assets/route.ts`, `src/app/api/question-assets/[id]/download/route.ts`, `src/components/config/MaterialsEditor.tsx`, `scripts/test-materials.ts`, ADR-0028 |
| Files Out Tool loop and document builders | `src/lib/tools/`, `src/lib/harness.ts`, `src/lib/engine/index.ts`, `src/lib/engine/strategies/conversation.ts`, `scripts/test-tools.ts`, ADR-0032 |
| Deployment (containers, secrets, health, scaling) | [docs/deployment.md](docs/deployment.md), `infra/Dockerfile`, `infra/compose.yml` |
| Local compose stack and CI | `infra/compose.yml`, `.github/workflows/ci.yml` |
| Vocabulary | [CONTEXT.md](CONTEXT.md) |
| Product truth | [PRODUCT.md](PRODUCT.md) |
| Visual system | [DESIGN.md](DESIGN.md) |
| Decisions 0008–0036 | [docs/adr/](docs/adr/), including ADR-0019 (fetch-based provider adapter), ADR-0020 (Conversation turn tree, SSE and unscored evidence), ADR-0028 (Material Items/assets/pinning), ADR-0029 (document extraction port), ADR-0030 (Provider/Model catalog), ADR-0031 (Files In/Images In and Turn-input Artifacts), ADR-0032 (Files Out Tool loop/builders), ADR-0033 (blocking fail-closed screening), ADR-0034 (Cost Snapshots and usage reports) and ADR-0035 (Skill packages and recorded Tool invocations) |
| Screening and cost visibility | `src/lib/screening/`, `src/lib/cost.ts`, `src/lib/cost-report.ts`, `src/app/admin/cost/page.tsx`, `src/app/api/admin/cost/route.ts`, `questions.screening_policy`, `usage_records`, `scripts/test-screening.ts`, `scripts/test-cost.ts`, `scripts/load-cost.ts`, ADR-0033/0034 |
| Developer material | [docs/pipeline-contract.md](docs/pipeline-contract.md) |
| Scoring engine | `src/lib/scoring.ts` (pure formulas), `src/lib/engine/open-ended-scoring.ts` (Open-Ended application + Repeat Count aggregation), `src/lib/engine/attempts.ts` |
| Fixture set and seed replay | `data/fixtures/fixtures.json`, `scripts/seed.ts`, `src/lib/fixtures.ts` |
| Persistence/queue/provider suites | `scripts/test-persistence.ts`, `scripts/test-queue.ts`, `scripts/test-provider.ts`, `scripts/test-validation.ts` |
| Legacy hand-off (pre-migration) | git history at commit `b4020ea` |
