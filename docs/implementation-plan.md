# Implementation plan: legacy MVP → Session Engine

**Status:** agreed plan; Phase 2 complete and Phase 3 in progress (the Employee workspace and G4 hardening have landed; only the G5 acceptance/pilot release remains). Design of record: [architecture-session-engine.md](./architecture-session-engine.md). Decisions: [docs/adr/](./adr/). Vocabulary: [CONTEXT.md](../CONTEXT.md). The Phase 2 strangler cutover is complete: the legacy path is deleted, the offline demo is produced through the Session Engine, and a build guard (G6) prevents the old route/protocol from returning.

## Definition of done

A real employee can log in, take a Conversation Question end-to-end — multi-turn, branching, a text-plus-files Submission — and receive a stored, unscored Attempt with complete evidence, while Multiple Choice Selection and Open-Ended Prompt questions keep working on the same engine with **identical scores to today**. Only Ready questions can be taken, guardrail caps are enforced, and no request path runs Python.

## Non-negotiable gates

| Gate | What it proves |
|---|---|
| **G1 — unit baseline** | `test:scoring` 39/39 and `test:questions` 16/16 pass unchanged. |
| **G2 — fixture parity** | An offline replay of the committed G2 evidence through the new engine produces byte-identical results: the 12 attempt fixtures (Dimension Scores, Weighted Totals, bands, field evidence, warnings), both validation fixtures, both warning-order scoring edges, all 9 Repeat Count aggregation cases, and the 10 frozen Multiple Choice answer-key cases. No network, no key, no Python. This is the real safety net: the 39/16 tests cover pure functions, not the end-to-end pipeline. |
| **G3 — rebuildability** | Every projection can be dropped and rebuilt from the event log to an identical state. |
| **G4 — isolation** | API tests prove Organization scoping, role checks, CSRF and rate limiting on every session route. |
| **G5 — e2e** | Employee login → take a Conversation → Submission → Attempt + evidence; admin preview; admin replay/Ready gate. |
| **G6 — no legacy path** | `POST /api/evaluate`, the Python interactive runner and the stdin/stdout agent protocol are deleted; typecheck, lint and production build are green. |

