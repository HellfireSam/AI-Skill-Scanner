# Developer material contract (harness, Judging Pipeline, golden material)

Developer-owned material is deliberately outside the admin interface. Admins author the Question (statement, materials, capabilities, time limit, rubric fields, Attempt Policy); developers supply everything that defines how the Agent Under Test is run and how an Attempt is judged. Vocabulary: [CONTEXT.md](../CONTEXT.md). Design: [architecture-session-engine.md](./architecture-session-engine.md), ADR-0012 and ADR-0013.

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

`<question-key>` is the immutable `questions.key` value. The legacy `pipelines/<key>/pipeline.py` layout is decomposed during migration: agent execution moves into `harness.json`, judging into `judge.py`, test cases and golden answers into `manifest.json` + `cases/`, and Repeat Count into the engine.

## harness.json

```json
{
  "version": 1,
  "systemPrompt": "You are helping an employee. Use the materials provided. The date is {{date}}.",
  "templateVariables": ["date", "questionContext"],
  "model": { "id": "deepseek-flash", "temperature": 0.0, "maxTokens": 5000, "reasoningEffort": "low" },
  "skills": [],
  "limits": { "maxTurns": 20, "maxTokensPerTurn": 4000, "maxSessionTokens": 60000, "maxFileBytes": 10485760, "maxSteps": 8 }
}
```

| Field | Meaning |
|---|---|
| `version` | Developer-controlled harness version. It is hashed into the question config hash. |
| `systemPrompt` | Template for the Agent Under Test's system prompt. For `open_ended` this is **not used**: the examinee's prompt stays in the system role (score parity), and the harness contributes model, sampling and limits only. |
| `model` | The model and sampling recorded in every Session. The provider's exact model string is stored with the Session; a change under a frozen harness drops Ready until re-validated. |
| `skills` | Whitelisted skills (Phase 5). |
| `limits` | Turn, token, file-size and tool-step limits enforced by the engine's guardrail chain and the provider adapter. |

The admin cannot edit this file. The Config View shows it read-only and offers a replay action.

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
| `supportedFields` | Every output-dimension Rubric Field key the Judging Pipeline can score. A field outside this list makes the Question Not Ready with a field-mismatch reason. |
| `tokenBudget` | Agent tokens considered efficient (scored as `budget / actual`, capped at 100). |
| `executionBudgetMs` | Agent wall-clock budget: full marks at ≤ half, linear to 0 at the budget. |
| `agent` | Display metadata for the Config View. |
| `testCases` | At least one. `testCases[0]` is the case shown to examinees during a live run; all cases are used for validation. Each case may inline `input`/`goldenAnswer` or reference files (paths relative to the directory). |
| `goldenScript` | Conversation only: path to `golden-script.json`. |

The Golden Answer is a **prompt** (what a strong examinee would write) for Open-Ended Questions. Validation runs it through the engine and requires full marks on every rubric field. Prompt-dimension fields are judged generically, so admins can add prompt elements without a developer change; only output-dimension field keys belong in `supportedFields`.

## golden-script.json (Conversation)

```json
{
  "version": 1,
  "turns": [
    { "input": "Draft the risk register from the attached notes.", "attach": ["cases/brief-a.md"] },
    { "input": "Turn the top three risks into an executive summary.", "expect": { "artifactKinds": ["document"] } }
  ],
  "expectations": {
    "submissionRequired": true,
    "requiredToolCalls": [],
    "maxTurns": 20,
    "noGuardrailBlocks": true
  }
}
```

A replay drives the script through the engine like an examinee would, records every event and checks the declared expectations. There is no exact-output comparison: Conversations are non-deterministic. A conversation Question is Ready when the harness hash matches and the stored replay passes every expectation within limits.

## Judging Pipeline protocol (version 2, judge-only)

The engine runs the Agent Under Test and records its output(s). The judge worker receives recorded outputs and returns judged values; it never executes the agent and never builds the examinee's system prompt.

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
  "llm": { "baseUrl": "https://api.deepseek.com", "apiKey": "…", "model": "deepseek-flash", "reasoningEffort": "low", "cacheEnabled": true, "cacheDir": "/abs/path/.cache/llm", "maxCalls": 5, "timeoutMs": 45000 }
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
      "judgeTokens": { "input": 2020, "output": 1915, "total": 3935 }
    }
  ],
  "warnings": []
}
```

- One `judged` entry per requested agent output; the engine validates that every requested field came back.
- Report failures as `{"protocolVersion":2,"ok":false,"error":"…"}` and exit 0. The queue marks the job failed and retries with backoff; the Attempt stays in `scoring` until a score or a terminal failure is recorded.
- The worker is invoked by the queue, not by an HTTP request; the per-job timeout replaces the legacy 120-second subprocess kill.
- Judging Pipelines must remain **standard-library-only** Python 3.

## Repeat Count

Repeat Count (`runs` 1–5, Open-Ended Prompt only) is executed by the Session Engine: N agent calls for the single Turn, each judged by the worker. Aggregation is owned by the engine and reproduces the legacy `_shared/runs.py` policy exactly — median counts, majority booleans, evidence from a run matching the consensus, mean agent duration, summed agent tokens, displayed output from the run closest to the consensus. The aggregation port is covered by the fixture-parity gate.

## Hashes and validation identity

Two hashes protect Ready, both stored on the Validation record:

1. **Question config hash** — admin-editable configuration (statement, materials, type, capabilities, time limit, weights, rubric fields, Repeat Count, Attempt Policy excluded) **plus the Harness Profile version hash**. Changing anything, including the harness, invalidates Ready.
2. **Developer material hash** — `manifest.json`, `judge.py`, `golden-script.json`, `cases/`, and the shared Python judge helpers.

Validation is triggered explicitly from the Config View and runs as a queued job. It stores per-case results, the model string, harness version, config hash and material hash. A change to any of them, or to the provider's model string, returns the Question to Not Ready.

## Migration notes

1. Legacy `pipelines/<key>/manifest.json` survives (minus agent execution concerns); `supportedFields`, budgets, test cases and golden answers map directly.
2. Split `pipeline.py`: model/sampling/limits/system-prompt behaviour becomes `harness.json`; the judge calls become `judge.py` on protocol version 2; Repeat Count loops are deleted from Python.
3. Re-run validation for every question after migration; the fixture-parity gate must pass first.
4. Conversation questions need new `harness.json` and `golden-script.json`; the admin creates the question shell and capabilities first.
