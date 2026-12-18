# Testing and quality gates

**Authoritative for:** how to run each suite and what each gate proves. Gate membership, the suites serving each gate and the CI jobs they run in are generated in [STATUS.md](../STATUS.md); the canonical demo seed counts are generated there too. Start at the [documentation map](README.md).

This repository runs the Session Engine; the legacy single-turn path is deleted and a build guard keeps it deleted. Gate membership, the suites serving each gate and the CI jobs they run in are generated in [STATUS.md](../STATUS.md); this page records what each gate proves and how to run it. The delivery plan the gates came from is archived as [history](./history/implementation-plan.md).

**Vocabulary in this page.** An **Attempt** now means the Assessment-level `assessment_attempts` row
(ADR-0065); a **Session record** is the per-Question `attempts` row a finished Session produces.
Older suite narratives and fixture names below sometimes call a per-Question record an "Attempt" —
where they do, read it as the Session record; the Assessment-level model is covered by the
`test:assessment-attempts` suite and the employee/preview suites in the walkthrough section.

## Gates and current status

Gate membership, the suites that serve each gate and the CI jobs they run in are generated in [STATUS.md](../STATUS.md). This page is the gate narrative: what each gate proves and how to run it.

## Test lanes and the harness runner

Every non-e2e suite is a scenario under one harness (`tests/harness`: assertions, lifecycle, environment/clock/wait helpers, the seeded-database lease and the route-handler adapters) and one registry (`tests/registry.ts`: lane, seriality and how the suite runs). The runner (`scripts/test-run.ts`) selects suites by lane, text filter, exclusion, shard and worker count.

The lane table below is generated from the suite registry by `npm run status:generate`; adding a suite is one `tests/registry.ts` entry, then regenerating derives its package script, this table and its membership in [STATUS.md](../STATUS.md). Every `test:*` script outside `META_SCRIPTS` is generated from the registry; `npm run status:check` fails when any generated artifact is stale.

