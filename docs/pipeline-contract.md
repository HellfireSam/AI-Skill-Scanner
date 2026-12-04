# Developer material contract (seed source and Judging Pipeline)

**The database is the source of truth for configuration.** Since ADR-0026 the operator workbench authors the Harness Profile, Materials, Test Cases/Reference Answers and Reference Conversation, and every save is an immutable configuration version with an actor that the runtime resolves. The repository `questions/<key>/` files are the **seed-migration source** for the demo and the optional custom judging seam; they are not read at runtime for configuration. What remains genuinely developer-owned code is the shared generic judging engine and the optional per-Question `judge.py`, plus the scoring constants — none of it is entered through a web form.

Vocabulary: [CONTEXT.md](../CONTEXT.md). Design: [architecture-session-engine.md](./architecture-session-engine.md), ADR-0012 (async judging), ADR-0013 (superseded by ADR-0024/ADR-0026), ADR-0029 (document extraction) and ADR-0030 (Provider/Model catalog).

**Status:** the contract is built. The runtime resolves configuration from the database; the seeded repository material was migrated byte-identically into configuration version 1. The Provider/Model catalog (ADR-0030) resolves the Harness Profile's catalog Model id to its Provider connection for agent runs and judging. Agent execution runs in TypeScript through the provider adapter; the Python 3 worker in `workers/judge/` is judge-only protocol version 2 and is registered behind the pg-boss `judge.run` queue. Both Open-Ended questions are migrated to `questions/<key>/`, and `npm run test:judge` exercises the real worker offline. The **Open-Ended Turn path is the producer** (ticket #12): the engine records the agent runs, finishes into a `scoring` Attempt and enqueues the judge in the same transaction; the worker applies the result through the engine's scoring math. Queued Validation (#14) is the second producer: the Config View publishes a `validation.run` job, the worker replays every Golden Answer through the harness and judge, and the stored run records per-case results plus the config hash, material hash, Harness Profile version and model string. **Conversation material (#16)** adds `questions/sales-northwind-client-brief/` with a system-prompt harness, a Golden Script and `cases/` notes: the loader validates and hashes it, the Conversation strategy replays the active Turn path as chat history through the harness, and the seam for the queued Golden Script replay is in place for #20. No route runs Python in-request.

## Directory layout

```
questions/<question-key>/
├── manifest.json        # declarative: fields, budgets, test cases, golden material references
├── harness.json         # the Harness Profile: system prompt template, model, sampling, skills, limits
├── judge.py             # Open-Ended only: the Judging Pipeline (protocol version 2, judge-only)
├── golden-script.json   # Conversation only: ordered examinee inputs + declared expectations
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
  "templateVariables": ["date", "questionContext"],
  "model": { "id": "deepseek-flash", "temperature": 0.0, "maxTokens": 5000, "reasoningEffort": "low" },
  "skills": [],
  "limits": {
    "maxTurns": 20,
    "maxTokensPerTurn": 4000,
    "maxSessionTokens": 60000,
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
| `systemPrompt` | Template for the Agent Under Test's system prompt. `null` for `open_ended`: the examinee's prompt stays in the system role (score parity), and the harness contributes model, sampling and limits only. |
| `model` | The **catalog Model id** (ADR-0030) and sampling. The catalog resolves the id to the Provider's wire model id and connection; the provider's exact reported model string is stored with the Session, and a change under a frozen harness drops Ready until re-validated. |
| `skills` | Whitelisted skills (Phase 5). |
| `limits` | Turn, token, file-size and tool-step limits enforced by the engine's guardrail chain and the provider adapter. `maxOutputChars` caps one Conversation reply (an oversized reply is discarded and the Turn is blocked with a recorded verdict); `maxTurnInputChars` caps one examinee Turn input; `maxSubmissionChars` caps the Submission; `maxFilesPerSubmission` caps Submission Artifacts. Optional fields default to 16000, 8000, 20000 and 3. |

The workbench's **Agent** tab edits this configuration (the repository file is the seed source only). Editing it appends a configuration version, drops Ready and requires a replay; the aside shows the execution certificate and offers the replay action.

## manifest.json

```json
{
  "key": "sales-northwind-risk-register",
  "version": 2,
  "supportedFields": ["risks_identified", "unsupported_claims", "evidence_gaps", "malformed_lines"],
  "tokenBudget": 2500,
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
| `tokenBudget` | Agent tokens considered efficient (scored as `budget / actual`, capped at 100). |
| `executionBudgetMs` | Agent wall-clock budget: full marks at ≤ half, linear to 0 at the budget. |
| `agent` | Display metadata for the Config View. |
| `testCases` | At least one. `testCases[0]` is the case shown to examinees during a live run; all cases are used for validation. Each case may inline `input`/`goldenAnswer` or reference files (paths relative to the directory). |
| `goldenScript` | Conversation only: path to `golden-script.json`. |

The Reference Answer is a **prompt** (what a strong examinee would write) for Open-Ended Questions. Validation runs it through the engine and requires the replay to complete with a judgement for every rubric field; its score is a baseline, not a pass line. Every configured field is judged by the shared generic judging engine unless a custom `judge.py` overrides, so operators can add prompt and output fields without a developer change and there is no `supportedFields` list to keep in step.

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
    "submission": "The replay's declared Submission text, or null to finish without one.",
    "noGuardrailBlock": true
  }
}
```

The loader validates the script (`version`, non-empty `turns[].input`, an `expectations` object) and folds it into the developer material hash. A replay drives each scripted Turn through the same Conversation Agent Under Test call path and Harness limits as a live Turn (queued, never in the request path) and stores the declared expectations, harness version, provider model string and outcome. Expectations are about completion and behaviour within limits — required tool calls/Artifacts, Submission acceptance, no guardrail block — **never exact model output**, because Conversations are non-deterministic. The replay runs as the same queued `validation.run` job as Open-Ended and gates Ready. The settled certificate stores the declared expectations alongside the per-Turn results, harness version, provider model string, config and material hashes (`validations.expectations_json`), so the Ready claim is explainable from the Config View. The offline demo uses the committed `data/fixtures/conversation-replays.json` recorded-shape replay fixture (regenerate it against a live provider before the pilot release); without a replay fixture a Conversation Question stays Not Ready rather than inventing a pass. Admins may preview a structurally valid but not-Ready Conversation; employees cannot take it.

## Judging Pipeline protocol (version 2, judge-only)

The engine runs the Agent Under Test and records its output(s). The judge worker receives recorded outputs and returns judged values; it never executes the agent and never builds the examinee's system prompt.

The worker is `workers/judge/main.py`; the queue handler is `src/lib/queue/judge.ts`. The request carries the recorded outputs, so the worker never executes the agent.

### Request (engine → judge worker)

```json
{
  "protocolVersion": 2,
  "questionKey": "sales-northwind-risk-register",
  "prompt": "<examinee prompt, Open-Ended only>",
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
- Report failures as `{"protocolVersion":2,"ok":false,"error":"…"}` and exit 0. The queue marks the job failed and retries with backoff; the Attempt stays in `scoring` until a score or a terminal failure is recorded. After the configured retries the worker records the terminal failure on the Attempt (`failed` + error) and Session (`judge_status = failed`), and appends a `judging_completed` Event with `status: "failed"`.
- In the engine path the worker is invoked by the queue, never by an HTTP request. The job has a hard timeout (`JUDGE_TIMEOUT_SECONDS`, default 120) enforced by pg-boss, and the client kills the subprocess at the same bound. Jobs are idempotent per Session/Turn through the queue's `stately` singleton key (the run index is part of the key when a producer splits Repeat Count runs). The engine's result application is idempotent too: it no-ops unless the Session is `judge_status = pending`, so a retried or replayed job can never double-score or overwrite a terminal failure.
- The job INSERT joins the engine's Postgres transaction (pg-boss `db` option): the `scoring` Attempt, `session_finished` Event and queued judge job commit or roll back together. Queued payloads are persisted evidence, so they are written **without** the provider credential. The payload names the catalog Model id (`llm.modelId`) and the non-secret Provider headers; the worker and the replay tool resolve that Model through the Provider/Model catalog (ADR-0030) and rehydrate its credential from their own environment. The Python worker ignores `modelId`/`headers` beyond sending the headers.
- A poison job is copied to `judge.run.dlq` with the complete payload; `npm run judge:replay -- --job <id>` re-enqueues it, and `--now` re-runs it in-process from the recorded evidence.
- Judging Pipelines must remain **standard-library-only** Python 3.

## Repeat Count

Repeat Count (`runs` 1–5, Open-Ended Prompt only) is executed by the Session Engine: N agent calls for the single Turn, each judged by the worker. Aggregation is owned by the engine and reproduces the legacy `_shared/runs.py` policy exactly — median counts, majority booleans, evidence from a run matching the consensus, mean agent duration, summed agent tokens, displayed output from the run closest to the consensus. The aggregation port is covered by the fixture-parity gate.

## Hashes and validation identity

Two hashes protect Ready, both stored on the Validation record:

1. **Question config hash** — the operator-editable configuration: statement, Materials, type, Capabilities, time limit, quotas, rubric fields and Repeat Count, **plus the Harness Profile hash**. Attempt Policy and the screening policy are deliberately excluded (ADR-0017; the Phase 5 screening slice #37 documents its exclusion). Changing anything, including the harness, invalidates Ready.
2. **Material hash** — the canonical configuration document (Materials, Test Cases/Reference Answers and the Reference Conversation) plus the hash of a custom `judge.py` when one exists (otherwise the generic-engine marker). Material Items contribute their ordered text bodies, file Asset content hashes, titles and Disclosure flags to the hash (ADR-0028), so editing, reordering or re-disclosing one drops Ready. It is computed by `src/lib/question-configuration.ts` from the database, not from the repository files.

Validation is triggered explicitly from the workbench and runs as a queued job. It stores per-case results, the model string, harness version, configuration version, config hash, harness hash and material hash. A change to any of them, or to the provider's reported model string, returns the Question to Not Ready.

## Migration notes

1. Both existing Open-Ended questions are migrated to `questions/<key>/`. `supportedFields`, budgets, Test Cases and Golden Answers map directly from the legacy manifest; model, sampling and limits moved into `harness.json`.
2. Agent execution moved to TypeScript (`src/lib/harness.ts`, provider adapter). The per-key `judge.py` is a judge-only protocol v2 entrypoint; Repeat Count loops are deleted from Python and executed by `src/lib/repeat-count.ts`.
3. The frozen legacy Repeat Count policy is kept for oracle generation at `scripts/parity/legacy-runs-policy.py`; G2 parity passes byte-for-byte.
4. Conversation questions need `harness.json` and `golden-script.json` seed material; the operator creates the question shell and Capabilities in the workbench (Phase 3), and edits the harness/Reference Conversation there afterwards (ADR-0026).
5. The `llm` block's credential is rehydrated from the worker's environment through the Provider/Model catalog; the queue payload never stores it (ADR-0030).