CI (GitHub Actions) runs every built gate on every pull request: typecheck, lint, the G6 legacy guard, the production build (which runs the guard via `prebuild`), G1, the G2 oracle, G2 engine replay, G3 projection rebuild, G4 isolation on every session/upload/evidence/admin route, boot-config tests, the Postgres persistence suites, the queued Ready/Validation suite, the queue integration test, the provider contract tests, and a job that builds the container image and boots the compose stack to its health checks. G5 joins with the pilot release (#26). The old live, DB-mutating `test:pipelines` script is gone; the judge-only worker and its queue are covered offline by `test:judge`.

## Workstreams

- **A. Foundations** — infrastructure, database, auth, tenancy, queue, object storage, CI.
- **B. Engine core** — Session/Turn/Event, strategies, async judging, scoring parity.
- **C. Conversation** — harness, chat UI, branching, Submission, session endpoints (the provider adapter streaming layer is built).
- **D. Evidence and analytics** — unscored Attempts, evidence views, Attempt Policy and Final Score.
- **E. Ready gate and authoring** — Golden Script, replay validation, Config View for Conversation, Preview Sessions.
- **F. Employee experience** — login, Function-scoped question list, taking attempts, own history.
- **G. Files and tools** — upload extraction, images, document generation (Phase 4).
- **H. Hardening** — skills, guardrail expansion, retention policy and deletion, SSO if needed (Phase 5).
- **I. Conversation UI design** — interaction model now, full Evidence Plate visual spec at the start of Phase 3.

## Phases

### Phase 0 — Design lockdown (this change)

**Deliverables:** this plan, the architecture doc, ADRs 0008–0023, updated `CONTEXT.md`, and a rewritten documentation set with a status table and no stale statements. Legacy documentation is preserved in git history.
**Exit:** the decisions above are approved; no code changed.

### Phase 1 — Foundations

**Work:** managed Postgres + Drizzle schema and migration pipeline; Auth.js with Organization tenancy and roles; containerised web + worker deployment skeleton; object storage adapter; pg-boss; structured logging and health checks; secret management and rotation of the exposed `LLM_API_KEY`; CI with G1 and G6; docker-compose for local Postgres + storage. The G2 parity oracle is captured from the legacy scoring path before any scoring moves (prefactor, done).
**Landed so far:** Postgres runtime foundation — Drizzle schema for the existing domain, versioned migrations, typed boot configuration, health endpoint, local compose stack and the CI baseline (typecheck, lint, build, G1, G2 oracle, boot-config and persistence tests). Persistence port — the repository, analytics, validation and demo seed now run on Postgres with Organization-scoped query access (SQLite and local-disk database assumptions removed); `test:persistence` proves the offline seed and cross-tenant isolation. Containerised web + worker — one image run as two processes, a pg-boss queue with retries/backoff/dead-letter and `test:queue`, structured JSON logging with secret redaction, health checks, graceful shutdown and a compose stack with a one-shot migration service. Provider adapter — streaming, tool loop, retries/timeouts and offline fixture replay, contract-tested against a local stub. Auth.js login — self-hosted invite-based credentials, admin/employee roles, session-derived Organization scope, admin employee-invite surface and the HTTP-seam auth/tenancy suite.
**Exit:** the app boots against Postgres, authenticates an Organization-scoped admin, CI is green, no feature works through the legacy SQLite path anymore, and the seed script can rebuild demo data into Postgres from committed fixtures. _(Boot, persistence, seed, containers, queue, provider adapter and Auth.js login/route-level tenancy are done; object storage remains.)_

### Phase 2 — Engine core and parity (existing types)

**Work:** event store and projections with rebuild tests; Session/Turn/Attempt lifecycle; strategy registry with `multiple_choice` and `open_ended`; async judge worker with protocol version 2; Repeat Count executed by the engine plus worker with the legacy aggregation; session endpoints replacing the single evaluate call; Preview Sessions persisted and flagged; delete `POST /api/evaluate` and the Python interactive runner.
**Landed — object storage (Phase 1 residual, delivered in #18):** the port and both adapters, scanning, content addressing and signed downloads above.

**Landed — Phase 2 complete:** the developer material contract (`questions/<key>/` with manifest, Harness Profile, judge-only `judge.py` and cases), agent execution moved to TypeScript, the judge-only Python worker (protocol version 2), the pg-boss `judge.run` queue with retries/backoff/hard timeout/dead-letter and a replay tool, the Repeat Count policy moved into the engine (`src/lib/repeat-count.ts`), the **Session Engine spine** — Sessions, Turns, a hash-chained append-only Event log, projections written in the same transaction and rebuilt from the log (G3), Attempt creation, guardrail verdicts, a strategy registry with Multiple Choice end-to-end, authenticated Organization-scoped session endpoints, Preview Sessions and the lifecycle rules (#9) — and **Open-Ended Prompt on the engine with asynchronous judging (#12)**: the engine executes N agent runs from the Harness Profile, finish creates a `scoring` Attempt and enqueues the judge in the same transaction, the worker applies the moved scoring math and records judging Events, terminal failures are recorded, the Examinee View polls the scoring state, and `test:engine-parity` replays the whole fixture bundle (12 Attempts + 2 Validations) against the frozen oracle offline. Repeat Count execution and its parity cases are covered by the same engine path (#13 verification). **Ready and Validation are queued (#14)**: Ready derives per type from the current config hash, developer-material hash, Harness Profile version and model string plus a settled passing Validation; the Config View trigger publishes a `validation.run` pg-boss job that replays every Golden Answer through the same harness and judge worker as live scoring and stores per-case results and all four inputs; a failed or stale certificate returns the Question to Not Ready with the reason, and archiving stops new Sessions without destroying evidence. **The Phase 2 strangler cutover is complete (#15)**: no legacy evaluate route, Python interactive runner, protocol v1, SQLite persistence or local-disk artifact path remains; the G6 guard runs before build/typecheck/lint (and in CI) and fails if any reappears; the offline demo seed produces every demo Attempt as a real Session through the engine (recorded agent/judge evidence injected) and every Validation through the validation pipeline, so the demo opens offline with no provider key or token spend; the frozen scoring reference moved out of the application into `scripts/parity/legacy-scoring.ts`.
**Exit:** G1, G2, G3 and G6 green; Open-Ended results arrive asynchronously with a `scoring` state; Multiple Choice is synchronous and deterministic; previews persist but never become Attempts; the demo opens offline from committed fixtures with no token spend.

**Landed in Phase 3 — Conversation authoring, Ready gate and surfaces (#17, #20, #21):** the examinee Conversation surface over a pure, idempotent transcript reducer (record-style transcript, composer with Enter/Shift+Enter and a sticky small-screen composer, measurement strip with countdown/turn counters, edit/regenerate on active Turns when branching is enabled, active-path indication after a branch, tool-call/Artifact evidence rows, Standard-harness stamp, guardrail limit messages, SSE reconnect from the last Event sequence); Conversation authoring in the Config View (type shell, statement/**Materials**/desired answer/time limit, Capabilities including branching, read-only Harness Profile and Golden Script, replay action); queued Golden Script replay certificates that store the declared expectations; admin preview of a structurally valid but not-Ready Conversation while employee starts stay gated; Attempt Policy (maxAttempts 1–5, first/latest/highest/average) admin-editable and excluded from the config hash, enforced at start, snapshotted on every Attempt, with a derived Final Score surfaced in the dashboard data and a policy-only PATCH preserving stored answer-option ids (`test:policy`). Object storage and the upload pipeline (#18): an `ObjectStorage` port with an in-memory adapter and an S3-compatible SigV4 adapter on `fetch`; multipart uploads through the app server with extension + declared-MIME + magic-byte validation and Harness Profile `maxFileBytes`/`maxFilesPerSubmission` caps; a `MalwareScanner` port (deterministic EICAR scanner offline, ClamAV INSTREAM in production) that scans before anything is recorded and fails closed; content-addressed objects (`org/<org>/artifacts/<sha256>`) with per-Session Artifact metadata and `artifact_added` Events; app-signed short-lived download URLs (no bucket credentials or presigned S3 URLs in the browser); artifact to a Submission; the Artifact projection in G3; `npm run test:storage` (ADR-0021).

**Landed in Phase 3 — Conversation engine (#16):** the `conversation` Question Type on the strategy registry; orthogonal per-Question Capabilities (`filesIn`, `imagesIn`, `filesOut`, `skills[]`, `branching`) typed, stored, hashed, snapshotted and editable through the question API; a Turn tree with one active root-to-leaf chain where editing/regenerating creates retained siblings and moves the chain; the `branch_created` Event; client-request-id idempotency for Turn submission and `409 TURN_CONFLICT` for overlapping appends; a seeded Golden Script Validation plus the admin-triggered queued replay through the Config View, so Ready is truthful; a per-Turn output-token cap, session-token cap with an 80% warning, output-character cap and Turn cap, all enforced engine-side with recorded guardrail verdicts; the editable Submission with `submission_updated` revision Events; Conversation finish rejecting a Submission-less Attempt and storing an **unscored Attempt with the frozen evidence contract**; the `GET /api/sessions/<id>/events` SSE tail (Event sequence as frame id, Event kind as type, `?after=`/`Last-Event-ID` resume, terminal close); a seeded Conversation Question with a harness, Golden Script and `cases/` material; `npm run test:conversation`; readiness for Conversations from a settled Golden Script replay, with capability toggles/read-only material polish landing with #20.

**Landed in Phase 3 — Submission panel and pilot dashboard analytics (#19, #23):** the Conversation Submission plate beneath the transcript — the examinee writes the Submission, uploads scanned Artifacts through the existing pipeline, revises (every revision is a `submission_updated` Event), removes or replaces attachments before finishing, and sees the last revision stored read-only as evidence afterwards; the engine and the plate share one pure declared-answer/finish-rule predicate, so a finish with no text and no file is refused with a clear reason and cannot drift between server and UI (`test:submission`). The pilot dashboard now separates **58 scored Attempts** from **awaiting assessment**: Function grouping carries attempt counts, derived Final Scores and Proficiency Bands, a new per-Question record reports attempt/scored/awaiting counts, Final Score bands and recorded Agent Under Test token usage (the not-ready Question still appears with zero Attempts), Preview Sessions are excluded from every analytic including token usage, and the offline seed produces 66 Attempts through the engine (58 scored plus 8 unscored Conversation Attempts carrying their Submissions in the frozen evidence) with no provider key or token spend (`test:analytics`, `test:persistence`).

**Landed in Phase 3 — Conversation Evidence Plate and admin evidence views (#22):** the shared read-only Evidence Plate (`src/components/evidence/EvidencePlate.tsx`) over a new evidence read model (`src/lib/engine/evidence.ts` + `getSessionEvidence`) prints the provenance for every stored Attempt and Preview Session (Question/Function/examinee/Session, Harness Profile version, config and material hashes, provider model id, Attempt id/status/policy, start/finish), the Conversation active path with per-Turn tokens, latency and model id, tool-call and Artifact evidence rows, the guardrail verdicts, and the stored Submission with app-signed download links; scored Attempts reuse the measurement certificate so dimension and rubric-field evidence explain the score, and Conversation Attempts never print a fabricated score or band. A Preview Session reuses the identical plate flagged `Preview · not an Attempt`, deriving the Conversation evidence from the Session projection when no Attempt exists. The admin evidence register (`/admin/questions/<key>/evidence`) lists Employee Attempts and Preview Sessions in separate plates and excludes abandoned work; the shared record route (`/evidence/<sessionId>`) lets an employee read only their own examinee evidence and an admin read the Organization's Attempts and Previews. `npm run test:evidence` covers the read model, Preview derivation, register separation and read authorisation.

**Landed in Phase 3 — Employee workspace (#24):** the employee half of the engine is now a real surface. `src/lib/employee-workspace.ts` derives the employee's takeable Questions: only **Ready** Questions for the signed-in employee's Function (the same readiness derivation the engine checks at start), each with finished-Attempt count, remaining attempts under its Attempt Policy, the derived Final Score, and the live Session to resume. Lazy expiry runs on read, so a tab closed on a Session cannot block a fresh start, and a Zero-Turn expiry is abandoned without consuming an attempt while expiry with Turns became an Attempt (the engine's rule, asserted end to end). The Employee home (`/employee`) prints `Table 01 Ready assessments` with Start/Resume, Attempts and Final Score, then `Table 02 Your Attempts` read-only with Conversation Attempts labelled **awaiting assessment**; a not-Ready or archived Question is absent, and a direct link renders an unavailable plate rather than leaking developer material. The take surface (`/employee/questions/<key>`) is the same Examinee View an admin previews, now with resume support in both runners: `ExamineeRunner` reuses the active Session and its remaining time instead of opening a second one, and `ConversationRunner` re-reads the Session and tails the Event stream from its watermark, so a refresh, reconnect or deployment resumes rather than duplicates (a reload between the single Turn and Finish finishes the stored Turn, and a live Session on a Question that has since dropped out of Ready is listed resume-only so revalidation cannot strand work). The workspace is server-only and Organization/Functions-scoped; `npm run test:workspace` covers the Ready-only list, attempt counts/remaining, start + `SESSION_ACTIVE` resume pointer, `ATTEMPT_LIMIT_REACHED`, the HTTP journey to a stored Attempt, own-evidence read-back, the Conversation resume/expiry/awaiting-assessment path and Zero-Turn abandonment (no provider key, network, Python or sleeping).

**Landed in Phase 3 — G4 security hardening (#25):** every state-changing route now passes a CSRF check and a per-user rate limit before any domain work. `src/lib/auth/csrf.ts` implements the "verify Origin with standard headers" defence — `Sec-Fetch-Site` must be `same-origin`/`none` when present, otherwise `Origin` must equal the host the browser addressed (or a configured `AUTH_URL`/`APP_BASE_URL` origin behind a host-rewriting proxy), and a missing Origin is refused — wired into `requireSession`, so no mutating route (sessions, turns, finish, submission, uploads, question writes, validation, admin invites) can forget it, with the public invite exchange guarded explicitly; refusals are `403 CSRF_FAILED`. `src/lib/rate-limit.ts` adds a process-local sliding window keyed by user (default 60 state-changing requests per 60 s, `RATE_LIMIT_MUTATIONS_PER_MINUTE`/`RATE_LIMIT_WINDOW_SECONDS`), applied after authentication, refusing with `429 RATE_LIMITED` and `Retry-After`; safe GET requests are never counted. Error semantics were brought into one contract (`src/lib/api-error.ts` plus the existing engine mapper): question routes now return `422 INVALID_INPUT` for invalid input, `404 QUESTION_NOT_FOUND`, `409 QUESTION_HAS_ATTEMPTS`/`QUESTION_IN_USE` and `500 INTERNAL_ERROR` instead of code-less bodies, and `VALIDATION_NOT_APPLICABLE` moved from 400 to 422; cross-tenant records remain 404 and are byte-identical to missing ones. `npm run test:security` is the G4 HTTP-boundary suite: it drives all 11 mutating routes for CSRF (cross-site, missing Origin, same-origin, `Sec-Fetch-Site` both ways), proves the per-user 429 window and GET exemption, checks 401/403/ownership on every route, proves cross-tenant 404s on session read/stream/artifact/upload/finish, question start/patch/delete/validate and employee invite, and asserts the `{ ok, code, error }` contract with its code→status mapping (including a mapped `423 GUARDRAIL_BLOCKED`). The suite is wired into CI as the G4 gate.


### Phase 3 — Conversation MVP (pilot cut)

**Work:** Conversation strategy with branching (active path assessed, full tree logged); Harness Profile loading and hashing; chat UI including transcript, composer, streaming, edit/regenerate controls and the Standard-harness stamp; **Submission** panel (text plus Artifacts) with the minimal upload store (store, MIME/size validation, malware scan, signed links); SSE session endpoints; Golden Script replay and the Conversation Ready gate; Config View additions (capabilities, read-only harness/script, replay action); Employee View (invite-based login, Ready questions for the Function, attempt history); Attempt Policy (`maxAttempts`, `attemptAggregation`) and Final Score on the dashboard; evidence views for unscored Conversation Attempts; pilot guardrail caps; analytics exclusion for Conversation.
**Exit:** G4 and G5 green; a real employee completes a Conversation with a files-in-Submission; the Attempt is stored unscored with the full evidence contract; a not-Ready Conversation cannot be taken; caps and one-active-Session rules are enforced; the dashboard shows "awaiting assessment" counts and no Conversation scores; **pilot cut**.

### Phase 4 — Files and tools

**Work:** document extraction (PDF/DOCX/XLSX/CSV → text/tables), images passed natively where the model supports vision, `filesIn`/`imagesIn` capability enforcement, files-out documents through deterministic builders in a locked-down worker, artifact download surfaces, retention hooks for objects.
**Exit:** a Conversation Question can require document input and produce a downloadable document; capability toggles gate availability; no arbitrary code execution exists.

### Phase 5 — Skills, guardrails and hardening

**Work:** skill registry and per-question whitelists with recorded invocations; LLM-based prompt-injection/jailbreak screening and duplicate/padding detection; budget dashboards and gateway option; retention and deletion policy with per-Organization/per-employee deletion and object lifecycle rules (blocking for any external customer data — ADR-0018); SSO adapter if a buyer requires it; load and cost testing.
**Exit:** guardrail policy configurable per question, retention policy documented and enforced, deletion works, and the ADR-0018 deferral is retired.

### Phase 6 — Conversation assessment framework (later, not part of this change)

Scores Conversations from the event log: rubric, assessment method and consistency design; the active-path-versus-whole-tree decision; Conversation Dimension Scores and bands; retry trajectories as evidence. The event-log contract from the architecture doc is frozen now so this phase needs no schema migration.

## Cutover strategy

Single strangler release per phase, no parallel production run:

1. Build the new path alongside the legacy one inside the same app.
2. Gate each phase on G1–G6 as applicable.
3. Swap routes and delete the legacy path in the same release that passes the gates — leaving both paths is how stale behaviour and stale documentation survive.
4. Re-seed Postgres from committed fixtures; there is no production data and no SQLite data migration (seed data is demo material, not customer records).
5. Preserve the offline fixture-replay mode as a first-class test and demo path so the app never requires a provider key to open.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Score parity drifts during the port | G2 fixture parity is a merge gate; the legacy scoring module is moved, not rewritten. |
| Async judging makes the Open-Ended result feel broken | Explicit `scoring` state with progress and a hard queue timeout; target under 15 s; cached judging keeps demos fast. |
| Conversation Ready gate becomes flaky (model non-determinism) | Assertions on declared expectations and limits, never exact model output; replays are recorded and time-boxed; re-validation required on harness/model changes. |
| Event log grows large or slows writes | Per-session sequences, indexed append-only writes, projections for reads, retention policy in Phase 5, hash chain computed per event. |
| Model drift under a frozen harness | Exact provider model string recorded on every Session; a change drops Ready until re-validated. |
| Cost of retries and long conversations | `maxAttempts`, token and turn caps in the harness, per-employee rate limit, one active Session at a time, usage events from minute one. |
| Retention deferral (ADR-0018) becomes a sales or legal problem | Internal pilot only; policy and deletion controls are a Phase 5 exit condition before external data. |
| Python judge worker operations (queue, retries, poison jobs) | pg-boss with retry/backoff, idempotent jobs keyed by Session/Turn id, dead-letter visibility and a CLI replay tool. |
| Conversation UI under-designed | Interaction model specified now; Evidence Plate visual spec is a Phase 3 deliverable, not a styling afterthought. |

## Deferred decisions

Tree-wide versus active-path assessment (Phase 6); separating the judge model from the agent model; Test/cohort assignment entity; per-customer deployments, SSO and data residency; sandbox build-or-buy; gateway adoption; extraction provider choices; retention window.

## Status table

| Area | Designed | Built |
|---|---|---|
| Documentation set, ADRs, this plan | Yes | Yes |
| G2 parity oracle (legacy scoring snapshot) | Yes | Yes (captured + offline check; engine replay is Phase 2) |
| Postgres runtime foundation (schema, migrations, boot config, health, CI) | Yes | Yes (Phase 1 baseline) |
| Persistence port + demo seed + Organization scoping | Yes | Yes (repository, seed, tenancy seam; SQLite deleted) |
| Containerised web + worker, pg-boss queue, structured logging, health | Yes | Yes |
| Provider adapter + offline fixture mode | Yes | Yes (streaming, tool loop, retries, fixture replay; contract-tested) |
| Auth.js login, roles and route-level tenancy | Yes | Yes (invite credentials, session-derived Organization, HTTP-seam suite) |
| Object storage adapter + upload/scan/signed-download pipeline (#18) | Yes | Yes (Phase 3) |
| Session Engine spine + Multiple Choice end-to-end (Events, projections + G3, guardrails, session endpoints) | Yes | Yes (#9) |
| Open-Ended on the engine with async queued judging, Repeat Count execution and G2 engine replay | Yes | Yes (#12) |
| Queued Ready/Validation for existing types | Yes | Yes (#14) |
| Phase 2 cutover: legacy path deleted, demo seeded through the engine, G6 build guard | Yes | Yes (#15) |
| Conversation type: branching Turn tree, caps, Submission engine, unscored evidence Attempts, SSE session API (#16) | Yes | Yes (Phase 3) |
| Conversation surface, authoring, Ready replay, preview allowance (#17, #20) | Yes | Yes (Phase 3) |
| Attempt Policy, attempt limit enforcement and derived Final Score (#21) | Yes | Yes (Phase 3) |
| Submission panel: text + file revisions, remove/replace, shared finish rule, read-only stored evidence (#19) | Yes | Yes (Phase 3) |
| Pilot dashboard analytics: scored vs awaiting assessment, Final Scores/bands, per-Question usage, Preview exclusion (#23) | Yes | Yes (Phase 3) |
| Conversation Evidence Plate and admin evidence register: read-only Attempt/Preview record, provenance, transcript/turn evidence, guardrail verdicts, Submission downloads, scored field evidence, Attempt/Preview separation (#22) | Yes | Yes (Phase 3) |
| Employee View: Ready-only list with attempt counts/remaining, start and resume, take/resume on the Examinee View, own read-only Attempt history, awaiting-assessment Conversations (#24) | Yes | Yes (Phase 3) |
| Hardening: CSRF on mutating routes, per-user rate limiting, route-by-route auth/role/ownership/tenancy proof and one error contract, the G4 HTTP-boundary suite (#25) | Yes | Yes (Phase 3) |
| G5 acceptance run, all gates wired into CI and the pilot release docs (#26) | Yes | No (Phase 3) |
| Files, extraction, document output | Yes | No (Phase 4) |
| Skills, guardrail expansion, retention/deletion | Yes | No (Phase 5) |
| Conversation assessment | High level only | No (Phase 6, future) |
