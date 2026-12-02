# Prompting Fluency Evaluation Platform — MVP

An enterprise platform for assessing employees' AI prompting fluency across business functions. This MVP is a
working, seeded demo of the **Admin View** (dashboard, question log, question configuration, pipeline validation) and
a fully functional **Examinee View** (timer, single-shot prompt or multiple-choice submission, live agent + LLM-judge
pipeline, five-dimension scoring with evidence). The employee-facing experience is deliberately **not built yet**; a
placeholder page documents its intended scope.

- Design vocabulary: [CONTEXT.md](./CONTEXT.md)
- Visual design system: [DESIGN.md](./DESIGN.md)
- Product truth and demo context: [PRODUCT.md](./PRODUCT.md)
- Current UI screenshots: [docs/screenshots/](./docs/screenshots/)
- Decisions: [docs/adr/](./docs/adr/)
- Developer-facing pipeline contract: [docs/pipeline-contract.md](./docs/pipeline-contract.md)
- Market research that informed the UX: [docs/research/reference-platforms.md](./docs/research/reference-platforms.md)

## Quick start

Prerequisites:

- **Node.js 24+** — required because persistence uses Node's built-in `node:sqlite` module.
- **Python 3.11+** — required for live evaluations and pipeline validation (the per-question pipelines are Python).
  The database seeding step does not need Python.
- An OpenAI-compatible model endpoint (DeepSeek by default).

### macOS / Linux

```bash
npm install
cp .env.example .env.local   # then put your API key in LLM_API_KEY
npm run seed                 # builds storage/pfe.db from committed fixtures — offline and free
npm run dev                  # http://127.0.0.1:3100
```

### Windows

Open **PowerShell** (recommended) or **cmd.exe** inside the cloned folder.

PowerShell:

```powershell
node --version               # must be v24 or newer
python --version             # must be 3.11 or newer; install from python.org with "Add python.exe to PATH"

npm install
Copy-Item .env.example .env.local   # then edit .env.local and put your API key in LLM_API_KEY
notepad .env.local
npm run seed                        # builds storage\pfe.db from committed fixtures — offline and free
npm run doctor                      # optional first-run check: Node, env, DB, Python, pipelines
npm run dev                         # http://127.0.0.1:3100
```

cmd.exe equivalents for the two file commands (`npm ...` is identical in both shells):

```bat
copy .env.example .env.local
notepad .env.local
```

> `Copy-Item` is a PowerShell cmdlet and does not exist in cmd.exe — that is the most common first-run error.
> In Notepad, fill in the `LLM_API_KEY=` line, save, and close.

Notes for Windows:

- Pipelines are launched with `python`, falling back to the `py` launcher and then `python3`. If none is found, set
  `PYTHON_BIN` to the full interpreter path, then restart `npm run dev`:
  - PowerShell: `$env:PYTHON_BIN = "C:\Users\<you>\AppData\Local\Programs\Python\Python312\python.exe"`
  - cmd.exe: `set PYTHON_BIN=C:\Users\<you>\AppData\Local\Programs\Python\Python312\python.exe`
  The server also sets `PYTHONUTF8=1` / `PYTHONIOENCODING=utf-8` so the JSON protocol is safe on Windows consoles.
- Paths containing spaces are fine; clone wherever you like.
- Use a normal user shell; port 3100 must be free.
- If anything is off, run `npm run doctor` — it reports Node version, `.env.local`, API key presence (never the key
  itself), database, fixtures, Python interpreter and pipeline manifests.

`npm run seed` is required before the first `npm run dev`. The database lives at `storage/pfe.db` (Windows:
`storage\pfe.db`) and is gitignored. If you re-run `npm run seed` while the dev server is running, restart
`npm run dev` afterwards so it reopens the replaced database file. Never commit `.env.local` — it holds your API key and is already gitignored.

### Demo path

1. **Dashboard** — 58 seeded attempts across Sales, Finance and IT; KPI row, per-function summary, weighted-total
   distribution, per-dimension averages, and the Operations empty state.
2. **Question Log** — per-function catalog with Ready / Not Ready status and reasons.
3. **Sales (Ready, open-ended)** → *Config View* — editable design, rubric fields and weights; read-only test cases,
   golden answers, pipeline manifest and latest validation; **Open Examinee View**.
4. **Examinee View** — countdown timer, prompt editor, worked example, live staged evaluation (real agent + judge),
   then the full result: weighted total, five dimension scores, rubric evidence, agent output. Preview runs are never
   recorded.
5. **Finance (Ready, open-ended)** — same flow with a different rubric shape (discrepancy audit).
6. **IT (Ready, multiple choice)** — deterministic answer key; timer + immediate scoring, no pipeline.
7. **Operations (Not Ready)** — created in the admin, rubric configured, but no developer pipeline yet: the
   governance story. Open its Config View to see the exact missing-pipeline reason.
8. **New question** — create one; it starts Not Ready until a developer adds `pipelines/<question-key>/` and you
   validate it.
9. **Authoring gaps exercise** — in any Config View mark two answer options as correct to author a multi-select
   question; change a question's type (with the reset warning); set Runs per evaluation (N); or permanently delete a
   question after confirming the attempt cascade.
10. **Employee View** nav item — the "coming soon" placeholder.

## How scoring works

Each attempt is normalised to five 0–100 dimension scores and a weighted total.

