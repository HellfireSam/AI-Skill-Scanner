# AI Skill Scanner

An enterprise platform for assessing employees' AI prompting fluency across business functions. Admins author per-Function Questions; employees take them in Sessions that may be single-turn or multi-turn; a shared engine records the evidence and scores single-turn work, with governed execution certificates over an operator-configured instrument.

**The pilot cut is landed.** The default `npm run seed` creates the **pilot bank** — exactly three Questions, one per Question Type (`it-json-incident-extraction` Multiple Choice Selection, `finance-vendor-invoice-audit` Single prompt, `operations-fix-prioritisation-evidence` Conversation) — and the explicit `npm run seed:full` restores the whole 19-Question demo catalogue. The Conversation instrument is the **fixed five-rubric model**: every Conversation Question carries five locked boolean Conversation rubrics plus its own authored Deliverable fields, with an optional per-Question guidance note per fixed rubric; the assessor receives context **per field** (protocol v5), a Conversation with no Deliverable field is Not Ready, and a legacy bank is grandfathered then reseeded ([ADR-0036 amendment](docs/adr/0036-conversation-assessment-instrument.md), [ADR-0057](docs/adr/0057-per-field-assessor-context-protocol-v5.md), [reseed policy](docs/conversation-instrument-reseed.md)). Materials are files, and text Materials convert or are replaced through the immutable-Asset lifecycle ([ADR-0058](docs/adr/0058-materials-as-files.md)). Deployment, migration and rollback order are in [docs/deployment-notes.md](docs/deployment-notes.md). Counts for both seed profiles and the retargeted G5 journey are in [docs/testing.md](docs/testing.md).

