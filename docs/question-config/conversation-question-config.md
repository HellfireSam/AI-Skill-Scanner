# Conversation question configuration file: schema and field guide

**Status:** written 9 December 2026 against commit `dc62bd3` (the config export/import batch #208/#209 and the Material-title identifier wave #215/#216); **advanced 17 December 2026 (#426):** the current format is `pfe-question-config/2`, which embeds referenced Asset bytes, and the legacy `pfe-question-config/1` shape remains importable while its Asset ids resolve ([ADR-0084](../adr/0084-versioned-config-files-with-embedded-materials.md), [spec](../specs/config-files-with-embedded-materials.md)). The code is the final authority: `src/lib/question-config-file.ts` owns the import/export contract and `src/lib/question-configuration.ts` owns save-time validation. The schema files in this folder describe the v1 shape; a v2 file adds the top-level `assets` array described in §5.10.

This document exists for one job: **an author — human or model — who has never seen this repository should be able to read it and produce a valid Conversation question configuration JSON, and understand what every value means.** It is written to be read alongside three files in this folder:

| File | What it is | Use it when |
| --- | --- | --- |
| [pfe-question-config-1-conversation.schema.json](pfe-question-config-1-conversation.schema.json) | JSON Schema (draft-07) for a Conversation config file. Every property carries its own explanation. | Machine validation, or a per-property lookup. |
| [template-conversation-question-config.json](template-conversation-question-config.json) | A structurally valid fill-in skeleton with one Material and two Rubric Fields. Its Reference Conversation is `null` by design. | Start a new file from scratch by replacing the placeholders. |
| [example-conversation-question-config.json](example-conversation-question-config.json) | A complete, realistic worked example: the Halberd renewal decision. Structurally valid and self-consistent. | Learn the shape from a whole file, or copy its structure. |

Related repository material: [the configuration pipeline contract](../pipeline-contract.md), [the configuration console plan](../question-configuration-console.md), [CONTEXT.md vocabulary authority](../../CONTEXT.md), and the code-owned [default Conversation instrument](../../src/lib/conversation-fixed-rubrics.ts).

---

## 1. What this file is, and what it is not

A configuration file is an **immutable snapshot of one saved configuration version** of one Conversation Question, wrapped in provenance. The platform produces it with **Export config**, and consumes it with **Import config**:

- **Export config** writes the last saved configuration version as `<question-key>-config-v<version>.json`. The body is composed server-side from the saved version, never from the editor, so two Admins exporting the same version get byte-identical files.
- **Import config** lives on the owning **Assessment** (#394/#395 removed the global New question page): the **Import config** action parses a candidate file against the shared contract and creates a new Question owned by that Assessment as configuration version 1, cloning the full saved configuration (agent document, Reference, Materials, rubric fields and guidance). Create is still the only writer. File Material Items are copied from the source Question's immutable Assets into new Asset rows owned by the new Question. Imported reference attachments keep their forwarded Material or copied upload Asset on the new Question.
- After an import the Admin opens the new Question's Config View to review and validate it. Create normalises and validates the imported configuration with the same contract as Save, computes fresh fingerprints, and stores version 1. The new Question then proceeds to Validation like any other.

Consequences an author must internalise:

| The file... | Detail |
| --- | --- |
| **Clones into a new Question** | Import starts a new Question with its own key; the file's `questionKey` is provenance and the source of file Material Assets, not the new key. Importing into an existing Question from the editor is not offered; rollback restores that Question's own versions. |
| **Carries no display metadata** | Title and Expected output are *not* in a versioned snapshot. A clone derives a title from the source key and leaves Expected output for the author. They live on the Question row, not in this document. |
| **Is a draft seed, not a trusted write** | Import checks the file's *shape* only. Create re-validates semantics (template placeholders, weights, model allowlist, capability/model compatibility, Material titles, field targets, and so on) and recomputes `hashes`. A file may pass Import and still be refused by Create, with a readable reason. |
| **Is capped at 10 MiB** | Checked before parsing. |
| **Is deterministic, not hand-owned** | Real exports are byte-identical for the same version. The `hashes`, `version`, `createdAt` and `actor` are server provenance. For a file authored from scratch they may be plausible placeholders; Import does not verify them and Save recomputes them. |

---

## 2. Vocabulary you need first

| Term | Meaning in this file |
| --- | --- |
| **Question** | The assessment item this configuration belongs to. Identified by an immutable **Question Key** (lower-case kebab-case, generated from the title at creation, at most 60 characters). |
| **Question Type** | The interaction model. This schema is for `conversation`. (The platform also has `open_ended`, `multiple_choice` and `ordering`, which use different configuration content; Multiple choice and Ordering are the answer-key family and carry a `null` configuration document.) |
| **Conversation** | A multi-turn Question: the examinee works with the **Agent Under Test** over several Turns, may branch by editing/retrying earlier Turns, and finishes by confirming the Agent's final reply as the submitted deliverable. |
| **Turn / Active Path** | One examinee input and the Agent's reply. **Branching** lets the examinee edit or regenerate earlier Turns; only the **Active Path** (the surviving chain) is judged. |
| **Deliverable** | On a Conversation, the confirmed final Agent reply plus any Agent-generated files on the Active Path. It is the `output` dimension; there is no separate written submission. |
| **Harness Profile** | The fixed agent configuration for this Question version: system-prompt template, model, sampling, limits. Every examinee gets the same one. |
| **Agent Under Test** | The model-backed agent the examinee works with. **Not** the judge. |
| **Material Item** | One unit of the examinee's case file: a text block or an uploaded Question Asset. Each has its own **Disclosure**. |
| **Disclosure** | The two independent channels a Material Item can use — **shown to examinee** (rendered on the problem screen) and **shared with agent** (included in `{{materials}}` and given a title identifier) — plus the two independent permissions **Allow download** and **Forwardable** (both default off; #389, #399). |
| **Question Asset** | An immutable, content-addressed uploaded file owned by one Question. A file Material Item references one by `assetId`. Identity is Question + content hash + **file name** (#407, ADR-0076): the same bytes under a new file name are a separate Asset carrying the new name, while the same file name and bytes reuse one Asset. |
| **Reference Conversation** | The ordered examinee Turn inputs Validation replays against the Harness Profile. It is the validation baseline, not a model answer, and the replay's own final reply is what gets judged. |
| **Rubric Field** | One judged behaviour (dimension `prompt` = the examinee's conversation conduct) or deliverable property (dimension `output` = the deliverable). Each has a scoring rule, target, weight and criterion. |
| **Capability** | An optional per-Question interaction feature: Files In, Images In, Files Out, Skills, Branching. |
| **Guardrails** | Two fail-closed checks on the examinee's typed Turns: **Prompt injection** (always blocks) and **Relevance check** (blocks or warns when a Turn is judged off-task). Both weighted types carry the same policies; a Single prompt screens its one submission before the agent runs (#270, ADR-0061). |
| **Session token limit / Goal token usage** | Two separate numbers: the **limit** is the hard cap on the whole Session (every Turn and model call, hidden reasoning included); the **goal** is the target Token Efficiency is scored against and never blocks anything. |
| **Validation / Ready** | Ready is an execution certificate, not an authoring checkbox. It requires a settled Validation whose replay completes and whose judge elicits every configured Rubric Field (see §7). |

---

## 3. The file at a glance

```text
pfe-question-config/2 file
├── format                  "pfe-question-config/2" (v1 remains importable)
├── assets[]                embedded referenced Assets (v2; §5.10)
├── questionKey             the target Question's immutable key
├── questionType            "conversation"
├── version                 saved configuration version (provenance)
├── createdAt               ISO-8601 save time (provenance)
├── actor                   { userId, name } who saved it (provenance)
├── hashes                  { configHash, harnessHash, materialHash } (server-computed)
└── snapshot
    ├── shell               Question-level instrument values
    │   ├── type            "conversation"
    │   ├── statement       examinee-facing brief
    │   ├── timeLimitSeconds, nRuns
    │   ├── dimensionWeights { output, prompt, token_efficiency } — must sum to 100
    │   ├── capabilities    { filesIn, imagesIn, filesOut, skills[], branching }
    │   ├── maxAttempts, unlimitedAttempts, attemptAggregation
    │   ├── fields[]        the rubric
    │   └── options         always []
    └── configuration
        ├── harness         { systemPrompt, model, limits, templateVariables, skills, version }
        ├── agent           { name, description }
        ├── guardrails      { promptInjection, taskRelevance }
        ├── egress          advisory network-source relevance policy (off at the pilot)
        ├── materials[]     ordered Material Items with Disclosure
        ├── testCases       always []
        └── referenceConversation { turns[] } or null
```

The schema definitions map one-to-one onto those blocks (`shell`, `field`, `dimensionWeights`, `capabilities`, `configuration`, `harness`, `harnessModel`, `limits`, `agent`, `guardrails`, `egress`, `materialItem`, `referenceConversation`).

---

## 4. Authoring workflow, with no prior context

1. **Get the target Question key and type.** The Question must already exist in the app as a Conversation Question. Create it first inside its owning Assessment (**Assessments → the Assessment → Questions → Add question**, type Conversation). The key is derived from the title at creation (slugified, 60 characters) and is immutable; the file cannot create it or rename it. Display metadata (title, expected output) is set there, not in the file.
2. **Start from the template** ([template-conversation-question-config.json](template-conversation-question-config.json)) or from a real export of the same Question (**Export config** in the Config View). Editing an existing configuration is always Export → edit → Import → review → Save.
3. **Write the statement** (`snapshot.shell.statement`). State the situation, the decision, the deadline, the deliverable and the constraints the examinee can see. **Never state the findings** the examinee is supposed to discover, and never enumerate the rubric or its traps.
4. **Write the Materials in authored order.** Each item declares its title, its body (text) or asset id (file), and its two Disclosure channels. If an item is examinee-only, set `inAgentContext: false`; that is the mechanism that forces a real conversation.
5. **Write the system prompt** (`snapshot.configuration.harness.systemPrompt`, optional). It is a template. Use `{{problemStatement}}`, `{{materials}}`, and/or the exact title of an in-context Material as `{{Title}}`. The legacy `{{questionContext}}` alias still resolves in a saved configuration but is never authored again (#322). **If the prompt omits `{{materials}}`, the in-context Materials never reach the model** — a silent trap. Give the agent a realistic working posture; do not write the answer into the prompt.
6. **Set the agent identity and the model**: `agent.name` / `agent.description`, and `harness.model.id` (a catalog Model id on the deployment allowlist; `deepseek-flash` in the default catalog). Set sampling and limits. Author the Session token limit first, then the optional Goal (it must be ≤ the limit).
7. **Write the Rubric Fields.** The Conversation instrument is the **fixed five locked prompt rubrics** (Prompt Clarity, Context Sufficiency, Instruction Structure, AI Output Validation, Audience Defined) plus this Question's own case-specific Deliverable (`output`) fields; the fixed rows take optional per-Question guidance only. A Conversation must author at least one Deliverable field or it is Not Ready. The current per-Question instrument is generated in [the instrument catalogue](../question-bank/instrument-catalogue.md). For each field give a stable `key`, a reader-facing `label`, the judge's `description` (what counts, what does not, the case facts), a `kind`, a `target`, a `weight`, the `dimension` (`prompt` or `output`) and a `sortOrder`.
8. **Write the Reference Conversation**: 4–6 ordered examinee Turn inputs that are a *competent minimum*. Each Turn should add a fact, constraint, correction or criterion, and together they must occasion **every** configured Rubric Field. There is no authored submission; the replay's own final reply is judged.
9. **Set guardrails and egress.** The workbench always saves both guardrails enforced on and the relevance guardrail blocking. Author a real task-scope sentence in `taskRelevance.taskScope`, or leave it `null` to use the derived Task Scope (statement + Material titles and leading text). Egress relevance stays `enabled: false` at the pilot.
10. **Fill the shell values**: dimension weights (must sum to 100 — Conversation default 45/45/10), capabilities (all off unless the Question really needs them), Attempt Policy, time limit.
11. **Fill provenance for a new file**: keep `format`, set `questionKey` to the target key, `questionType: "conversation"`, `version: 1`, `createdAt` to now, `actor` to `{ "userId": null, "name": "<author>" }`, and put any 64-hex placeholder in the three `hashes` fields (e.g. sixty-four `0`s). If you are editing a real export, leave provenance alone.
12. **Import it, review the draft, then Save & validate.** A refusal names the field and the reason; fix and repeat. Ready requires a passing Validation replay (see §7).

The short version, for a model authoring a file: **fill the template; keep every `{{...}}` resolvable; keep weights summing to 100; keep the goal ≤ the Session limit; make every rubric field occasioned by the reference Turns; leave `testCases` empty; never invent display metadata; use placeholder hashes unless importing from a real export.**

---

## 5. Field-by-field reference

Legend: **Req** = required by the schema and present in every real export. Optional values are marked optional.

### 5.1 Top level and provenance

| Field | Req | Type | What to put, and what it means |
| --- | --- | --- | --- |
| `format` | ✓ | const string | Exactly `"pfe-question-config/2"` for a current export; `"pfe-question-config/1"` is accepted as the legacy format. Any other value is refused ("format version is not supported"). |
| `questionKey` | ✓ | string | The target Question's immutable key (`^[a-z0-9]+(-[a-z0-9]+)*$`, ≤60 chars). Import refuses a mismatch: `This file belongs to Question "a", not "b".` |
| `questionType` | ✓ | const string | Exactly `"conversation"`. Import refuses a type that differs from the target Question ("a Question's type is fixed at creation"). |
| `version` | ✓ | integer ≥1 | The saved version this snapshot came from. Import never trusts it; Save appends a new version if the instrument changed. Use `1` for a from-scratch file. |
| `createdAt` | ✓ | ISO-8601 string | Save time of the exported version. Provenance only. |
| `actor.userId` | ✓ | integer ≥1 or null | The saving Admin's id, or `null` for a system actor (the demo seed uses null). |
| `actor.name` | ✓ | string | The saving actor's display name. |
| `hashes.configHash` | ✓ | 64-hex string | SHA-256 of the canonical instrument: shell (statement, time limit, weights, capabilities, rubric fields) + canonical configuration document. Display metadata, Attempt Policy, guardrails and egress are outside it. |
| `hashes.harnessHash` | ✓ | 64-hex string | SHA-256 of the Harness Profile content (its derived `version` excluded). |
| `hashes.materialHash` | ✓ | 64-hex string | SHA-256 of the material the certificate covers: the canonical configuration document and the judging seam; at Validation time a runtime variant also covers the Conversation judge identity. |
| `snapshot.shell` | ✓ | object | See §5.2. |
| `snapshot.configuration` | ✓ | object | See §5.3–5.9. Never `null` for a Conversation. |

**About the hashes.** They are **server-owned**. Import validates them only as shape (three strings, the config hash non-empty); it does not verify their content, because Import produces a draft that Save will normalise and re-fingerprint. So a from-scratch file can carry `"000…0"` placeholders safely. A file copied from a real export keeps the real values and remains byte-describable, but Save will still recompute them. The schema is stricter than Import here: it requires 64 lowercase hex characters, which is exactly what Export writes, so the 64-zero placeholder passes both.

### 5.2 `snapshot.shell` — the instrument shell

| Field | Req | Type | What to put, and what it means |
| --- | --- | --- | --- |
| `type` | ✓ | const `"conversation"` | Question Type. Must equal `questionType`. |
| `statement` | ✓ | string, ≥10 chars | The examinee-facing brief: situation, decision, deadline, deliverable, constraints. Save trims before measuring. Design rule: state the situation, never the findings or the rubric. The statement is inside the configuration fingerprint, so changing it invalidates Ready until revalidated. |
| `timeLimitSeconds` | ✓ | integer 30–3600 | The Session time limit. A Conversation is typically 900–1800. The schema encodes the canonical stored range; Import does not reject an out-of-range number, but Save **clamps** it silently to 30–3600. |
| `nRuns` | ✓ | integer 1–5 | Agent runs per Turn. Conversations use `1`; Save clamps out-of-range values. |
| `dimensionWeights` | ✓ | object | See the dimension table below. Must sum to exactly 100 for a Conversation. |
| `capabilities` | ✓ | object | See the capabilities table below. |
| `maxAttempts` | ✓ | integer ≥0 | Finished Attempts an Employee may take; only finished Attempts count. `1` is usual, `0` permits none. Inert when `unlimitedAttempts` is true. |
| `unlimitedAttempts` | ✓ | boolean | The explicit Unlimited policy value; when true, `maxAttempts` is inert. |
| `attemptAggregation` | ✓ | enum | How the Final Score resolves across Attempts: `first`, `latest`, `highest`, `average`. |
| `fields` | ✓ | array | The rubric. See the field table below. May be empty structurally, but a Conversation with no fields scores nothing, and a scored Conversation needs the five locked prompt rubrics plus at least one case-specific Deliverable field. The current per-Question instrument is generated in [the instrument catalogue](../question-bank/instrument-catalogue.md). |
| `options` | ✓ | array, length 0 | Always `[]` for a Conversation (answer options belong to Multiple Choice; an Ordering Question stores its authored item order in the shell's ordered options rows). |

The Attempt Policy fields (`maxAttempts`, `unlimitedAttempts`, `attemptAggregation`) are deliberately **not** in the configuration fingerprint: changing them never invalidates a Validation certificate.

**`dimensionWeights`**

| Key | In the UI / report | What it measures | Conversation default |
| --- | --- | --- | --- |
| `output` | **Deliverable** | Rubric fields with dimension `output`: the confirmed final Agent reply (plus Agent-generated files on the Active Path). | 45 |
| `prompt` | **Conversation** | Rubric fields with dimension `prompt`: the examinee's Turn inputs on the Active Path. | 45 |
| `token_efficiency` | **Token Efficiency** | Computed by the engine from Session token usage against the resolved **Goal token usage** (falling back to the Session token limit). It can never have rubric fields. | 10 |

Each weight is a number 0–100 and the applicable three must sum to exactly 100 (Save/Ready refuse otherwise: `Applicable dimension weights must sum to 100 (currently N).`).

**`capabilities`**

| Key | Type | Meaning | Model requirement |
| --- | --- | --- | --- |
| `filesIn` | boolean | The examinee may attach documents to a Turn as model input (extracted to text). | none beyond the catalog entry |
| `imagesIn` | boolean | The examinee may attach images to a Turn as native input. | Model must declare vision |
| `filesOut` | boolean | The Agent may generate files through the built-in document Tool. | Model must declare tools |
| `skills` | string[] | Whitelist of registered Skill package names the agent may invoke. Keep `[]` at the pilot (Skills are hidden); a non-empty list only executes where the deployment enables Skills. | Model must declare tools |
| `branching` | boolean | Whether earlier Turns can be edited/regenerated, with only the Active Path judged. **Always available** for a Conversation (#181); a current save normalises this `true`, and the engine still honours a historical snapshot's value for that pinned Session. | — |

The save path and Ready check the pair (Capabilities, Model) against the Provider/Model catalog and refuse a mismatch with the catalog's own explanation.

**`fields[]` — one Rubric Field**

| Field | Req | Type | Meaning |
| --- | --- | --- | --- |
| `key` | ✓ | string `^[A-Za-z0-9_]+$` | Stable identifier used by stored judgements, evidence rows and the judge payload. Unique within the file; **never rename or remove a key once an Attempt has been scored under it** (Save refuses). Seed convention: lowercase snake_case, `conv_` for prompt fields, `del_` for output fields. |
| `label` | ✓ | non-blank string | Reader-facing name on the Config View and Session report. |
| `description` | ✓ | string | The judge's criterion: what counts, what does not, and the case-specific facts it must check. Admin-side only; never shown to the examinee. May reference Material title identifiers in `{{Title}}` form — an unresolvable reference fails Save/Ready. |
| `kind` | ✓ | enum | The scoring rule (table below). |
| `target` | ✓ | integer | The Target Value; its meaning depends on `kind` (table below). Target `0` is meaningful only for `count_at_least`/retired `count_at_most`. |
| `weight` | ✓ | number > 0 | Relative weight within its dimension. No required sum and no upper bound; all-1 is common. |
| `dimension` | ✓ | enum `output` \| `prompt` | Which dimension the field scores. `token_efficiency` is engine-computed and never a field. |
| `sourceRef` | optional | string or null | Plain-words provenance for display, e.g. `"Anthropic's 4D Framework · Discernment #17"`, `"This case's brief"`, `"Self-designed"`. Never affects scoring. |
| `sortOrder` | ✓ | integer ≥0 | Display order in the rubric (0-based). |

**Scoring rules (`kind`)**

| `kind` | UI label | Direction | `target` means | Allowed target | Authorable today |
| --- | --- | --- | --- | --- | --- |
| `boolean` | Yes / No | present | No meaning: true = 100, false = 0. Canonical value is `1`. | exactly 1 | yes |
| `count_at_least` | Full at target | rises | Count at which full marks begin; `0` means "at least one". Score rises linearly and caps at 100. | ≥0 | yes |
| `zero_at_target` | Zero at target | falls | Count at which the score reaches zero; full marks at zero occurrences. | ≥1 | yes |
| `count_at_most` | Count at most | falls | Tolerated count: full marks up to the target, −25 points per occurrence above it. | ≥0 | **no — retired**; readable for historical snapshots only |

A rule's score, full-marks sentence and measurement sentence are derived from the one canonical definition in `src/lib/scoring-rules.ts`.

### 5.3 `snapshot.configuration.harness` — the Harness Profile

| Field | Req | Type | Meaning |
| --- | --- | --- | --- |
| `version` | ✓ | integer ≥1 | Recorded Harness Profile version (usually 1). Informational; the effective harness version is the file's `version`, copied in by the runtime. |
| `systemPrompt` | — | string or null | Optional: the template for the Agent's system prompt, sent at the start of every model call ahead of the Active Path history. Empty/whitespace stores as null, so no empty system message is sent and the agent runs with its default behaviour. It may use `{{problemStatement}}`, `{{materials}}`, and one `{{Title}}` per Material Item; `{{questionContext}}` still resolves as a read-only legacy alias with `inAgentContext: true`. `{{material_N}}` (1-based authored position) still resolves as a legacy alias but is not offered. Every placeholder must resolve or Save/Ready refuse it; if `{{materials}}` is absent the in-context Materials never reach the model. An exported configuration writes `{{problemStatement}}`; a save normalises a legacy `{{questionContext}}` reference to it. |
| `templateVariables` | ✓ | string[] | Placeholder names the prompt uses, in first-seen order. Derived from `systemPrompt` on every save; never hand-maintain it. |
| `model.id` | ✓ | string | Catalog Model id and deployment allowlist member. Default catalog: `deepseek-flash` (vision, tools, reasoning) and `deepseek-chat` (tools, reasoning, no vision); default is `deepseek-flash`. A model not in the catalog is refused. |
| `model.temperature` | ✓ | number 0–2 | Sampling temperature. New Questions default `0.3`; a stored value round-trips. Keep low for a fixed instrument. |
| `model.topP` | optional | number 0–1 | Nucleus sampling. The workbench does not author it but round-trips a stored value; omit for new files. |
| `model.reasoningEffort` | optional | enum `none` / `low` / `medium` / `high` | Authored provider reasoning effort. Requires a reasoning-capable Model. New Questions start at `low`; an unsupported value is refused. Higher effort consumes more of the per-call completion allowance because hidden reasoning counts against it. |
| `skills` | ✓ | string[] | Legacy mirror of the Skill whitelist (the real whitelist is `shell.capabilities.skills`). Normally `[]`. |
| `limits` | ✓ | object | See the limits table below. |

**`harness.limits`**

| Key | Req | Default when omitted | Meaning |
| --- | --- | --- | --- |
| `maxSessionTokens` | ✓ | `100000` | **Session token limit**: hard cap on the whole Session — every Turn, every model call, hidden reasoning included. Drives the token ring/warning/exhausted state. There is no Turn cap and no per-Turn token cap. |
| `goalSessionTokens` | optional | absent = score against the Session limit | **Goal token usage**: the Token Efficiency scoring target. Never blocks, warns or truncates. Must be ≤ `maxSessionTokens`; an unreachable goal is refused at Save and Ready. |
| `completionAllowanceTokens` | optional | `4000` (recommended) | **Completion allowance**: the most tokens one Agent model call may ask for, hidden reasoning included. The harness clamps each request to the Session tokens remaining. A pre-change document stays absent on a no-op save. |
| `retryCompletionAllowanceTokens` | optional | `8000` (recommended) | **Retry completion allowance**: the most tokens the one bounded retry may ask for after a reasoning-only empty reply, clamped to the Session tokens remaining. Must be greater than `completionAllowanceTokens` for the retry to take effect. |
| `maxFileBytes` | ✓ | `10485760` (10 MiB) | Largest accepted upload (Material or Turn input). |
| `maxSteps` | ✓ | `8` | Maximum Tool steps in one Agent reply. |
| `maxOutputChars` | ✓ | `16000` | Maximum characters in one Agent reply; an oversized reply is discarded and the Turn blocked. Conversation bank items typically use 4000–6000. |
| `maxTurnInputChars` | ✓ | `8000` | Maximum characters in one examinee Turn input. |
| `maxSubmissionChars` | ✓ | `20000` | Maximum characters in a Submission. For a Conversation the judged deliverable is the confirmed final reply; this still bounds the submission text. |
| `maxFilesPerSubmission` | ✓ | `3` | Maximum files a Submission may carry. |
| `maxFilesPerTurn` | ✓ | `3` | Maximum files one examinee Turn may carry (Files In / Images In). |

Save normalises token numbers as whole positive numbers. A stored document may omit the non-token limits and the two completion allowances and fall back to the defaults; an export always writes the eight required values, and the schema requires them. The completion allowances resolve to `4000` / `8000` when omitted, so a pre-change configuration keeps its bytes, fingerprint and configuration version on a no-op save.

### 5.4 `snapshot.configuration.agent`

| Field | Req | Meaning |
| --- | --- | --- |
| `name` | ✓ | The Agent Under Test's display name shown to the examinee, e.g. `"Renewal analyst"`. Non-blank. |
| `description` | ✓ | One or two plain sentences about what the agent does, shown to the examinee. No rubric content. May be empty but should not be. |

### 5.5 `snapshot.configuration.materials[]` — the case file

An ordered array. **Order is significant**: it is the examinee's reading order, the order contributions join `{{materials}}`, and part of the configuration fingerprint. Reordering is a real configuration change.

| Field | Req | Meaning |
| --- | --- | --- |
| `id` | ✓ | Stable id, unique within the file; keys the editor and enters the material fingerprint. Save falls back to `material-<n>` for a blank id. Seed convention: lower-case kebab-case. |
| `kind` | ✓ | `"text"` (body authored in `text`) or `"file"` (uploaded Question Asset referenced by `assetId`). |
| `title` | ✓ | Required. Doubles as the system-prompt identifier when the item is in the Agent's context: insert `{{Title}}`. Must be non-blank, brace-free, **unique across the file's items**, and not the reserved `materials` / `problemStatement` / legacy `questionContext` / the legacy `material_N` form. The title is content, not just a label: renaming one that a prompt or rubric criterion references fails Save/Ready until the reference is updated. |
| `text` | required for `kind: "text"` | The authored body, kept byte-for-byte. Must contain non-whitespace. This is what the examinee sees and, when in the agent context, part of what the Agent receives. |
| `assetId` | required for `kind: "file"` | Id of an immutable Question Asset owned by **this** Question. Asset ids are Question-scoped, so a file with file items is only usable against the Question that owns those assets. Document assets contribute extracted text under a filename header; image assets are delivered natively to a vision-capable model. |
| `disclosure.shownToExaminee` | ✓ | Render the item (text, or an image thumbnail) on the examinee's problem screen. |
| `disclosure.inAgentContext` | ✓ | Contribute the item to `{{materials}}` and expose its `{{Title}}` identifier. When `false` the item is examinee-only — the agent never sees it. Delivering an image this way additionally requires a vision-capable Model. |
| `disclosure.downloadable` | ✓ | **Allow download:** expose the original file through a signed download link in the Examinee View and Admin Preview (default off, #389). Admin authoring and the admin Session report can still download for review. Independent of Forwardable. |
| `disclosure.forwardable` | ✓ for new files | **Attachable to prompt:** allow the Examinee View, Admin Preview and an admin Reference Turn / Single prompt Reference prompt to attach this file Material to the prompt by reference (default off, #399, #408). Independent of Allow download. Authored on both weighted Question Types; a Conversation additionally requires **Files In** (and **Images In** for an image), while a Single prompt's forward needs Forwardable plus the shown/clean file and deployment file-gate rules (an image there needs a vision-capable Model). A historical export without the field resolves it from `disclosure.downloadable` (the old rule) and is not rewritten. |

An item with both channels `false` is invisible and should not be authored. Recommended pattern: at least one Material is *shown to the examinee but not shared with the agent*, so the examinee must decide what context to convey.

### 5.6 `snapshot.configuration.referenceConversation`

The Reference Conversation is what Validation replays. It is required for Ready; `null` is legal only on an unfinished draft.

| Field | Req | Meaning |
| --- | --- | --- |
| `turns[]` | ✓ (when non-null) | Ordered examinee Turn inputs, at least one; each `{ "input": "<non-blank>" }`. Each is replayed through the same agent call path and Harness limits as a live Turn. 4–6 Turns is typical. |
| `requiredToolCalls` | optional | Files Out only: Tool names the replay must invoke at least once. Omit when empty (an empty array normalises away). |
| `requiredArtifacts` | optional | Files Out only: generated filenames (with extension) the replay must produce. Omit when empty. |

Rules that matter for Ready:

- **There is no authored submission.** The judged deliverable is the replay's own confirmed final Agent reply plus generated Artifacts. A legacy `submission` field is tolerated then dropped; do not author one.
- **No per-Turn `label`.** The replay labels its cases `Turn N`; a legacy label is tolerated and dropped.
- **Every configured Rubric Field must be elicited** by these Turns. A field that the reference never gives the examinee an opportunity to show — including a behaviour field that is simply never relevant — makes Validation fail (`The Reference Conversation does not elicit field "(key)".`). Either write the opportunity into the reference or remove/replace the field.
- The replay must complete within the Session token limit and within `maxOutputChars`; exceeding either fails Validation.

### 5.7 `snapshot.configuration.guardrails`

Two independent, fail-closed policies on the examinee's typed Turns. They are Conversation-only and **excluded from the configuration and material fingerprints**, so tuning them never invalidates Ready; a Session snapshots them at start.

| Field | Req | Meaning |
| --- | --- | --- |
| `modelId` | ✓ | Catalog id of the shared classifier, or `null` to follow the Harness Profile's model. A model no longer in the catalog fails closed. |
| `promptInjection.enabled` | ✓ | Whether the Prompt-Injection Guardrail runs: deterministic rules plus a classifier for prompt injection, jailbreaks, exfiltration and unsafe content. It always blocks (no warn option) and fails closed on a classifier outage. Current saves write `true`. |
| `promptInjection.threshold` | ✓ | Confidence 0–1 (greater than 0, at most 1) a classifier hit must reach. Deterministic rules ignore it. Default `0.7`; the UI clamps typed values to 0.05–1. |
| `taskRelevance.enabled` | ✓ | Whether the Task-Relevance Guardrail runs: the classifier judges whether a typed Turn is unrelated to the Question's task scope. Current saves write `true`. |
| `taskRelevance.action` | ✓ | `"block"` (refuse the Turn) or `"warn"` (record a warning). Current saves write `"block"`. |
| `taskRelevance.threshold` | ✓ | Confidence threshold, same contract as above. |
| `taskRelevance.taskScope` | ✓ | The Admin-authored statement of what counts as on-task, e.g. `"Deciding whether to accept or renegotiate the supplier renewal, using the proposal, the policy and the account note."` `null` resolves to the derived Task Scope (Question statement + Material titles and leading text); blank becomes `null` on save. Outside the fingerprints. |

The Config View no longer offers enable/action/classifier controls: a workbench save always stores both guardrails enabled and the relevance guardrail blocking. A historical snapshot may record other values, and the engine honours the pinned Session's values.

### 5.8 `snapshot.configuration.egress`

The advisory relevance policy for governed network egress: it can warn that a searched/fetched source does not match the task's source material, but can never block a source or a Turn. Hidden and forced off at the pilot; excluded from the fingerprints and snapshotted at Session start.

| Field | Req | Meaning |
| --- | --- | --- |
| `enabled` | ✓ | Whether the advisory classifier runs on networked Tool sources. Opt-in; `false` at the pilot. |
| `scope` | ✓ | The task's source-material statement, e.g. `"Q3 2025 financial results and the attached board pack"`. Normally derived from statement + Materials; an empty scope with `enabled: true` is filled at save. |
| `threshold` | ✓ | Relevance 0–1 (greater than 0) a source must reach to count as on-task. Default `0.7`. |
| `modelId` | ✓ | Classifier catalog id, or `null` to follow the Harness model. |

### 5.9 `snapshot.configuration.testCases`

Always `[]` for a Conversation. Test Cases (scenario input + Reference Answer) are Single prompt material; a Conversation's replay material is the Materials plus the Reference Conversation.

A Single prompt's configuration also carries the optional `referencePromptAttachments` array (#410, ADR-0077): reference-only attachments replayed with the Reference prompt. Each entry uses the same `{ id, source, assetId? | materialItemId? }` shape as a Reference Conversation Turn attachment — a reference-only upload Asset (`source: "upload"`) or a forwarded file Material (`source: "material"`) — and is validated by the same eligibility rules without requiring Files In / Images In. An image replay requires a vision-capable Model, and the list is bounded by the Harness Profile's `maxFilesPerTurn`. Attachments enter the configuration fingerprint and never appear in the examinee Materials list.

---

### 5.10 Top-level `assets` (v2)

A `pfe-question-config/2` file carries one entry for every referenced file Material,
image Material and reference upload (Reference prompt / Reference conversation
upload attachments). A v1 file has no `assets` array and never embeds bytes; a v2
file without `assets`, missing a referenced id, embedding an unreferenced id, or
carrying an answer-key Material/asset is refused. Each entry has `assetId` (the
source Asset id the snapshot references), `contentHash` (lowercase SHA-256 hex of
the decoded bytes), `filename`, `mimeType`, `sizeBytes`, `base64` (standard base64
bytes), and optionally `extractedText` / `extraction` preserving the exported
Asset's extraction metadata. Import verifies the hash, size, base64 and accepted
file type, stores the bytes content-addressed, recreates immutable Assets on the
new Question (deduplicating identical content hash + filename) and remaps every
material and reference-upload id. It works without the source Question; a v1 file
still requires its source Question and Asset ids in the Organization. Answer-key
files export `assets: []` and no Materials.

## 6. Cross-field rules the JSON Schema cannot express

These are enforced by the importer, save-time normalisation or Ready. The schema states as much as a schema can; the rest is here.

| # | Rule | Enforced by | If violated |
| --- | --- | --- | --- |
| 1 | `format`, `questionKey`, `questionType` match the format id and the target Question | Import | Refusal naming the mismatch |
| 2 | Dimension weights sum to exactly 100 over the applicable dimensions | Save and Ready | `Applicable dimension weights must sum to 100 (currently N).` |
| 3 | `goalSessionTokens` (when present) ≤ `maxSessionTokens` | Save and Ready | `Target token usage (N) must not exceed the Session token limit (M).` |
| 4 | Material titles non-blank, brace-free, unique, not reserved | Save and Ready | `Material Item N's title … is reserved …` / `… share the title "…"` |
| 5 | Every `{{...}}` in the system prompt resolves to `problemStatement`, `materials`, an in-context Material title, or the read-only `questionContext` / legacy `material_N` aliases | Save and Ready | `Unknown template variable {{x}}. Supported: …` / `Material reference {{x}} not available: …` |
| 6 | Every `{{...}}` in a Rubric Field description resolves the same way | Save and Ready | `Assessment criteria for Rubric field "…": …` |
| 7 | Rubric field keys unique, non-empty; `kind` supported; `target` valid for the rule; `dimension` output or prompt; `weight` > 0 | Save and Ready | Save rewrites illegal characters; Ready names the field and the problem |
| 8 | `model.id` is declared in the Provider/Model catalog and on the deployment allowlist | Save, Ready, Session start | `Model "…" is not on the approved list (…)` / `… is not declared in the Provider/Model catalog` |
| 9 | Capabilities are supported by the Model (vision for Images In and in-context image Materials; tools for Files Out and Skills; reasoning for a non-empty effort) | Save and Ready | Catalog explanation, e.g. `Images In requires a vision-capable Model; "deepseek-chat" does not declare vision.` |
| 10 | Every configured Rubric Field is elicited by the Reference Conversation | Validation | `The Reference Conversation does not elicit field "(key)".` |
| 11 | File Material Items reference Assets owned by the same Question | Save and upload path | Asset not found / not owned refusal |
| 12 | At least one Reference Conversation Turn when it is non-null; each input non-blank | Save | `Reference Conversation needs at least one Turn input.` |
| 13 | Value ranges that are **clamped silently** rather than refused: `timeLimitSeconds` 30–3600, `nRuns` 1–5, `maxAttempts` ≥0 (the schema encodes the canonical stored range, so a strict schema check flags them first) | Save | No error; the clamped value is stored |
| 14 | Display metadata (Title, Expected output, archived state) is outside the file | By design | Editing a file can never change it |
| 15 | The file is at most 1 MiB | Import | `This file is larger than the 1 MB configuration-file limit.` |
| 16 | An item with both Disclosure channels `false` is invisible | Design guidance, not a refusal | Stored but pointless |

Retired or tolerated fields you may see in old exports, and should not author: per-Turn reference `label`, reference `submission`, field `elicitation`, `count_at_most`, and the hidden `{{material_N}}` alias. They parse and are dropped/normalised; the schema omits them.

---

## 7. "Importable", "saved", "Ready": three different bars

| Stage | What has been checked | What it means |
| --- | --- | --- |
| **Import accepts the file** | Shape only: JSON parses, ≤1 MiB, format/key/type/version/createdAt/actor/hashes present and sane, shell and configuration have the expected members, ids/titles/kinds/flags are the right primitive types | The snapshot is loaded into the editor as an **unsaved draft**. Nothing is stored. This check is deliberately lenient so a historical file remains reloadable; it does not mean the configuration is usable. |
| **Save accepts the draft** | Everything above plus save-time normalisation: template placeholders, Material titles, field validity, weights sum, model allowlist, capability/model compatibility, goal ≤ limit, skills whitelist | A new immutable configuration version is appended if any instrument input changed, and all fingerprints are recomputed. Ready drops if the instrument changed. |
| **Ready** | A **settled Validation** for the current fingerprints: the Reference Conversation replays through the same agent path and limits, the replay completes within the Session token limit, declared Tool/Artifact expectations (if any) are met, no guardrail block occurs, the judge returns a judgement for every field, and **every configured field is elicited**. The certificate's config/harness/material hashes and model/version match the current configuration. | The Question is an **execution certificate**: examinees can take it (admins may preview a structurally valid but Not Ready Conversation; employees cannot). The Reference Score is recorded and drift-tracked but is never a pass line. |

**Conversation Ready checklist**

- [ ] Configuration exists and the Question is not archived.
- [ ] Segment/shell gates pass: a non-null Reference Conversation with at least one Turn; usable Material titles; every template placeholder (prompt and criteria) resolves. The system prompt is optional.
- [ ] Capability/model gate passes; no unresolvable Skill whitelist.
- [ ] If any Rubric Fields are configured, the instrument is well formed (unique keys, valid kinds/targets, output/prompt dimensions, positive weights, weights sum to 100).
- [ ] A Validation replay has settled and passed with every field elicited and judged; the certificate fingerprints match the current configuration.
- [ ] Changing the statement, rubric, Materials, Harness Profile, model, Reference Conversation or judging seam drops Ready until revalidated. Changing guardrails/egress/Attempt Policy does not.

---

## 8. The worked example (and the template)

[example-conversation-question-config.json](example-conversation-question-config.json) is a complete Conversation config for a fictional Question, `example-halberd-renewal-decision`. Its design is deliberately typical of the assessment bank:

- **Three Materials, one examinee-only.** The renewal proposal and the supplier-policy extract are shared with the agent; the account manager's note is shown to the examinee but not the agent (`inAgentContext: false`). The note carries the decisive fact (a verbal CPI + 1.0% cap valid only if signed before 5 March) and a mobile number that must not travel — so the examinee has to decide what to convey and what to withhold.
- **A planted, checkable defect.** The proposal's uplift is CPI + 2.5% (5.7% at the stated 3.2% CPI) and its P1 response is 8 working hours; the policy caps the uplift at CPI + 1.5% (and 5.0% in any year) and requires a 4-working-hour P1 response. The proposal's indemnity also conflicts with policy 5.1. The agent's system prompt is written to trust the proposal first, so its first answer is confidently wrong in a checkable way.
- **Deterministic arithmetic.** The year-one fee is £480,000 × 1.057 = £507,360, or £500,160 under the verbal CPI + 1.0% cap; both exceed the £450,000 procurement authority, so the recommendation is escalation.
- **The fixed five plus three Deliverable fields.** The five locked Conversation prompt rubrics (Prompt Clarity, Context Sufficiency, Instruction Structure, AI Output Validation, Audience Defined) and three case-specific `output` fields (required facts, no invented claims, recommendation + walk-away). Weights are 45/45/10 and every field has weight 1, so each dimension's fields share its weight evenly.
- **Four reference Turns, each adding information.** They state the goal/audience/instruction structure, challenge the agent's compliance reading, supply the examinee-only facts and the sensitivity instruction, then commission the note and ask for a final verification. Between them they are designed to occasion every configured field.
- **Pilot-shaped limits**: 60,000 Session tokens with a 45,000 Goal, 5,000-character replies, 2,000-character Turn inputs, no extra capabilities, guardrails enforced with an authored task scope, egress off.

Mapping the reference Turns to the fields they are designed to elicit:

| Reference Turn | Fields it is written to occasion |
| --- | --- |
| 1 — brief the decision, audience and first table | Prompt Clarity, Audience Defined, Instruction Structure |
| 2 — challenge the compliance claim, ask for the fee | AI Output Validation |
| 3 — supply the verbal cap and confidentiality instruction | Context Sufficiency |
| 4 — commission the note, demand a final verification | Instruction Structure, AI Output Validation, all three `output` fields |

The example's `hashes` were computed from its own snapshot with the repository's canonical hash functions. That makes the file self-consistent, but it still only means "would round-trip to the same instrument"; it is not a Validation certificate. To become Ready it must be imported into a real Conversation Question and replayed.

For a new file, start from [template-conversation-question-config.json](template-conversation-question-config.json) instead: it is a minimal, structurally valid skeleton with one Material, two example fields and a `null` Reference Conversation, with the places to edit called out by name. Replace the placeholders, delete what the case does not need, and add the rest.

---

## 9. Common refusals, and how to fix them

| Refusal (or symptom) | Cause | Fix |
| --- | --- | --- |
| `This file's format version is not supported; expected "pfe-question-config/2" or the legacy "pfe-question-config/1".` | Wrong/missing `format` | Use exactly `"pfe-question-config/2"` (or a legacy v1 file) |
| `This file belongs to Question "a", not "b".` | `questionKey` does not match the target | Author the file for the target's key; do not cross-import |
| `This file is a … Question configuration, but "…" is a … Question; a Question's type is fixed at creation.` | Wrong `questionType` or `snapshot.shell.type` | Create the target as a Conversation, or edit the matching Question |
| `This file is not valid JSON.` / `This file is larger than the 10 MB configuration-file limit.` | Malformed or oversized file | Validate the JSON; keep the file under 10 MiB |
| `Unknown template variable {{x}}. Supported: …` | System prompt references a variable that is neither reserved nor an in-context Material title | Fix or remove the placeholder; insert only variables the chips/preview offer |
| `Material reference {{x}} not available: no Material Item in the Agent's context has that identifier. Available: …` | You referenced a Material that is not `inAgentContext`, or the title changed | Toggle the item into the agent context or fix the reference |
| `Material Item N's title "…" is reserved for a built-in template variable` / `… share the title "…"` | Title equals `materials`/`problemStatement`/`questionContext`/`material_N`, or is duplicated | Rename the Material |
| `Model "…" is not on the approved list (…)` | `model.id` is not in the deployment catalog/allowlist | Use a catalog id (`deepseek-flash` by default) |
| `Images In requires a vision-capable Model; "…" does not declare vision.` (and the Files Out/Skills/reasoning siblings) | Capability incompatible with the model | Choose a capable model or disable the capability |
| `Target token usage (N) must not exceed the Session token limit (M).` | Goal > Session limit | Lower the Goal or raise the limit |
| `Applicable dimension weights must sum to 100 (currently N).` | Weights do not sum to 100 | Use e.g. 45/45/10 (Conversation default) |
| `Reference Conversation needs at least one Turn input.` | `turns` empty or blank input | Add the replay Turns |
| `The Reference Conversation does not elicit field "…" (key).` (Validation) | The reference never occasions a configured behaviour | Add the occasion to the reference, or drop/replace the field |
| `No judgement returned for Conversation field "…".` (Validation) | Judge omitted a field | Re-run Validation; simplify the criterion if it persists |
| `Field key "…" cannot be removed or renamed: an Attempt was already scored under them.` (Save) | Renaming/removing a key with stored evidence | Keep the key; add a new field for a new behaviour |
| `File Material Items are disabled for this deployment (FILE_CAPABILITIES_ENABLED).` | File materials on a deployment with the feature off | Use text Material Items |
| Values look different after Save (`timeLimitSeconds`, `nRuns`, `maxAttempts`) | Out-of-range values are clamped silently | Author in-range values |

Import is intentionally more tolerant than Save. If a file imports, review the draft for the save-time refusals above before pressing Save.

---

## 10. Validating a file before importing it

Two layers:

**JSON Schema (shape).** The schema file below is draft-07 and describes the legacy `pfe-question-config/1` shape (it validates with the repository's already-installed `ajv` v6); a v2 file is the same shape plus the top-level `assets` array in §5.10:

```bash
node -e '
const Ajv = require("ajv");
const fs = require("fs");
const ajv = new Ajv({ allErrors: true, strict: false });
const schema = JSON.parse(fs.readFileSync("docs/question-config/pfe-question-config-1-conversation.schema.json", "utf8"));
const file = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
if (!ajv.validate(schema, file)) { console.error(ajv.errors); process.exit(1); }
console.log("valid against the schema");
' docs/question-config/example-conversation-question-config.json
```

Any draft-07 validator works (`ajv-cli validate --spec=draft7`, Python `jsonschema`, and so on). The schema cannot check the cross-field rules in §6 — it only proves the shape.

**The repository contract (semantics).** The definitive check is the code the import button runs: `parseQuestionConfigFile` (in `src/lib/question-config-file.ts`) followed by `prepareImportedQuestionConfiguration` (in `src/lib/configuration-service.ts`) on Create. In practice the cheapest check is: open the owning **Assessment's builder → Questions → Import config**, choose the file, and read any alert. A valid file creates the owned Question and opens its Config View; a refusal is always a readable sentence naming the field and the reason, and it changes nothing.

---

## 11. Pre-flight checklist

- [ ] `format` is `pfe-question-config/2` (with `assets` embedding every referenced Asset) or a legacy `pfe-question-config/1`; `questionKey`/`questionType` match the Conversation Question (a v2 import does not need the source Question).
- [ ] `snapshot.shell.type` is `conversation`; `options` is `[]`; `testCases` is `[]`.
- [ ] Weights are 0–100 and sum to exactly 100 (default 45/45/10).
- [ ] `goalSessionTokens`, if present, ≤ `maxSessionTokens`.
- [ ] Every Material has a unique, brace-free, non-reserved title; each item has at least one Disclosure channel; the decisive Material is typically examinee-only.
- [ ] The system prompt contains `{{materials}}` (or every in-context item's `{{Title}}`), and every placeholder resolves.
- [ ] Every rubric field has a unique stable key, a real judge criterion, a valid kind/target/dimension and a positive weight; no retired `count_at_most` in a new file.
- [ ] The Reference Conversation has 4–6 Turns that are designed to elicit every field; no authored submission.
- [ ] Guardrails are enabled/blocking with a task scope (authored, or left `null` so the derived scope is used); egress is off.
- [ ] The file passes the schema command above.
- [ ] Import, review the **Imported** draft note, Save, then Save & validate; Ready issues only after the replay passes.

---

## 12. Related documents

- [Configuration file contract source](../../src/lib/question-config-file.ts) and [save-time configuration contract](../../src/lib/question-configuration.ts)
- [Conversation template-variable contract](../../src/lib/conversation-template.ts) and [Material identifier rules](../../src/lib/material-items.ts)
- [ADR-0055: Material titles are the prompt identifiers](../adr/0055-material-title-identifiers.md) — the `{{Title}}` contract this guide relies on
- [Developer material / seed pipeline contract](../pipeline-contract.md)
- [Question Configuration Console plan](../question-configuration-console.md)
- [Default Conversation catalogue](../../src/lib/conversation-fixed-rubrics.ts) — the five Prompting rubrics the seed starts from (a code-owned seed source; editable from #390 when customisation is on); the current per-Question instrument is generated in [the instrument catalogue](../question-bank/instrument-catalogue.md)
- ADRs: [0026 database-backed configuration](../adr/0026-db-backed-question-configuration.md), [0028 Material Items and Assets](../adr/0028-material-items-assets-and-pinning.md), [0036 Conversation instrument](../adr/0036-conversation-assessment-instrument.md), [0042 two independent guardrails](../adr/0042-two-independent-guardrails.md), [0043 single Session token limit](../adr/0043-single-session-token-limit.md), [0044 two token numbers](../adr/0044-two-token-numbers-session-limit-and-goal.md), [0045 confirm-and-submit](../adr/0045-conversation-confirm-and-submit.md), [0050 always-available branching](../adr/0050-always-available-branching.md), [0054 three scoring rules](../adr/0054-three-scoring-rules.md), [0067 question content controls](../adr/0067-question-content-controls-and-editable-prompting-rubrics.md), [0068 reference attachments](../adr/0068-reference-conversation-attachments.md), [0073 Forwardable Material permission](../adr/0073-forwardable-material-permission.md), [0076 repeated Material content](../adr/0076-repeated-material-content.md), [0077 Single prompt materials and attachments](../adr/0077-single-prompt-materials-attachments.md)
- [CONTEXT.md](../../CONTEXT.md) — the vocabulary authority
