# Pipeline contract (developer-facing)

Question pipelines are **developer-owned** and deliberately outside the admin interface. The admin edits the question
design and rubric in the UI; the pipeline supplies the test cases, golden answers, agent execution and scoring logic.
Read [CONTEXT.md](../CONTEXT.md) for the vocabulary (Question Key, Golden Answer, Validation, Ready).

## Directory layout

```
pipelines/<question-key>/
├── manifest.json          # declarative: supported fields, budgets, test cases, golden answers
├── pipeline.py            # executable: agent run + judge calls, JSON in / JSON out
└── cases/                 # optional material files referenced by the manifest
    ├── notes-a.md
    ├── notes-b.md
    └── golden-prompt.md
```

`<question-key>` is the immutable `questions.key` value. Adding a directory (with a valid manifest and script) is what
turns an admin-created question from *Not Ready* into a validatable question.

The helper modules live in `pipelines/_shared/` and are hashed into every pipeline's validation identity, so changing
them invalidates existing validations.

## manifest.json

```json
{
  "key": "sales-northwind-risk-register",
  "version": 1,
  "supportedFields": ["risks_identified", "unsupported_claims", "evidence_gaps", "malformed_lines"],
  "tokenBudget": 2500,
  "executionBudgetMs": 25000,
  "agent": {
    "name": "Account Risk Analyst",
    "description": "Reads CRM account notes and compiles a risk register."
  },
  "testCases": [
    {
      "id": "northwind",
      "label": "Northwind Traders — renewal account notes",
      "inputFile": "cases/northwind-notes.md",
      "goldenAnswerFile": "cases/golden-prompt.md"
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `key` | Must equal the directory name. |
| `supportedFields` | Every output-dimension Rubric Field key the pipeline can score. Admins can add fields; a field outside this list makes the question Not Ready with a field-mismatch reason. |
| `tokenBudget` | Agent tokens considered efficient (scored as `budget / actual`, capped at 100). |
| `executionBudgetMs` | Agent wall-clock budget: full marks at ≤ half, linear to 0 at the budget. |
| `agent` | Display metadata for the Config View. |
| `testCases` | At least one. `testCases[0]` is the case shown to examinees during a live run; all cases are used for validation. Each case may inline `input` / `goldenAnswer` or reference files with `inputFile` / `goldenAnswerFile` (paths relative to the pipeline directory). |

The golden answer is a **prompt** (what a strong examinee would write), not an agent output. Validation runs it through
the pipeline and requires full marks on every rubric field.

Prompt-dimension fields are judged generically by the shared judge, so admins can add prompt elements without a pipeline
change. Only output-dimension field keys need to be listed in `supportedFields`.

## Request (TypeScript → Python, stdin)

```json
{
  "protocolVersion": 1,
  "questionKey": "sales-northwind-risk-register",
  "prompt": "<examinee prompt>",
  "runs": 1,
  "testCase": { "id": "northwind", "label": "...", "input": "<material text>" },
  "outputFields": [
    { "key": "risks_identified", "label": "Risks identified", "description": "...", "kind": "count_at_least", "target": 10 }
  ],
  "promptFields": [
    { "key": "prompt_context", "label": "Context", "description": "...", "kind": "boolean", "target": 1 }
  ],
  "llm": {
    "baseUrl": "https://api.deepseek.com",
    "apiKey": "…",
    "model": "deepseek-flash",
    "reasoningEffort": "low",
    "cacheEnabled": true,
    "cacheDir": "/abs/path/.cache/llm",
    "maxCalls": 5,
    "timeoutMs": 45000
  }
}
```

## Response (Python → TypeScript, stdout)

```json
{
  "protocolVersion": 1,
  "ok": true,
  "agentOutput": "<raw agent output>",
  "outputValues": {
    "risks_identified": { "value": 10, "evidence": "RISK: The 31 Jan renewal…" }
  },
  "promptValues": {
    "prompt_context": { "value": true, "evidence": "You will receive CRM account notes…" }
  },
  "tokens": { "input": 551, "output": 3014, "total": 3565 },
  "judgeTokens": { "input": 2020, "output": 1915, "total": 3935 },
  "agentDurationMs": 15842,
  "model": "deepseek-flash"
}
```

- `tokens` must report **agent** tokens only — Token Efficiency is scored from them, summed across all N runs.
  `judgeTokens` is informational.
- `agentDurationMs` feeds Execution Time; it is the mean agent wall-clock across the N runs, excluding judge time.
- `runs` in the request is the question's Repeat Count (1–5). Pipelines should loop and aggregate using
  `pipelines/_shared/runs.py` (see below).
- Report failures as `{"protocolVersion":1,"ok":false,"error":"…"}` and exit 0. The server surfaces the error to the
  Examinee View/validation result; the pipeline is never allowed to throw a raw stack trace at the UI.
- The runner enforces a 120-second process timeout and returns stderr detail on failure.

## Repeat Count (N runs)

When `runs > 1`, execute the pipeline N times and aggregate with the shared policy in `_shared/runs.py`:

```python
from runs import aggregate_runs

