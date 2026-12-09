# ADR amendment draft — content guardrails on Single prompt Questions

**Status:** draft for review (ticket #269). Amends ADR-0033 (screening), ADR-0042 (the two
independent guardrails) and ADR-0025 (execution-validated Ready); it does not change the scoring
path or any stored Attempt.

**Decision in one line:** the two content guardrails apply to Single prompt Questions as well as
Conversation Questions, and a flagged prompt is **blocked before the agent executes it** — it is
neither run nor treated as a Turn or an Attempt; it is retained as Blocked message evidence.

## Context

The two content guardrails are always enforced on every Conversation Question in the Config View:
**Prompt injection** (deterministic rules always block, a classifier hit blocks, a classifier outage
blocks closed) and **Relevance check** (an off-task Turn always blocks, judged against the authored
or derived Task Scope). A Conversation's blocked input is retained as a **Refused Attempt**: the
input verbatim plus the refusing verdicts, one `turn_refused` Event, never a Turn and never a scored
Attempt. The examinee sees the refused text as an ordinary message followed by "I can't help with
that request.", and the Session report prints it under **Examinee · Blocked message** with one
**Message blocked** notice.

A Single prompt Question has one examinee prompt that becomes the Agent Under Test's system prompt
and is executed once. Nothing screens it today. The ticket asks whether a flagged prompt should
block before execution or be refused after it, what the examinee sees, how the refusal is recorded,
and how it affects Ready, validation and Prompt Scoring. The prototype
([`../269-guardrails-prototype/`](../269-guardrails-prototype/)) exercises that flow end to end on
the vendor-invoice Single prompt Question.

## Decision

### 1. Block before execution

The examinee's prompt is screened at submit, **before** the Agent Under Test is called. A flagged
prompt is not executed: no model call is made, no tokens are spent, no Session token budget is
consumed, and no Agent output exists.

*Why not refuse after execution:* executing a prompt suspected of injection or exfiltration is the
risk the guardrail exists to prevent; it also spends the examinee's Session tokens and makes the
Attempt depend on a prompt the platform judged unsafe. *Why not warn-only:* the client's stance is
that the two content guardrails always block (ADR-0042); a warn would let unsafe content run.

### 2. Both guardrails are always enforced on Single prompt Questions

The Config View's Question tab gains the same **Guardrails** section the Conversation Question has:
two cards, **Prompt injection** and **Relevance check**, with the authored confidence thresholds, no
enable toggle, no action choice and no classifier choice; the Relevance check carries the required
**What counts as task-relevant for this question?** statement. The task scope resolves from the
authored statement, or from the derived Task Scope (statement plus Materials when they exist). The
guardrails remain excluded from the configuration and material hashes and are snapshotted at
Session start, exactly as today.

### 3. What the examinee sees

- The prompt stays in the editor and stays editable; the timer keeps running.
- One inline notice above the editor: **Message blocked**, then the guardrail name and the recorded
  reason, then **Your prompt was not run and no attempt was used**, then **Edit the prompt and
  submit again**.
- A classifier outage blocks closed and names **Screening unavailable** (the existing wording), so
  an outage is never mistaken for a content judgement.
- The notice is the only new surface. There is no second submit action, no result view and no
  score; the examinee can edit and submit again until the time limit. No Turn, no message and no
  attempt is fabricated as a result.

### 4. How the refusal is recorded

A refused submission is **evidence, not a Turn and not an Attempt**: the prompt verbatim plus the
refusing verdicts (rule/classifier layer, categories, confidence, reason, the
guardrail-unavailable marker) is retained on the Session. The evidence shape is the shared Refused
Attempt shape; the Single prompt Session records it as its own refused-submission Event (the
Conversation's `turn_refused` token is frozen for Turns and is not reused for an object that is not
a Turn). The internal event name is an implementation detail; the interface vocabulary is
**Blocked message**.

Nothing is recorded as an Attempt for a blocked submission: no Attempt row, no result, no score, no
Attempt consumed. If the examinee submits a valid prompt afterwards, the Session continues normally
and the refused submission remains evidence on the same Session.

### 5. The report

A Single prompt Session has no Transcript, so the refusal is read in a new section of the Session
report: **Blocked message**, placed after the scored sections and before Session details, rendered
only when a refusal was recorded. It prints the refused prompt verbatim under **Examinee ·
Blocked message** and one **Message blocked** notice naming **Prompt injection** or **Relevance
check** with the recorded reason — the same presentation the Conversation report uses. The notice
prints no attempt bookkeeping; the report states the refusal, not the accounting.

The section is not governed by report granularity: it is the examinee's own input and the
explanation for whatever the Session did or did not produce. If the Session finished with no
accepted prompt, the report shows no score (not a zero) and the Blocked message evidence.

### 6. Ready and validation

Validation replays each Test Case's **Reference Answer** as the examinee's prompt and runs the same
two guardrails before the agent call.

- A Reference Answer that the guardrails block fails validation with a named reason ("Execution
  failed — the Reference Answer was blocked by Prompt injection"), and the Question cannot be
  Ready. This is the same execution-validation principle as ADR-0025: the certificate must exercise
  the path the live Session takes.
- A classifier outage during validation fails closed and fails the validation.
- The guardrail statement must therefore be written so the reference answers the admin authored
  pass; the Validation result tells the admin which Test Case was refused and why.

### 7. Prompt Scoring and the score

A blocked prompt is **not scored**: it never runs and never produces a scored Attempt. An accepted
prompt is scored exactly as today (Prompt Scoring and the output dimensions unchanged). The refused
submission is not part of the scored prompt evidence.

## Consequences

- Single prompt authoring gains one section and its thresholds; the save/Ready path gains a required
  task-relevant statement for the Relevance check (the same field the Conversation Question has).
- The Single prompt Validation run gains a guardrail pass before execution; a blocked reference
  answer is an execution failure, not a low score.
- The Session report gains a **Blocked message** section for Single prompt Questions; the
  Conversation report is unchanged.
- The examinee's blocked experience reuses the existing notice vocabulary and the Refused Attempt
  evidence contract; no new result view, no new attempt state, no fabricated score.
- The engine must screen before the agent call, record the verdicts and refuse without creating a
  Turn/Attempt; the Session stays active and resumable.
- ADR-0033's "Conversation only" framing, ADR-0042's "apply to Conversation Questions only" clause
  and ADR-0025's validation steps are amended by this record.

## Open questions for the client

- **The timeout-with-only-blocked-prompts edge.** Recommended: the Session closes with **no
  Attempt**, the refused prompt evidence is retained, and the report reads no score with the
  **Blocked message** section; where that Session is listed (it is neither an Attempt nor a Preview
  Session) is settled with #270, not here. The alternative — counting the blocked submission as a
  zero-score Attempt — contradicts "no attempt was used".
- **How many blocked submissions are allowed before the time limit.** None is consumed, so the only
  limits are the timer and the rate limiter. If the client wants a visible count, it becomes a
  Session fact and a new line in the notice.
- **Copy ownership.** The reason strings come from the shared guardrail copy; the new line "Your
  prompt was not run and no attempt was used" is the one new sentence, and it must be signed off
  as employee-facing wording.