| Dimension | Open-ended | Multiple choice | Measurement |
|---|---|---|---|
| Output Scoring | yes | yes (answer correctness) | Rubric-field judgements from an LLM judge; each field is `count_at_least`, `count_at_most`, or `boolean` |
| Prompt Scoring | yes | no | Prompt elements (Context, Task, Role, Output Format) judged 0/1 each |
| Token Efficiency | yes | no | Agent tokens vs the question's token budget: `clamp(budget / actual, 0, 1) × 100` |
| Time Spent | yes | yes | Time used vs the limit: full marks at ≤ half the limit, linear to 0 at the limit |
| Execution Time | yes | no | Agent wall-clock vs the execution budget: full marks at ≤ half the budget |

- Default weights: open-ended **35 / 25 / 15 / 15 / 10**; multiple choice **80 / 20**. Weights are admin-editable per
  question and must sum to 100 over applicable dimensions.
- Multiple choice scoring is deterministic: single-select 100/0; multi-select uses
  `selectedCorrect/totalCorrect − selectedWrong/totalWrong`, floored at 0 (negative marking, so "select all" loses).
  Admins author single- or multi-select questions in the Config View by ticking one or more correct options.
- **Repeat Count (N):** each evaluation can run the pipeline N times (1–5, admin-editable). Quality verdicts are the
  consensus across runs (median counts / majority booleans), Execution Time is the mean, and Token Efficiency sums the
  tokens — so a question's token budget covers all N runs. Finance demonstrates N = 2; the rest default to 1.
- Rubric field kinds: `count_at_least` = `min(value/target, 1) × 100`; `count_at_most` = 100 at target, then −25 points
  per excess occurrence, floored at 0; `boolean` = 0 or 100. A dimension is the weighted average of its fields.
- Every attempt stores the rubric snapshot it was scored with, so historical scores stay stable when an admin edits
  the question.

## Ready lifecycle

- **Open-ended:** Ready iff a pipeline resolves for the Question Key, the pipeline manifest covers every current
  output rubric field, and a **stored validation** passes (golden answer scores full marks on every test case) for the
  current config hash and pipeline hash. Edit the question config or the pipeline → status flips to Needs revalidation.
- **Multiple choice:** Ready once the answer key, applicable dimensions and weights are configured — no pipeline.
- Validation is triggered explicitly from the Config View ("Run pipeline validation"); it makes real model calls and
  the results are stored with a timestamp and hashes.

## Architecture

```
src/app/                     Next.js App Router
  admin/dashboard            scoring dashboard (server component + hand-rolled SVG charts)
  admin/questions            question log, new question, [key]/config, [key]/examinee
  api/evaluate               Preview/evaluation endpoint (agent → judge → scoring)
  api/questions…             create / update / delete / validate
  employee                   "coming soon" placeholder
src/lib/                     types, schema + node:sqlite, repository, scoring engine, readiness,
                             pipeline registry + subprocess runner, validation, analytics
pipelines/
  _shared/llm.py             OpenAI-compatible client, reasoning-aware retries, response cache
  _shared/judge.py           LLM-as-judge helpers returning {value, evidence} per rubric field
  _shared/runs.py            Repeat Count aggregation: consensus verdicts, mean duration, summed tokens
  <question-key>/manifest.json   supported fields, budgets, test cases, golden answers
  <question-key>/pipeline.py     developer-owned execution logic (stdlib-only Python 3)
data/fixtures/fixtures.json  committed outputs of real pipeline runs; replayed by `npm run seed`
scripts/                     seed, fixture generation, validation refresh, tests
```

The Next.js server spawns `python3 pipelines/<key>/pipeline.py` and exchanges one JSON request/response over
stdin/stdout. See [docs/pipeline-contract.md](./docs/pipeline-contract.md) to add or change a pipeline.

## Model configuration

`.env.local`:

```
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=...
LLM_MODEL=deepseek-flash
LLM_CACHE=1
LLM_REASONING_EFFORT=low
```

- The platform uses an OpenAI-compatible chat-completions API. `deepseek-flash` is a reasoning model, so `max_tokens`
  budgets include reasoning tokens and one live evaluation takes ~20–40 seconds.
- Responses are cached by content hash in `.cache/llm/`, so repeated demos and re-validations are free and instant.
  Set `LLM_CACHE=0` to bypass.
- Seeded attempts are replayed from committed fixtures, so `npm run seed` makes **no** model calls. Only live
  Examinee evaluations and validation runs call the model.

## Regenerating fixtures

Only needed if pipelines, golden answers or test cases change:

```bash
npm run fixtures:generate   # real model calls, ~5–10 minutes, writes data/fixtures/fixtures.json
npm run seed                # replays fixtures into the database
npm run fixtures:validations  # after rubric-weight/budget-only edits (cached, fast)
```

## Tests

```bash
npm run test:scoring    # deterministic scoring-engine unit tests
npm run test:pipelines  # golden-answer validation for every open-ended pipeline (cached)
npm run typecheck
```

## Known limitations / next steps

- Employee view (login, assigned tests, past records) is not implemented; the data model already attributes attempts
  to employees and functions.
- Weights and token/execution budgets are MVP design choices — no external benchmark exists for prompt scoring,
  token efficiency or execution time.
- The same model generates and judges (self-grading bias); a separate judge model is future work.
- Seeded attempts replay a small set of real pipeline outputs, so repeated attempts by the same fixture share scores.
- Preview runs are intentionally not persisted ([ADR-0006](./docs/adr/0006-preview-runs-and-seeded-attempts.md)).
- Deleting a question with recorded attempts requires explicit confirmation and also deletes those attempts; archiving
  is the reversible option.
- Repeat Count is implemented and demonstrated on Finance (N = 2); other questions default to 1 to bound model cost.