**Phase 4 is complete (#30–#35) and Phase 5 has started (#36).** The deployment now has a declarative **Provider/Model catalog** — Providers and Models with declared capabilities, context windows and pricing — resolved for the Agent Under Test, the judge and the fixture generator through one function, validated at boot and on every configuration save, and shown masked in the Platform record ([ADR-0030](docs/adr/0030-provider-model-catalog.md)). A local **document extraction port** turns PDF, DOCX, XLSX, CSV/TSV, TXT, Markdown and JSON uploads into Agent-usable text with extractor provenance, limits and an explicit needs-OCR failure ([ADR-0029](docs/adr/0029-document-extraction-port.md)). **Materials are now disclosed Material Items** — text or uploaded immutable **Question Assets**, each independently shown, downloadable and/or in the Agent's `{{materials}}` context, authored in the workbench and served through signed short-lived links ([ADR-0028](docs/adr/0028-material-items-assets-and-pinning.md)); Sessions pin the configuration version they started under, so an edit cannot change an in-flight conversation, and the duplicate Materials column is gone. An image (PNG/JPEG) Material Item is stored as the same immutable Asset with no extracted text: when disclosed in the Agent's context it is delivered natively as base64 image parts on every model call (the prompt carries only a note naming it), requires a vision-capable Model, and can be forwarded into a Turn by reference (#43–#45). **Files Out** lets the Agent call the built-in `create_document` Tool through the bounded Tool loop to produce deterministic DOCX/XLSX/CSV/Markdown deliverables, recorded as generated Artifacts with their Tool-call provenance ([ADR-0032](docs/adr/0032-files-out-tool-loop-and-builders.md)). **Files In and Images In** are enforced per Question: an examinee can attach a document or image to a Turn (or forward a downloadable Material by reference), a document reaches the Agent as extracted text, an image reaches a vision-capable Model as a native image part, and the Turn's input Artifacts are linked, evidenced and rebuildable ([ADR-0031](docs/adr/0031-file-capability-enforcement-and-turn-inputs.md), G7 `test:files`). A documentation truth pass (#30) reconciled the docs with the shipped operator console. **Skills** are developer-defined, versioned packages with deterministic Tools: an operator whitelists registered packages per Question, the Agent invokes them through the bounded Tool loop, and every invocation is recorded, projected and frozen in evidence ([ADR-0035](docs/adr/0035-skill-packages-and-tool-invocations.md), G8 `test:skills`). **Blocking, fail-closed screening** now inspects every examinee-originated Turn input and Material before the model call — deterministic high-confidence rules then an LLM classifier resolved through the Provider catalog — records each verdict, refuses a hostile Turn without consuming an Attempt and leaves the Session resumable, fails closed on a classifier outage, screens Material Items on save and Tool arguments before execution, and records advisory duplicate/padding signals at finish ([ADR-0033](docs/adr/0033-blocking-fail-closed-screening.md), G9 `test:screening`). **Usage and cost visibility** snapshots the catalog price on each immutable usage event (provider-reported cost wins), stores per-Turn and per-Attempt token/cost totals, and serves read-only dashboards by Question, Function, employee and day split by activity, with no caps, alerts or gateway ([ADR-0034](docs/adr/0034-cost-snapshots-and-usage-reports.md), `test:cost`; `npm run load:cost` is the manual fixture-mode load/cost run). **Governed network egress** is the exception to the no-network stance, and it is one auditable port: a Skill package declaring `network: true` receives only `src/lib/egress/`, which enforces HTTPS, URL/DNS/redirect/timeout/size/content-type rules and per-Turn/per-Session call budgets, replays committed fixture bundles offline, and records every external call as an `egress_call` Event and one immutable `egress` usage row ([ADR-0037](docs/adr/0037-governed-egress.md)), and the per-Question `EgressPolicy` adds an advisory relevance warning (never blocking) while the deterministic screening rules plus the Question's Screening Policy classifier refuse hostile third-party pages as failed Tool results (`test:egress`, #50–#54). The first networked package, `web-research`, offers `search_web` and `fetch_page` with citation guidance and an untrusted-data envelope.

**The operator console is built (tickets #27, ADRs 0024–0027).** Every per-Question setting now lives in the Admin View and the database rather than developer-owned files: the **Config View** is a four-tab workbench (Question, Scoring, Agent and Reference conversation on a Conversation; a Single prompt keeps the Reference Prompt label for its Test cases tab) with one `Save` / `Save & validate` action bar and an **execution certificate** fixed in the aside; every instrument save appends an immutable **configuration version** with its actor, and rollback appends a new version that requires revalidation. **Ready is an execution certificate**, not a full-marks oracle: Validation passes when the replay completes and every Rubric Field returns a judgement, and the Reference Answer's score is recorded per Test Case as a suggestive baseline with a drift flag. The runtime resolves the harness, Materials, Test Cases, Reference Answers and Reference Conversation from the database; the shared generic judging engine is the default, with an optional `questions/<key>/judge.py` override. A read-only cross-Question **Configuration Register** and a masked **Platform record** sit beside the workbench, all behind the `OPERATOR_CONSOLE_ENABLED` deployment flag. The seeded developer material migrates byte-identically into version 1, so the committed provider fixtures, the parity oracle and the G5 acceptance journey still replay offline.

**Design settled; Phase 2 cut over and the Phase 3 pilot cut complete.** The admin path now runs on **Postgres with Organization-scoped persistence**, the offline demo is seeded into Postgres from committed fixtures, the deployment skeleton (containerised `web` + `worker`, pg-boss queue, structured logs) is in place, and every route is protected by **self-hosted Auth.js login with Organization tenancy and roles**. The **Session Engine is now the live path for both existing Question Types**: Sessions, Turns, an append-only hash-chained Event log with rebuildable projections, guardrail verdicts, lifecycle rules and authenticated session endpoints. Multiple Choice Selection is scored synchronously (ticket #9), and Single prompt runs the Agent Under Test through the TypeScript provider adapter, creates a `scoring` Attempt, enqueues judging in the same transaction and applies the moved scoring math in the worker, with the Examinee View showing an explicit scoring state until the result lands (ticket #12). Python runs only behind the queue, never in a request. The legacy single-turn surface (`/api/evaluate`, the Python interactive runner, protocol v1, SQLite and local-disk artifacts) is deleted, and a build guard (G6) fails `npm run build`, `typecheck` and `lint` if it reappears (ticket #15); the offline demo now seeds every Attempt through the engine and every Validation through the validation pipeline. Ready and Validation run through the queue too (ticket #14): Ready is derived from the current configuration, developer material, Harness Profile version and model string, admin-triggered Validation runs as a worker job through the same harness and Judging Pipeline as live scoring, and any change to those inputs returns the Question to Not Ready with a reason. **The Phase 3 surfaces are built**: the examinee **Conversation chat surface** (ticket #17) is built as record-style transcript plates with a composer, always-available edit/regenerate controls, an explicit active-path indication, a timer, the Standard-harness stamp and guardrail limit messages, over a pure idempotent transcript reducer that reconnects from the last Event sequence. **Conversation authoring and readiness** (ticket #20) are built in the Config View: the admin authors the shell, **Materials**, desired answer, time limit and Capabilities (including branching), the Harness Profile and Golden Script are read-only with a replay action, the queued Golden Script replay certificate stores its declared expectations, and an admin can preview a structurally valid but not-Ready Conversation while employees stay gated. **Attempt Policy** (ticket #21) is built: `maxAttempts` 1–5 and first/latest/highest/average aggregation are admin-editable and excluded from the validation hash, only finished Attempts count, every Attempt snapshots the policy, and the Final Score is derived per employee per Question (surfaced in the dashboard's derived data) while a Conversation Question with no rubric fields keeps its Attempts unscored. **Artifacts are now uploaded, scanned and served safely (ticket #18)**: an `ObjectStorage` port with an in-memory adapter for the offline demo/tests and an S3-compatible SigV4 adapter for deployment, multipart uploads through the app server with type/size/count validation, a `MalwareScanner` port that scans before anything is recorded (deterministic offline, ClamAV in production, fail closed), content-addressed Artifacts with `artifact_added` Events, and short-lived app-signed download URLs that never expose bucket credentials. **The Conversation Question Type is now on the engine (ticket #16)**: N Turns form a tree with a single active root-to-leaf chain, branching (edit/regenerate) is always available since #181's always-on decision, historically a `branching` Capability, Turn submission is idempotent per client request id, an SSE endpoint streams the Event log with sequence ids and resumable reconnect, the Harness Profile Session token limit and output-character cap are enforced with recorded guardrail verdicts (there is no Turn cap; ADR-0043), the Submission is editable until finish, and finishing stores an **unscored Attempt** with the frozen evidence contract. The **Submission panel (#19)** is built on the same page as the chat surface: the examinee writes the deliverable, attaches files through the scanned Artifact pipeline, revises (every revision is an Event), removes or replaces attachments, and finishes into an unscored Attempt; the engine and the report share one declared-answer/finish-rule predicate, and the stored Submission is shown read-only as evidence for Attempts and Preview Sessions. The **pilot dashboard (#23)** now separates scored Attempts from **awaiting assessment**: it groups by Function with attempt counts, derived Final Scores, reports per-Question attempt counts and recorded Agent Under Test token usage, excludes Preview Sessions from every analytic, and the offline seed later includes 32 Conversation Attempts produced through the engine (8 pre-instrument and 24 scored once the Phase 6 instrument and the file-work wave are authored). The **Session report (#22)** is built as one shared read-only record for stored Attempts and Preview Sessions, linked from an admin per-Question Session register and from the employee's own Attempt history on the Employee home: it prints provenance (provider model id and the operational facts; the configuration hashes stay in the stored evidence, not in the copy, #167), the Conversation active path with per-Turn tokens/latency/model, tool calls, Artifacts with app-signed downloads, guardrail verdicts and the Submission; scored Attempts reuse the measurement certificate so dimension and rubric-field evidence explain the score, Previews are flagged and derived without inventing an Attempt, and the admin Session register separates Employee Attempts from Preview Sessions. The **Employee workspace (#24)** is built: the employee signs in, sees only the Ready Questions for their Function with finished-attempt counts, remaining attempts and derived Final Scores, starts or resumes a Session (one live Session per Question; refresh, reconnect and deployment resume from the last Event), takes Multiple Choice, Single prompt and Conversation Questions on the same Examinee View an admin previews, finishes within the Attempt Policy (including a clear attempt-limit refusal), and reads their own Attempts and evidence back — with pre-instrument Conversation Attempts shown as **No score** and a scored Conversation behind the not-calibrated label; a Zero-Turn expiry is abandoned without consuming an attempt, while expiry with Turns becomes an Attempt. **G4 hardening (#25) is built too**: every state-changing route passes a CSRF origin check (Origin/Sec-Fetch-Site against the addressed host or AUTH_URL/APP_BASE_URL) and a per-user sliding-window rate limit that returns `429 RATE_LIMITED` with `Retry-After`; authentication, role, ownership and Organization checks are proven route by route, cross-tenant records are 404 without leaking existence, and every error is `{ ok, code, error }` with a consistent code→status mapping — all covered by the G4 HTTP-boundary suite (`npm run test:security`) in CI. **G5 acceptance and the pilot release (#26) are built too**: one Playwright journey runs over the containerised stack in **fixture mode** — no provider key, no public network, no token spend — and covers admin login and a Preview Run, an admin configuration edit dropping Ready, the admin Golden Script replay restoring Ready, employee invite and login, the Ready list, a branching Conversation with streamed replies, an attachment upload, a text-plus-files Submission, finish, the awaiting-assessment Attempt and the admin Session report. **G1–G6 now all run in CI**, and the pilot's internal-only retention stance is documented.

## Status

| Area | Status |
|---|---|
| Design of record, ADRs, implementation plan | **Settled** — see the docs below |
| G2 parity oracle (legacy scoring snapshot) | **Captured** — `data/parity/oracle.json`, checked offline |
| Postgres runtime foundation (schema, migrations, config, health, CI) | **Built** |
| Persistence port + demo seed + Organization scoping | **Built** — repository, seed and tenancy seam on Postgres; SQLite removed |
| Containerised web + worker, pg-boss queue, structured logs | **Built** — image, compose stack, health checks and queue integration test |
| Provider adapter with offline fixture mode | **Built** — streaming, tool loop, retries/timeouts, recorded-response replay |
| Developer material contract, judge-only worker and judging queue | **Built** — `questions/<key>/` material, protocol v2 Python worker, pg-boss judging queue with retries/dead-letter/replay |
| Auth.js login, roles and route-level tenancy enforcement | **Built** — invite-based credentials, admin/employee roles, session-derived Organization scope |
| Object storage port + upload pipeline: validation, scanning, content addressing, signed downloads | **Built** — Phase 3 (#18) |
| Session Engine spine: Sessions, Turns, hash-chained Event log, projections + rebuild, lifecycle, guardrails, Multiple Choice end-to-end | **Built** — Phase 2 (#9) |
| Single prompt on the engine with asynchronous queued judging, Repeat Count execution and G2 engine replay | **Built** — Phase 2 (#12) |
| Queued Ready/Validation for existing types | **Built** — derived Ready with harness/model drift, queued worker Validation, archive lifecycle (Phase 2, #14) |
| Phase 2 cutover: legacy path deleted, demo seeded through the engine, G6 build guard | **Built** — ticket #15 |
| Conversation type: branching Turn tree + active path, guardrail caps, Submission engine, unscored evidence Attempts, seeded Conversation Question | **Built** — Phase 3 (#16) |
| Conversation chat surface: transcript records, composer, branch controls, timer, Standard-harness stamp, guardrail messages, pure reconnect-safe reducer | **Built** — Phase 3 (#17) |
| Conversation composer drafting while a Turn runs, a Stop control that cancels the pending model run, and interrupted attempts kept as evidence (never Turns) | **Built** — #108 |
| Conversation authoring: shell + Capabilities, Reference Conversation, queued replay with derived expectations, admin preview of not-ready | **Built** — Phase 3 (#20); configuration moved into the console by #27 |
| Operator console: deployment flag, read-only Configuration Register and masked Platform record | **Built** — ticket #27 Phase 1 |
| Execution-validated Ready: replay completes and every Rubric Field is judged, Reference Score per Test Case, drift flag, generic judging fallback | **Built** — ticket #27 Phase 2 |
| Database-backed configuration: immutable versions with actor, DB-resolved harness/test cases/reference conversation, four-tab workbench, `Save & validate`, history and rollback, evidence provenance | **Built** — ticket #27 Phase 3 |
| Attempt Policy (`maxAttempts`, aggregation), attempt-limit enforcement, per-Attempt snapshots, derived Final Score | **Built** — Phase 3 (#21) |
| Session SSE event stream (Event sequence as frame id, resumable after a sequence) and idempotent Turn submission | **Built** — Phase 3 (#16) |
| Submission: the confirmed final response (final Agent reply + generated Active-Path files) composed at finish, shared with the engine, read-only stored evidence | **Built** — Phase 3 (#19), reshaped by #143/#145 |
| Pilot dashboard analytics: scored vs not-assessed Attempts, derived Final Scores (bands retired, ADR-0046), per-Question counts and token usage, Preview exclusion | **Built** — Phase 3 (#23) |
| Session report: shared read-only record for Attempts and Preview Sessions with provenance, active-path transcript, per-Turn tokens/latency, tool calls, Artifacts, guardrail verdicts, Submission downloads and scored field evidence; admin Session register separates Attempts from Previews | **Built** — Phase 3 (#22) |
| Employee View: Ready-only Question list for the Function with attempt counts/remaining attempts/Final Score, start and resume, take/resume Sessions, own read-only Attempt history, awaiting-assessment Conversations | **Built** — Phase 3 (#24) |
| G4 hardening: CSRF on every mutating route, per-user rate limiting, route-by-route auth/role/ownership/tenancy proof, one error contract, G4 HTTP-boundary suite in CI | **Built** — Phase 3 (#25) |
| G5 acceptance (Playwright over the fixture-mode stack, **seeded with the pilot profile** and driving the retained Conversation end to end), all gates wired into CI, pilot release docs and the internal-only retention statement | **Built** — Phase 3 (#26); retargeted to the pilot cut by #170 |
| Provider/Model catalog: declarative Providers and Models with capabilities, context window and pricing; one resolution function for the Agent, judge and fixture generator; boot and save validation; masked Platform record | **Built** — Phase 4 (#31, ADR-0030) |
| Document extraction port: local PDF/DOCX/XLSX/CSV/TSV/TXT/MD/JSON adapters with extractor provenance, limits, truncation and needs-OCR failure | **Built** — Phase 4 (#32, ADR-0029) |
| Material Items, Question Assets (documents and PNG/JPEG images, the latter delivered natively to a vision-capable Model), Material upload/download, configuration pinning and Material-title prompt identifiers (`{{Vendor policy}}`, with a hidden `{{material_N}}` alias) | **Built** — Phase 4/5 (#34, ADR-0028; #41–#44; G7 `test:materials`) |
| Files Out: bounded Tool loop, deterministic DOCX/XLSX/CSV/Markdown builders and generated Artifacts | **Built** — Phase 4 (#33, ADR-0032; `test:tools`) |
| Files In/Images In Turn inputs (documents as text, images as native parts, forwarded document/image Materials, evidence, G7) | **Built** — Phase 4/5 (#35, ADR-0031; #45; `test:files`) |
| Skills: registered packages, per-Question whitelist, recorded Tool invocations, G8; sample `table-analysis`, `business-dates` and `data-extraction` packages | **Built** — Phase 5 (#36, ADR-0035; #46–#48; `test:skills`) |
| Governed network egress: one auditable port (HTTPS/DNS/redirect/timeout/caps), `network: true` + async Skill contract, offline fixture replay, masked Platform record, G6 network guard; `web-research` `search_web` + `fetch_page`; per-Question `EgressPolicy` relevance warning, fail-closed untrusted-content screening, `egress_call` evidence and `egress` usage/cost activity | **Built** — #50–#54, ADR-0037; `test:egress` |
| Screening: deterministic + classifier, fail-closed, Material-save and Tool-argument screening, advisory duplicate/padding, opt-in off-task use detection, G9 | **Built** — Phase 5 (#37, ADR-0033; #92/#94, ADR-0039; `test:screening`) |
| Usage/cost snapshots, denormalised totals and read-only cost dashboards | **Built** — Phase 5 (#38, ADR-0034; `test:cost`, manual `load:cost`) |
| Retention and deletion | **Deferred** — ADR-0018; the pilot stays internal only |
| Conversation assessment framework | **Built — ADR-0036/ADR-0057** (fixed five-rubric instrument, [scoring rubric](docs/conversation-scoring-rubric.md), per-field assessor context / protocol v5, execution certificate); calibration pending (spec #55, tickets #56–#62). Pilot-cut authoring model recorded in the ADR amendment (#164–#167) |
| Seed profiles: default **pilot bank** vs explicit **full** catalogue; per-profile demo data; suites pin the profile they need | **Built** — #168; `npm run seed` / `npm run seed:full` |
| Pilot-cut rubric model: one constant documented template, per-Question authored revision, plain-word provenance, every configured field required, no admin hashes or duplicated Agent-context preview | **Built** — #164–#167; ADR-0036 amendment |
| UI/UX revamp Wave 1: PwC-HK-inspired visual world (Charis SIL/Arimo, white ground, grey bands, flat hairlines, four-job orange, zero radius/shadow, sentence case only), conventional app chrome (three-link primary nav, Settings + account menus), Manage Accounts surface (permanent `/admin/employees` → `/admin/people` redirect), restyled dashboard, Question Log, Configuration Register, Platform Record, Usage & cost, login, invite and 404 | **Built** — spec #63 |
| UI/UX revamp Wave 2a: chatbot Examinee View (Variant A focus shell, case-file rail, sanitising markdown replies, inline system messages, quiet SSE rotation), chat view-model and markdown seams | **Built** — spec #63, #64–#65 |
| UI/UX revamp Wave 2b: config workbench cleanup and state sweep (one vocabulary for state copy, group headings only with content, one provenance disclosure) | **Built** — spec #63, #66 |
| UI/UX revamp Wave 2c: Session report and employee surfaces, `DESIGN.md` rewritten from the built world, finish QA (captures at 1440/390, acceptance journey, full suites) | **Built** — spec #63, #67 |

## Documentation

- **Design of record:** [docs/architecture-session-engine.md](docs/architecture-session-engine.md)
- **Migration plan and gates:** [docs/implementation-plan.md](docs/implementation-plan.md)
- **Testing and gates:** [docs/testing.md](docs/testing.md)
- **Deployment and operations:** [docs/deployment.md](docs/deployment.md)
- **Developer material contract (harness, judging, golden material):** [docs/pipeline-contract.md](docs/pipeline-contract.md)
- **Skill catalogue:** [docs/skill-catalogue.md](docs/skill-catalogue.md) (packages, whitelisting, the networked `web-research` workflow and egress-fixture regeneration)
- **Conversation assessment instrument (built, calibration pending):** [docs/conversation-scoring-rubric.md](docs/conversation-scoring-rubric.md) and [ADR-0036](docs/adr/0036-conversation-assessment-instrument.md)
- **Vocabulary:** [CONTEXT.md](CONTEXT.md)
- **Product truth:** [PRODUCT.md](PRODUCT.md)
- **Visual design system:** [DESIGN.md](DESIGN.md)
- **Decisions:** [docs/adr/](docs/adr/) (ADRs 0001–0007 are the legacy record; several are superseded — read the Status line on each. The current design is captured across ADRs 0008–0058; ADR-0033 covers screening, ADR-0034 usage/cost reporting, ADR-0035 Skills, ADR-0036/ADR-0057 the Conversation assessment instrument, ADR-0037 network egress for Tools, ADR-0038 covers the reasoning budget and the bounded empty-reply retry (**superseded by ADR-0043 and, by reference, ADR-0044**), ADR-0039 adds the opt-in off-task screening category, ADR-0043 retires the separately authored Turn and per-Turn token budgets, and ADR-0058 makes Materials files.)
- Market research that informed the UX: [docs/research/reference-platforms.md](docs/research/reference-platforms.md)

## Running locally

Prerequisites: **Node.js 24+**, **Postgres 16** (Docker compose or native), **Python 3.11+** for the judge-only worker, and an OpenAI-compatible endpoint (DeepSeek by default) only if you want live agent and judge calls.

```bash
npm install
cp .env.example .env.local                   # set DATABASE_URL; add LLM_API_KEY only for live runs
docker compose -f infra/compose.yml up -d postgres   # Postgres 16 on :5432 (pfe_dev + pfe_test)
npm run db:migrate                           # versioned Drizzle migrations (repeatable deploy step)
npm run seed                                 # pilot seed: 3 Questions, one per type, through the engine — offline and free
npm run seed:full                            # full 19-Question demo catalogue (same engine path, offline)
npm run dev                                  # http://127.0.0.1:3100
npm run worker                               # in a second terminal: queue consumer + Validation, health on :3101
curl http://127.0.0.1:3100/api/health        # {"status":"ok","database":"up",...}
curl http://127.0.0.1:3101/health            # {"status":"ok","worker":"up",...}
```

The server validates its typed configuration at boot and refuses to start without a Postgres `DATABASE_URL`; `GET /api/health` round-trips Postgres and returns 503 when it is unreachable. The repository, analytics and demo seed all read and write Postgres; there is no SQLite runtime.

The whole pilot stack can also run in containers, which is how it deploys:

```bash
docker compose -f infra/compose.yml up -d --build
```

That starts Postgres, applies migrations through the `migrate` service, then starts `web` and `worker` with health checks. See [docs/deployment.md](docs/deployment.md) for secrets, worker scaling and shutdown.

Windows: use PowerShell or cmd; `Copy-Item .env.example .env.local` in PowerShell, `copy .env.example .env.local` in cmd. `npm run doctor` checks Node, env, Postgres configuration and connectivity, fixtures, the seeded Postgres dataset, Python, developer material (`questions/<key>/`), the object store's seeded file Assets (the file-work Questions' documents, image and workbooks) and the judge worker. If Python is not on `PATH`, set `PYTHON_BIN` to the interpreter and restart the dev server.

- `npm run db:migrate` is required once per database (and after pulling a migration); it is repeatable.
- `npm run seed` is required before the first `npm run dev`; it creates the three-Question pilot bank and is scoped to the demo Organization and repeatable. `npm run seed:full` creates the whole 19-Question catalogue instead. Never commit `.env.local`.
- **Test databases need `CREATEDB`:** the seeded Postgres suites clone a template database, so the role in `TEST_DATABASE_URL` needs the `CREATEDB` privilege (`ALTER ROLE <role> CREATEDB;`; the CI Postgres user is a superuser). Without it the suites warn and fall back to a per-suite seed; `TEST_DB_TEMPLATE=0` forces the fallback.
- **Reset a machine:** `npm run clean` removes build output, local caches, the filesystem object store and the retired SQLite directory (never `node_modules`), then `npm run db:migrate` and `npm run seed` rebuild the demo. `npm run clean -- --dry-run` lists what would be removed.
- **Run `npm run worker` too, and give the seed, web and worker processes one shared object store.** Validation and judging are queue jobs consumed by the worker, and the file-work Questions read image Materials and generated Workbooks back from object storage. `.env.example` sets `OBJECT_STORAGE=filesystem` + `OBJECT_STORAGE_DIR=data/object-store` for local runs; a worker started against the default per-process `memory` store cannot see the bytes the seed wrote and reports e.g. *"The image Material … could not be read from object storage"* (start it from the repo root so the relative directory resolves there). Production uses `s3`.
- Demo path: Dashboard → Question Log → each pilot Question's Config View and Examinee View (live agent, queued judge, three dimensions, evidence; run `npm run worker` for the Single prompt preview to finish scoring) → the IT Multiple Choice (synchronous Session Engine scoring) → the Session register (per Question, Attempts and Preview Sessions in separate sections → shared read-only Session report) → the pilot Conversation's scored Session reports → authoring flows. The default pilot seed writes **2 Functions (Business and IT)**, 66 Employees, 3 Ready Questions, **71 scored demo Attempts (20 IT Multiple Choice + 46 Business Single prompt + the pilot Conversation's 5)** and 2 Validation certificates; the full profile writes 19 Questions (18 Ready), **169 Attempts (161 scored, including the pilot Conversation's 5, plus 8 pre-instrument Conversation Attempts)** and 16 Validation certificates (see [docs/testing.md § Seed profiles and demo data](docs/testing.md#seed-profiles-and-demo-data)).
- Preview Runs in the Examinee View are persisted, flagged **Preview Sessions** (`origin = preview`) through the Session Engine for both types: stored as evidence, never Attempts, never in analytics. Single prompt previews queue judging like a live Attempt (the worker process must be running).

## How scoring works (unchanged for existing types)

Each Attempt is normalised into 0–100 Dimension Scores and a Weighted Total.

| Dimension | Single prompt | Multiple Choice Selection | Measurement |
|---|---|---|---|
| Output Scoring | yes | yes (answer correctness) | Rubric-field judgements from an LLM judge; each field is a Yes / No, Full at target or Zero at target rule (`boolean`, `count_at_least`, `zero_at_target`; the retired `count_at_most` still reads and scores stored instruments) |
| Prompt Scoring | yes | no | Prompt elements (Context, Task, Role, Output Format) judged 0/1 each |
| Token Efficiency | yes | no | Agent tokens vs the Session token limit: `clamp(limit / actual, 0, 1) × 100` |

- Default weights: Single prompt **50 / 35 / 15**; Multiple Choice Selection **100 Output**; Conversation **45 / 45 / 10**. Weights are admin-editable and must sum to 100 over applicable dimensions (ADR-0041 retires Time Spent and Execution Time).
- Multiple choice scoring is deterministic: single-select 100/0; multi-select uses `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, floored at 0 (negative marking).
- Repeat Count (N, 1–5) is **Single prompt only** in the target design: consensus quality, summed tokens and mean agent duration (duration is an operational fact, not a scored dimension). Finance demonstrates N = 2.
- Every Attempt stores the rubric snapshot it was scored with, so historical scores stay stable.
- **Conversation Attempts are assessed by a configuration-driven instrument.** The Phase 6 instrument ([spec #55](https://github.com/HellfireSam/AI-Skill-Scanner/issues/55), ADR-0036) scores the **confirmed final response** — the final Agent reply on the Active Path plus the generated Artifacts on it — as the Deliverable dimension and the Active-Path Turn inputs as the Conversation dimension over the three existing dimensions (ADR-0041), judged asynchronously by protocol v5 with a separate judge Model; per-field evidence (Turn anchor + verbatim quote, or “not elicited”) is stored on the Attempt and printed on the Session report. The Reference Conversation replay must elicit every configured field before a Question is Ready, judging the replay's own final reply and generated files exactly as a live Session is judged (there is no authored reference submission), and the Reference Score is recorded/drift-tracked but never gates. The instrument is **not calibrated**: every score sits behind “Not calibrated — evidence attached”, and the two-rater study runs on the first real pilot's Attempts. A Conversation Question with no rubric fields keeps the older unscored behaviour, shown as **No score**; stored unscored Attempts are never backfilled.
- **Attempt Policy:** each Question defines a typed non-negative `maxAttempts` (default 1) or **Unlimited attempts**, and which Attempt produces the Final Score (`first`, `latest`, `highest` — default — or `average`). Unlimited is stored as an explicit policy value, snapshotted on every Attempt (#128).

## Ready lifecycle

- **Single prompt:** Ready iff the configured Harness Profile and at least one Test Case with a Reference Answer exist, and a settled Validation has executed the current configuration: the replay completed and every Rubric Field returned a judgement. The Reference Answer's score is recorded per Test Case as a baseline with a drift flag — a low score never blocks Ready; a missing judgement or execution error does.
- **Multiple Choice Selection:** Ready once the answer key, applicable dimensions and weights are configured.
- **Conversation:** Ready when the configuration is valid (Harness Profile with a system prompt, and a Reference Conversation of Turn inputs — no authored submission) and a settled Validation has replayed the Reference Conversation to completion within limits with no guardrail block; a scored instrument's Validation also judges the replay's own final Agent reply and generated Artifacts, exactly as a live Attempt is judged. The offline demo uses a committed replay fixture.
- Validation is triggered explicitly from the workbench (`Save & validate` or the certificate's replay action) and runs as a queued job; validation and live scoring share one judge worker. Any instrument change — configuration, harness, model, Test Cases, Reference Conversation, Materials or judging code — appends a configuration version and returns the Question to Not Ready until the new version is validated. Display edits (title, Function, Desired Answer) do not.
- Only Ready Questions can be taken.

## Target architecture (summary)

```
Browser (chat UI, SSE, uploads, artifact download)
      |
Next.js (UI + thin route handlers; Auth.js)
      |
Session Engine (TypeScript) — strategies per type, guardrail chain, event store + projections
      |
Provider Adapter -> OpenAI-compatible endpoint (streaming, tool loop, fixture mode)
      |
pg-boss queue -> Node worker -> Python judge worker (shared generic judging engine; optional custom judge.py)
      |
Postgres (Drizzle)   Object storage (Artifacts)
```

Current layout: `src/app` (admin/examinee routes and the `/api/sessions` endpoints), `src/lib` (repository, scoring, readiness, configuration service and pure configuration contract, the developer-material migration loader, judging client, analytics, seed), `src/lib/engine` (Session Engine facade, hash-chained event store, projections + rebuild, strategies, guardrails, async judge application, Single prompt scoring and Repeat Count aggregation, session repository), `src/lib/provider` (provider adapter + offline fixtures), `src/lib/queue` (pg-boss jobs, the judging queue, the transactional web producer client and the default judge dispatcher), `src/lib/db` (Postgres schema, client, migrations runner, boot config), `drizzle/` (versioned migrations), `infra/` (Dockerfile, compose stack), `questions/<key>/` (seed migration source and the optional custom `judge.py`; no longer the runtime configuration)`, `workers/judge/` (Python 3 judge worker, protocol version 2), `data/fixtures/fixtures.json`, `data/parity/` (G2 oracle), `scripts/` (seed, worker, fixture generation, replay, tests), `.github/workflows/` (CI).

## Runtime configuration

```bash
DATABASE_URL=postgres://pfe:pfe@127.0.0.1:5432/pfe_dev
# Integration suites reset this database; its name must end in _test:
TEST_DATABASE_URL=postgres://pfe:pfe@127.0.0.1:5432/pfe_test
DATABASE_POOL_MAX=10
LOG_LEVEL=info                 # structured JSON log threshold (web and worker)
WORKER_HEALTH_PORT=3101        # worker /health probe
AUTH_SECRET=...                # openssl rand -base64 32; required when NODE_ENV=production
AUTH_URL=http://127.0.0.1:3100 # public base URL; https here switches session cookies to __Secure-
# Operator console deployment flag: the Config Register, Platform record and
# per-Question workbench exist only when this is on (off unless set).
OPERATOR_CONSOLE_ENABLED=true
APPROVED_AGENT_MODELS=deepseek-flash,deepseek-chat
# Governed network egress (ADR-0037): off by default; a Question must also
# whitelist a networked package. `fixture` replays data/egress-fixtures offline.
NETWORK_EGRESS_ENABLED=false
PFE_EGRESS_MODE=live           # live | fixture
EGRESS_SEARCH_PROVIDER=brave
BRAVE_SEARCH_API_KEY=...       # required when live; reported only as configured
EGRESS_MAX_SEARCHES_PER_TURN=3
EGRESS_MAX_FETCHES_PER_TURN=3
EGRESS_MAX_CALLS_PER_SESSION=20
APP_BASE_URL=...               # optional absolute base URL for invite links (defaults to AUTH_URL)
INVITE_TTL_HOURS=72            # one-time invite lifetime
SESSION_MAX_AGE_HOURS=12       # JWT session lifetime
```

- `src/lib/db/schema.ts` is the Drizzle source of truth; `drizzle/` holds the versioned SQL migrations. Every root record carries an `organization_id`, and the repository requires an Organization scope on every query. Change the schema, run `npm run db:generate`, review and commit the SQL, then apply it with `npm run db:migrate`.
- Deploy step: `npm run db:migrate` before starting the web or worker process. Migrations are versioned and repeatable; the deploy command is safe to re-run.
- Local Postgres only: `docker compose -f infra/compose.yml up -d postgres` starts Postgres 16 with both `pfe_dev` and `pfe_test`; the full stack adds `migrate`, `web` and `worker`. CI uses a Postgres service container instead.
- `GET /api/health` is the web readiness probe (`200` when configuration is valid and Postgres is reachable, `503` when down); the worker exposes `GET /health` on `WORKER_HEALTH_PORT`.
- Requests never choose their Organization: `src/lib/auth/session.ts` verifies the Auth.js session cookie, resolves the caller's `memberships` row and hands that Organization id to the repository layer, which filters on it (ADR-0010). `src/lib/tenancy.ts` is CLI/seed-only (it resolves the seeded demo Organization for offline tooling).
- Login is invite-based and self-hosted; there is no outbound email. The offline seed creates a demo admin (`SEED_ADMIN_EMAIL`, default `admin@hk.pwc.com`, `SEED_ADMIN_PASSWORD`, default `admin` — demo only). The admin creates employee accounts from **Admin → Manage Accounts** (the old `/admin/employees` path permanently redirects) and passes the one-time invite link on out of band; the employee sets a password at `/invite/<token>` and signs in at `/login`. `AUTH_SECRET` must be set before production boot, HTTPS `AUTH_URL` marks session cookies `Secure` (Auth.js always sets `HttpOnly` and `SameSite=Lax`), and the health probes stay public for orchestrators.

## Model configuration and fixture mode

```
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=...
LLM_MODEL=deepseek-flash
LLM_CACHE=1
LLM_REASONING_EFFORT=low
```

The platform uses an OpenAI-compatible chat-completions API. `deepseek-flash` is a reasoning model, so the Session token limit and the internal provider completion allowance include reasoning tokens. Agent calls send the Harness Profile's `reasoningEffort` (falling back to `LLM_REASONING_EFFORT`); the provider's server-side default effort is higher and can spend the whole internal completion allowance on hidden reasoning, returning an empty reply or a truncated one. Judge responses are cached by content hash in `.cache/llm/`; the streaming provider adapter used for agent calls currently makes live calls (fixture mode is the offline path). The same model currently generates and judges on Single prompt (a documented self-grading limitation; separating the judge model for v2 is post-pilot because it re-baselines validation). Phase 6 separates the judge Model for Conversation protocol v5 only.

`src/lib/provider/` is the single provider-aware component: it normalises streaming into token / tool-call / done / error events, maps usage, runs the tool loop with a step cap, retries 429/5xx/timeouts with backoff (honouring numeric `Retry-After`), and supports **fixture mode** that replays recorded responses so the contract tests — and the engine once it consumes the adapter — need no key and spend no tokens:

```bash
PFE_PROVIDER_MODE=fixture
PROVIDER_FIXTURES_DIR=data/provider-fixtures
```

A mistyped `PFE_PROVIDER_MODE` is rejected rather than silently going live, and fixture mode fails loudly when the bundle is missing or empty. Recorded bundles are produced with `recordProvider` and committed with the engine tickets that call the adapter; `data/provider-fixtures/` is tracked and replayed in CI. The offline demo itself is already key-free: it replays the committed fixture bundle through the scoring path.

**The legacy `LLM_API_KEY` is considered exposed and must be rotated before the pilot.** The exposed value has been removed from this working tree, `npm run doctor` fails if that known key fingerprint is configured, and secrets come from the platform secret store in deployment; see [docs/deployment.md](docs/deployment.md).

## Regenerating fixtures

Only if the committed seed material changes (the repository `questions/<key>/` files that migrate into configuration version 1, or the provider fixtures); the fixture set is the basis of the offline demo and the parity gate. Configuration edits made in the app do not touch the repository fixtures.

```bash
npm run fixtures:generate     # real model calls, ~5–10 minutes
npm run seed
npm run fixtures:validations  # after weight/budget-only edits (judge calls are cached when warm)
```

## Tests

```bash
npm run typecheck          # TypeScript, no database required
npm test                   # fast lane: every pure suite under node:test (≈6 s with workers)
npm run test:integration   # database lane: cloned template databases (≈80 s with four workers)
npm run test:all           # both lanes, every non-e2e suite (≈2.5 min serially)
npm run test:template-db   # template-database resolver/fingerprint/clone contract (serial)
npm run lint               # ESLint (next/core-web-vitals)
npm run test:scoring       # 39 deterministic scoring-engine tests (G1)
npm run test:questions     # 16 question-input tests (G1)
npm run test:parity        # G2 oracle: legacy scoring snapshot reproduced byte-for-byte, offline
npm run test:config        # typed boot configuration, no database required
npm run test:provider      # provider adapter contract tests against a local OpenAI-compatible stub
npm run test:boot          # production server boot + /api/health (needs a build and Postgres)
npm run test:db            # Postgres migrations, schema behaviour and health endpoint (needs a Postgres _test database)
npm run test:persistence   # offline demo seed, Organization scoping, admin reads (needs Postgres)
npm run test:operator-console # deployment flag, masked Platform record, Organization-scoped Config Register (needs Postgres)
npm run test:configuration # versioned save, actor, type change, rollback and DB-resolved configuration (needs Postgres)
npm run test:engine        # Session Engine lifecycle, Event log hash chain, G3 rebuild, Multiple Choice parity, Single prompt async judging, session HTTP seam (needs Postgres)
npm run test:engine-parity # G2: replay the Attempt/Validation fixtures, warning edges and Repeat Count cases through the engine against the frozen oracle, offline
npm run test:conversation # Conversation branching tree, guardrail caps, Submission engine, unscored evidence Attempts and SSE API (needs Postgres)
npm run test:storage       # upload validation, scanning, content addressing, signed links and G3 Artifact rebuild (needs Postgres)
npm run test:transcript    # pure Conversation transcript reducer (no browser or database)
npm run test:submission    # pure Submission rules: declared answer, finish blocker, attach/remove/replace
npm run test:policy        # Attempt Policy enforcement, snapshots and derived Final Score (needs Postgres)
npm run test:analytics     # pilot dashboard: scored vs awaiting assessment, Final Scores, per-Question usage, Preview exclusion (needs Postgres)
npm run test:session-report # Session report read model, Preview derivation, Session register separation and read authorisation (needs Postgres)
npm run test:workspace     # Employee View: Ready-only list, attempt counts, start/resume and expiry rules at the engine and HTTP seams (needs Postgres)
npm run test:security      # G4: CSRF, per-user rate limiting, roles, ownership, cross-tenant 404s and the error contract on every route (needs Postgres)
npm run test:egress        # governed egress port, fixtures, networked Skill contract, web-research and Platform record (offline)
npm run fixtures:egress    # record data/egress-fixtures bundles against a live deployment (never in CI)
npm run test:legacy       # G6: the deleted legacy route/runner/protocol v1/SQLite surface must not reappear
npm run guard:legacy      # the same guard that `prebuild` runs before every production build
npm run test:validation  # Ready derivation, queued Validation through the worker, route guards and archive behaviour (needs Postgres)
npm run test:queue         # pg-boss enqueue/consume/retry/dead-letter + structured logs (needs Postgres)
npm run test:auth          # Auth.js login, invite exchange, roles and cross-tenant isolation at the HTTP seam (needs Postgres)
npm run test:judge         # judge-only protocol v2 (real Python worker, local stub) + judging queue, retries, dead letter and replay
npm run test:acceptance-fixtures # G5: the committed acceptance provider fixtures cover every journey Turn (offline)
npm run test:e2e           # G5: Playwright acceptance journey against the fixture-mode stack (see below)
npm run judge:replay -- --job <id>  # re-run a specific judging job from its recorded payload
npm run judge:verify-conversation   # live Conversation assessor pass-rate check (needs Postgres + a key; not CI)
```

The G2 evidence is committed at `data/parity/oracle.json` (12 Attempt fixtures, 2 Validation fixtures, 2 explicit warning cases — missing judgement and pipeline-warning ordering — and 9 explicit Repeat Count aggregation cases) and `data/parity/multiple-choice-cases.json` (10 frozen Multiple Choice answer-key cases); both are captured from the frozen pre-cutover scoring reference at `scripts/parity/legacy-scoring.ts`. `npm run test:parity` rebuilds them with no network, key, database or Python. Regenerate only deliberately with `npm run parity:generate` (requires Python for the legacy policy cross-check). See [docs/testing.md](docs/testing.md).

CI (`.github/workflows/ci.yml`) runs every gate defined in [docs/testing.md](docs/testing.md): typecheck, lint, the G1–G12 suites, the production build and boot smoke, the Postgres persistence and Session Engine suites, the container-image job and the G5 Playwright acceptance journey — with no provider key or Python on the replay path. The testing guide is the contract for what each gate proves and how to run it; this paragraph does not restate it.

## Pilot acceptance run (G5)

One Playwright journey (`e2e/pilot.spec.ts`) runs against the real compose stack in **fixture mode**, so no provider key, public network or token spend is involved:

```bash
# 1. start the containerised stack in fixture mode
PFE_PROVIDER_MODE=fixture AUTH_SECRET=replace-with-output-of-openssl-rand-base64-32 \
  docker compose -f infra/compose.yml up -d --build

# 2. rebuild the offline demo dataset from committed fixtures (pilot profile)
docker compose -f infra/compose.yml --profile demo run --rm seed

# 3. install the Chromium browser (once) and run the journey
npm run test:e2e:install
npm run test:e2e
```

The journey runs against the **pilot seed** and never references a Question outside the pilot bank. It covers admin login and a persisted **Preview Run** of the retained Conversation (`operations-fix-prioritisation-evidence`), an admin configuration edit that drops the Question out of **Ready** and the validation that restores it, employee invite and login, the **Ready list**, the Conversation from the employee's side — streamed replies and a branch by editing an earlier Turn, then the **Submit conversation** confirmation — a stored **Attempt** and its read-only **Session report**. It also proves a not-Ready Question is absent from the employee list and unavailable by direct link. The retired steps that exercised Questions outside the pilot bank (file and image Material previews, file-work Sessions) are gone.

The provider exchanges the journey replays are committed at `data/provider-fixtures/` and covered offline by `npm run test:acceptance-fixtures`; re-record them with `npm run fixtures:acceptance` after changing the journey inputs or the Conversation Question's Harness Profile/Reference Conversation. See [docs/testing.md](docs/testing.md).

## Pilot data retention (internal only)

The pilot is **internal only**. Session, Turn, Event, Artifact, Submission, Validation and Attempt data is **retained indefinitely**: there is no retention window, no per-Organization or per-employee deletion, and no Artifact purging at the pilot cut. This is a deliberate, documented risk in [ADR-0018](docs/adr/0018-pilot-retention-deferred.md); a documented retention and deletion policy (with object lifecycle rules) is a Phase 5 exit condition and must exist **before any external customer's employee data is stored**. No such data may be loaded into the pilot until then.

## Known limitations and deliberate deferrals

- Phases 1–3 are complete and the pilot is cut: persistence, the engine for all three Question Types (async judging, Repeat Count, queued Ready/Validation), the container/queue skeleton, the provider adapter, Auth.js login/tenancy, the legacy-path deletion/build guard, the Conversation type with branching and unscored evidence Attempts, the chat surface, Submission panel, uploads, Conversation Ready replay, dashboard analytics, Attempt Policy, the Session report, the Employee workspace, G4 hardening, the G5 acceptance run, and the operator console (read-only register and Platform record, execution-validated Ready with Reference Score/drift, and database-backed versioned configuration with the four-tab workbench, history/rollback and evidence provenance) are all built. Phase 4 is complete and Phase 5 has started (documentation truth pass, Provider/Model catalog, extraction port, Materials/Assets/pinning, Files Out and Files In/Images In are built; Skills, blocking screening and cost visibility are built); retention and deletion remain deferred under ADR-0018 and the pilot stays internal only. **Conversation assessment is Phase 6, built in ADR-0036 and chartered as spec #55 with tickets #56–#62; calibration is pending** (the two-rater study needs the first real pilot's Attempts). The pilot keeps pre-instrument Conversation Attempts unscored and never backfills them; the seeded demo authors the instrument as a later configuration version and scores later Attempts from committed protocol v5 judge fixtures (re-record the replay and judge fixtures against a live provider before a live pilot).
- **UI/UX revamp Wave 1 and the chatbot Examinee View (Wave 2a) are built (spec #63).** The Admin and signed-out surfaces wear the PwC-HK-inspired visual world in `globals.css`/`tailwind.config.ts` (Charis SIL + Arimo, flat hairlines, four-job orange, zero radius/shadow, sentence-case labels), with the conventional chrome, the Manage Accounts surface and the dashboard, Question Log, Configuration Register, Platform Record and Usage & cost restyled. The **Examinee View is now a focus-mode chatbot** (Variant A "case file"): the app chrome is absent, a session header carries time remaining and Session token usage against the limit, and a Session details disclosure; a 336px case-file rail holds the brief, Materials and the Submission editor (a full-screen sheet on phones); the transcript scrolls independently and renders agent markdown through a sanitising pipeline, with copy/regenerate/edit icon actions, attachments and generated deliverables inside the message that carried them, a collapsible activity timeline, a live working state and inline system messages (branch, budget, limit, finish, expiry) that never take a Turn. The live SSE stream reconnects silently, prefers `Last-Event-ID` and writes a `stream_end` sentinel before the planned 55-second rotation, so a demo no longer reports a dropped connection. **Wave 2b completed the revamp:** the config workbench renders group headings only with content, states version/readiness/model/certificate once and puts provenance + history in one disclosure; one central vocabulary (`src/lib/vocabulary.ts`) replaced every raw status token with a marked word; the figure/table annotation labels were retired app-wide; the Session report's provenance became one Session details disclosure with the page header owning state; the employee surfaces were normalised; and `DESIGN.md` was rewritten from the built world rather than the retired one.
- **Operator console scope:** the deployment flag is off unless a deployment sets `OPERATOR_CONSOLE_ENABLED`; the compose/demo stack sets it on. Model choice is constrained to `APPROVED_AGENT_MODELS` (the default `LLM_MODEL` is always included). The fixed certificate aside stacks below the form on narrow screens rather than becoming a disclosure, and rollback/archive live outside the single action bar for now.
- Artifacts: the default `OBJECT_STORAGE=memory` keeps the offline demo dependency-free but is not durable, and the default scanner is the deterministic EICAR scanner; a deployment must set `OBJECT_STORAGE=s3` and `MALWARE_SCANNER=clamav`. Document extraction (#32), Material Items/Question Assets with Session pinning (#34), Files Out (#33) and Files In/Images In (#35) are built; retention/deletion is deferred (ADR-0018).
- Single prompt results are asynchronous: the Examinee View shows a scoring state until the worker's judge result lands, and the worker process must be running. A stale-scoring sweep fails Sessions whose judge job was lost. Validation runs as a queued worker job (the worker process must be running); the Config View polls the run state. State-changing API requests require a same-origin Origin/Sec-Fetch-Site (an AUTH_URL mismatch, typically behind a proxy, will be refused), and the per-user rate limit is process-local in the single-web-process pilot — a multi-instance deployment needs a shared store. Artifacts use object storage (memory for the offline demo, S3-compatible in deployment) with malware scanning and signed download links (#18).
- Conversation Questions are scored by the configuration-driven assessment instrument (ADR-0036, calibration pending): the confirmed final response composed from the Active Path (final Agent reply plus the generated Artifacts on it) and the Active-Path Turn inputs are scored on the three existing dimensions (ADR-0041) through protocol v5, with the fixed five-rubric instrument plus per-Question guidance/Deliverable fields and a separate judge Model. A Question with no rubric fields keeps the older unscored behaviour (shown as No score). The full offline demo scores 29 Conversation Attempts from committed protocol v5 judge fixtures (four text-bank, 20 file-work whose composed Submissions include the Agent-generated XLSX workbook judged from its extracted cells, plus the retained pilot Conversation's five, #169) while the eight pre-instrument Attempts stay **No score** (no backfill); both fixture sets are recorded-shape and must be re-recorded before a live pilot. Validation judges the replay's own final reply and generated files, never an authored reference submission. The Session report and admin Session register (#22) and the Employee workspace (#24) are built: employees take Ready Questions for their Function with attempt counts and resume, and a scored Conversation Attempt sits behind the Not-calibrated label. The top-bar **Submit conversation** flow and pilot dashboard analytics (#23) are built too.
- Same model generates and judges for Single prompt today.
- Retention and deletion policy is deliberately deferred for the internal pilot, and must be written before any external customer's employee data is stored ([ADR-0018](docs/adr/0018-pilot-retention-deferred.md)).
- No arbitrary code execution, sandbox or workspace agent type in the pilot ([ADR-0016](docs/adr/0016-no-code-execution-sandbox-at-pilot.md)).
- SSO, per-customer deployments, data residency and Test/cohort groupings are post-pilot.