runs = []
for _ in range(request.get("runs", 1)):
    agent = run_agent(client, request["prompt"], test_case["input"])
    runs.append({
        "agentOutput": agent["content"],
        "outputValues": judge_output(client, test_case["input"], agent["content"], output_fields),
        "promptValues": judge_prompt(client, request["prompt"], prompt_fields),
        "tokens": agent["usage"],
        "agentDurationMs": agent["elapsedMs"],
        "model": agent["model"],
    })
aggregated = aggregate_runs(runs)
```

Policy: quality verdicts are consensus (median counts / majority booleans), evidence comes from a matching run,
`agentDurationMs` is the mean, `tokens` are summed (Token Efficiency budgets cover all N runs), and the displayed
`agentOutput` is the run closest to the consensus. Validation requires the consensus to score full marks. Changing N
changes the question config hash, so re-run validation afterwards.

## Shared harness

```python
from llm import LlmClient, run_agent, emit
from judge import judge_output, judge_prompt

agent = run_agent(client, system_prompt=request["prompt"], user_message=request["testCase"]["input"])
output_values = judge_output(client, request["testCase"]["input"], agent["content"], output_fields)
prompt_values = judge_prompt(client, request["prompt"], prompt_fields)
```

- `LlmClient` is an OpenAI-compatible chat client with a content-addressed disk cache, a per-evaluation call budget, a
  JSON-mode fallback and one retry with a larger token budget when the judge returns unparseable JSON. It raises
  `LlmError` with an actionable message when the key is missing or the request fails.
- The model defaults to a reasoning model, so token budgets must account for reasoning tokens. Empty `content`
  usually means `max_tokens` was exhausted by reasoning — raise it.
- Pipelines must be **standard-library-only** Python 3 (no pip installs): the demo environment only guarantees Python 3.
- The examinee's prompt is sent as the system prompt and the test-case material as the first user message, matching the
  market convention for prompt-engineering work-sample questions.

## Adding a pipeline to an admin-created question

1. Admin creates the question (Config View / New question) and configures output Rubric Fields. Status: Not Ready —
   `No pipeline found`.
2. Developer creates `pipelines/<question-key>/manifest.json`, `pipeline.py` and case material files, listing every
   output field key in `supportedFields`.
3. Admin opens the Config View → **Run pipeline validation**. All test cases must pass (golden answer scores full marks
   on every field, including prompt elements).
4. Status becomes Ready. Any later edit to the question config, the pipeline, or `_shared/` invalidates the validation
   and the question returns to Not Ready until re-validated.

## Troubleshooting

- `Python 3 was not found on PATH` (Windows) — install Python 3.11+ from python.org with "Add python.exe to PATH", or
  set `PYTHON_BIN` to the interpreter path before restarting the server. The runner probes `python`, then `py`, then
  `python3` on Windows and passes `PYTHONUTF8=1` / `PYTHONIOENCODING=utf-8` to keep the JSON protocol UTF-8-safe.
- `No pipeline found` — directory missing or named differently from the question key.
- `Field mismatch` — an admin-declared output field is absent from `supportedFields`.
- `Needs revalidation` — config/pipeline/shared-harness hash changed after the last validation; re-run validation.
- `Judge returned unusable JSON after a retry` — the judge response was truncated; reduce evidence quote sizes or raise
  the judge token budget in `_shared/judge.py`.
- Repeat Count appears in the Config View but evaluation feels single-run — the pipeline has not yet been updated to
  loop over `runs` and call `aggregate_runs` (see the Repeat Count section).
- Stale cached responses when iterating on prompt wording: delete `.cache/llm/` or set `LLM_CACHE=0`.
