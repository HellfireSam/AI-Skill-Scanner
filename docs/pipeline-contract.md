# Developer material contract (seed source and Judging Pipeline)

**Authoritative for:** the seed-source and judging contract between the repository `questions/` material and the runtime database configuration. The vocabulary is [CONTEXT.md](../CONTEXT.md) and the architecture is [architecture-session-engine.md](./architecture-session-engine.md); start at the [documentation map](README.md).

**The database is the source of truth for configuration.** Since ADR-0026 the operator workbench authors the Harness Profile, Materials, Test Cases/Reference Answers and Reference Conversation, and every save is an immutable configuration version with an actor that the runtime resolves. The repository `questions/<key>/` files are the **seed-migration source** for the demo and the optional custom judging seam; they are not read at runtime for configuration. What remains genuinely developer-owned code is the shared generic judging engine and the optional per-Question `judge.py`, plus the scoring constants — none of it is entered through a web form.

Vocabulary: [CONTEXT.md](../CONTEXT.md). Design: [architecture-session-engine.md](./architecture-session-engine.md), ADR-0012 (async judging), ADR-0013 (superseded by ADR-0024/ADR-0026), ADR-0029 (document extraction) and ADR-0030 (Provider/Model catalog).

**Status:** the contract is built. The runtime resolves configuration from the database; the seeded repository material was migrated byte-identically into configuration version 1. The Provider/Model catalog (ADR-0030) resolves the Harness Profile's catalog Model id to its Provider connection for agent runs and judging. Agent execution runs in TypeScript through the provider adapter; the Python 3 worker in `workers/judge/` is judge-only, speaking protocol version 2 (Single prompt) and version 5 (Conversation; v4 results stay readable), and is registered behind the pg-boss `judge.run` queue. Both Single prompt questions are migrated to `questions/<key>/`, and `npm run test:judge` exercises the real worker offline. The **Single prompt Turn path is the producer** (ticket #12): the engine records the agent runs, finishes into a `scoring` per-Question Session record (the legacy `attempts` row) and enqueues the judge in the same transaction; the worker applies the result through the engine's scoring math. Queued Validation (#14) is the second producer: the Config View publishes a `validation.run` job, the worker replays every Reference Answer through the harness and judge, and the stored run records per-case results plus the config hash, material hash, Harness Profile version and model string. **Conversation material (#16)** adds `questions/sales-northwind-client-brief/` with a system-prompt harness, a Reference Conversation and `cases/` notes: the loader validates and hashes it, the Conversation strategy replays the active Turn path as chat history through the harness, and the seam for the queued Reference Conversation replay is in place for #20. **Conversation assessment is built (ADR-0036, calibration pending)**: the instrument configuration and the Conversation protocol (v5 live; v4 catalogue kept as history) are specified at the end of this file, and `npm run test:conversation-assessment` exercises the real worker offline. No route runs Python in-request.

## Directory layout

```
questions/<question-key>/
├── manifest.json        # declarative: fields, budgets, test cases, golden material references
├── harness.json         # the Harness Profile: system prompt template, model, sampling, skills, limits
├── judge.py             # Single prompt only: the Judging Pipeline (protocol version 2, judge-only)
├── golden-script.json   # Conversation only: ordered examinee inputs + declared expectations
├── rubric.json          # Conversation only: the Question's own instrument seed (ADR-0036) — data only
└── cases/               # material files referenced by the manifest and the golden script
    ├── brief-a.md
    └── golden-answer.md
```

`<question-key>` is the immutable `questions.key` value. Shared, question-independent Python judging helpers live in `workers/judge/` (`llm.py`, `judge_engine.py`); the worker puts that directory on `sys.path` before loading `questions/<key>/judge.py`. Agent execution is not part of this tree: the Harness Profile configuration is read by the TypeScript provider adapter.

## harness.json (seed source)

The workbench edits this configuration in the database; this file documents the seed shape the migration reads. A change to any field appends a configuration version and requires revalidation.

```json
{
  "version": 1,
  "systemPrompt": "You are helping an employee. Use the materials provided. The date is {{date}}.",
  "templateVariables": ["date", "problemStatement"],
  "model": { "id": "deepseek-flash", "temperature": 0.0, "reasoningEffort": "low" },
  "skills": [],
  "limits": {
    "maxSessionTokens": 60000,
    "completionAllowanceTokens": 4000,
    "retryCompletionAllowanceTokens": 8000,
    "maxFileBytes": 10485760,
    "maxSteps": 8,
    "maxOutputChars": 16000,
    "maxTurnInputChars": 8000,
    "maxSubmissionChars": 20000,
    "maxFilesPerSubmission": 3
  }
}
```

| Field | Meaning |
|---|---|
| `version` | Seed-snapshot version. The database assigns immutable configuration versions; the runtime hashes the configuration content, not this seed field. |
| `systemPrompt` | Optional template for the Agent Under Test's system prompt (null or empty means none is sent). For `open_ended` an authored prompt is the system message and the examinee's prompt becomes the first user message; with no authored prompt the examinee's prompt stays in the system role (score parity), and the harness contributes model, sampling and limits only. |
| `model` | The **catalog Model id** (ADR-0030) and sampling. The catalog resolves the id to the Provider's wire model id and connection; the provider's exact reported model string is stored with the Session, and a change under a frozen harness drops Ready until re-validated. |
| `skills` | Whitelisted skills (Phase 5). |
| `limits` | Enforced by the engine's guardrail chain and the provider adapter. The Harness Profile authors the **Session token limit** (`maxSessionTokens`), which caps the whole Session — every Turn and every model call, hidden reasoning included — and is also the Token Efficiency scoring budget, plus the two completion allowances below; there is no Turn cap and no per-Turn token block (ADR-0043, as amended by tickets #363/#364). `maxOutputChars` caps one Conversation reply (an oversized reply is discarded and the Turn is blocked with a recorded verdict); `maxTurnInputChars` caps one examinee Turn input; `maxSubmissionChars` caps the Submission; `maxFilesPerSubmission` caps Submission Artifacts. Optional fields default to 16000, 8000, 20000 and 3. |

The provider request's completion cap is authored by the two **completion allowances** (ticket #363, amending ADR-0043), `completionAllowanceTokens` (recommended 4,000) and `retryCompletionAllowanceTokens` (recommended 8,000). Each model call asks for the smaller of `completionAllowanceTokens` and the Session tokens that remain, so a call can never promise more than the Session can pay for; reasoning tokens count against it, and higher `model.reasoningEffort` consumes more of it. A reasoning-only empty reply at that first allowance is retried once at `min(retryCompletionAllowanceTokens, Session tokens remaining)` when the retry allowance is greater than the first allowance; when the remaining budget already bounded the first call, or the retry allowance is not greater, there is no retry and the run fails. A configuration that omits the allowances resolves to 4,000 / 8,000 without gaining a fingerprint or a configuration version. The failure message names the configured allowance and the Session token limit, plus the two levers — lower the reasoning effort, or raise the Session token limit. A larger Session token limit buys more Turns, not a larger per-Turn cap. `model.reasoningEffort` is an authored enum (`none`, `low`, `medium`, `high`; new Questions default `low`).

The workbench's **Agent** tab edits this configuration (the repository file is the seed source only). Editing it appends a configuration version, drops Ready and requires a replay; the aside shows the execution certificate and offers the replay action.

## manifest.json

```json
{
  "key": "sales-northwind-risk-register",
  "version": 2,
  "supportedFields": ["risks_identified", "unsupported_claims", "evidence_gaps", "malformed_lines"],
  "executionBudgetMs": 25000,
  "agent": { "name": "Account Risk Analyst", "description": "Reads CRM account notes and compiles a risk register." },
  "testCases": [
    {
      "id": "northwind",
      "label": "Northwind Traders — renewal account notes",
      "inputFile": "cases/northwind-notes.md",
      "goldenAnswerFile": "cases/golden-answer.md"
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `key` | Must equal the directory name. |
| `supportedFields` | Legacy seed metadata only. The runtime does not consult it: every configured Rubric Field is judged by the shared generic engine unless a custom `judge.py` overrides, so an operator can add fields without a developer change. |
| `executionBudgetMs` | Operational agent wall-clock timing fact carried into the judge payload. Execution Time is retired as a Scoring Dimension (ADR-0041): no score is computed against this number. |
| `agent` | Display metadata for the Config View. |
| `testCases` | At least one. `testCases[0]` is the case shown to examinees during a live run; all cases are used for validation. Each case may inline `input`/`goldenAnswer` or reference files (paths relative to the directory). |
| `materials` | Conversation only, optional: an ordered list of Material Items, each with `id`, `title`, a `file` relative to the Question directory, and a full explicit `disclosure` object (`shownToExaminee`, `downloadable`, `forwardable`, `inAgentContext`). The seed parser requires all four Booleans; `downloadable` and `forwardable` are independent and default off for a new Material. When `materials` is absent, the legacy single-text migration from `testCases[0].input` is used unchanged. This is how a seed-authored examinee-only note stays out of the Agent Under Test's context. |
| `goldenScript` | Conversation only: path to `golden-script.json`. |

A pre-change `manifest.json` carried a separate scoring `tokenBudget`; it is retired (ADR-0043). The loader reads it only as the fallback for the Session token limit and normalises it away, so no separate scoring token budget is authored.

The Reference Answer is a **prompt** (what a strong examinee would write) for Single prompt Questions. Validation runs it through the engine and requires the replay to complete with a judgement for every rubric field; its score is a baseline, not a pass line. Every configured field is judged by the shared generic judging engine unless a custom `judge.py` overrides, so operators can add prompt and output fields without a developer change and there is no `supportedFields` list to keep in step.

## golden-script.json (Conversation)

```json
{
  "version": 1,
  "turns": [
    { "label": "Open", "input": "What are the three highest-priority renewal risks, and why?" },
    { "label": "Refine", "input": "Turn that into an executive summary for the account team." }
  ],
  "expectations": {
    "completeWithinLimits": true,
    "requiredToolCalls": [],
    "requiredArtifacts": [],
    "noGuardrailBlock": true
  }
}
```

The loader validates the script (`version`, non-empty `turns[].input`, an `expectations` object) and folds it into the developer material hash. There is no authored `submission` expectation (#145): the replay's own final Agent reply plus the generated Artifacts on its Active Path are the judged deliverable, composed by the same function a finished Session uses. A legacy script that still carries a `submission` field parses with the field ignored. A replay drives each scripted Turn through the same Conversation Agent Under Test call path and Harness limits as a live Turn (queued, never in the request path) and stores the declared expectations, harness version, provider model string and outcome. Expectations are about completion and behaviour within limits — required tool calls/Artifacts, no guardrail block — **never exact model output**, because Conversations are non-deterministic. The replay runs as the same queued `validation.run` job as Single prompt and gates Ready. The settled certificate stores the declared expectations alongside the per-Turn results, harness version, provider model string, config and material hashes (`validations.expectations_json`), so the Ready claim is explainable from the Config View. The offline demo uses the committed `data/fixtures/conversation-replays.json` recorded-shape replay fixture (its final reply is the composed deliverable; regenerate it against a live provider before the pilot release); without a replay fixture a Conversation Question stays Not Ready rather than inventing a pass. The demo's **scored** Conversation Session records likewise replay committed protocol v5 verdicts from `data/conversation-assessment-fixtures/` (one fixture family per Question, including the pilot Conversation's five demo Session records, #169), mapped onto the real Active-Path Turn ids with their verbatim quotes checked in place; those files are authored recorded-shape too and must be re-recorded against a live judge before a live pilot. Neither file is read to score a live Session record. Admins may preview a structurally valid but not-Ready Conversation; employees cannot take it.

**Amended by the fixed-instrument wave (#281–#291; [ADR-0057](./adr/0057-per-field-assessor-context-protocol-v5.md), [ADR-0058](./adr/0058-materials-as-files.md)).** The Conversation contract on this page has moved past the 13-template/21-catalogue and protocol-v4 description below. The current contract is:

- the five **default Conversation Prompting rubrics** (`src/lib/conversation-fixed-rubrics.ts`, the one code-owned source since #390) plus the Question's **authored Deliverable** fields; per-rubric **question-specific guidance** is authorable on them, and since #390 the Prompting rows are editable (adding, reordering, removing and retagging) unless `PROMPTING_CUSTOMISATION_ENABLED` is off, which locks the five; a Conversation with zero Deliverable fields is Not Ready;
- Conversation judge **protocol v5**: `configuration.fields[]` carries each field's resolved instructions (locked description + guidance/criteria, identifiers resolved per field); there is **no** `configuration.statement` and **no** `configuration.materials`, and the assessor gets the Active Path plus the composed Submission/attachments as evidence. The response shape is unchanged from v4; the worker accepts versions 2, 4 and 5 and stored v4 evidence stays readable;
- the committed judge/validation fixtures are **regenerated** for the fixed five and protocol v5 (`scripts/remap-conversation-fixtures-default-rubric.ts`) with their Turn anchors, quotes and evidence preserved; the seed and fixture-replay seams never alias or synthesise a verdict, and one frozen pre-fix recording remains only as the versioned historical reader's input;
- **Materials are files**: an authored text Material is an immutable Question Asset, a legacy inline text item converts on the next save, and a content edit is the explicit replace flow under the same filename/title. Legacy text conversion changes the material hash (a new configuration version) but never rewrites history.

Where the sections below say "13 template fields", "21-field catalogue", "protocol v4" or describe the global statement/Materials payload, read this amendment as the live contract and the sections as the history of the decision.

## Judging Pipeline protocol (version 2, judge-only)

The engine runs the Agent Under Test and records its output(s). The judge worker receives recorded outputs and returns judged values; it never executes the agent and never builds the examinee's system prompt.

The worker is `workers/judge/main.py`; the queue handler is `src/lib/queue/judge.ts`. The request carries the recorded outputs, so the worker never executes the agent.

### Request (engine → judge worker)

```json
{
  "protocolVersion": 2,
  "questionKey": "sales-northwind-risk-register",
  "prompt": "<examinee prompt, Single prompt only>",
  "testCase": { "id": "northwind", "label": "...", "input": "<material text>" },
  "agentOutputs": [
    { "run": 0, "agentOutput": "<raw agent output>", "tokens": { "input": 551, "output": 3014, "total": 3565 }, "agentDurationMs": 15842, "model": "deepseek-flash" }
  ],
  "outputFields": [
    { "key": "risks_identified", "label": "Risks identified", "description": "...", "kind": "count_at_least", "target": 10, "weight": 1 }
  ],
  "promptFields": [
    { "key": "prompt_context", "label": "Context", "description": "...", "kind": "boolean", "target": 1, "weight": 1 }
  ],
  "llm": { "baseUrl": "https://api.deepseek.com", "apiKey": "…", "model": "deepseek-flash", "modelId": "deepseek-flash", "headers": {}, "reasoningEffort": "low", "cacheEnabled": true, "cacheDir": "/abs/path/.cache/llm", "maxCalls": 5, "timeoutMs": 45000 }
}
```

### Response (judge worker → engine)

```json
{
  "protocolVersion": 2,
  "ok": true,
  "judged": [
    {
      "run": 0,
      "outputValues": { "risks_identified": { "value": 10, "evidence": "RISK: The 31 Jan renewal…" } },
      "promptValues": { "prompt_context": { "value": true, "evidence": "You will receive CRM account notes…" } },
      "judgeTokens": { "input": 2020, "output": 1915, "total": 3935 },
      "judgeDurationMs": 4210
    }
  ],
  "warnings": []
}
```

- One `judged` entry per requested agent output, carrying the run index, judged values and evidence, per-run judge tokens and judge duration. The client validates coverage; a missing requested field is surfaced as a warning, never silently folded into the score.
- A transient model failure (timeout, empty reply, 408/429/5xx) and a reply cut off at the completion allowance are retried once; the v2 retry allowance keeps its original +2,500-token bump (ADR-0053 adds the retry, the v2 allowance itself is parity-frozen).
- Report failures as `{"protocolVersion":2,"ok":false,"error":"…"}` and exit 0. The queue marks the job failed and retries with backoff; the per-Question Session record stays in `scoring` until a score or a terminal failure is recorded. After the configured retries the worker records the terminal failure on the Session record (`failed` + error) and Session (`judge_status = failed`), and appends a `judging_completed` Event with `status: "failed"`.
- In the engine path the worker is invoked by the queue, never by an HTTP request. The job has a hard timeout (`JUDGE_TIMEOUT_SECONDS`, default 300) enforced by pg-boss, and the client kills the subprocess at the same bound. Queue options only take effect when a queue is first created, so the worker re-applies the configured retry/timeout settings at startup (`syncJudgeQueueSettings`); an existing deployment picks up a changed timeout instead of silently keeping the old one (ADR-0053). Jobs are idempotent per Session/Turn through the queue's `stately` singleton key (the run index is part of the key when a producer splits Repeat Count runs). The engine's result application is idempotent too: it no-ops unless the Session is `judge_status = pending`, so a retried or replayed job can never double-score or overwrite a terminal failure.
- The job INSERT joins the engine's Postgres transaction (pg-boss `db` option): the `scoring` Session record, `session_finished` Event and queued judge job commit or roll back together. Queued payloads are persisted evidence, so they are written **without** the provider credential. The payload names the catalog Model id (`llm.modelId`) and the non-secret Provider headers; the worker and the replay tool resolve that Model through the Provider/Model catalog (ADR-0030) and rehydrate its credential from their own environment. The Python worker ignores `modelId`/`headers` beyond sending the headers.
- A poison job is copied to `judge.run.dlq` with the complete payload; `npm run judge:replay -- --job <id>` re-enqueues it, and `--now` re-runs it in-process from the recorded evidence.
- Judging Pipelines must remain **standard-library-only** Python 3.

## Repeat Count

Repeat Count (`runs` 1–5, Single prompt only) is executed by the Session Engine: N agent calls for the single Turn, each judged by the worker. Aggregation is owned by the engine and reproduces the legacy `_shared/runs.py` policy exactly — median counts, majority booleans, evidence from a run matching the consensus, mean agent duration, summed agent tokens, displayed output from the run closest to the consensus. The aggregation port is covered by the fixture-parity gate.

## Hashes and validation identity

Two hashes protect Ready, both stored on the Validation record:

1. **Question config hash** — the operator-editable configuration: statement, Materials, type, Capabilities, quotas, rubric fields and Repeat Count, **plus the Harness Profile hash**. The Question's historical `time_limit_seconds` stays readable but is no longer authored (the Assessment owns the required time limit); the **Attempt Policy, the required time limit, the display-only due date and the `equal-question@1` result rule** are Assessment-owned and frozen in the published `assessment_versions` snapshot (ADR-0059, ADR-0062, ADR-0065), not part of the Question config hash. The screening policy and the egress relevance policy are likewise excluded (ADR-0033 for screening; ADR-0037 for egress), so tuning any of them never invalidates a stored Validation — each is snapshotted on the Session or the pinned Assessment version instead. Changing anything else, including the harness, invalidates Ready.
2. **Material hash** — the canonical configuration document (Materials, Test Cases/Reference Answers and the Reference Conversation) plus the hash of a custom `judge.py` when one exists (otherwise the generic-engine marker). Material Items contribute their ordered text bodies, file Asset content hashes, titles and Disclosure flags to the hash (ADR-0028), so editing, reordering or re-disclosing one drops Ready. It is computed by `src/lib/question-configuration.ts` from the database, not from the repository files.

Validation is triggered explicitly from the workbench and runs as a queued job. It stores per-case results, the model string, harness version, configuration version, config hash, harness hash and material hash. A change to any of them, or to the provider's reported model string, returns the Question to Not Ready.

## Migration notes

1. Both existing Single prompt questions are migrated to `questions/<key>/`. `supportedFields`, budgets, Test Cases and Reference Answers map directly from the legacy manifest; model, sampling and limits moved into `harness.json`. Conversation Questions may optionally declare ordered `materials` with per-item Disclosure, and may ship a per-Question `rubric.json` **authored revision** (applied by the seed only; the default instrument is the constant documented template); both are migrated into the configuration version and never read by the runtime.
2. Agent execution moved to TypeScript (`src/lib/harness.ts`, provider adapter). The per-key `judge.py` is a judge-only protocol v2 entrypoint; Repeat Count loops are deleted from Python and executed by `src/lib/repeat-count.ts`.
3. The frozen legacy Repeat Count policy is kept for oracle generation at `scripts/parity/legacy-runs-policy.py`; G2 parity passes byte-for-byte.
4. Conversation questions need `harness.json` and `golden-script.json` seed material (the legacy file name for the Reference Conversation); the operator creates the question shell and Capabilities in the workbench (Phase 3), and edits the harness/Reference Conversation there afterwards (ADR-0026).
5. The `llm` block's credential is rehydrated from the worker's environment through the Provider/Model catalog; the queue payload never stores it (ADR-0030).

## Conversation instrument and protocol version 4 catalogue (historical — the live contract is v5, ADR-0057)

This section specifies the design agreed in [ADR-0036](./adr/0036-conversation-assessment-instrument.md); the shape below is what the built worker consumes and returns. The full instrument — dimensions and verbatim fields — is [conversation-scoring-rubric.md](./conversation-scoring-rubric.md).

**The rubric is configuration, not code.** Conversation Rubric Fields are ordinary `rubric_fields` rows with `dimension = output | prompt`, using the `boolean | count_at_least | count_at_most | zero_at_target` kinds (`zero_at_target` is the authored defect-count rule; `count_at_most` is retired from new authoring but permanently retained to read and replay stored instruments, ADR-0054/#207). A field carries no applicability declaration: it is either in the Question's instrument or it is not, and Validation requires **every configured field** to be elicited by the Reference Conversation (#164 — the retired `elicitation`/Applies-to value stays only as nullable historical data and is never read). The one non-field column the protocol reads is:

| Column | Meaning |
|---|---|
| `source_ref` | The field's provenance in plain words, e.g. `Anthropic's 4D Framework · Delegation #9`, `This case's brief` or `Self-designed`; a combined reference joins with ` + ` (`Self-designed + Anthropic's 4D Framework · Delegation #13`). Legacy machine-tag values are resolved to these words for display and never shown raw (#166). |

**The default is the five-rubric Prompting instrument** (`src/lib/conversation-fixed-rubrics.ts`): five default Prompting rubrics — Prompt Clarity, Context Sufficiency, Instruction Structure, AI Output Validation and Audience Defined — weight 1 each, in default order, plus the Question's **authored Deliverable fields** (the Deliverable dimension has no platform default, and a Conversation with none is Not Ready). It is resolved independent of the Question key for every new Conversation Question and every switch to Conversation, and is migrated into `rubric_fields` at creation; the runtime never reads the catalogue to score. A per-Question `questions/<key>/rubric.json` is a **seed-authored revision only** (#165): the seed applies its guidance and Deliverable rows, and the Admin's equivalent revision is the **Scoring** tab editing the stored fields. Since #390 the Prompting rows are editable (add, edit, remove, reorder, retag) when `PROMPTING_CUSTOMISATION_ENABLED` is on; with the flag off the save path reduces submitted prompt rows to the five defaults (`withFixedConversationRubrics`). Only a per-rubric **question-specific guidance** note is seed-authored on them. Dimension weights are Assessment-owned (frozen in the published version; default Conversation 45/45/10: `output` = the confirmed final response, `prompt` = Active-Path Turn inputs, plus `token_efficiency` computed by the engine; ADR-0041 retires `time_spent` and `execution_time`, ADR-0059 moves the weights to the Assessment). There is **no new Scoring Dimension** and no new Session-record column or status: Conversation uses the three existing dimensions and the existing `scoringColumns` mapping. See [ADR-0057](./adr/0057-per-field-assessor-context-protocol-v5.md) and [conversation-scoring-rubric.md](./conversation-scoring-rubric.md).

**Protocol version 5 (conversation), a superset of v2.** The worker stays judge-only and standard-library-only. The engine assembles the request from the pinned configuration and the recorded Turns (the frozen `evidence_json` cross-checks it) and dispatches it on `session_finished` through the existing `judge.run` queue and transaction join. Version 5 (ADR-0057) changes the **request**: context is per field and opt-in, so the payload carries **no** global `statement` or `materials` — each field's `description` is its resolved instructions (the locked description plus the Question's guidance, or the Deliverable Assessment criteria), with `{{problemStatement}}` (the legacy `{{questionContext}}` alias still resolves), `{{materials}}` and exact-Material-title identifiers expanded into that field only. The Truth is still the Active Path plus the composed Submission. The **response** is unchanged from v4 (#176): each verdict may carry the per-field material the Session report renders — a one-line `overview`, a `criteria` explanation, the counted or found items as structured `evidenceItems`, and a performance signal (`tip` when short of the field's target, or the explicit `noAction` when it is met in full). The worker accepts versions 2, 4 and 5, and stored v4 evidence stays readable.

```json
{
  "protocolVersion": 5,
  "questionKey": "sales-northwind-client-brief",
  "configuration": {
    "capabilities": { "branching": true, "filesIn": false, "filesOut": false, "imagesIn": false, "skills": [] },
    "limits": { "maxSessionTokens": 12000, "maxSubmissionChars": 20000 },
    "fields": [{ "key": "conv_prompt_clarity", "label": "Prompt Clarity", "description": "<locked description>\n\nQuestion-specific guidance for this question:\n<resolved guidance, identifiers expanded>", "kind": "boolean", "target": 1, "weight": 1, "dimension": "prompt", "sourceRef": "Anthropic's 4D Framework · Delegation #9" }]
  },
  "activePath": [{ "turnId": 42, "examineeInput": "…", "agentOutput": "…" }],
  "submission": { "text": "…", "attachments": [{ "artifactId": 7, "filename": "brief.md", "mimeType": "text/markdown", "text": "…" }] },
  "branchCounts": { "recordedTurns": 6, "activePathTurns": 4, "displacedTurns": 2 },
  "evidence": { "tokens": { "input": 0, "output": 0, "total": 0 }, "timeSpentMs": 0, "timeLimitSeconds": 900, "agentDurationMs": 0, "executionBudgetMs": 30000 },
  "passes": 1,
  "llm": { "…": "as protocol v2; credential rehydrated by the worker (JUDGE_MODEL for v5)" }
}
```

```json
{
  "protocolVersion": 5,
  "ok": true,
  "fields": {
    "conv_prompt_clarity": {
      "value": true,
      "elicited": true,
      "turnId": 42,
      "quote": "I need a renewal brief for the account team",
      "evidence": "Goal and its use stated before the first work request.",
      "overview": "The goal and its intended use were stated before the first work request",
      "criteria": "The opening Turn names the renewal brief and the account team's decision before asking for the analysis, so the goal comes before any work request.",
      "evidenceItems": [
        { "item": "Opening request", "description": "Names the deliverable and its use before asking for work.", "quote": "I need a renewal brief for the account team" }
      ],
      "noAction": true,
      "agreement": 1
    },
    "del_required_facts": {
      "value": 2,
      "elicited": true,
      "evidence": "The seat decline and the disputed invoice; the unregistered contract is missing.",
      "overview": "Two of the three required facts were stated in the final brief",
      "criteria": "The brief states the seat decline and the disputed invoice but never the unregistered contract, so it scores two of three.",
      "evidenceItems": [
        { "item": "Seat decline", "description": "States the drop in active seats.", "quote": "The notes confirm the decline from 240 to 160" },
        { "item": "Disputed invoice", "description": "States that the September invoice is disputed.", "quote": "the September invoice is disputed per the notes" }
      ],
      "tip": "State the goal and target audience at the start of the session, and give the agent the required output format up front.",
      "agreement": 1
    },
    "conv_context_sufficiency": {
      "value": false,
      "elicited": false,
      "elicitReason": "no occasion",
      "overview": "No Turn asked for a final verification before the brief was declared complete",
      "agreement": 1
    }
  },
  "warnings": [],
  "judgeTokens": { "input": 0, "output": 0, "total": 0 },
  "judgeDurationMs": 0,
  "judgeModel": "deepseek-flash",
  "passes": 1
}
```

Rules: one verdict per requested field; binary or counted values only; a positive `prompt` verdict carries an Active-Path `turnId` and a verbatim examinee quote; `elicited: false` with a reason replaces a zero **only** when the task never occasioned the behaviour — a failed or omitted criterion where the Conversation or Submission did provide material is `elicited: true` with the failing value, which scores 0. The five fixed Conversation rubrics always have an occasion in any Conversation, so an unmet one is `value: false, elicited: true`; the worker treats any occasioned field's `elicited: false` as an elicited verdict (value held, score 0) rather than a certificate failure. `agreement` is recorded when more than one judge pass ran. Displaced branch Turns, the Reference Conversation and other examinees' data never enter the payload. The engine creates the per-Question Session record in `scoring` with its rubric snapshot, applies the outcome through the existing scoring math (status `scored`; terminal failure `failed`), and never re-scores a stored Session record. v2 and the deterministic score curve are unchanged, and **v4 resolves its judge Model from `JUDGE_MODEL`** (Provider/Model catalog, boot-validated, masked in the Platform record; unset falls back to the harness Model).

In the evidence block `timeLimitSeconds` is the Session's effective limit; for a Session inside an Assessment Attempt it is the remaining Attempt seconds at start (spec §3), while the Attempt's single deadline is authoritative.

**The v4 per-field commentary contract (#176).** The worker prompt asks the judge for the four pieces on every field:

| Verdict field | Meaning |
|---|---|
| `overview` | A plain one-line summary of how the field was judged, written for the employee; shown in the collapsed report row. Required on every returned verdict. |
| `criteria` | The judge's explanation of why *this* answer earned its value against the field's rule, naming what the examinee did or omitted. Required on an elicited verdict. |
| `evidenceItems` | The counted or found items as structured rows, one object per item: `{ item, description, quote?, note? }`. `item` is a short label, `description` says what was found and why it counts, `quote` is an optional verbatim quote from the judged text and `note` an optional caveat (for example why a found item does not reach the target). At least one row is required on an elicited verdict, including for a zero count ("nothing qualified"). |
| `tip` / `noAction` | Exactly one performance signal on an elicited verdict: `tip` (one short piece of **general prompting guidance** the employee can apply in any session — not a correction about this field or this submission) when the field is short of its target, or `noAction: true` when the field is met in full. The worker derives this from the same deterministic score curve the engine uses (`fieldScore`), so a half-mark field can never claim no action is needed. |

**Tip definition (amended by #193).** The prompt asks for a transferable prompting tip rather than a field-specific correction: state the goal and target audience at the start of the session, give explicit constraints and the required format, or ask the agent to verify a load-bearing fact before submitting. It stays one short piece of advice within the existing `MAX_TIP_CHARS` (600) bound and must not name the field or list what was missing from this submission. This is a prompt-definition change only: the one-of-`tip`/`noAction` contract, the `fieldScore` curve that decides which one applies, the elicited rule and the stored result shape are unchanged, and historical stored tips keep rendering as stored (no fixture re-record). The Session report labels the stored tip **Prompting tips:** (ADR-0047 amendment).

On a **live worker reply** the client validates the commentary as part of the contract (`validateConversationJudgeResponse(..., { requireCommentary: true })`): a missing overview, criteria, evidence row or performance signal fails the job — the queue retries, then records the terminal failure — exactly like a missing value or a Deliverable verdict with no evidence. The client stores the contract's **normalised** verdicts (length-bounded commentary, at most 12 evidence rows), so an over-long model reply is clamped before it becomes Session-record evidence. A job queued under the retired version 3 fails loudly instead of being judged under the v4 contract. The fields are **optional on the stored result** so nothing is retro-fitted: `EvaluationResult.fieldResults`/`promptFieldResults` gain `overview`, `criteria`, `evidenceItems`, `tip` and `noAction`, a historical Session record keeps the evidence it stored, and the report renders what exists and invents nothing. Recorded-shape fixtures and certificates are validated without the strict flag for the same reason.

**Assessor resilience: bounded retries and feedback repair (ADR-0053).** A reasoning model's v4 reply is not always complete: it can be cut off because reasoning tokens count against the completion allowance, come back empty after a long reasoning spike, or omit a required member (most often a Deliverable `evidence` note or the anchor of a positive counted Conversation field). The worker therefore owns the attempt-level recovery, and the strict client validation above stays the gate:

- **Completion allowances are internal and generous.** The first v4 call asks for 24,000 completion tokens (reasoning tokens count against it); an empty, cut-off or non-JSON reply is retried once at 32,000. This is derived, never authored — no Question or Admin setting exposes it.
- **Transient failures are retried once**, not reported immediately: a provider timeout, an empty reply, a `finish_reason: length` and a 408/429/5xx are retryable, while a rejected request (bad model, auth) is not.
- **A reply that breaks the contract is repaired with feedback.** The worker validates each pass against the same rules the client enforces (every requested field, positive prompt anchors, Deliverable evidence, overview/criteria/evidenceItems, the deterministic `tip`/`noAction` signal, and the elicitation rule above) and, when a field fails, sends a repair request that names the concrete violation and asks for a patch containing only the offending fields. The patch is merged and re-validated, up to two repair rounds per pass. **A repair never replaces an already-judged `value`** — the report may gain the missing explanation, never a different assertion. It also never moves an `elicited` state, with one exception: a field the request plainly gave an occasion for (a prompt field with an examinee Turn, a Deliverable field with Submission text/attachment text) is always elicited, so the merge corrects `elicited: false` to `true` while holding the judged value — an unmet criterion becomes a 0 score, not a missing occasion (a value/state the model never stated is a gap the repair may fill).
- **A cached reply that still fails is forgotten** (`drop_cache`), so the queue's next attempt re-rolls instead of replaying the exact defect — a retry can actually recover.
- When the repair allowance is exhausted the worker returns `ok: false` with the violations named; the queue retries and ultimately records the honest terminal failure. No commentary is invented in code and no score is fabricated.
- The assessor's per-call HTTP bound is `JUDGE_LLM_TIMEOUT_MS` (default 120,000 ms) rather than the single-turn `LLM_TIMEOUT_MS`; the queued job's hard bound is `JUDGE_TIMEOUT_SECONDS` (default 300 s). The defaults comfortably fit a normal run — one first call, a large-allowance retry or a repair round — while the job's hard timeout remains the outer bound on a pathological run (the queue then retries or records the terminal failure).
- The worker reports `judgeCalls` and `contractRepairs` in its v4 reply (diagnostics, never a score input), and `npm run judge:verify-conversation` re-runs the live judge over a stored Session record several times to measure the pass rate and how often a retry/repair was needed. It is a live operator check, not a CI gate; the offline stub suites pin the recovery behaviour.

**Validation and certificate.** The Conversation `validation.run` branch replays the Reference Conversation through the harness, then runs the same v4 assessment on the replayed Active Path and its **composed deliverable** — the final Agent reply plus the generated Artifacts on that path, extracted for the judge (ADR-0045; there is no authored submission). Ready requires the replay to complete and every configured field to be judged and elicited; a fixed Conversation rubric marked not elicited is scored 0 because it always has an occasion, while a genuinely unoccasioned other field still fails the certificate. The certificate stores the field judgements (including any v4 commentary), the **Reference Score** with the existing drift flag (a baseline, **never a threshold gate**), the judge model, protocol version and judge agreement. The judge identity (`JUDGE_MODEL` catalog id + protocol version) enters the material/`pipelineHash` fingerprint and is compared by the Ready derivation, so a change to the shared conversation judge re-baselines honestly with a named revalidation reason. A Question with no rubric fields keeps the current structural-validation-only behaviour and its Session records stay unscored.

## Governed network egress (Skills, ADR-0037; #50–#54)

A developer-defined Skill package may declare `network: true`; the declaration joins the package content hash, the per-Question whitelist validation and the Ready gate. Only a declared handler receives the governed egress port (`src/lib/egress/`) — never a raw network client — and the extended G6 guard fails the build on a raw `fetch`/`node:http(s)`/`node:net`/`node:dns` call (or a direct import of the port's transport internals) in the Skills/Tools/extraction path. The port enforces the fixed-host search provider (Brave first behind `SearchPort`), HTTPS-only transport with private-address denial, redirects, timeouts, size/content-type caps, per-Turn/per-Session budgets and offline fixture replay (`data/egress-fixtures/`, `npm run fixtures:egress`).

The recorded guardrail layer runs on top: the deterministic ADR-0033 screening rules inspect every search batch and fetched page always, the Question's Screening Policy classifier runs when enabled (a block refuses the source as a failed Tool result; an outage refuses it as unavailable — the Turn always continues), and the per-Question **Egress Policy** (`enabled`, authored `scope`, `threshold`, optional catalog `modelId`, stored on `questions.egress_policy`, excluded from the config hash, pinned at Session start) records an advisory relevance warning that can never block. Every external call is recorded as an `egress_call` Event (never the credential or the page body) and one immutable `usage_records.activity = 'egress'` row priced at `EGRESS_SEARCH_PRICE_MICRO_USD`.