<!-- suite-lanes:start -->
| Command | Lane | What it runs |
|---|---|---|
| `npm test` | fast | every fast-lane suite — no database, no public network (the provider suite uses a local loopback stub), no Python and no build (42 suites; the parity oracle runs as a standalone script) |
| `npm run test:integration` | integration | every integration-lane suite (36 suites; seeded suites clone template databases, while schema/storage/materials-files/template and build-dependent `boot` keep their own setup — `boot` needs `npm run build` first, which CI's quality job provides) |
| `npm run test:all` | both | every non-e2e suite (78 suites) |
<!-- suite-lanes:end -->

Runner flags: `--lane fast|integration|all`, `--filter <text>`, `--exclude <text>`, `--shard i/n`, `--workers <n>`, `--watch` (fast lane), `--list`, `--dry-run`.

- A suite marked `serial` (queue, judge and the template-database contract) never runs alongside another suite.
- A converted suite declares its scenarios with `case(name, fn)` (imported as `case as testCase`, since `case` is a reserved word) inside a synchronous `suite()` callback; each case is a nested `node:test` subtest with its own name, timeout, failure result and `--test-name-pattern` selection, so a failing case does not hide later cases. Legacy async `suite()` bodies still run as one test; the three largest suites (`conversation-assessment`, `configuration`, `egress`) and the largest fast suite (`scoring-editor`) are case-registered, along with `split-pane` and the registry self-test. `configuration`'s longest scenario functions still keep sub-section logs inside their case; the remaining legacy suites migrate incrementally.
- Select a case by name with `node --import tsx --test --test-name-pattern="<substring of the case name>" <file from its registry entry>` (for example `node --import tsx --test --test-name-pattern="Call budgets" scripts/test-egress.ts`). Node treats the pattern as a regular expression, so escape metacharacters such as `(` or `#`, or pass a plain substring.
- Case teardown is covered against a real connection by `test:harness-teardown`: it runs case suites without `--test-force-exit` and proves the database pool closes after both a passing and a failing case.
- `npm test` and `npm run test:integration` default to four workers; `--workers n` overrides it, and `npm run test:all` runs serially. With workers, the integration lane gives every worker its own working database (`<test>_w<slot>_test`), all cloned from one shared template named by `TEST_DB_TEMPLATE_ROOT`, and its own copy of the template's seeded object store; two workers never share a schema, queue or object store. `DATABASE_POOL_MAX=10` against Postgres `max_connections=100` makes about eight workers the practical ceiling.
- TypeScript is split into two programs: `npm run typecheck` compiles the app (`tsconfig.json`: `src/` and the build configs, excluding tests, e2e and scripts) and `npm run typecheck:test` compiles the test/e2e/script program (`tsconfig.test.json`). Both run in CI's quality job.
- CI runs the **changes** job (path/label gate for the heavy jobs), the **quality** job (both typechecks, lint, the docs/status/catalogue checks, production build, boot smoke test — the only build-dependent suite — and the fast lane), a four-shard **integration** matrix (`--shard i/4 --exclude boot --workers 2`), the shared **docker-image** build and the path/label-gated **containers** and **acceptance** jobs. A push gets fast feedback in about a minute and the whole database lane in under five.
- The parity oracle (`test:parity`) deliberately stays a standalone, dependency-free command rather than a `node:test` scenario: it blocks the network and empties `PATH` before importing the scorer. It is the only fast-lane registry entry not run through `node:test`.

## Template test databases (seed once, clone per suite)

The seeded Postgres suites that exercise the demo dataset prepare their database through the harness database lease (`database(profile)`), which clones the profile's template; the schema-only (`test:db`, `test:reseed-conversation-rubrics`), storage (`test:storage`) and authored-text (`test:materials-files`) suites keep their own setup. The first suite run builds one **template** database per seed profile (`pfe_test_tpl_full`, `pfe_test_tpl_pilot`): migrations plus the real demo seed, executed once. Later suites clone it with `CREATE DATABASE … TEMPLATE`, measured in tenths of a second; previously every suite paid the ~15 s full seed (about 24 times per run).

- The template is fingerprinted from the **content** of the library source, migrations, committed data and question material; any change rebuilds it automatically, and local runtime output (the filesystem object store, calibration runs) never does. `npm run test:template-db` covers the resolver, the fingerprint identity and a warm clone.
- Seeded Question Assets and generated Artifacts live in a shared **filesystem object store under the OS temp directory**, keyed by the same fingerprint — never the repository's `data/object-store`. In a sharded run each worker copies that store once (`<store>-w<slot>`) so seeded bytes are readable and uploads never race across workers.
- The test role needs the `CREATEDB` privilege: `ALTER ROLE <role> CREATEDB;` (the CI Postgres user is a superuser). Without it the helper warns and falls back to a per-suite seed.
- `TEST_DB_TEMPLATE=0` forces the old per-suite path; `TEST_DB_OBJECT_STORAGE=0` leaves a suite's own object-store setup in place. `npm run db:test-template -- --profile=full [--force]` builds or rebuilds a template by hand; it takes the same advisory lock as a suite, so a manual rebuild waits for a running clone instead of dropping the template underneath it.
- Suites that deliberately test the seed itself (the persistence suite keeps one real reseed for idempotency) and the storage suite, which owns its object-store setup, keep explicit seeding where they need it. The remaining seeded Postgres suites clone the template.
- Measured after adoption: the lane membership and counts are generated in [STATUS.md](../STATUS.md); the fast lane runs in about 15 s and the integration lane runs in about 2 min across four workers once the production build the `boot` suite needs exists (the boot smoke test is excluded from CI's sharded integration command), down from **508 s** before the template databases were adopted. The browser acceptance suite stays a separate ship-gate/nightly lane.

## G1 — unit baseline

```bash
npm run test:scoring         # deterministic scoring-engine and score-explanation tests
npm run test:questions       # question-input tests
npm run test:scoring-editor  # Scoring-tab ruler + instrument-library logic, rubric group counts, the new-Question Temperature default and the two-token-number Limits form helpers (#144, #210, #212)
npm run test:split-pane      # resizable pane clamp/pointer/keyboard/persistence logic
```

These are offline logic tests over pure functions and the committed catalogue file (`test:scoring-editor` reads it, so its working directory matters). They do not catch a moved end-to-end behaviour; G2 does.

## G2 — fixture parity oracle

The frozen fixture parity oracle and the engine replay below freeze the per-Question **Session
record** shape (`attempts` rows); their "Attempt fixtures" and "Attempt snapshots" are those legacy
records, not Assessment-level Attempts (ADR-0065). The frozen pre-cutover scoring reference (`scripts/parity/legacy-scoring.ts`, built on `src/lib/scoring.ts`) and the legacy Repeat Count aggregation policy (now ported to `src/lib/repeat-count.ts`, frozen against `scripts/parity/legacy-runs-policy.py`) are captured in a committed oracle **before any scoring code moves**. After the Phase 2 cutover deleted the legacy surface, the engine must reproduce this snapshot byte-for-byte.

- **Snapshots:** `data/parity/oracle.json` (Single prompt end-to-end) and `data/parity/multiple-choice-cases.json` (10 Multiple Choice answer-key cases)
- **Attempts covered:** all 12 committed Attempt fixtures — Dimension Scores, Weighted Total, field values and order, prompt-field values, tokens, agent duration and warnings.
- **Validation covered:** both committed Validation fixtures — pass/fail plus per-case fields, prompt fields, warnings, tokens and error.
- **Warning cases covered:** 2 explicit cases built from a committed Attempt fixture — a missing output judgement (field scores null, warning recorded, output aggregate renormalises over the surviving fields) and pipeline warnings plus a missing prompt judgement (warning text and order frozen). The fixture responses themselves all return every judgement, so without these the oracle would never exercise non-empty warnings.
- **Repeat Count covered:** 9 explicit cases in `data/parity/repeat-count-cases.json` that freeze the policy semantics: odd/even median, Python's round-half-to-even for both counts and mean duration, boolean majority (a tie resolves true), first-matching evidence, summed tokens, best-run output selection, field union across runs, single-run passthrough, and missing token/duration defaults.

Run the offline faithfulness check:

```bash
npm run test:parity
```

The check regenerates the oracle and asserts byte equality with the committed snapshot. The Attempt and Validation sections are rebuilt from the legacy TypeScript scoring path; the Repeat Count section is rebuilt from `src/lib/repeat-count.ts`, whose parity cases are proven equal to the frozen Python policy at `scripts/parity/legacy-runs-policy.py` when the oracle is generated (the offline check itself stays Python-free).

It runs with **no network, no provider key, no database and no Python**: only the dependency-free `scripts/parity/paths.ts` is imported before the guards; then it blocks `fetch`, clears the provider key and empties `PATH` before dynamically importing the scorer. The oracle builder never opens a database connection. The Multiple Choice case builder applies the same guarantees, and `test:engine` replays its frozen cases through the Session Engine.

### Regenerating the oracle

Only regenerate deliberately, and only while the frozen pre-cutover reference at `scripts/parity/legacy-scoring.ts` still exists:

```bash
npm run parity:generate
```

The generator:

1. rebuilds the Attempt and Validation sections with the legacy scoring code over the committed fixture bundle;
2. runs every Repeat Count case through the frozen `scripts/parity/legacy-runs-policy.py` with Python 3 and requires `src/lib/repeat-count.ts` to agree exactly;
3. writes `data/parity/oracle.json` deterministically (no timestamps, no absolute paths).

If the fixture bundle changes (for example after re-running `npm run fixtures:generate`), the generator's faithfulness assertions fail rather than silently recording a different oracle. Update the fixtures and the oracle together, and review the diff: a changed dimension score or band is a scoring change, not a snapshot refresh.

A scoring-rule migration that is provably score-identical (for example Count at most at target 0 → Zero at target at target 4, ADR-0054) does not need a live re-record. Refresh only the recorded rubric metadata — `kind`/`target` — from the current seed definitions with the single-purpose `npx tsx scripts/generate-fixtures.ts --refresh-rubric-metadata`; it is deliberately narrow to this rule migration and refuses to write when any recorded value, evidence, score or timestamp would move. Then regenerate the oracle with `npm run parity:generate` and review its diff: it must contain only `kind`/`target` changes, never a score, value or evidence change (#206, ADR-0054).

### Rules

- **Never hand-edit `data/parity/oracle.json`.** It is generated evidence.
- **Do not change `src/lib/repeat-count.ts` without re-running the generator**, because it must always mirror the frozen Python policy at `scripts/parity/legacy-runs-policy.py`.
- **Parity is byte equality, not a tolerance window.** Scores, bands and validation outcomes must match exactly.
- **The oracle is the safety net, not the unit tests.** `test:scoring` and `test:questions` cover pure functions; only G2 covers the end-to-end scoring path.

## G2 — Session Engine fixture parity

```bash
npm run test:engine   # the frozen-oracle replay is the engine suite's first scenario
```

Replays the whole committed fixture bundle through the Session Engine and asserts
byte equality with the frozen oracle, with **no network, no provider key and no
Python** (`fetch` is blocked, `PATH` is emptied, provider config is injected, the
judge is scripted and the queue is never started):

- **12 Attempt fixtures (per-Question Session records):** starts a real Single prompt examinee Session, runs the
  recorded Agent Under Test outputs through an injected `agentRunner` (including
  the finance Question's Repeat Count of 2, with a deliberately non-degenerate
  per-run split so a broken sum/mean aggregation fails the replay), finishes into
  a `scoring` Session record, captures the queued judge request, records
  `judging_started`, and applies the recorded judgement through
  `applyJudgeOutcome`. Dimension Scores, Weighted Totals, bands, field evidence,
  tokens, duration, model, time spent and warnings all match the oracle.
- **G3 on judged data:** each judged Session's projection (Session + Turn +
  Session record, including the judging evidence) is dropped and rebuilt from its Event
  log to identical state.
- **1 Preview Session** replayed through the same async path: the result lands on
  the Session and no Session record is created.
- **Both Validation fixtures:** recorded per-case judgements are scored through
  the engine's field-scoring path and match the oracle's cases and pass/fail
  outcome (the queued validation job reuses the same field scoring — see below).
- **Warning-order edge cases (2):** the missing-judgement and pipeline-warning
  cases are passed through the engine scoring copy and match the oracle warnings,
  dimensions and field results.
- **Repeat Count cases (9):** every frozen aggregation case is replayed through
  the engine aggregation and matches the oracle byte-for-byte.

## Conversation engine, branching and SSE

```bash
npm run test:conversation
```

A real-Postgres, scripted-clock suite with **no provider key, network, Python or sleeping** (the
Agent Under Test is injected; the HTTP boundary uses a one-exchange provider fixture):

- **Type and readiness:** the seeded Conversation Question has a valid Harness Profile (with a
  system prompt) and Reference Conversation, branches on, and the other Capabilities present but off; the
  seeded Session snapshots the harness version, provider model id and effective Session token
  limit; the seeded certificate stores the declared replay expectations; a configuration/capability
  change drops Ready with the exact reason, an employee start is `NOT_READY`, an admin preview still
  starts, and a passing replay restores Ready.
- **Authoring:** an admin can create a Conversation shell through the question API with
  Capabilities (branching) and Materials, and read both back; the live Conversation supplies the
  authored Materials to the Standard harness (developer Test Case material is the fallback).
- **Branching tree:** Turns record a parent link and one active root-to-leaf chain; editing an
  earlier Turn and regenerating a Turn create retained siblings, move the active chain, keep the
  displaced subtree in the Event log and record `branch_created`; the capability gate refuses
  branching when it is off for the Session; the edit/regenerate HTTP path is covered too.
- **Concurrency and capabilities:** two overlapping Turn submissions leave one winner and return
  `409 TURN_CONFLICT` to the loser instead of silently branching; an admin authors a Conversation
  through `POST /api/questions` with `capabilities.branching` and reads it back.
- **Idempotency:** a retried Turn with the same client request id creates no duplicate Turn and
  appends no Event.
- **Session token limit:** the Session token limit (with an 80% warning and an exhausted block that
  tells the examinee to finish and submit) and the per-Turn output-character cap block with
  `423 GUARDRAIL_BLOCKED` and recorded `guardrail_verdict` Events; the authored completion allowances
  clamp each call to the Session tokens remaining, there is no Turn cap and no per-Turn output-token
  cap (ADR-0043, as amended by ticket #363); an oversized reply never enters the transcript.
- **Stop:** a Turn stopped mid-reply settles as `TURN_INTERRUPTED`, records one `turn_interrupted`
  Event with the input verbatim, reason and elapsed time, creates no Turn and no Session record, keeps the
  Session active, is not duplicated by a retried request id, accepts the next Turn, and does not
  block finishing.
- **Branching limits:** editing or regenerating a Turn that is no longer on the active path is
  rejected with a clear error instead of appending a Turn that can never become active.
- **Compose and submit (#143):** finishing needs at least one Turn and nothing else — there is no
  typed Submission path. The Session record stores the Submission composed from the Active Path (the
  final Agent reply plus the generated Artifacts on that path), no `submission_updated` Event is
  written, and the frozen evidence JSON carries the same value (active path, displaced Turns,
  per-Turn tokens and latency, composed Submission, guardrail verdicts, harness/config/model
  provenance, start/end timestamps). A zero-Turn finish is still refused.
- **Expiry and previews:** an expired Conversation with at least one Turn becomes a judged Session
  record with the composed Submission; an expired one with zero Turns is abandoned (the
  `time_limit_no_submission` reason is retired); a Preview Session persists, is judged like a
  Session record when its instrument has rubric fields, and never becomes an Attempt.
- **SSE API:** `GET /api/sessions/<id>/events` returns `text/event-stream`, each frame's `id` is the
  Event sequence and `event` name is the Event kind, both `?after=` and the `Last-Event-ID` header
  resume exactly after a sequence number (the header wins when both are present), no Event is
  replayed, and the stream closes once the Session is terminal after a `stream_end` sentinel with
  `reason: "terminal"`. The planned 55-second rotation writes the same sentinel with
  `reason: "rotation"` and the last sequence (ADR-0020 addendum); the turn/finish routes and the
  401/403 boundary are covered end to end. The retired Submission route and its engine entry point
  are absent rather than merely unauthorised (asserted by `test:security`).
- **G3:** the Conversation projection (Turn tree, composed Submission, Session-record evidence) rebuilds
  from the Event log to identical state.

## Session token limit seam (ADR-0043)

```bash
npm run test:session-limits
```

A pure, no-database unit suite for `src/lib/session-limits.ts`, the one seam that config,
enforcement, scoring, evidence and the examinee view all read: the effective Session token limit
resolves from an authored `maxSessionTokens`, falls back to a legacy scoring `tokenBudget` and then
to the safe default, and skips invalid candidates rather than producing a NaN cap; recorded Turn
tokens sum component-wise; used / limit derives the ok / warning (80%) / exhausted status; and the
authored completion allowance and retry completion allowance (recommended 4,000 / 8,000, resolved
from the harness limits, clamped to the Session tokens remaining, with no retry when the retry
allowance is not greater) size each call. A configuration that omits the allowances resolves the
defaults without gaining a version. There is no Turn cap and no per-Turn token block.

## Conversation chat surface reducer

```bash
npm run test:transcript
```

A pure, no-database/no-browser unit suite for `src/lib/conversation-transcript.ts`:
Session load and the derived active path; idempotent Event application (a duplicate
or stale sequence is ignored byte-for-byte); branch Events moving the active path
while displaced Turns stay in the map/evidence; streaming lifecycle
(`turn_started` → `model_response`/`usage` or `turn_failed`); guardrail warn/block
notices with their human-readable reasons; tool-call and Artifact evidence rows;
reconnect state and replay from the last sequence number; a `turn_interrupted`
Event becoming one interrupted attempt (input, elapsed time, working state cleared,
no Turn) and a `TURN_INTERRUPTED` failure not duplicating the generic notice;
Submission draft updates; terminal Session close; and the POST response never
advancing the Event watermark (the stream owns it).

## Chat view-model projection (spec #63, W2.1)

```bash
npm run test:chat-view-model
```

A pure, no-database/no-browser unit suite for `src/lib/chat-view-model.ts`, the projection from
Conversation transcript state to the ordered items the chatbot Examinee View renders. It covers
message placement (the Session-started notice, then each user Turn paired with its agent reply and
numbered by visible active-path position), attachment ownership (an uploaded Turn input reuses its
signed Artifact link; a forwarded Material resolves its signed Asset link inside the message that
carried it), generated deliverables landing only on the agent Turn that produced them, activity
steps from Tool calls and Skill invocations including failed outcomes, inline system notices
anchored to their Event sequence (a budget warning that landed after a reply renders after it; a
guardrail block names its own limit or violation instead of a generic "Limit reached"), a refused
prompt that stays where it was written, flagged and grouped into one violation notice, a Turn the
examinee stopped mid-reply rendered in place with one "Turn stopped" notice and no Turn number, the branch
notice counting displaced Turns while only the active path is shown, the optimistic/working state
for an appended Turn and the live tool steps, and the dismissible Turn failure, finish, expiry,
connection-failure and finish-error notices.

## Chat markdown sanitiser (spec #63, W2.1)

```bash
npm run test:markdown
```

Renders the shipping `ChatMarkdown` component through `react-dom/server` and asserts external
behaviour: GFM headings, strong text, ordered lists, blockquotes, tables, inline and fenced code and
safe external links (with `rel="noopener noreferrer nofollow"`) render; raw `<script>`/`<img>` HTML
and inline event handlers never reach the DOM; `javascript:` and `data:` links and images are
dropped; output is deterministic for the same reply. The same run also renders the Conversation
case-file rail's Materials (#211): text Material Items and a Markdown/plain-text file's extracted
content render through that one sanitiser (raw HTML and unsafe URLs still stripped), the file's
filename row and download action stay unchanged, image or richer formats keep their current
presentation, and the examinee view only carries extracted text for the Markdown/plain-text formats. This is the untrusted-model-output seam and is the only markdown renderer on the surface.

## State vocabulary (spec #63, W2.3)

```bash
npm run test:vocabulary
```

A pure, no-database/no-browser unit suite for `src/lib/vocabulary.ts`, the one
mapping from frozen stored values to interface copy: every Session status,
Session-record status, guardrail outcome, validation status and Artifact scan status maps
to a word plus a marker tone (an Artifact kind maps to a phrase, with no tone);
`statusMarkerClass()` is the one tone→`status-*` mapping (so `danger` renders as
the shipped `status-blocked`, never a missing `status-danger`); the product vocabulary replaces the
stored token (`unscored` → **No score**, `scoring` → **Scoring in progress**,
`allow` → **Allowed**, `passed` → **Executed**) and stays total over every enum
value; the #174 retirements are asserted — a time-limit Session reads **Finished**
(the stored `expired` token keeps its mapping) and **Not assessed** is gone; the
Preview, not an Attempt disclosure constant is retired (#194); tones follow the
marker policy (Finished = ready, awaiting = pending, failed = danger,
abandoned/Archived = pending/neutral, a no-score Session record = plain text with no
marker); and no copy label is itself a raw stored token.

## Conversation Submission seam

```bash
npm run test:submission
```

A pure, no-database/no-browser unit suite for the one composition in
`src/lib/engine/submission.ts` and the finish rule in `src/lib/submission-draft.ts`
that the engine, the confirmation dialog and the Session report read model share
(#143):

- the composition text is the final Turn's Agent reply on the Active Path;
- the attachments are exactly the Agent-generated Artifacts whose producing Turn is
  on the Active Path, in Event order — Turn-input Artifacts, a legacy manual
  Submission attachment and every displaced-branch Artifact are excluded, and an
  empty Active Path composes nothing;
- the composed value round-trips through the existing stored Submission shape
  (text, Artifact ids, revision time) so the evidence and judge contracts do not
  move;
- the only finish rule is at least one Turn, and the retired content rule no
  longer exists.

`test:conversation` covers the engine path and the G3 rebuild; `test:storage`
covers the HTTP finish: a Session with an uploaded Artifact but no generated file
composes only the final reply, and no `submission_updated` Event is written.

## Attempt Policy and Final Score

```bash
npm run test:policy
```

This suite covers the **legacy per-Question Session-record policy** retained for direct Sessions
and historical evidence (`attempts` rows); the Assessment-level Attempt Policy, its counting across
versions and the per-Attempt result are covered by `test:assessment-attempts` (see the walkthrough
section).

A real-Postgres suite with a scripted clock proving: the pure Final Score
derivation for `first`, `latest`, `highest` and `average` (unscored Session records
counted but never scored); the legacy policy is admin-editable through the question API,
defaults to 1/highest, clamps out-of-range input, and is **excluded from the config
hash** so a policy change leaves the stored Validation and Ready intact; only
finished Session records count against `maxAttempts`, with a start beyond the limit
returning `409 ATTEMPT_LIMIT_REACHED`; opening and abandoning Sessions consume no
Session record; every Session record snapshots the policy in force and later policy changes never
rewrite stored scores/results; an unscored Conversation Session record (a Question with no configured
instrument) derives no Final Score; the dashboard's derived `finalScores` rows (including a null score for a
Conversation-only employee/Question); and a partial question PATCH preserves
answer-option ids.

## Pilot dashboard analytics

```bash
npm run test:analytics
```

A real-Postgres suite over **the frozen legacy-pilot and legacy-full fixture profiles** (the
shipped supplied-seed profiles are proved by `test:supplied-seed`). It proves the legacy pilot
dashboard first:

- groups the pilot Session records (the per-Question `attempts` rows) by Function with counts
  and derived Final Scores (the 20 IT Multiple Choice, 20 IT Ordering and 41 Business Single
  prompt demo Session records), with the pilot Conversation and the Meeting notes Conversation
  contributing 5 scored demo Session records each (#169, #396) — 91 scored Session records in
  total, all Assessment-level Attempts;
- derives one scored Final Score per scored Session record, with the null-score rows the demo
  leaves where no scored type exists for a group;
- reports per-Question usage covering exactly the five pilot Questions, with a score
  histogram that counts only scored Session records;
- proves Preview Sessions are excluded from every analytic, including token usage, by
  finishing a real Preview Session between two builds and asserting the dashboard is
  unchanged;
- proves abandoned examinee work adds no Session-record count but still contributes its real
  token spend to the per-Question usage figure;
- narrows all of it with the Function filter, which now offers **Business** and **IT**.

It then reseeds the legacy **full** profile and repeats its original assertions over the
whole legacy demo: 288 scored Session records (288 Assessment-level Attempts in total, with no
pre-instrument unscored rows left after the clean reseed #394) with the instrumented
Conversation Session records in the scored set, per-Question scored/awaiting splits (all
awaiting counts are 0) and recorded Agent Under Test token usage — including the not-ready
Question with zero Session records.

## Session report and Session register

```bash
npm run test:session-report
```

A real-Postgres suite over the offline seed with an injected Agent Under Test (no
provider key, network, Python or sleeping) proving the read-only Session report:

- a stored **scored** Conversation Session record exposes the instrument's per-field evidence —
  value, elicited state, Active-Path Turn anchor and verbatim quote — with the
  protocol v5 judge identity, while a pre-instrument Session record stays unscored with
  its frozen evidence (no backfill);
- a stored Conversation Session record exposes its frozen evidence — the active path,
  displaced Turn ids, per-Turn tokens/latency/model, tool calls, Session tokens
  against the Session token limit, guardrail verdicts (including a blocked
  verdict), the composed Submission and the provenance (provider model id, Session
  start/finish; the configuration hash stays in the read model and evidence, it is not
  printed in the report copy);
- scored Session records expose the stored EvaluationResult: dimension scores, the
  Multiple Choice answer key, Single prompt rubric and prompt-field evidence, tokens
  and judge duration, so a result can be explained and replayed;
- generated Files-Out Artifacts appear as the confirmed final response's files,
  every attached id was generated on an Active-Path Turn, and the report can mint an
  app-signed short-lived download URL (the secret never appears in the URL);
- Preview Sessions derive the same evidence shape from the Session projection,
  are flagged as previews, have no employee or Attempt, and a scored Preview
  keeps its result flagged as a Preview;
- the **Session report read model** (#359) returns the complete page view once: the
  frozen report, the pinned Question and its field source references, the Turn prompt
  Event anchors (matching the Event log), the peer comparison supplied through the
  injected loader (the loader receives the pinned Question and the viewed employee),
  and the signed deliverable Artifact and material Question Asset download views;
- pinning (#359): a stored Session reads at its pinned configuration version while a
  later edit moves the live Question (the stored view keeps its pinned version and
  field source reference while the live Question differs), the edit and a rollback
  append new configuration versions, a Preview Session started at the edited version
  keeps its own pinned version and field source reference after the rollback, and a
  Session whose pinned version row is gone falls back to the current Question for
  identity without borrowing that configuration version's field source references;
- the Session register lists **Employee Sessions** and **Preview Runs** in
  separate groups, excludes abandoned Sessions and is scoped to the Question;
- the refreshed report presentation (#178/#180): **Scoring is the first rendered
  section** and **no Overview section exists** (a stale `#overview` link falls back to
  the first section); the Score plate prints the hero out of 100 and the
  **Dimension · Weight · Weighted Score** table with a totals row; the per-field
  breakdowns follow the approved expanded order (Instructions given to the assessor →
  Scoring Criteria → counted/found evidence → Feedback/Tips → one Related course line
  marked "(coming soon)"); a refused input renders **Examinee · Blocked message** with
  one **Message blocked** notice naming the configuration guardrails; Session details
  prints Function, Question type and Score out of 100 with no Question key and no
  image-materials row; a historical Session record renders only stored content and never
  fabricates an overview, tip or peer figure;
- the report instructions and CSV export (#418): the instruction disclosure shows
  **Assessment criteria** then, only when authored, **Question-specific guidance**, both
  as sanitised markdown with template identifiers left verbatim; the Conversation
  **Deliverable** text renders markdown with its generated Artifact rows intact; and the
  admin-only **Export CSV** route returns one row per Rubric Field with the report and
  Session metadata (Question, Assessment, Examinee, Attempt context, session score,
  dimension weights and scores) repeated on every row, the stored criteria/guidance,
  assessor scoring criteria and short evidence, safe quote/comma/newline escaping,
  filename `session-<id>-report.csv`, no transcript or Deliverable content, and the same
  401/403 admin authorisation and 404 foreign-Organization refusal as the report page;
- the peer comparison seam (#179/#180): only other employees' stored **scored**
  Session records at the same Question count, the viewed employee is excluded, Preview
  Sessions are excluded, field averages come from stored per-field results, and a
  measure below the low-sample threshold reads **Not enough peer attempts yet** with
  no marker or delta;
- the shared read-authorisation seam allows an employee their own examinee records and
  an admin the Organization's Session records and Preview Runs, while a colleague's or a
  Preview Session record is refused; the record is frozen, so an active Session is
  rejected. In the browser route, an employee visiting `/sessions/[id]` is redirected to
  the Assessment report for its Attempt (or refused for a legacy direct Session); the
  per-Question Session report is an admin surface (#344), proved by the Assessment report
  e2e spec;
- the **Single prompt Transcript** (#411, ADR-0078): a Single prompt report exposes its
  transcript evidence without fabricating Conversation evidence; a scored record opens on
  **Scoring** and renders **Scoring · Transcript · Interrupted attempts · Session details**
  with no **Deliverable** tab, the Scoring section no longer repeats the Agent output
  panel, every Repeat Count run is shown separately with its own reply, tokens, latency
  and model (the per-run tokens sum to the stored aggregate), attached and forwarded file
  inputs and generated Artifacts are linked to their Turn, and guardrail warnings/blocks,
  refused attempts and interrupted attempts appear in Event order; a Preview Run exposes
  its stored Turn evidence; historical records with only a stored result-level Agent
  output still show it without inventing run evidence, records with no frozen Turn or
  Agent-output evidence show the honest no-transcript note, and the rendered report tests
  cover the default section, tab set and absence of the moved Agent output panel.

```bash
npm run test:peer-comparison        # pure: the org/Question aggregate and the track formatter
npm run test:peer-comparison-seam   # DB: the repository aggregate's scope and exclusions
npm run test:rubric-display         # pure: Scoring rule words, count/found evidence, Related course map
```

## Employee walkthrough suites (#342–#346, #365–#368)

```bash
npm run test:employee-home             # pure: Employee home mapping
npm run test:employee-assessments-list # pure: Assessments list view mapping
npm run test:employee-assessment-report # pure: per-Attempt Assessment report computation
npm run test:assessment-preview        # pure: admin Assessment preview gate and in-memory report
npm run test:assessment-report-body    # pure render: shared Report body in employee and Preview Run contexts
npm run test:assessment-attempts       # DB: Assessment-level Attempt domain and read models
```

The fast suites need no database, browser or network; `test:assessment-attempts` is a real-Postgres
suite (described under the persistence foundation above).

- **`test:employee-home`** (`src/components/employee-home/presentation.ts`, #345; T-005/#365/#368;
  #412; T-20261217-001): the settled employee navigation (Insights removed, Assessments and Course
  Library present), the Start / Resume hrefs (no Retake, no per-Question report link), the page-head
  status strip and the All Assessments targets; the revised home helpers — the learner-label
  descriptions (prefix dropped, start with the verb), the terminal-full-stop removal on coaching
  items and the shortened first Next Steps course title; the retired row metadata and the
  Upcoming-only card; the four learner labels (`STANDING_BANDS`/`FLUENCY.level = Practicing`, four
  ladder segments and definitions) and the three Assessment types whose names and totals derive from
  the ten-course catalogue; the course counters and **Your course journey** are gone while **Your
  assessment journey** remains; **Key takeaways** render the shared general prompting advice
  catalogue (up to two strengths and two improvements, de-duplicated by advice, behaviour fallback
  for custom fields, safe fallback, and the honest empty state only when no scored field outcomes
  exist) and the Foundational Next Steps column; the dashboard model's Next Steps rule and its
  empty state; the Admin Organisation overview's four bands and 64-dot
  distribution; and a whole-`src` scan that no old five-label name survives outside the seeded rubric
  label.
- **`test:employee-assessments-list`** (`src/lib/employee-assessments-list.ts`, #342, #417): two tabs
  only (Outstanding / Completed, legacy `?tab=scoring` resolving to Completed), Status and Assessment
  type labelling, Attempts `N of N` / Unlimited wording, completion date, the plain Score with no
  Attempt context and never fabricated while scoring, separate Start/Resume and View report /
  New attempt actions (disabled buttons stay present; New attempt only when `canRetake` and not
  scoring), the shared List controls spec and client-side keyword/type/status filtering and sort
  orders, `?expanded=<assessmentId>` parsing, and the absence of "demo" or "Assessment result" from
  the view text.
- **`test:employee-assessment-report`** (`src/lib/employee-assessment-report.ts`, #344; canonical
  result #357; #365/#367; #406): the canonical `assessment-attempt-result.ts` computation — composition,
  weights, per-question contribution, 0-rule/zero flags, dimensions and cohort parity — then the T-002
  worked examples (mixed 74.4, zero 49.4, MCQ-only 66.7, weighted-only 78.2, weighted zero 40.7),
  including a proof that the report renders the canonical result rather than re-deriving it; the
  `scoring`, `incomplete` and completed states; the Assessment comparison thresholds (peer average and percentile at ≥1 peer Attempt,
  zero-peer fallback only, self excluded, strict-lower percentile); the four-band Learner
  label (Foundational/Emerging/Practicing/Fluent, ranges and T-005 definitions) on every completed
  Attempt, including answer-key-only and Ordering, while pending and incomplete reports show none;
  **general prompting advice from the code-owned catalogue** (#406, ADR-0075) — a short
  Instruction Structure field cannot be averaged away by other fields or Questions, a field met in
  full is never wrongly a gap, repeated occurrences and fields sharing one advice collapse to one
  item while the model keeps every contributing key/behaviour for **Next steps**, advice is ordered
  best-first / worst-first with no em-dash, no Rubric Field label or key / Question detail / stored
  overview / prompting-tip line / met-or-not-met status reaches the cards, missing stored commentary
  still yields advice from scored field outcomes, and the inventory guard fails when any seeded-bank
  field (the `questions/*/rubric.json` and seed-content keys, the default five Conversation rubrics
  and the default Single prompt fields) lacks an explicit catalogue entry; the explicit
  behaviour/course mapping and the unclassified state (including the bank guard that every authored
  field key is mapped or explicitly Unclassified), the authored Deliverable Behaviour tag override
  and its advice fallback, **Next steps** (up to three Course Library links with category and
  length and the fallback title/note; an answer-key-only Attempt always lists the three Foundational
  AI Skills courses and never the answer-key concept course, while a mixed Attempt keeps that concept
  course), feedback coverage facts and plain-language honest empty states (not-elicited, missing
  outcome, no field outcomes, counted-as-zero Questions) for weighted/mixed reports, the
  answer-key-only report suppressing the zero, feedback, coverage and no-label/no-breakdown notes,
  and zero-weight dimensions removed from rows, points and courses (Deliverable 50 / Prompting 50 /
  Token Efficiency 0); the employee client view stripping coverage diagnostics, field keys and
  behaviour tags and carrying only the rendered advice sentence; the 0-rule wording; the context
  line with Final Score and source Attempt; and the report actions (no Retake).
- **`test:assessment-preview`** (`src/lib/assessment-preview.ts`, #346; canonical result #357): the
  material-valid preview gate (Ready never gates an admin preview, empty Assessments block, the first
  blocker's reason word for word); the in-memory preview report input from Preview Sessions through the
  same `computeAttemptResult` and report computation, carrying the canonical `result`; no
  cohort/peers/percentiles, no Final Score and no Attempt context; no fabricated figures while scoring
  or incomplete; a mixed preview's score, dimensions, four-band learner label, general
  prompting-advice feedback and Next steps anchors; and the never-published Draft snapshot.
- **`test:assessment-report-body`** (`scripts/test-assessment-report-body.ts`, #358; #367; #406): renders the
  shared Report body and both Assessment report page frames through `react-dom/server` (no database,
  browser or network). It pins both completed bodies: the **Dossier C** body for a weighted or mixed
  Attempt — score/comparison/label rail, Next steps, Result breakdown and two-up coaching cards
  rendering one-sentence general prompting advice (no field labels, Question detail, stored overview,
  prompting-tip line or met / not-met status), the Attempts selector, the four learner labels and
  Next-step links/fallback — and the one-card answer-key body for a Multiple choice, Ordering or
  mixed answer-key-only Attempt — score wheel with the peer comparison below it, learner label with
  all four definitions, the three Foundational AI Skills Next steps and no breakdown, feedback,
  zero note or no-info notes — in the employee Attempt and Preview Run contexts; the scoring,
  incomplete and answer-key-only not-applicable panels with Preview Run wording and actions from the
  presentation context; notes from the model or the preview presentation context with the report
  computation read-only and no rewrite shim; each coaching card capped at three advice items while the
  model keeps every point; and the preview frame with no second card implementation, copied
  report-card CSS or note rewrite.
- **`test:assessment-attempts`** (`scripts/test-assessment-attempts.ts`, #338; canonical result #357;
  deferred scoring #366; skip/submit #420): see the persistence section for the full scenario list
  (lifecycle, deadline, policy across versions, Submit/auto-submit, equal-question@1, Final Score,
  read models and Ready gate), plus an explicit early Submit that settles live Sessions (Turns
  finish into their pending record, zero Turns abandon), scores once, counts unanswered Questions 0
  and consumes one Attempt; the viewed and cohort dimension-score parity from the one result module;
  and the deferred-scoring proofs: a finished Attempt Question persists a `pending` Session record with no
  score, `resultJson` or judge job; Submit and deadline auto-submit score/queue every pending Question
  exactly once; a repeat Submit and read reconciliation are idempotent; pending/unanswered/unscored/
  failed Questions count 0; direct and Preview finish scoring stays unchanged; and seeded Attempts
  score through the Submit path.

The **Course Library** page (#340; #365) has no separate unit suite; its ten-course grouped catalogue
source is covered by the employee e2e spec and the report suite's course anchors. Its grouping, the
home journey totals and the four-band catalogue are asserted in `test:employee-home` and the
`test:employee-assessment-report` Next steps.

## Attempt clock suite (#356)

```bash
npm run test:attempt-clock            # DB: due predicate, reconciliation and read-surface expiry
```

A real-Postgres suite with a scripted clock, injected fake Session finalisers and the production
Session Engine finaliser:

- the due predicate (`in_progress` at/after the deadline; a submitted Attempt is never due) and
  the one-clock remaining-seconds arithmetic;
- reconciliation hands live Sessions to the injected finaliser before the Attempt auto-submits
  with `time_limit`, reports the Attempts it settled, is idempotent, catches a finaliser failure,
  and leaves not-yet-due Attempts in progress; it then invokes the deferred-scoring port for
  submitted Attempts that still hold `pending` Session records (#366) and retries it safely on
  reads without re-scoring or re-enqueuing a Session already past `pending`;
- every Attempt read surface — Assessments list, home, entry, state and report input — returns
  already-expired state without the caller expiring first;
- the production Start/Resume path refuses a due Attempt that has a live Session with
  `ATTEMPT_DEADLINE_PASSED` while the Session is finalised first and the Attempt auto-submits, so the
  Session Engine finaliser never re-enters reconciliation;
- the direct-Question access gate delegates its live Sessions to the same clock and Session Engine
  finaliser, so an expired direct Session is abandoned with no Session record and no second
  wall-clock deadline.

## Session runner suite (#353)

```bash
npm run test:session-runner            # pure: delivery-mode seam and headless Session runner
```

A pure, no-database/no-browser unit suite for the shared Session runner module
(`src/lib/session-runner/`), the one take surface behind the employee direct Session, the
Assessment Attempt journey, the admin Question preview and the admin Assessment preview:

- the three delivery adapters carry only what differs — the `POST /api/sessions` start payload
  (a Preview Run never carries an Assessment or Attempt), whether the Attempt countdown applies,
  resume, where finishing goes (direct home, Session report, preview single-turn result) and the
  Preview disclosure; the Attempt countdown appears only in Attempt mode, and a direct employee
  single-turn finish leaves for `/employee` (#366);
- the quiz skip/save and Submit-confirmation policies (#420): an empty Multiple choice, untouched
  Ordering scramble, empty/below-minimum Single prompt and zero-Turn Conversation skip; a valid
  Single prompt and touched Ordering save; a non-empty prompt below 10 characters blocks, and
  `quizUnansweredCount`/`quizSubmitNeedsConfirmation` drive the confirmation copy;
- a fake delivery adapter plus a stubbed Session HTTP boundary drives `start`, `resume`, `sendTurn`
  (append/edit/regenerate with pending inputs), `finish` and the delivery's finish outcome through
  the same headless controller the React runner uses — no browser and no database (the controller's
  legacy attempt-handoff outcome is still exercised there; the shipped Attempts are the quiz
  journey, whose arrows/Submit are covered in the browser journeys);
- single-turn recovery finishes a stored Turn through `finish` instead of resubmitting it and settles
  by delivery: a legacy Attempt finish outcome hands off only (no stored result/scoring), direct →
  return home (never a per-Question result), Preview → result/scoring/closed as before; abandoned
  zero-Turn notices are kept.

The existing take-surface browser journeys (`employee-attempt-journey`,
`employee-assessment-report`, `admin-assessment-preview`, `session-assessment-delivery` and the
walkthrough spec) cover the rendered surfaces on all four mount points.

## Authoring-draft suite (#355)

```bash
npm run test:authoring-draft          # pure: Question/Assessment drafts, imported config and the client-safety import graph
```

A fast, framework-free suite covering the two pure authoring draft modules:

- **Question draft** (`src/lib/question-draft.ts`): load a saved Question into the
  draft, edit fields/options/reference turns/limits through the pure helpers,
  validate with the shared task-scope, goal/limit and configuration-normaliser
  contracts (an unapproved Model returns the server normaliser's own message),
  and build the one workbench save payload — shell, normalised configuration,
  Materials and the answer-key `materials` slot. It also loads/edits a Single prompt's
  Reference prompt attachments and Forwardable Material permission, checks that
  adding/removing an attachment dirties the draft signature, builds the save payload
  with (or omits, for a text-only prompt) `referencePromptAttachments`, and imports a
  configuration carrying them (#408/#410). Imported-configuration
  application and the Add question placeholder defaults/type change/create payload
  round out the two entry points, with `importedConfigurationValues` as the shared mapping.
- **Assessment draft** (`src/lib/assessment-draft.ts`): record ↔ draft mapping,
  time-limit and due-date validation, PATCH payload (including an older payload
  carrying the retired report-granularity value being tolerated and ignored),
  the shared publish blocker and examinee count, and the unsaved-draft preview
  gate delegating to `assessment-preview-gate.ts` (published passthrough,
  no-Questions, missing Question, first material blocker and open gate).
- **Client safety**: a static import-graph check asserts
  `question-configuration-contract.ts`, `assessment-preview-gate.ts`,
  `question-draft.ts`, `assessment-draft.ts` and `canonical.ts` pull no Node
  built-in, env, DB, repository, operator-console, cost, React or server-facade
  module. The production client build remains the end-to-end proof.

`test:questions` and `test:assessment-preview` stay standing; the time-limit
helpers it used to import from `AssessmentBuilder` now come from the pure
Assessment draft module.

## Application revision wave suites (#414–#429)

These suites pin the revision wave's shared foundations and changed contracts:

```bash
npm run test:ui-foundations            # pure/render: authored icons, icon actions, no-uppercase and width-stability rules
npm run test:list-controls              # pure: List controls query/sort/filter helpers and both toolbar modes
npm run test:admin-assessments-list     # pure: Admin Assessments list mapping, Submission N of M and Preview action (#415)
npm run test:reference-material-picker  # pure: Reference picker eligibility, preview shaping and disclosure contract
npm run test:answer-key-config          # pure: answer-key Questions author/export/import/snapshot no Materials
npm run test:examinee-directory         # pure: Add examinee drawer search/function/department/sort and select-all helpers (#425)
npm run test:mcq-bank                   # pure: the supplied 134-question MCQ bank mapping, grouping and full-only seed boundary (#429)
```

- **`test:ui-foundations`** (#414): the eye/bin/list/document icon additions, the square icon-only action
  contract (tooltip + accessible name; Delete still confirms), a `src/**` scan for uppercase/tracking-wide
  classes and `text-transform: uppercase`, sentence-case medium table headers/row titles, the reserved
  scrollbar gutter and matched empty-state width, and the DESIGN record claims. `test:list-controls` covers
  `parseListControls`/`listControlsHref`, canonical query serialisation, sort order and filter matching,
  plus URL-held and controlled toolbar rendering.
- **`test:admin-assessments-list`** (#415): the Admin Assessments list's List controls spec (keyword over the
  name, Status All / Published / Draft, Assessment type All types plus the three types, Sort by Updated
  newest default / Name A–Z / Status), URL state parsing and canonical hrefs, filter/sort application,
  the Submission `N of M` label from distinct submitted employees, and the eye Preview action's open/disabled contract (first blocker reason and fallback). `test:assessment-attempts` proves the
  read-model `submittedEmployeeCount` is distinct per employee while `submittedAttempts` counts
  Attempts, and `e2e/assessments.spec.ts` covers the columns, icon actions, toolbar/sort, copied-URL
  reload and no-match state; `e2e/admin-assessment-preview.spec.ts` pins the disabled Preview reason.
- **`test:reference-material-picker`** (#419): eligibility delegates to the Reference-attachment gate;
  attached state, empty messages, preview metadata/excerpt truncation/image URL fallback and the picker's
  multi-select/Apply/Done/Escape/focus contract. `e2e/forwardable-materials.spec.ts` walks the picker on
  the Reference prompt and a Reference conversation Turn.
- **`test:answer-key-config`** (#421): Multiple choice and Ordering carry no Materials in config
  draft/export/import/readiness/snapshot/examinee derivation; legacy stored answer-key Materials stay inert
  and clear on the next save; weighted Question Materials and answer-key Problem statement/Expected output
  are unchanged. `test:materials`, `test:materials-files`, `test:configuration`, `test:answer-key`,
  `test:ordering` and `test:authoring-draft` are updated to the same contract.
- **Session report (#418)**: `test:session-report` now covers the two labelled markdown instruction blocks
  (Assessment criteria then authored Question-specific guidance), Conversation Deliverable markdown with
  Artifact rows, and the admin-only CSV route's columns, RFC 4180 escaping, repeated metadata, no
  transcript/deliverable body and admin/Organization access refusals; `test:assessor-context` proves the
  Single prompt judge request carries the guidance, and `test:rubric-display`/`test:markdown` pin the
  rendered blocks.
- **Skip/Submit (#420)**: `test:assessment-attempts` covers always-available early Submit, live Session
  settlement (Turns finish into a pending record, zero Turns abandon), the unanswered 0-rule, one Attempt
  consumed and idempotent repeat Submit; `test:attempt-clock`/`test:session-runner` pin the deadline and
  skip/save/confirmation policies. `e2e/employee-attempt-*`, `employee-ordering-journey`,
  `employee-mixed-quiz-journey` and `employee-multi-question-journey` walk the new Next/Submit behaviour.
- **Validation weights (#428)**: `test:validation` resolves the owning Assessment's current weights for
  both Single prompt and Conversation Reference Score/roll-up, propagates effective weights through queued
  settle, reads legacy records from recorded Question weights without fabrication, shows the stale marker
  without rewriting stored results or Ready, and exercises no-owner/unresolved fallbacks;
  `test:scoring` pins the dimension-weighted Reference Score, `test:conversation-assessment` the
  Conversation certificate, and migration `0042` adds `validations.effective_weights_json`.
- **List surfaces and chrome (#416/#417)**: `test:list-controls` covers the extended shared toolbar
  (extra date/text fields, Clear, Directory controls); `test:question-log` covers the Session register's
  kept filters, Preview numbering and new Finished/Score sorts; `test:employee-assessments-list` pins two
  tabs (`?tab=scoring` → Completed), status/type/completion/plain Score columns, `N of N`/Unlimited
  Attempts, separate View report / New attempt actions and the toolbar filter/sort mapping. E2E
  `admin-accounts`, `assessments`, `employee-assessments-list`, `employee-walkthrough` and the session
  journeys walk the toolbars, sorts, URL state and icon actions; #423's chrome/copy removals are pinned in
  `test-chat-view-model`, `test-ordering`, `test-session-runner` and the session e2e specs (TypeMark
  label-only, no Attempt figure in the band/Exit/handoff, no single-turn sub-line; the band, arrows and
  Exit themselves remain).
- **Builder, Examinees and answer-key surface (#422/#424/#425)**: `test:session-runner` renders the
  simple single-column answer-key card and proves weighted surfaces keep their workspace;
  `test:examinee-directory` pins the Add examinee drawer's keyword/Function/Department/sort and
  select-all-over-filtered helpers; `e2e/assessments.spec.ts` covers the direct `Untitled assessment`
  draft, in-place Add question placeholders, icon actions, no tab ledes, the scrollable Add examinee drawer
  with Select all matching / Clear matching, focus return, selected table and Remove. Integration
  `test:configuration` covers the placeholder creation/defaults path.
- **Config files v2/Assessment config (#426/#427)**: `test:configuration` round-trips Question
  `pfe-question-config/2` exports/imports with embedded file/image/reference-asset bytes, dedup and v1
  compatibility, plus `pfe-assessment-config/1` exports/imports covering settings, order, fresh keys, no
  Examinees, asset recreation/dedup, the 25 MiB Assessment cap and the 10 MiB nested-Question cap, with
  part-naming refusals and auth/Origin rules. `test:answer-key-config` keeps answer-key files Materials-free;
  `e2e/config-file-actions.spec.ts` covers Question export/import and Assessment export/import.
- **Seed (#429, supplied pack)**: `test:mcq-bank` proves the 134-row workbook mapping (IDs/keys, titles, scenario+stem,
  A–D options, choose-two multi-select pairs, rationales, time limits) and the 70/32/32 category grouping;
  `test:supplied-seed` proves both shipped profiles: the nine supplied Questions in four Assessments
  (AI Foundations Check 5 MCQ + 1 Ordering; the three Conversation Assessments), all Ready, the exact
  audiences/history, and full adding exactly the three published bank Assessments delivered to all
  employees with no bank Attempt history; no retired demo Question is seeded.

## Answer-key family and Ordering suites (#400–#404)

```bash
npm run test:answer-key               # pure: the family definition, semantic helpers, static scan and builder copy
npm run test:ordering                 # pure/render: Ordering authoring, readiness, scramble, scoring, result view and config-file round-trip
```

`answer-key` pins the one answer-key family predicate (`isAnswerKeyQuestionType`)
and its derived weighted negation: every semantic helper — applicable dimensions,
default configuration, config sections, Validation, Materials channels, readiness
and the Attempt result/report — must agree with the family for every Question
Type. A static scan allowlists only type-specific presentation, type enumeration,
storage-shape and type-specific answer-key validity branches (the family
definition, the Answer options / Ordering items editors and their Ready key checks
in `answer-key-readiness.ts`, Multiple choice wording and multi-select marks), so a
later answer-key Question Type cannot be silently treated as weighted. The suite
also pins the Assessment builder's answer-key-only weighting copy (#404), and the report's
answer-key semantics: a completed answer-key-only Attempt (Multiple choice and/or Ordering) gets its
learner label and the three Foundational AI Skills courses with no concept course, while a mixed
Attempt keeps its honest empty-feedback note and the concept course for a below-full answer-key
Question.

`ordering` covers the Ordering authoring contract and Session presentation:
type acceptance and creation defaults (a default empty item set), the specific
Not-ready reasons (fewer than two items, an empty item, duplicate text) and a
Ready key with no Validation, the Ordering-only workbench sections, item order
as the answer key through draft save/import/export, and the configuration file's
type-mismatch refusal. It pins the stable server-side scramble (never the key
order, seeded by the Question key and the item set rather than the key order,
positions 1..N, only id/text/label in the take payload), the text-ranked snapshot
ids that never sort back into the key, the exact-order
scorer (exact 100, reversed/partial/empty 0, frozen items, submitted order,
correct order, correctness and Rationale), the Ordering score-explanation
wording (every item in the correct position, no judge), the rendered
`OrderingAnswer` plate and the arrangement list, and the shared Type mark.

The integration suites prove the rest of the stack: `test:engine` runs the
Ordering Session lifecycle (ordered answer channel, exact/reversed/partial/empty
results, duplicate/missing/unknown/non-integer rejections, Preview stays
non-Attempt); `test:configuration` creates an Ordering Question inside an
Assessment, saves/reorders/versions its items with Rationale and examinee-only
Materials, proves stored ids never sort into the answer key, and round-trips
export/import; `test:assessment-attempts` covers the
saved reorder (a pure reorder is a new ordered answer), deferred synchronous
scoring exactly once at Submit, the deadline path counting an unanswered
Ordering Question 0, and the canonical result composition/makeup/dimension
rules including a mixed four-type Attempt; `test:employee-assessment-report`,
`test:assessment-preview` and `test:assessment-report-body` cover the
answer-key-only and mixed Ordering report, preview report, learner label, Next
steps/foundation courses, peer comparison below the wheel and builder copy.

## Turn/finish seam suite (#354)

```bash
npm run test:turn-finish             # DB: Turn intake, Agent run, Turn commit, Session finish and the commit kernel
```

A real-Postgres suite (no provider transport, Python, browser or HTTP) that drives the
internal Session Engine modules directly with a scripted clock, fake Agent runners and a
fake judge dispatcher:

- **Turn intake** (`src/lib/engine/turn-intake.ts`): idempotent replay, active-path branching
  validation (editing a displaced Turn is refused) and pre-call refusal (the exhausted
  Session token limit records one `turn_refused` Event with its verdict sequences and
  replays without a duplicate on retry).
- **Agent run** (`src/lib/engine/agent-run.ts`): completed, blocked (the Tool-step limit
  through a strategy `GUARDRAIL_BLOCKED`) and interrupted (a Stop during the model call,
  and a Stop that lands after the reply and aborts the commit) outcomes.
- **Turn commit** (`src/lib/engine/turn-commit.ts`): Turn/usage/Event writes, the
  `branch_created` and `user_prompt` Events, the Event hash chain, and the one shared
  refusal/interruption recorder.
- **Session finish** (`src/lib/engine/session-finish.ts`): Submission, Session-record
  creation (the per-Question `attempts` row), usage attachment and judge dispatch;
  Multiple Choice scores synchronously against the legacy oracle; a multi-Turn
  Conversation creates no Session record or judge job until explicit finish or
  time-limit expiry, and each creates exactly one; zero-Turn expiry abandons without a
  Session record; finish attaches the Session's usage rows to the new Session record,
  and the Open-Ended deferred path enqueues its judge job against the Turn and Session
  record.
- **Session commit kernel** (`src/lib/engine/session-commit.ts`): the locked active-Session
  re-check (skip versus throw), single-writer row writes and projection-rebuild parity for
  finished, expired, abandoned, scored and facade-finished terminal Sessions.

The engine, conversation, files, screening and egress suites stay unchanged; the projection
rebuild part of the engine suite remains the G3 gate.

## Artifact uploads, storage and signed links

```bash
npm run test:storage
```

A real-Postgres suite with **no provider key, public network or Python**
(`OBJECT_STORAGE=memory`, `MALWARE_SCANNER=deterministic`, local stubs for S3 and
clamd):

- **Validation:** extension + declared MIME + magic bytes agree for PDF, DOCX,
  XLSX, CSV, TXT, MD, JSON, PNG and JPEG; unsupported types, MIME/magic mismatches,
  empty files, invalid JSON and oversize files are rejected with machine-readable
  codes.
- **Scanner port:** the deterministic scanner passes clean files, detects the EICAR
  test signature and simulates an outage; the ClamAV INSTREAM client is proven
  against a local clamd stub for OK, FOUND and unexpected replies (an unexpected
  reply is an error, never a pass).
- **Storage:** the S3-compatible adapter issues SigV4 PUT/GET/DELETE to a local
  HTTP stub — authorization header and payload hash are checked, the object round
  trips, a missing key reads as null, and credentials never appear in the URL.
- **Engine path:** a clean upload is content-addressed, recorded in the Artifact
  projection and as an `artifact_added` Event; identical bytes in the same Session
  deduplicate, identical bytes in another Session share one storage object; an
  infected or unscannable upload is blocked before any row or Event exists.
- **HTTP boundary:** authenticated multipart upload (401 unauthenticated, 403 for a
  colleague) returns Metadata plus a signed `downloadUrl`; the URL streams the
  bytes and MIME type without a cookie, while a tampered or expired signature is
  refused with 403; listing a Session's Artifacts returns fresh signed URLs.
- **Composed deliverable and evidence:** an uploaded Session Artifact stays stored
  evidence but never joins the composed Submission, a Turn is all the finish rule
  needs, no `submission_updated` Event is written, and the Session-record evidence keeps
  every Session Artifact id.
- **G3:** the Artifact projection rebuilds from the Event log with identical ids
  and content hashes, and the chain still verifies.

## Session Engine and G3 projection rebuild

```bash
npm run test:engine
```

A real-Postgres, scripted-clock suite (no provider key, network, Python or sleeping)
that drives the engine facade and the authenticated HTTP boundary (this suite still calls
the per-Question Session record an "Attempt"; the Assessment-level Attempt model is
covered by `test:assessment-attempts`):

- **Lifecycle:** start/read/turn/finish for Multiple Choice Selection; explicit finish;
  time-limit expiry through the injected clock (a zero-Turn Session is abandoned with no
  Session record, an expiry with Turns becomes a Session record, and clicking Finish at the deadline
  returns the expired outcome rather than an error); a timed-out Session does not block a
  fresh start; one active examinee Session per employee per Question (also enforced by a
  partial unique index); Preview Sessions are persisted and never become Session records or
  appear in analytics; an unauthorised read never lazily expires someone else's Session;
  deleting a Question with recorded Sessions is refused unless forced.
- **Event log:** per-Session monotonic `seq`, prev-hash linking and content hashes; an
  edited payload or reordered event breaks verification; finishing events carry the
  serialised Session-record snapshot so projections replay byte-identically.
- **G3:** for a finished examinee Session, a finished Preview Session, an expired Session
  with a Session record and an abandoned zero-Turn Session, the whole projection is dropped —
  the Session row itself, its Turns and its Session record — and rebuilt from the verified Event
  log to an identical state. The Event log has no foreign key to the Session projection,
  so the rebuild works from zero; a tampered log refuses to rebuild, and a rebuild never
  appends or removes an Event.
- **Scoring parity:** Multiple Choice results through the engine replay the frozen
  `data/parity/multiple-choice-cases.json` bundle (10 cases) byte-for-byte: single-select
  correct/wrong/extra selection, multi-select all/partial/negative/all-options, empty
  selection, and the recorded time-limit endpoints. The offline `test:parity` check also
  reproduces that bundle from the legacy scorer.
- **Single prompt async judging:** the engine runs the Agent Under Test through the
  provider seam, records `model_request`/`model_response`/`usage` Events, finishes
  into a `scoring` Session record and dispatches the judge job in the same transaction; a
  dispatcher failure rolls the whole finish back. `applyJudgeOutcome` produces the
  scored result through the moved scoring math (idempotently); the Repeat Count
  aggregation sums tokens and means durations across runs; `applyJudgeFailure`
  records a terminal failure instead of stranding the Session record; a late success
  cannot overwrite a terminal failure.
- **HTTP boundary:** `/api/sessions`, `/api/sessions/[id]`, `/api/sessions/[id]/turns`
  and `/api/sessions/[id]/finish` return `401` unauthenticated, bind examinee Sessions to
  the signed-in Employee, reject a second active Session with `409 SESSION_ACTIVE`, return
  `403` for a colleague's Session and `404` for another tenant's Question or Session.

## G6 — no legacy path

```bash
npm run test:legacy    # guard self-test
npm run guard:legacy   # the guard itself (also runs via `prebuild` on every build)
```

The Phase 2 cutover deleted the legacy `/api/evaluate` route, the Python interactive runner, the stdin/stdout protocol v1, SQLite persistence and the local-disk artifact path. `scripts/guard-legacy.ts` scans the runtime tree (`src/`, `workers/`) and the deleted paths, and fails `npm run build` (through its `prebuild` hook) and CI if any of them reappears: a legacy route string or directory, `evaluateQuestion`, `node:sqlite`, the interactive runner, a protocol-v1 call/constant or the legacy evaluation module. `test:legacy` proves the guard passes on the cut-over tree *and* that it catches each reintroduction in a temporary fixture tree. Docs and ADRs may still describe the deleted path; runtime code may not contain it.

## Postgres persistence foundation

The persistence suites need Postgres but no provider key and no public network. Start Postgres first:

```bash
docker compose -f infra/compose.yml up -d postgres
```

```bash
npm run db:migrate        # apply the versioned migrations (repeatable deploy step)
npm run test:config       # typed boot configuration; no database needed
npm run test:harness      # authored completion allowances, remaining-budget clamp and retry; no database needed
npm run test:question-bank # Conversation material-list/rubric seed contract; no database needed
npm run test:db           # migrations, schema types/checks/cascades, health endpoint; needs Postgres
npm run test:persistence  # offline demo seed, Organization scoping, admin reads; needs Postgres
```

`test:db` and `test:persistence` reset the target database with `DROP SCHEMA public CASCADE`, so they refuse to run unless the database name ends in `_test` (`TEST_DATABASE_URL`; otherwise `DATABASE_URL` with `_dev` replaced by `_test`, or `_test` appended).

- **`test:db`** proves the migrations apply and re-apply repeatably, double precision round-trips exactly, timestamptz values parse as instants, check constraints and cascades behave (including the Question + content hash + file name unique index for repeated Material content, #407), boot configuration is read, and `GET /api/health` reports the database up.
- **`test:assessments`** proves the Assessment entity, rules and repository: the seeded pilot Assessments (legacy fixture profile), the draft round-trip (ordered Questions owned by that Assessment, explicit named-Examinee membership, weights, Attempt policy, time limit and due date), the publish freeze (one immutable version appended, a later edit returns the Assessment to Draft and never rewrites the frozen snapshot), the answer-key-only no-weights snapshot, the publish gate, Organization scoping, and deletion: an Assessment with no recorded history deletes safely, one with recorded Attempts/Sessions refuses until forced, and the forced delete removes its Attempts, Sessions, versions and memberships while leaving unrelated Sessions untouched. A historical snapshot that still carries the retired report-granularity value resolves inert (T-20261214-003).
- **`test:assessment-delivery`** proves the #334 delivery contract under the Assessment-level model: a Session started inside a delivered Attempt links its Attempt and pinned published version, runs with that version's weights and the remaining Attempt seconds as its Session limit, and its Session record stores the effective weights/policy snapshot and Assessment/version link; a later draft edit never rewrites it; the Assessment policy gates new Attempts (delivery-scoped) while legacy direct Sessions keep their stored behaviour; strict Question ownership (#394) refuses sharing a Question across Assessments and refuses detaching an owned Question with recorded history; and old Sessions/records without an Assessment link stay readable. It also proves the canonical employee read models (`buildEmployeeAssessmentsList`, `buildAssessmentAttemptEntry`) list the delivered Assessments and resolve their attempted counts, Final Score, live Session and delivery refusals, and that a Question outside the pinned version is refused on the canonical take path.
- **`test:assessment-attempts`** proves the #338 Assessment-level Attempt domain against real Postgres with a scripted clock: one in-progress Attempt with a deadline and pinned policy/version, idempotent Start/Resume, a second in-progress Attempt refused; the Attempt Policy counting finished Attempts across versions, an in-progress Attempt never consuming one, Retake starting the next numbered Attempt, a republish mid-Attempt keeping the pinned version without resetting used Attempts; Sessions linking `sessions.assessment_attempt_id`, carrying the remaining Attempt seconds, one Session per Question, skipping/openable-unanswered Questions and refused/expired past the deadline; explicit idempotent Submit accepted at any stage (an early Submit settles live Sessions — Turns finish into their pending record, zero Turns abandon — scores once, counts unanswered Questions 0 and consumes one Attempt); deadline auto-submit with a zero-Turn Session abandoned and unanswered Questions counted 0; the equal-question@1 Attempt score and Final Score per aggregation (`first`/`latest`/`highest`/`average`); the list, Attempt-state (`submitEligible` in progress + before deadline + Questions), entry, result-input, home and monitoring read models (Preview Runs excluded from counts and peers); the Ready gate inside an Attempt; and Organization/employee scoping.
- **`test:attempt-clock`** proves the #356 Attempt clock: the due predicate and one-clock arithmetic, reconciliation with an injected fake Session finaliser (live Sessions first, then the `time_limit` auto-submit; idempotent; not-yet-due Attempts untouched), every Attempt read surface getting already-expired state without expiring first, and the direct-Question access gate delegating its live Sessions to the same clock and Session Engine finaliser.
- **`test:supplied-seed`** proves the shipped **pilot** and **full** profiles into Postgres **offline** from committed fixtures. Both rebuild **2 Functions (Business and IT), 5 Departments, 66 Employees** and exactly the nine supplied Questions: five Multiple choice and one Ordering in **AI Foundations Check** (delivered to all 66 Employees, one Attempt each), and the **Reusable Prompting Practice**, **Finance April Revenue Review** and **Meeting Notes to Action Items** Conversations (delivered to all 66 Employees, five cohort Attempts each). Both profiles create **411 Attempts** (**411 scored Session records**) and **81 Assessment-level Attempts**, 3 Validation certificates (one per Conversation) and four published Assessments; every Question is Ready and no retired demo Question or Assessment is seeded. The explicit **full** profile adds exactly the supplied 134-question MCQ bank as the three published category Assessments (**Foundational AI Skills** 70, **Using AI Skills** 32, **Building AI Skills** 32), delivered to all 66 Employees with no seeded Attempt history, for **143 Questions**, **7 Assessments** and the same 411 Sessions / 81 Attempts. Both prove every Session record is a real engine Session with a verifiable hash-chained Event log, every Assessment-level Attempt is pinned to a published version, and every Validation is a settled run with harness/model provenance; re-running does not duplicate data; readiness, dashboard and Employee backend derive from Postgres; another Organization's data is invisible and unwritable; and no `node:sqlite` import or local database file remains. `test:persistence` and `test:analytics` keep their older feature scenarios on the frozen **test-only** `legacy`/`legacy-pilot` fixture catalogue (`src/lib/legacy-seed-content.ts`); the shipped npm `seed`/`seed:full` commands never select those profiles (the acceptance stack passes `--profile=legacy-pilot` explicitly).

### Seed profiles and demo data

The seed takes an **explicit profile** (`src/lib/seed-content.ts` defines it; `src/lib/seed.ts`
requires it; `scripts/seed.ts` passes it). There is no ambient default in the seed function, and
every test suite pins the profile it depends on. The shipped profiles are `pilot` (default) and
`full`; the hidden `legacy`/`legacy-pilot` profiles exist only for frozen feature-suite fixtures and
the acceptance stack, reached only by an explicit `--profile=legacy*` flag (the npm `seed`/`seed:full`
scripts never select them).

| | `npm run seed` — **pilot** (default) | `npm run seed:full` — **full** |
|---|---|---|
| Questions | **9**: `ai-reviewer-capacity`, `repeated-prompt-variation`, `clear-instruction-writing`, `policy-chatbot-features`, `agent-memory-strategy` (Multiple choice), `fact-based-article-workflow` (Ordering), `operations-weekly-status-reusable-prompt`, `finance-april-revenue-review` and `meeting-notes-to-action-list` (Conversation) | **143** — the same nine supplied Questions plus the 134-question MCQ bank |
| Ready | **9 / 9** | **143 / 143** |
| Session records (per-Question `attempts`) | **411 scored** — 66 × 6 AI Foundations Check answer-key Sessions + 5 × 3 Conversation Sessions; no unscored rows | **411 scored** — the bank adds no Session history |
| Assessment-level Attempts (`assessment_attempts`) | **81** — AI Foundations Check 66, Reusable Prompting Practice 5, Finance April Revenue Review 5, Meeting Notes to Action Items 5 | **81** — the bank Assessments carry no seeded Attempt history |
| Validation certificates | **3** (one per Conversation) | **3** |
| Assessments | **4** (all published): AI Foundations Check (all 66 Employees), Reusable Prompting Practice, Finance April Revenue Review, Meeting Notes to Action Items (all 66 Employees each) | **7** — the same four plus the three published MCQ-bank answer-key Assessments (`Foundational AI Skills` 70, `Using AI Skills` 32, `Building AI Skills` 32), delivered to all 66 Employees with no Attempt history |
| Functions / Departments / Employees | **2** / 5 / 66 (Business: Finance 18, Operations 8, Sales 20; IT: IT Service Desk 12, IT Infrastructure 8) | **2** / 5 / 66 |

The supplied nine-Question pack is covered by `test:supplied-seed` and the Question/config fixtures under `questions/`; the three Conversation Questions carry their file Materials, authored rubrics and offline Validation fixtures. The full profile's three MCQ-bank Assessments come from the supplied workbook (`AI Skill Scanner_Question Bank_vdraft.xlsx`, Question Bank sheet, 134 rows: Foundational AI 70, Using AI 32, Building AI 32). The mapped content is committed in `src/lib/mcq-bank-content.ts`, generated by `scripts/generate-mcq-bank.py`; `npm run test:mcq-bank` proves the mapping, grouping, choose-two pairs and full-only boundary. The bank Questions are answer-key Multiple choice with no Materials and no seeded Attempt history.

Both profiles seed through the engine from committed fixtures with no provider key, network or
token spend; the seeded replays and protocol v5 verdicts are recorded-shape and must be re-recorded
against a live Provider before a live pilot. `test:supplied-seed` proves both shipped profiles and
their exact catalogue; feature DB suites that need the older rich demo Questions pin the frozen
`legacy`/`legacy-pilot` test profiles, and `test:persistence`/`test:analytics` keep their legacy
scenarios there. The G5 feature journeys seed the frozen `legacy-pilot` fixture (local globalSetup
and the CI seed step); the final `e2e/zz-supplied-seed.spec.ts` reseeds the shipped `npm run seed`
pilot and verifies the four supplied Assessments and Finance April Conversation in the browser.
The canonical Assessment-level Attempt counts are `SEED_COUNTS.pilot.assessmentAttempts` (81) and
`SEED_COUNTS.full.assessmentAttempts` (81); the generated `STATUS.md` seed table's "Attempts
(scored / awaiting)" column lists the per-Question Session records (`attempts`), not
Assessment-level Attempts.

**What the pilot cut changed in the suites.** `test:question-bank` and `test:configuration` cover the
constant Conversation template and the authored-revision-only seed path; `test:rubric-display`
covers plain-word source storage and the legacy-tag resolver; `test:materials` and
`test:session-report` assert the worded readiness/report copy (no hash fragments);
`test:conversation-assessment` covers the every-configured-field-elicited certificate rule;
`test:persistence`, `test:analytics` and `test:question-log` prove the pilot profile and then the
full profile with per-profile counts; `test:session-report`, `test:scoring`, `test:transcript` and
`test:conversation-assessment` cover the pilot Conversation's scored demo Session records; and G5 is the
retargeted Playwright journey over the pilot seed.

The **boot smoke test** exercises the real production server end to end:

```bash
npm run build        # required first
npm run test:boot    # boots `next start` against Postgres
```

It asserts that `next start` becomes healthy (`GET /api/health` returns 200 with `database: "up"`) and that an empty `DATABASE_URL` aborts boot with a configuration error instead of starting. This is the automated proof for "boots against Postgres with validated boot configuration"; `test:db` alone cannot execute the instrumentation hook.

## Queue, worker and logging

```bash
npm run test:queue
npm run test:judge
```

The queue integration test runs the real pg-boss client against the `_test` Postgres database (it drops only the `pgboss` schema) and proves:

- a job is enqueued, consumed and completed, and consumption appears in structured logs;
- a flaky job is retried with backoff and then succeeds;
- a poison job is retried exactly three times (initial plus two retries), marked failed and copied to the dead letter queue, where its payload is still visible;
- log records are JSON objects with `time`/`level`, and credential-shaped fields (including nested ones) are redacted.

The worker process itself is started with `npm run worker`; it exposes `GET /health` on `WORKER_HEALTH_PORT`, logs one JSON object per line, and shuts down gracefully on `SIGTERM`/`SIGINT`.

## Fixed-instrument wave gates (#287–#293)

```bash
npm run test:assessor-context            # per-field assessor context, Deliverable Ready gate, weighted arithmetic — pure/offline
npm run test:materials-files             # authored-text lifecycle: conversion, replace flow, server-side title uniqueness, repeated content under new file names (#407) (real Postgres, in-memory store)
npm run test:material-workspace          # viewer pure helpers: tabs, CSV/XLSX parsing, image zoom, grid range-to-TSV, paging
npm run test:reseed-conversation-rubrics # grandfather/reseed policy: pinned versions readable, fixed five + Deliverable, idempotent (real Postgres)
npm run test:ship-gate                   # offline: ship-gate argv + worker/web protocol ordering (#290)
npm run fixtures:default-rubric          # one-off: regenerated the committed fixtures for the A1–A5 rubrics + protocol v5 (#287; historical — the result is committed, do not re-run)
npm run ship:preflight                   # pre-rollout: migration, health, drained judge queue (#290; needs the live stack)
npm run ship:verify                      # post-rollout: worker >= web protocol, reseeded bank, health (#290; needs the live stack)
npm run test:e2e                         # browser: three-column session, rubric read/edit, and the pilot journey (#288/#290)
```

The fixture regeneration was a deliberate one-off (from the pre-#287 recordings with a
semantic A1–A5 mapping): the resulting files are committed and the suites prove they are on
the fixed keys. `fixtures:fixed-five` no longer exists; the final transform is
`scripts/remap-conversation-fixtures-default-rubric.ts`. `test:conversation-assessment` and
`test:validation` replay those regenerated fixtures; the seed and replay seams no longer
alias or synthesise a verdict. The browser suite is the ship gate's smoke for the employee
session, the admin config/readiness save and the validation/report paths.

## Conversation assessment (G11)

```bash
npm run test:conversation-assessment     # G11: protocol v5 + the scoring path
npm run calibration:agreement            # per-field judge self-agreement + rater worksheet
npm run judge:verify-conversation        # live assessor pass-rate check (ADR-0053; not CI)
```

`test:conversation-assessment` is the offline phase gate (ADR-0036, #56–#62). It drives the
real judge-only Python worker over protocol v5 against a loopback OpenAI-compatible stub and
proves, with no provider key, network or token spend:

- the payload carries the **pinned** configuration, the Active Path with Turn ids, the composed
  final response and its generated-file text, the branch counts and the computed inputs — and
  never a displaced branch Turn, the Reference Conversation or another examinee's data;
- an Assessment criterion that references a Material title carries that title's header plus content
  in the field description, a criterion with no reference is byte-identical, and an unresolvable
  token is left untouched rather than fabricated (#216);
- the worker returns one validated verdict per field with value, `elicited` state/reason, Turn
  anchor and verbatim quote, a Submission evidence note for every Deliverable verdict, and judge
  agreement across repeat passes; missing fields are warned, malformed verdicts (including an
  elicited Deliverable verdict without evidence) are rejected, and an embedded injection attempt
  cannot change the schema;
- the assessor recovers from an inconsistent live reply (ADR-0053) without weakening the contract:
  an empty, cut-off or transient provider reply is retried at a larger completion allowance; a reply
  with no commentary, a missing Deliverable evidence note, an unanchored positive counted prompt
  field or an omitted field is repaired with a feedback request, and a repair never moves the judged
  value; a reply that cannot be repaired fails honestly and is not replayed from cache;
- every verdict carries the Session report's per-field commentary (#176) — a one-line overview, a
  criteria explanation, structured counted/found items and either a tip or the explicit no-action
  signal — the strict live-reply contract rejects a missing or contradictory signal, a recorded-shape
  reply without it still validates, and the scoring engine stores it without moving a score;
- the Reference Conversation certificate requires every configured field judged and elicited, records
  the Reference Score (never a Ready threshold) with drift, and re-baselines when the judge Model or
  protocol changes;
- Validation judges the replay's **own composed deliverable** (#145): the replayed final Agent reply
  plus the generated Artifacts on its Active Path, extracted and carried as protocol v5 attachments,
  composed by the same function a live Session uses — with no authored reference submission in the
  configuration document, the replay input or the surface;
- finishing an instrumented Conversation creates a `scoring` Session record and enqueues v4 in the same
  transaction (a dispatch failure rolls both back), the judge result scores the three dimensions and
  stores per-field evidence with Turn anchors, judge usage is attributed to the judge Model, a
  replayed job never double-scores, a terminal failure records `failed` with no fabricated score,
  the stale sweep fails a lost job, an instrumented Preview Session enqueues the same v4 job and
  stores a preview-flagged result on the Session without creating an Attempt or Session-record row (a failed Preview
  judgement stores no score), and the scored Session record rebuilds byte-identically from its Event log (G3);
- `JUDGE_MODEL` resolves through the catalog, is boot-validated, masked in the Platform record and
  drives v4 only, while v2 keeps the harness Model (G2 parity is untouched);
- the offline seed itself is covered: the full profile's instrumented Conversation Session records are scored
  through the assembled engine from committed protocol v5 judge fixtures (mapped onto the real Turn
  ids with verbatim quotes proven in place) while the eight pre-instrument Session records stay unscored; the
  pilot profile scores its Conversation Question's demo Session records the same way (#169). The committed
  replay fixture's final recorded Agent reply is the composed deliverable (#145), so Validation and
  the demo Session records judge the same text a live finish composes. The replay and
  judge fixtures are recorded-shape and must be re-recorded against a live provider before a live
  pilot; the committed demo needs no key, network or token spend.

`calibration:agreement` re-judges the committed fixture (or `--live` stored scored Session records with
two passes), writes `judge-agreement.csv` and the blank `rater-worksheet.csv`, and its `--kappa
<filled.csv>` mode computes per-field Cohen's κ with the documented keep/rewrite/drop decision. It
is operator tooling, **not a CI gate**: the κ study runs on the first real pilot's Session records and
only a completed study record can advance the instrument status beyond `draft` / “Not calibrated —
evidence attached”.

`judge:verify-conversation -- [--question <key>] [--attempt <id>] [--runs 5] [--passes 1]` re-runs
the **live** Conversation assessor over a stored scored Session record (default: the stored instrument with
the most fields), bypasses the response cache and reports the success rate, field coverage and how
often the worker retried or repaired the reply. It is the measured check for an assessor-prompt or
recovery change (ADR-0053), not a CI gate: it spends provider tokens and needs a seeded
`DATABASE_URL`, exactly like `calibration:agreement -- --live`.

## Judge worker and judging queue

```bash
npm run test:judge
```

Two parts, no public network and no provider key:

- **Protocol v2 against the real Python worker.** A local OpenAI-compatible stub
  serves canned judge JSON; the test asserts one judged entry per recorded agent
  output, normalised values and evidence, per-run judge tokens and duration, and
  reportable failures (`ok:false`, exit 0) for a missing Judging Pipeline, a
  protocol-version mismatch, unusable JSON and a killed timeout. It also runs the
  bridging Single prompt path (TypeScript agent execution + Python judging + Repeat
  Count aggregation) against the same stub.
- **Judging queue against `_test` Postgres.** Proves the queue configuration
  (retries, backoff, hard timeout, dead-letter), a job consumed end to end by the
  **real Python worker**, idempotent enqueue per Session/Turn, retry-to-success,
  dead-letter visibility with the payload intact, and in-process replay of a
  dead-lettered job from its recorded evidence. It also proves judge enqueue is
  **atomic with the engine transaction** (a committed job is visible; a rolled-back
  transaction leaves none), that the queued payload never stores the provider
  credential (the worker rehydrates it), and that the terminal-failure hook fires
  exactly once after the configured retries. It also proves an existing queue picks
  up a changed hard timeout/retry setting (`syncJudgeQueueSettings`, ADR-0053).
  Retry, poison and concurrency semantics use a scripted runner; the provider/judge
  path uses the real worker.

`npm run judge:replay -- --job <id>` re-enqueues a specific job; `--file <path>`
runs a saved payload. See [deployment.md](./deployment.md#judging-worker).

## Queued Ready and Validation

```bash
npm run test:validation
```

A real-Postgres, real-pg-boss suite with **no provider key, network or Python** (the
harness and judge are injected with recorded evidence):

- **Ready derivation:** the seed ships settled certificates and the seeded
  Single prompt Questions are Ready; no Validation, a failed certificate, a
  queued/running run, or a config/material/Harness-Profile/model-string change each
  leaves the Question Not Ready **with a reason**; Multiple Choice is Ready from a
  complete answer key and Not Ready when the key is incomplete.
- **Archiving:** an archived Question is Not Ready, starting it returns
  `409 NOT_READY` with the archive reason, and restoring it preserves recorded
  Session records, Sessions, Events and Validations.
- **Queued trigger:** the admin route returns `202` with a `queued` run, a second
  trigger while it is queued returns `409 VALIDATION_IN_FLIGHT`, the GET status
  reports the in-flight reason, and archived / Multiple-Choice / missing-material
  Questions return clear machine-readable errors.
- **Worker application:** the real `validation.run` queue consumer marks the row
  `running`, replays every Reference Answer through the injected harness + judge
  seams, and settles the row `passed` (or `failed` on below-full-marks) with
  per-case field results, provider model string, Harness Profile version, config
  hash and material hash. A passing run turns the Question Ready and a failing run
  leaves it Not Ready.
- **Terminal failure:** a run that throws after its retries is recorded `failed`
  with its error instead of leaving the Question stuck in `queued`; the stale
  sweep likewise fails a run whose job was lost or hard-killed past its timeout.
- **Exact reasons:** a certificate with no recorded Harness Profile version or
  model string (for example from before queued validation landed) is Not Ready
  with an honest revalidation reason, and the status poll reports the real
  readiness reason separately from the in-flight run state.

## Provider adapter contract

```bash
npm run test:provider
```

Offline contract tests for `src/lib/provider/` drive the streaming adapter against a **local** OpenAI-compatible stub server on `127.0.0.1` (never the public network) and cover: SSE token streaming and usage mapping, the tool loop with a maximum step count, retries on 429/5xx with observable logs, timeouts, terminal HTTP failures, external cancellation (a Stop yields exactly one non-retryable `cancelled` error, no done event and no retry), and fixture-mode record/replay determinism (including a `fixture_missing` error for an unmatched request).

## Provider/Model catalog

```bash
npm run test:config      # boot validation of the catalog + pure capability checks
npm run test:provider    # catalog resolution through a local stub Provider
```

`test:config` proves the declarative catalog contract: the default declaration and
`deepseek-flash`'s vision/tools/reasoning capabilities and pricing, resolution of a Model to its
Provider base URL/credential/wire id, an OpenRouter-compatible Provider added by
`PROVIDER_CATALOG_JSON` alone (including per-Provider credentials and attribution headers), the
masked Platform projection never containing a credential, and boot rejection of a malformed
catalog, an unknown Provider reference, a duplicate id, a negative price or an
`LLM_MODEL`/`APPROVED_AGENT_MODELS` entry missing from the catalog. It also proves the pure
Model/Capability check (Images In needs vision; Files Out/Skills need tools; a reasoning effort
needs reasoning).

`test:provider` starts a local OpenAI-compatible stub (no public network) and proves that the
adapter factory, the Agent path and the judge path (including queued-payload sanitising and
rehydration) resolve the same catalog Model to the same Provider connection, sending the
Provider's wire model id, credential and attribution headers. The fixture generator builds its
connection through the same `resolveDefaultModelConnection`/`createProviderFromConfig` functions
(its provider-key precheck is asserted in the same suite). The
Platform-record tests (`test:operator-console`) assert the catalog is printed read-only with
credentials masked, and `test:configuration` asserts a Capability/Model mismatch is an
`INVALID_CONFIGURATION`. Everything is offline: no provider key, network or token spend.

## Document extraction

```bash
npm run test:extraction
```

Offline and deterministic over committed fixtures in `data/extraction-fixtures/` (regenerate with
`npm run fixtures:extraction`). It proves PDF text with page markers, DOCX text, XLSX per-sheet
text with sheet names, and CSV/TSV/TXT/MD/JSON pass-through; extractor name/version, page/sheet
counts, character counts, truncation and duration in the metadata; an image-only PDF rejected as
`needs_ocr`; corrupt archives, unsupported types (including images, which are never extracted),
empty text, oversized inputs and timeouts failing with the machine-readable codes (the timeout is proven
with a waiting adapter and with a synchronous adapter that overruns the budget); and that the
port never calls `fetch`. The suite is wired into CI and needs no provider key, network, database
or Python.

## Materials, Question Assets and Session pinning (G7)

```bash
npm run test:materials
```

Real Postgres, in-memory object storage and the deterministic scanner; no provider
key, network, Python or token spend. Proves the Material Item contract (ordered
items, two Disclosure channels and the independent Allow download and Forwardable
permissions, per-type normalisation, order/content/disclosure hash participation,
historical Forwardable fallback and the version/Ready drop on a change); the seeded Conversation's migration to one text item with a
byte-identical rendered `{{materials}}` and a still-Ready certificate; the admin
upload route's authentication, CSRF, role, `FILE_CAPABILITIES_ENABLED` flag,
validation, scan-before-record (including EICAR), extraction (including the
needs-OCR rejection) and content-addressed immutable Asset row; repeated content
under a new file name records a separate immutable Asset sharing the
content-addressed storage object, while the same file name and bytes stay
idempotent (#407, ADR-0076); short-lived signed
downloads with the resource-type discriminator and the clean-scan rule; the
workbench save workflow (file items, missing-Asset rejection, Ready invalidation
whose reason names the changed material in words with no hash fragment, rollback); the problem-screen derivation;
and Session configuration pinning — a Turn after a mid-Session edit still runs the
pinned Materials, the Session read model renders those same pinned items (so a
resumed problem screen cannot disagree with the Agent), and the Session report
renders those pinned items (the hashes stay in the read model and evidence, not in the
report copy). Image Question Assets (#43–#44) are
covered too: the PNG/JPEG round-trip through the same validation/scan contract, an
image over the size cap, extension/MIME/magic-byte mismatch refusals,
scan-before-record for an image (no Asset row when the scan does not complete),
the absence of extraction (`extractedText`/`extraction` are null), the signed
image download with its content type, the workbench thumbnail URL and the
problem-screen preview URL, the `{{materials}}` image note without bytes, the
save/Ready/start vision gate with the catalog override, and rollback to a
configuration that predates the image. It also covers the shared Conversation
template contract (#40–#41, #215–#216): the reserved variables plus one
`{{<title>}}` identifier per item disclosed in the Agent's context with a title
header above its content, titled-value and hidden-legacy-alias resolution, the
request-capture proof that a title reference reaches the production Conversation
runner as that item's titled block (and no other item's content), the
byte-identical seeded fixture regression, Material-title validation in the editor
words at save and Ready, save/Ready refusals that list the available titles, the
same rule enforced from a stored Assessment-criteria reference after a title or
Disclosure change, and the title rules (blank, duplicate, braces, reserved,
legacy-alias-shaped).

## Files In / Images In Turn inputs (G7 extension)

```bash
npm run test:files
```

Real Postgres, in-memory object storage, the deterministic scanner and the local
extraction port; the Conversation runner is injected and captures the request the
provider adapter would receive, so no provider key, network or token spend is used.
Proves the new `maxFilesPerTurn` Harness limit in the configuration contract; the
`POST /api/sessions/<id>/turn-inputs` route's authentication, CSRF, pinned
Capabilities and `FILE_CAPABILITIES_ENABLED` gate; accepted types/sizes, scan-
before-record (EICAR), extraction (including the explicit needs-OCR refusal) and
the per-Turn file cap; that a document input reaches the model as extracted text
and an image input as a native base64 image part (only on a vision-capable Model,
with `VISION_UNSUPPORTED` otherwise); that a forwardable Material can be attached to the prompt
by reference without a second Artifact even when Allow download is off (including a PDF with no
preview/download link), that a non-forwardable downloadable Material, a hidden Material and a
non-file Material are refused, and that Download and Forwardable work independently; that the per-Turn file cap is checked before anything is recorded and also
bounds uploads plus forwarded Materials; that the input Artifacts are linked to the Turn, frozen in
`turns.inputs_json`, returned by the Session read model, printed by the Session report
and restored by the G3 projection rebuild; that a Turn input downloads through
the same signed Artifact route; and that the execution certificate prints the
accepted Files In scope gap. The route also joins the G4 `test:security` contract.

The image-Material delivery and forwarding slices (#44–#45) add: in-Agent-context
image Materials rebuilt as native parts on every captured model call (a label
part plus one `image_url` base64 data URL, and no image on an image-free Question,
keeping the committed fixtures byte-identical); the same payload proven against a
local OpenAI-compatible stub through the real provider adapter (the system prompt
carries only the `{{materials}}` note, exactly one image part is present, and the
bytes are not duplicated); an image-free Question passing no image parts (the
fixture-replay regression); the request-boundary re-check that refuses the bytes
when a pinned Session's catalog entry stops declaring vision; one request carrying
a forwarded-and-in-context image exactly once; the save/Ready/start vision refusal
for an in-context image on a non-vision Model; the Session report's delivered-image
read model (filename, MIME type, size, content hash and a signed download); and
forwarding a forwardable image Material by reference —
native part, Asset/Material ids in the evidence, no duplicated Artifact, G3 rebuild
and the explicit refusals (non-forwardable, hidden, Images In off, Files In off,
`FILE_CAPABILITIES_ENABLED` off, non-clean Asset, non-vision Model). Reference
attachments use the same Forwardable eligibility regardless of Allow download,
remain admin-only, stay readable when historical, and require Forwardable on
re-save/replay (#399).

The Single prompt batch (#408–#410, ADR-0077) adds: Single prompt Materials author
**Attachable to prompt** and round-trip it through save, workbench read, PATCH and
export/import while entering the fingerprint and appending a configuration version
(historical snapshots without Forwardable still resolve from Allow download);
forwarding a Single prompt Material by reference succeeds without authored Files
In / Images In, reaches the Agent Under Test on every Repeat Count run alongside the
existing agent input and separate from the examinee's prompt text, records its input
evidence on the Turn and is restored by the projection rebuild; uploaded
`attachmentIds` on a Single prompt and non-Forwardable, hidden, non-file, unclean,
deployment-gate-off and non-vision image forwards are refused with typed errors and
nothing runs; Reference prompt attachments (local reference uploads and forwarded
Materials) round-trip through save/PATCH/export/import and cloning, never appear in
the examinee Materials view, append a version and enter the configuration/material
fingerprints; Validation replays them into the Agent input on every Repeat Count run,
records the input evidence on the case, claims no text-only Files In certificate gap,
refuses an ineligible/over-limit attachment, keeps a blank Reference prompt Not Ready,
and gates an image attachment on a vision-capable Model at save, Ready and replay.

## Skills (G8)

```bash
npm run test:skills
```

Offline against a local OpenAI-compatible stub and real Postgres, with no provider
key, network or token spend. Proves the repository-defined package contract
(unique names and Tool names, a deterministic SHA-256 content hash over the
manifest, schemas and handler source, read-only summaries); deterministic handlers
with argument validation and recorded success/failure invocations; the per-Question
whitelist (unregistered names refused at the parser, service, rollback and
repository; the `SKILL_EXECUTION_ENABLED` flag gates saving and starting; the
whitelist enters the configuration hash and drops Ready; the workbench lists the
packages read-only); the engine path (only whitelisted Tools offered, the
invocation recorded as `skill_invoked` plus `tool_call`/`tool_result`, projected
onto the Turn, restored by the G3 rebuild, frozen in the Conversation evidence,
and failures fed back to the model rather than crashing the Session); and the
flag/capability boundaries (a non-tool Model offers no Skills, an in-flight
Session keeps its pinned flag, and a new start is Not Ready while the flag is off).
The Skills path also joins the G6 build guard: a process spawn or sandbox in a
Skill handler fails `test:legacy`. The sample packages (#46–#48) are covered
through the same registry and Toolkit: `analyse_table` (summary, group-by/sum,
top-N, two-table comparison), `add_business_days` / `business_days_between` /
`period_boundary` (leap year, month-end, quarter/year boundaries, negative and
zero offsets, supplied/empty holiday lists) and `parse_csv` / `parse_json` /
`extract_regex` / `format_markdown_table` (quoted CSV, compact JSON, bounded
matches, malformed input, invalid and catastrophic regex refusals, deterministic
output). Each operation is asserted against a hand-computed expected value, not a
recomputation of the handler, and one sample package also travels the real engine
path (offered Tool, `skill_invoked`/`tool_call`/`tool_result` Events, Turn
projection, G3 rebuild and frozen evidence), proving the shared Skill machinery is
not special-cased for the original packages. The suite also asserts every sample
package declares its shared behaviour sources and that editing them changes the
content hash.

## Governed network egress (`test:egress`, ADR-0037)

```bash
npm run test:egress
```

Offline and deterministic: it injects the egress transport, a DNS resolver and fixture bundles, so no real network, key or token is spent. Proves the port's own rules rather than the internet's behaviour:

- **URL/address rules** — HTTPS only, the default port and no embedded credentials; loopback, RFC 1918/carrier-grade NAT/link-local (including the metadata address), multicast, reserved, documentation and unspecified IPv4 ranges are denied, as are IPv6 unique-local/link-local/multicast and the IPv4-mapped/6to4 forms; a host with any denied answer is refused entirely and the allowed answer is the pinned connection address.
- **Transport rules** — the search request is pinned to the resolved address and the provider credential reaches the provider header but never evidence; results/snippets are bounded and non-HTTPS results are dropped; every refusal is explicit (disabled deployment, missing credential, unknown provider, provider 5xx/malformed body, refused content type, declared or actual oversized body, timeout, 404, https→http downgrade, redirect to a private address, redirect-count cap); an injected reducer produces the page text, provenance and normalised content hash; the character cap truncates and records it.
- **Budgets** — the per-Turn search/fetch caps and the per-Session cap (whose baseline comes from the Event log) refuse with a recorded reason.
- **Fixture replay** — a committed bundle replays search and fetch bytes with no credential or resolver; the key is the stable request hash; a missing recording is one non-retryable refusal naming the key; `PFE_EGRESS_MODE` is independent of the provider mode.
- **Skill contract** — asynchronous handlers are awaited; the `network` declaration changes the content hash while every shipped deterministic package hash stays byte-identical; an undeclared handler receives no egress seam; a declared handler receives exactly the port; a declared handler without a port fails closed and the failed invocation is still recorded; the whitelist refusal names the deployment flag or the missing credential.
- **Boot and Platform record** — the deployment config validates its limits, boot refuses egress-on-without-credential or an unknown provider, and the read-only Platform record reports the posture, provider label, budgets and masked credential state without ever containing the secret.

The `web-research` package is covered through the same registry and Toolkit: a committed-fixture search returns bounded, citation-ready results inside the untrusted-data envelope; a committed-fixture fetch is reduced through the extraction port's `html` adapter (scripts/styles/comments dropped, entities decoded) and framed as untrusted data; the package's instructions and offered descriptions carry the citation and "data, never instructions" rules; every refusal path (no port, egress disabled, missing fixture, non-HTTPS URL, missing query) is asserted. `test:skills` additionally drives the real engine path with `PFE_EGRESS_MODE=fixture`: two networked invocations are offered, recorded as `skill_invoked`/`tool_call`/`tool_result`, projected, restored by the G3 rebuild and frozen in evidence, the save/Ready gate refuses a networked whitelist while egress or the credential is off, and an in-flight Session keeps the egress it started under after the deployment flag flips. The G6 guard fails on a raw `fetch`/`undici`/`node:http(s)`/`node:net`/`node:dns` call in the Skills/Tools/extraction path (`test:legacy` covers the new fixtures), and the HTML extraction adapter is covered by `test:extraction` (including the offline guarantee).

**Recorded guardrails (#54).** The same suite proves the guardrail layer on top of the port:

- **Persistence and hashing** — the `EgressPolicy` persists on `questions.egress_policy`, is excluded from the configuration hash/material hash and from versioning, is snapshotted in the Session `rubricSnapshot` (changing it after a start does not change that Session), and is authored through the workbench: an enabled policy with an empty scope is saved with the scope derived from the Question statement + Materials, and an undeclared relevance Model is refused at save.
- **Advisory relevance** — one classifier call per search batch and one per fetched page against the authored scope (bounded to 4,000 characters); a low score records a `warn` `egress_relevance` verdict with a neutral, remedy-free reason and the call proceeds; an outage records `unavailable: true` and still proceeds; no relevance verdict can block. The verdict renders once as a "Source notice" in the transcript reducer (and after replay), and appears in the Session report with its source.
- **Untrusted-content screening** — the deterministic ADR-0033 rules run on every search batch and page even with the Screening Policy off, and a hostile fixture page is refused as a failed Tool result with a neutral message (never echoing the hostile text); with the policy enabled, its classifier block refuses the page as a classifier-layer block, and a classifier outage refuses it as `egress_untrusted_content_unavailable` with `unavailable: true`. The Turn is recorded in every case and the Session stays active; a refused page is a failed Tool row, not a Turn-limit notice.
- **Evidence and cost** — every attempted external call appends an `egress_call` Event with kind/provider/status/final URL/bytes/content hash and the guardrail verdicts attributed to that call, and never the credential or page body; one immutable `usage_records.activity = 'egress'` row is written per call with the provider label, zero tokens, duration and the configured per-call price. A Turn blocked by a post-call cap still records the calls it already made. The report aggregates egress as its own activity (and keeps it separate from agent cost), a price change never rewrites a stored row (a later call stores the new price), the zero-token egress column still shows its cost, and the migration's check constraint refuses an unknown activity while admitting `egress`.

## Screening (G9)

```bash
npm run test:screening
```

Offline against real Postgres with an injected deterministic classifier (no network,
key or token spend). Proves the policy contract (defaults, validation,
Conversation-only, and the policy excluded from the configuration and material
hashes so a screening-only save appends no version and keeps Ready); the
deterministic rules block classic injection/jailbreak/exfiltration phrasings while
normal business text is not a hit; a blocked Turn records `guardrail_verdict`
categories/confidence/layer, returns the `GUARDRAIL_BLOCKED` refusal, records no
Turn and consumes no Attempt, and the Session resumes; the classifier blocks or
warns by threshold and action; a classifier outage blocks closed with a
distinguishable `screening_unavailable` reason and an `unavailable` verdict; a
screening-only save leaves an in-flight Session on its pinned policy; Material
Items are screened on save with a refusal on a block or outage; Tool arguments are
screened before the shipped Tool loop executes them; Agent output records an
advisory warning only and never blocks; duplicate/padding detection is advisory at
finish and recorded in evidence; the opt-in off-task category (ADR-0039) is
judged only for the typed Turn and only when the pinned policy enables it — the
engine passes the pinned task statement, another seam's stray `off_task` is
ignored, an off-task hit blocks or warns by the same threshold/action and is
recorded with its category, and an in-flight Session keeps its pinned opt-in;
the HTTP boundary returns 423; and a G3 projection rebuild keeps the frozen
screening evidence. The suite also joins
the G4 route contract (the blocked Turn is part of the machine-readable error
contract).

## Usage and cost (`test:cost`)

```bash
npm run test:cost
```

Offline against real Postgres with injected Agent/judge seams (no provider key or
token spend). Proves the Cost Snapshot (catalog pricing, provider-reported cost
precedence, an unpriced Model recording zero, and a price change never rewriting
stored history); the aggregation (totals and breakdowns by Question, Function,
employee and UTC day, split by Agent/judge/screening/extraction, Preview
Sessions excluded, another currency excluded and named); the engine write path
(per-Turn and per-Session-record token/cost totals, screening token attribution, a
provider-reported cost on a Turn, judge usage landing on the Session record when the
judge result is applied, and a G3 rebuild restoring the totals); and the read-only
API returning the report. It runs in CI but is not a lettered gate: cost reporting
must never block an employee, and the report itself is documented as reporting-only
with **no budget caps, alerts or gateway**.

The repeatable fixture-mode load/cost run is manual, not CI:

```bash
PFE_PROVIDER_MODE=fixture npm run load:cost -- --assessments 10 --turns 3
```

It re-seeds the demo, runs N finished Conversation assessments through the real
engine with a deterministic Agent, probes the pg-boss producer path, and compares
throughput and cost per assessment against the targets in
[deployment.md](./deployment.md).

## Files Out (document builders and the Tool loop)

```bash
npm run test:tools
```

Offline: a local OpenAI-compatible stub on `127.0.0.1` stands in for the provider
(no public network, key or token spend), plus real Postgres for the engine. Proves
the shared document Tool schema; that the same arguments always produce the same
DOCX/XLSX/CSV/Markdown bytes and that the generated Office files parse back through
the extraction port; that `create_document` is offered only when the Files Out
Capability and the Model's declared tools both allow it and is absent otherwise;
that a generated file becomes a generated-kind Artifact through an
`artifact_created` Event with `tool_call`/`tool_result` Events, the Turn's Tool-call
provenance, a signed download and G3 rebuild coverage; that Tool failures are
recorded as failed results and fed back to the model; and that the Harness step
limit blocks the Turn with a recorded `tool_step_limit` verdict.

## File-work Conversation Questions (workbook inputs and deliverables)

```bash
npm run test:question-bank   # binary Material manifest contract (no database)
npm run test:files           # Turn-input and Artifact extraction; Session report read model
npm run test:tools           # generated workbook extraction + recorded Files Out replay in Validation
npm run test:persistence     # seeded file-work Questions, certificates and composed Submissions
```

Offline, no provider key or token spend. `test:question-bank` proves a manifest
may declare XLSX/DOCX/PDF/PNG Material files, that the bytes enter the material
hash, that a binary item without an uploaded Question Asset is refused rather
than dropped, that the migrated Reference Conversation carries the declared
Files Out Tool/Artifact expectations, and that a legacy Reference Conversation document which still
carries the retired `expectations.submission` parses with the field ignored
(#145). `test:tools` proves the generated workbook
is extracted when it is recorded, that the Validation replay offers
`create_document` and records the produced Artifact on the certificate, and that
a missing required Artifact fails Validation with its name. `test:conversation-assessment`
proves Validation judges the replayed final reply plus the generated workbook's
extracted text as the composed deliverable (#145). `test:files` proves
an uploaded document is extracted once for the Agent and the Session report prints
its provenance. `test:session-report` proves the composed Submission of a seeded
Files-Out Session record attaches exactly the Artifacts generated on its Active Path, and
`test:persistence` proves the four file-work Questions are seeded Ready with those
demo Session records. The design and judging limits are in
[question-bank/file-work-conversations.md](./question-bank/file-work-conversations.md).

## Auth and tenancy seam

```bash
npm run test:security   # the tenancy seam scenario runs after the G4 checks
```

This scenario was the standalone `test:auth` suite; it now runs inside `test:security` on the
same seeded database, so the two tenancy contracts share one seed and one CI surface.

Resets a `_test` database, applies migrations, seeds the demo dataset and invokes the
real route handlers in-process with a **real signed Auth.js session cookie**:

- seeded admin credentials authenticate, and a wrong password or unknown email does not;
- an admin creates an employee and receives a one-time invite link; the employee
  cannot log in before exchanging it, the exchange sets the password, and the invite
  is then single-use (reuse returns `410 USED_INVITE`);
- every protected route returns `401 UNAUTHENTICATED` without a cookie, including the
  session, validation and admin employee-invite routes;
- an employee session returns `403 FORBIDDEN` on admin routes (create/edit question,
  create employee);
- the Organization always comes from the session: another tenant's Question is `404`
  for the demo admin, and an admin cannot write into another tenant's Function;
- a tampered cookie is rejected, and the operational health probe stays public.

The suite needs Postgres but no provider key, network or Python. CSRF, rate
limiting and the full per-route isolation proof live in the G4 suite below.

## G4 — HTTP-boundary isolation and abuse resistance

```bash
npm run test:security
```

Resets a `_test` database, applies migrations, seeds the demo dataset, creates
employee accounts through the real invite flow and invokes the real route handlers
in-process with real signed Auth.js cookies. No provider key, network, Python or
sleeping is used.

- **CSRF on every mutating route.** For each state-changing route
  (`POST /api/sessions`, turns, finish, upload, questions create/edit/
  delete/validate, admin employee invite and the public invite exchange) the suite
  asserts a cross-site `Origin` and a missing `Origin` are `403 CSRF_FAILED` in the
  `{ ok, code, error }` contract, the configured same-origin `Origin` is accepted,
  `Sec-Fetch-Site: same-origin` is trusted, `Sec-Fetch-Site: cross-site` is refused
  even with a matching Origin, and GET requests need no Origin.
- **Per-user rate limiting.** With a five-request window: the first five requests
  are allowed, the sixth is `429 RATE_LIMITED` with `Retry-After`, another user is
  unaffected, and safe GET requests are never counted.
- **Authentication.** Every protected GET and mutating route returns
  `401 UNAUTHENTICATED` without a cookie.
- **Roles and ownership.** An employee gets `403 FORBIDDEN` on every admin route
  (question create/edit/delete/validate, employee invite, Validation status) and
  cannot start a Preview Session; a colleague cannot read, submit a Turn on,
  finish or upload to another employee's Session.
- **Organization scope and evidence.** Another tenant's Session read, Event stream,
  Artifact list, upload, finish and evidence read are `404 SESSION_NOT_FOUND`;
  `canReadSession` proves an employee reads only their own evidence, a colleague is
  refused and an admin reads the Organization's; another tenant's Question is `404` on
  start, PATCH, DELETE and validation; a cross-tenant Function invite is `404`, and a
  cross-tenant record is byte-identical to a missing one (no existence leak). A signed download URL for a missing Artifact is
  `404 ARTIFACT_NOT_FOUND` and an unsigned link is `403 MALFORMED`.
- **One error contract.** `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `403 CSRF_FAILED`,
  `404 *_NOT_FOUND`, `409 NOT_READY / SESSION_ACTIVE / ATTEMPT_LIMIT_REACHED`,
  `422 INVALID_INPUT / WEAK_PASSWORD`, `423 GUARDRAIL_BLOCKED` and
  `429 RATE_LIMITED` all carry `{ ok: false, code, error }` with the documented
  status mapping.

## Employee View

```bash
npm run test:workspace
```

This suite covers the **canonical employee read models** and the **legacy direct-Question access
gate** plus the direct Session-record policy (the per-Question `attempts` rows); the
Assessment-level employee surfaces are covered by the walkthrough suites above and the e2e
specs below. The retired workspace list and delivered-Assessment lookups are gone (#360).

Resets a `_test` database, applies migrations, seeds the demo dataset and drives the canonical
employee read models, the direct-Question access gate and the authenticated Session routes
in-process (real signed Auth.js cookie, no provider key, network, Python or sleeping):

- `buildEmployeeAssessmentsList` delivers only the employee's Function Assessments — a seeded
  IT employee gets the IT Assessment with its Ready Multiple Choice Question and no Business
  Assessment; a newly invited employee is delivered no pre-existing Assessment because delivery
  resolves at publish;
- the direct-Question gate reports the Ready Question, a zero finished Session-record count,
  a null per-Question score and no in-flight Session; a structurally Not-Ready Question and an
  archived Question are not Ready, and another Function's Question key returns `null`;
- the HTTP journey: start an examinee Session, get `409 SESSION_ACTIVE` with the
  resumable `sessionId` on a second start, read that Session back (resume), submit the
  Turn and finish into a scored Session record; the direct gate then counts the Session record, shows
  zero remaining, derives the per-Question score, and refuses a further start with
  `409 ATTEMPT_LIMIT_REACHED` and a human-readable reason;
- **resume after the Turn**: a reload that lands after the single Turn was recorded but
  before Finish reads back an active Session holding one Turn and no Session record; the
  gate still offers Resume, and finishing the stored Turn completes the Session record
  (the runner's recovery path), so the work is never stranded until expiry;
- **resume-only live Session**: when a configuration change drops a Question out of Ready while
  a Session is live, the gate reports the Question not Ready and still offers the live
  Session, a fresh start stays `NOT_READY`, and the Session can still finish into its
  awaiting-assessment Session record;
- with legacy `maxAttempts=2` the employee may retry after the first Session record, and only the
  second exhausts the policy;
- the employee's own read-only Session-record history contains the finished Session record;
- a Conversation Session is offered for resume, a reload reads its recorded Turn back,
  and an expired Conversation with Turns becomes a judged (or, without an instrument,
  unscored) Session record with the composed Submission and no fabricated score;
- an expired Session with no Turns is abandoned, consumes no attempt, keeps every
  remaining attempt and is no longer offered for resume.

The suite needs Postgres but no provider key, network or Python. The G4 HTTP-boundary
suite extends this seam with CSRF, rate limiting and per-route checks (#25).

## Operator console and database-backed configuration

`npm run test:operator-console` (real Postgres plus pure environment cases) proves the
`OPERATOR_CONSOLE_ENABLED` deployment flag is off by default, the read-only Platform record
reports secrets only as configured/not configured and never contains a value, and the
read-only Configuration Register shows one row per Question with its effective model,
limits, budgets, Test Case count, readiness, certificate state and Reference Score, filters
by Function and readiness, and never leaks another tenant's Question. The G4 suite
(`npm run test:security`) covers the register/Platform/workbench routes' authentication,
Admin role, Organization scope (cross-tenant 404s), CSRF and rate-limit contract and the
404-when-the-flag-is-off behaviour.

`npm run test:configuration` (real Postgres) proves the database is the source of truth:
the seeded repository material migrates byte-identically into configuration version 1 with
the Initial setup actor; the runtime resolves the harness, Test Cases, Reference Answers and
Reference Conversation from the database; a legacy stored configuration document that still
carries the retired `referenceConversation.submission` parses with the field ignored, and the
field is not part of the fingerprint going forward (#145); an instrument save
appends an immutable version
with the acting Admin and drops Ready until revalidation, while a title/Function/Desired
Answer edit appends nothing and keeps the certificate; an unapproved model, an unknown
template variable and a Single prompt harness system prompt are rejected at save; a type
change clears incompatible configuration; a new Question can be created, given a Test Case
and Reference Answer, and configured with no `questions/<key>/` directory; rollback restores
a snapshot as a **new** version and requires revalidation, keeping history linear; and the
HTTP workbench read/save/rollback routes enforce the flag, Admin role and Organization
scope. It also pins the exported configuration file contract (#208/#209): the
`pfe-question-config/2` shape with embedded referenced Asset bytes (content hash, filename,
MIME type, byte size, base64 and extraction metadata) and the legacy `pfe-question-config/1`
compatibility, deterministic bytes for the same saved version, the 10 MiB cap and malformed
v2 refusals naming the offending part, v2 import without the source Question, asset
clone/dedup and remap, v1 success-and-clear-failure, answer-key v2 files carrying no
Materials/assets, the filename and attachment headers (including a hostile Question key),
the same-question/same-type/format/shape/size refusals, the round trip of an exported
file back through the unchanged save path (appending no version when nothing changed), the
New-question Import clone keeping the full configuration (Reference, agent document, rubric
fields/guidance and the Deliverable Behaviour tag, Materials with new Asset rows cloned from the
source Question), and
the export route's flag-before-role, Admin and Organization-scope behaviour, the disabled
Export action's stated reason, and the hostile-key header hardening. It also covers the
Single prompt Reference prompt attachments (#410): reference-only uploads and forwarded
Materials normalise, enter the configuration fingerprint, round-trip through save, workbench
read, PATCH, export/import and the New-question clone (the clone owns its own reference-only
Assets), and malformed/unknown attachments are refused with readable reasons; an empty list is
omitted so a text-only Reference prompt hashes exactly as before. The Single prompt draft
(#408/#410) loads/edits those attachments and the Forwardable permission and builds the save
payload; the Single prompt Session runner hydrates `savedForwardedIds` so an attachment-only
change counts as a new saved answer.

## G5 — Playwright acceptance journey

```bash
npm run test:e2e
```

The Playwright specs run in **fixture mode** against a **legacy-pilot-seeded** stack — no provider
key, public network or token spend. The feature journeys use the frozen `legacy-pilot` fixture
catalogue; the final `e2e/zz-supplied-seed.spec.ts` reseeds the shipped `npm run seed` pilot and checks
the supplied four Assessments in the browser. Locally `npm run test:e2e` starts a fixture-mode
webServer on free ports `3100`/`3101`: it builds the production app and serves web and worker
itself, and its globalSetup rebuilds the legacy-pilot fixture once. CI's acceptance job keeps the
default URL and reuses its already-healthy compose stack (`reuseExistingServer` is enabled under
`CI`), skipping that setup seed (`E2E_SKIP_SEED=1`); its seed step uses the same legacy-pilot
fixture before the browser journeys.
The employee report and walkthrough specs sign in as the seeded review Employee `REVIEW_EMPLOYEE_*`;
the seed creates those review logins only when the `REVIEW_*` variables are configured. Locally they
come from `.env.local`; the CI acceptance job sets them and `infra/compose.yml` passes them into the
seed container. `E2E_BASE_URL` targets an external stack without starting a webServer. The specs share that one
seeded database in a single worker and mutate durable state, so per-file database state is not
used: testing the whole suite starts from one fresh pilot seed, while most specs still create their
own Questions, Assessments and employees and the rest restore what they change. The specs are:

- `e2e/pilot.spec.ts` — the end-to-end acceptance journey (below), including the seeded Single prompt Session report opening on **Scoring** with its **Transcript** tab, the removed Agent output panel, the stored per-run evidence and the `#evidence-transcript` deep link (#411);
- `e2e/rubric-config.spec.ts` (#288, #390) — the editable Conversation Prompting rubrics
  (full editor, guidance save, add/remove/reorder and Add default rubrics), the
  zero-Deliverable Ready block, creating a new owned Conversation inside an Assessment,
  and the Token Efficiency target/limit display;
- `e2e/session-assessment-delivery.spec.ts` (#334, updated for the Assessment-level model) — a
  published Assessment delivered to an employee by name: publishing a new frozen version that
  includes the new employee, the employee home's live **Upcoming Assessments** starting the
  delivered Attempt, the Attempt shell and Assessment context on the take surface, the one header
  **Submit assessment** (the quiz journey) landing on the per-Attempt Assessment report, the Final
  Score on the Assessments list and the home's all-clear Upcoming card/status strip with the
  1-Attempt policy exhausted, and the admin Session register finding the employee's Session with its
  Department and Job title;
- `e2e/assessments.spec.ts` (T-R1-242, updated #341) — the Assessments list and builder: search
  and status tabs, one-section-at-a-time navigation, draft save, the assessment-wide Scoring split
  and its 100% validation, the required time limit, display-only due date and Question
  time-limit retirement, Examinees/Attempt policy (with the retired Report granularity surface
  absent), and the publish freeze. It
  creates its own Assessment through the New-assessment form, so it never depends on a seeded
  Assessment's mutable state;
- `e2e/config-file-actions.spec.ts` (#319) — Export config as the page-head download (the saved
  file's contract), Import leaving the config page, and Import config inside an Assessment's
  Questions section: the malformed-file refusal and the prefill of a real saved configuration;
- `e2e/question-content-controls.spec.ts` (#389) — the three Allow copying settings off for
  Problem statement, Expected output and Materials, and per-Material Allow download (default off,
  enabled on one of two uploaded files): both controls are enforced in the shared Examinee View for
  an Admin Preview Run and the employee Attempt, while the admin Config View still downloads both
  files for authoring and the Configuration save round-trips the settings;
- `e2e/forwardable-materials.spec.ts` (#399; #408–#410) — the **Attachable to prompt** label and its
  info tooltip beside **Allow download** on a Conversation Question, independent Attach to prompt /
  Download actions in the Examinee View and Admin Preview (a forwardable non-downloadable Material
  attaches without downloading, a downloadable non-forwardable one downloads without attaching), and
  the seeded Meeting notes Material attaching without a download action; the Single prompt leg
  authors **Attachable to prompt**, attaches a local reference-only file and a forwarded Material
  to the **Reference prompt**, persists and reloads them, and offers **Attach to prompt** plus the
  attached-file chip in the Admin Preview without any Files In / Images In capability;
- `e2e/session-workspace.spec.ts` (#288) — the three-column workspace: file rows and tabs,
  ×/middle-click close, pointer reorder (focusing a non-focused tab), the centred
  two-column collapse and reopen, persisted split widths with a double-click reset, the
  PDF download-only fallback, and the narrow-width sheet with no horizontal overflow. It
  creates its own Conversation Question and uploads its own files, so it never depends on
  the pilot bank's mutable state. The #293 viewer **arithmetic** (zoom state, range→TSV,
  grid paging) is unit-tested by `test:material-workspace`; this spec covers the rendered
  workspace and the download-only fallback;
- `e2e/course-library.spec.ts` (T-20261214-008, #340; #365) — the ten-course Course Library grouped
  under **Foundational AI Skills** (3), **Using AI Skills** (5) and **Building AI Skills** (2) with
  Course/Length/Behaviour rows, group counts, stable anchors, no per-course detail page, employee
  navigation (Insights removed) and the absence of client-facing "demo" wording;
- `e2e/admin-accounts.spec.ts` (T-20261214-004) — the directory-led **Manage Accounts** page
  (Directory first, no Name/Email inputs until **New account** opens the drawer), Function /
  Department / Keyword filters with a live count and empty state, the shared Dialog's focus trap,
  Escape / Close / Cancel / backdrop dismissal and focus return to **New account**, the create
  flow's invite-link result (Copy link writes the link and shows Copied, Done, Create another
  account returns to a fresh focused form), the persistent Invite links band above the Directory
  and each new row's **Invite pending** / Reissue link state;
- `e2e/employee-home.spec.ts` (#345; #365/#368; #412; T-20261217-001; #431) — the revised Employee
  home: real identity and shared navigation; the five cards (**Your AI Fluency Score**, **Learning
  progress**, **Key takeaways**, **Upcoming Assessments**, **Your Performance**) with honest empty
  states; the four-band ladder and the 1×4 learner-label descriptions; Upcoming-only rows with only
  status, title and Start / Resume (no due/meta/completed rows, no View report, no Retake); the
  real AI Fluency Score/label/peer line, Learning progress stats and journey, Your Performance chart
  with the Score title and You/Peer legend, and Key takeaways' Next Steps courses with the shortened
  first title; the completed Attempt's removal from Upcoming, the state-following All Assessments
  link (Completed when only a finished result remains) and the status strip; the 1440×900 fit,
  full-bleed 1920×1080 layout and 1280×800 / 1366×768 / 1440×790 / 1390×720 fits; the fresh
  employee's empty states and Outstanding-tab links; and for #431 the long Upcoming list staying
  single-screen with an internal keyboard-scrollable list (first-to-last reachable, actions
  unclipped) at every desktop canvas, the stacked narrow page scroll, and each assessment-journey
  row linking through to the Outstanding tab filtered to its Assessment type (accessible name,
  no nested controls, live count, filtered empty state, changeable/clearable filter, shared URL and
  Back to the dashboard);
- `e2e/employee-assessments-list.spec.ts` (#342; #366; #417) — the two-tab Assessments list rows
  (Status, Assessment type, Attempts `N of N`, completion date and plain Score), separated Start /
  Resume and View report / New attempt action columns with greyed-out disabled buttons, the shared
  toolbar (keyword, Assessment type, Status, Sort by, live count, filtered empty state, URL-held
  state and Back restore), legacy `?tab=scoring` and `?expanded=<id>#assessment-<id>` targets,
  publishing a new version without resetting used Attempts, the one **Submit assessment** with no
  score before it, and no per-Question scores, "demo" wording or "Assessment result" naming;
- `e2e/employee-assessment-report.spec.ts` (#344; #367; #406) — the per-Attempt **Assessment
  report** states (incomplete with Continue assessment; the one-card answer-key report for the
  MCQ-only Attempts — score wheel, peer fallback below it, Foundational/Fluent learner label with all
  four definitions, the three Foundational AI Skills Next steps and no no-info notes; the weighted
  **Dossier C** report for the seeded Vendor spend audit — score/comparison/label rail, four learner
  labels and definitions, **Next steps** fallback, Result breakdown with peer value/marker/legend,
  the two coaching cards rendering only general prompting advice with no field names/keys, Question
  detail, stored overview, prompting-tip line or met / not met status; no Retake), the 1440×900
  single-screen fit, the Final Score context
  when viewing an earlier Attempt, the bare route opening the latest Attempt, the employee's
  `/sessions/[id]` redirect to the Assessment report versus the admin Session report, and the 404
  boundaries;
- `e2e/employee-multi-question-journey.spec.ts` (#369; #372) — the MCQ quiz walkthrough: a fresh
  employee, two deterministic Multiple-choice Questions and a published 2-Question Assessment; entry
  from the home Upcoming Assessments row with no overview; the quiz **Previous/Next** arrows with no
  per-Question **Submit & evaluate**; choosing an answer and clicking **Next** records it with no
  score and opens Question 2; **Previous** reopens Question 1 with its saved answer shown and a
  changed answer is recorded; an empty Multiple choice can be skipped (`Next` enabled, no Session
  record); an early Submit opens one confirmation dialog (`1 Question is unanswered and will count
  as 0`; Keep working primary) and Keep working keeps the Attempt in progress; the one **Submit
  assessment** stays available and, with every Question answered, proceeds directly and opens
  exactly one consolidated report, MCQ-only scoring completes, a repeat Submit stays an idempotent
  200 with the same completed score, and the home's all-clear Upcoming card/status strip and the
  Assessments list's Completed row, Final Score and report link reflect the finished Attempt; no
  `/sessions/...` link;
- `e2e/employee-mixed-quiz-journey.spec.ts` (#376–#378; #420) — the quiz journey on a mixed
  Multiple-choice + Single prompt Assessment delivered to the review Employee: the **Previous/Next**
  arrows with no per-Question **Submit & evaluate**, Next enabled on the empty Multiple choice, the
  Next arrow recording the Multiple-choice answer with no score, **Previous** reopening the saved
  selection, the Single prompt Question with no per-Question submit and **Submit assessment**
  available at any stage, no score or result before Submit, and the one **Submit assessment**
  running the prompt, saving the answer and opening the consolidated Assessment report (the judged
  Single prompt may still be scoring in fixture mode); the Agent response replays from a committed
  provider fixture;
- `e2e/employee-ordering-journey.spec.ts` (#401–#405) — the **Ordering** Question Type and browser
  journey: a fresh IT employee; an Assessment created through the builder with an Ordering Question
  authored inside it (Question design, four authored item texts, the optional Rationale), saved and
  **Ready** from the answer key with no pipeline Validation, then a second Ordering Question and a
  published two-Question answer-key Assessment; the admin Examinee View preview showing the
  stable scrambled order (never the authored key order, no key or Rationale before submission),
  keyboard reorder, the Preview **Answer-key** plate (submitted order, key, exact match, Rationale)
  and the same plate in the Preview Run's Session report; the employee seeing the scramble,
  dragging the first item to the end through the grip, sorting the arrangement with the
  Alt + Arrow keyboard fallback, **Next** saving it with no per-Question score, **Previous**
  reopening the submitted order (not a fresh scramble), an untouched Question 2 scramble skipping
  (still unanswered), touching Question 2's arrangement saving it as the wrong order on the next
  arrow move, and the one **Submit assessment** opening the consolidated Assessment report at 50
  (Question 1 exact order 100 plus Question 2's touched wrong order 0), with `Ordering: 2` in the
  composition, the one-card answer-key report (Emerging
  label with all four definitions, peer fallback below the wheel, the three Foundational AI Skills
  Next steps) and no answer-key concept course; the admin Session reports for both Ordering
  Sessions showing the **Answer-key** plate (exact order match with the Rationale; honest mismatch
  for the wrong arrangement). It creates its own Assessment and Questions, so the seeded Ordering
  history is untouched;
- `e2e/employee-attempt-journey.spec.ts` (#343; #366; #372; #420) — the Attempt entry resolving
  straight into the current Question, the one Assessment clock across Exit/Resume, Single-turn
  **Expected output** visible throughout, the quiz band's Previous/Next arrows (inert on one
  Question), no per-Question submit and no handoff overlay, no score/result before Submit, an early
  Submit confirmation with Keep working keeping the Attempt in progress, the one **Submit
  assessment** proceeding directly when every Question is answered and opening the per-Attempt
  Assessment report, early Submit as Attempt 2 on the unanswered Question (confirmed, `employee`
  reason, score 0) and `ATTEMPT_LIMIT_REACHED` once Attempts are exhausted;
- `e2e/employee-attempt-deadline.spec.ts` (#343/#366) — the one clock across Questions, deadline
  auto-submit landing on the one-card answer-key report (Foundational label, peer fallback and the
  three Foundational AI Skills Next steps, with no zero note);
- `e2e/admin-assessment-preview.spec.ts` (#346; #367) — the builder-bar and list-row Preview
  entries, the Draft and published preview walking the Questions to the Assessment report in
  preview mode (the shared Report body — the one-card answer-key layout for the MCQ-only journey
  with the Emerging label, foundation Next steps, preview caveat and no Attempts selector, Preview
  Run wording and no Attempt result heading), Single-turn Expected output, the persistent word-only
  `Preview Run — no Attempt recorded` line,
  no `assessment_attempts`/Attempt/monitoring/count write, Preview Runs in the Session register's
  Preview Runs section only, and the material-valid gate agreeing across the Session
  register, Examinee preview page, builder, Assessments list and preview page;
- `e2e/employee-walkthrough.spec.ts` (#348; #365–#369; #372; #412) — the issued journey on a fresh
  pilot seed: the seeded outstanding Assessment entered from the home outstanding card and the
  Assessments tab, a deterministic Multiple-choice Attempt (the quiz journey) in the Attempt shell
  with Expected output throughout and no score/result before Submit, the one **Submit assessment**
  landing on the per-Attempt **Assessment report** (the one-card answer-key layout for the MCQ-only
  Attempt — score wheel, peer fallback, Fluent label with definitions, the three Foundational AI
  Skills Next steps; the below-full Attempt 2 shows the Foundational label and the same courses —
  Attempt/Final Score context, actions, no Retake), the revised four-band/category home (Your AI
  Fluency Score with the shortened learner-label descriptions and Above X% of peers line, Learning
  progress without course counters, Your Performance, and Key takeaways with general prompting
  advice and Next Steps courses), the muted overdue due date and Final Score row on the Assessments
  list, Retake as Attempt 2 and `ATTEMPT_LIMIT_REACHED` once the policy is exhausted; no
  client-facing "demo" or "Assessment result", and no employee link to the admin per-Question Session
  report.

The Playwright config's default test timeout is 300 s with a 20 s expect timeout; the longer
multi-role journeys set their own budget where needed (up to 600 s for the Assessment report and
walkthrough specs and 900 s for the Ordering journey), and the config keeps one worker and no retries because the journey changes
durable state.



```bash
# Local: Postgres only; the Playwright webServer starts fixture-mode web + worker itself.
docker compose -f infra/compose.yml up -d postgres
npm run test:e2e:install   # once: Chromium
npm run test:e2e           # globalSetup rebuilds the pilot seed; E2E_BASE_URL skips the webServer

# Or against an already-running fixture-mode compose stack:
PFE_PROVIDER_MODE=fixture AUTH_SECRET=<secret> \
  docker compose -f infra/compose.yml up -d --build
docker compose -f infra/compose.yml --profile demo run --rm seed
E2E_BASE_URL=http://127.0.0.1:3100 E2E_SKIP_SEED=1 npm run test:e2e
```

The journey covers the retained pilot Conversation (`operations-fix-prioritisation-evidence`) end
to end. It is retargeted to the refreshed UI by #186 to assert:

- **admin login** and a persisted **Preview Run** of the Conversation, confirmed and submitted
  through the top-bar **Submit conversation** dialog and still never becoming an Attempt; the
  **Dashboard** as the confirmed **Organisation overview** (T-20261211-002) — the agreed 2×2
  grid of approved static figures, with the Employees list opening and dismissing its assigned-work
  window (Escape returns focus);
- an **admin configuration edit** in the four-tab workbench that drops the Question out of
  **Ready** — using the refreshed labels (Relevance check, task-relevant wording, no reset, no
  classifier) and the reworked **Reference conversation** tab; the Not-ready state survives a
  reload and the retired provenance aside is gone;
- the replay log opened from the Validation rail and its **three edit links** (Edit scoring rubric /
  Edit system prompt / Edit reference turns) switching tab and scrolling the section into view;
- an **employee account created through the bounded invite flow** (admin creates the account,
  the invite link is redeemed out of band, then login), the **Employee home** dashboard
  (T-20261211-001, revised T-20261217-001) showing the employee's real Department and Function, its
  live Upcoming Assessments empty state and the five real cards with honest empty states, and the
  not-Ready Conversation unavailable by direct link while the gate is stale;
- the admin **Save & validate** replay of the Reference conversation through the queued
  `validation.run` job settling `passed` and restoring **Ready**;
- a **seeded scored demo Session record** (#169) opening its scored **Session report** — **Scoring** as
  the default section with no Overview, the Score hero, the three-column weighted table with its
  totals row and the per-field breakdowns; the blocked message is labelled and the Session
  details rows are Department / Question type / Score (no Question key, no image row);
- the **employee starts the delivered Conversation as an Assessment Attempt** from the home's
  Upcoming Assessments row: the Attempt shell names the Assessment, Question and Attempt position, the
  header reads **Conversation · <model>** with no harness version, **Session started** is
  title-only, the working state reads Thinking… with **Show N steps**, a refused prompt reads as
  an ordinary message plus the reply **I can't help with that request.**, replies stream and a
  **branch by editing an earlier Turn** retains the sibling and moves the active path; the
  Attempt band carries **Previous/Next** arrows and the header the one **Submit assessment** — there
  is no per-Question **Submit conversation**, handoff or Session report link;
- **Submit assessment** finishes the open Conversation and opens the per-Attempt **Assessment
  report** (Attempt 1, Final Score
  context, no Retake, Back to home / Return to Assessments / View Attempts), and the admin later
  opens the stored Session record's **Session report**. In fixture mode the committed judge
  verdicts replay through the real judge path, so the Session record settles **scored** (for the recorded transaction) with the recorded Turn-anchored evidence; no provider key, public
  network or Python is used.
- Copied interface labels carry no terminal full stop. The seeded Session-record and
  Assessment-level Attempt counts are pinned by the non-e2e suites (`test:persistence`,
  `test:analytics`) rather than by the browser journey, which now asserts surfaces and the live
  transaction instead of hard-coded totals.

**Provider fixtures.** The Standard harness and the Reference Conversation replay resolve recorded
provider exchanges from `data/provider-fixtures/acceptance.json`, keyed by the
provider-neutral request hash. `scripts/acceptance-fixtures.ts` owns the journey flows and
the production Conversation runner (`defaultConversationAgentRunner`) with the recorded provider injected; `npm run test:acceptance-fixtures` proves the
committed bundle still covers every Turn (offline — no stack, database or Python) and
`npm run fixtures:acceptance` re-records it deterministically after a journey, Harness
Profile or Reference Conversation change. That contract is part of the quality job, so a stale
fixture fails fast instead of only in the slower acceptance job.

## Containers

The shared **docker-image** CI job validates the compose file and builds the pilot image once with
these commands; the container stack health check and the acceptance job then load that same image
artifact and run `docker compose up -d --no-build`:

```bash
docker compose -f infra/compose.yml config > /dev/null
docker build -f infra/Dockerfile -t prompting-fluency-evaluation:local .
```

Local operators build the same image with the same commands.

See [deployment.md](./deployment.md) for the stack, health checks and secrets.

## CI

CI (`.github/workflows/ci.yml`) runs six jobs: `changes`, `quality`, `integration`,
`docker-image`, `containers` and `acceptance`.

**Changes** — compares a pull request's base (or a push's previous commit) through
`scripts/ci-changes.mjs` and sets the `containers` and `acceptance` flags. Quality and integration
run on every change; the image build and the two heavy consumers run only when a path that can
affect them changed, or when a pull request carries the `run-containers` / `run-acceptance` label.
A push with no previous commit runs both. The path classifier is pure and pinned by the fast
`test:ci-changes` suite.

**Quality** — against a Postgres 16 service container: app and test types, ESLint, the
documentation/status checks, one production build, the build-dependent boot smoke test and the
fast lane:

```
npm ci → typecheck → typecheck:test → lint → check:docs → build → db:migrate → test:boot → npm test
```

`lint` is ESLint only. The generated-doc, catalogue, docs-truth and ticket-index checks moved out
of the lint hook into `npm run check:docs`: generated `STATUS.md`/ADR-index/package-suite-scripts/
testing-lane-table freshness (`status:check`), instrument-catalogue freshness
(`catalogue:check`), the docs-truth gate (`docs:check`: links, code references, ADR Status lines,
retired tokens and the demo seed counts — Attempts, Questions, Validations, Employees and Functions
— verified against `src/lib/seed-counts.ts`) and `review:check-tickets`. The gate has no live
exceptions; ADR bodies, research notes and `docs/history/` are exempt from the current-claim rules
by documented reason, because they record what was true when written. The G6 guard runs once per
push through `prebuild`.

**Integration** — a four-shard matrix, each shard against its own Postgres 16 service container:

```
npm ci → npm run test:integration -- --shard i/4 --exclude boot --workers 2
```

Every worker clones its own working database from the one migrated-and-seeded template, and the
serial-only suites (queue, judge, template-database contract) run alone within their shard. The
shards are independent (`fail-fast: false`), so one red shard does not hide the other three.

**Docker image** — path/label-gated; validates the compose stack, builds `infra/Dockerfile` once
and uploads the compressed image artifact for the two consumers.

**Container stack health check** — path/label-gated; loads the shared image, brings the compose
stack up with `--no-build`, waits for the web and worker health endpoints, and tears it down.

**G5 Playwright acceptance** — path/label-gated; installs Chromium, loads the shared image, brings
the compose stack up in fixture mode with `--no-build`, waits for web and worker health, seeds the
offline demo dataset with the **pilot profile**
(`docker compose --profile demo run --rm seed`, with `E2E_SKIP_SEED=1` so the Playwright
globalSetup seed is skipped), runs `npm run test:e2e`, uploads failure traces and tears the stack
down.

No provider key or live model call is involved anywhere: every gate runs in CI; gate membership
and the jobs are generated in [STATUS.md](../STATUS.md). See the plan for what each gate proves.
`npm run guard:legacy` runs once per push through `prebuild`; the UI-refresh pure suites
(`test:vocabulary`, `test:rubric-display`, `test:peer-comparison`, `test:session-limits`,
`test:scoring-editor`) and the refreshed `test:session-report`/`test:refused-attempts` expectations
pin the surfaces this branch changed.
