# Two independent guardrails: Prompt Injection and Task Relevance

**Status:** accepted (7 December 2026; admin-surface cleanup wave). Amends ADR-0033 and ADR-0039; leaves ADR-0037's egress relevance judgement separate and hidden at the pilot.
**Naming note (Session report rename, #147–#152):** the surface this record calls the **Evidence Plate** is now the **Session report**; the decision is unchanged.

ADR-0033 introduced one blocking, fail-closed screening policy for prompt injection, jailbreaks, data exfiltration and unsafe content, and ADR-0039 added off-task detection as an opt-in widening of that same policy: one enable, one action, one threshold and one model. The Admin-facing name was "Screening", while the evidence surface already called the same verdicts **Guardrail verdicts**, and the two judgements could not be tuned independently. We considered keeping one policy with two toggles (rejected: the action and threshold still couple), keeping two policies but separate classifier calls (rejected: two paid calls per Turn where one suffices), and two independent policies resolved in one classifier pass (chosen).

The content guardrails are now two independent **Guardrail Policies**, each with its own enabled flag, confidence threshold and action, sharing one catalog classification Model and one classifier call per screened source when both are enabled:

- **Prompt-Injection Guardrail** — deterministic rules and the classifier judge prompt injection, jailbreaks, exfiltration and unsafe content. A deterministic match always blocks, a classifier hit at or above the threshold always blocks, and an unavailable classifier blocks closed. It has no warn option.
- **Task-Relevance Guardrail** — the classifier judges whether the examinee's typed Turn is unrelated to the Question's pinned Task Scope. Its action defaults to **block** and may be set to warn. It remains Conversation-only and never judges attachments, Material saves or web pages.

Both policies stay outside the configuration and material hashes, are snapshotted at Session start and keep the existing fail-closed and Refused Attempt contract. The stored legacy screening policy remains the migration source; the runtime resolves the two guardrail policies from the Question row. The admin vocabulary becomes **Guardrails**, matching the evidence surface, while code identifiers keep the `screening` name for now — the rename is deliberately UI-facing only so this change does not churn every module and ADR that documents the engine.

Consequences: the configuration document and read model carry two guardrail policies with a fallback from the legacy shape; the Config View shows two cards, each with its own controls, and no explanatory paragraph; one classifier call covers both categories when both are enabled. Network-egress relevance (ADR-0037) stays a separate, advisory, per-Question policy and is hidden and forced off at the pilot, so it is neither of these two guardrails.

## Addendum (7 December 2026; config design wave #125): the on-task statement is authored

ADR-0039 deliberately made the Task-Relevance statement *derived only*: the off-task judgement could not depend on an editable value. The design direction reverses that for the Task-Relevance Guardrail — the Admin authors **What counts as on-task for this Question** inside the Task-Relevance card, seeded from the derived Task Scope and with **Reset to the derived default** — because a classifier constrained to a hand-written statement judges the task better than one fed the whole Question statement and Materials verbatim. We considered keeping it derived (rejected: the card would only read, and the "What counts" view could not be tuned where the rubric is tuned) and authoring it as a second instrument field (rejected: a rubric-scope edit would then invalidate Validation).

The guardrail policy's `taskRelevance` member gains `taskScope: string | null`:

- **Blank or absent** resolves to the existing derived Task Scope (Question statement + Material titles and leading excerpts at the pinned configuration version), so a Question that never authors one behaves exactly as before.
- **Authored** replaces the derived statement for the Task-Relevance classifier's `TASK CONTEXT`. It is part of the Guardrail Policy, so it is excluded from the configuration and material hashes (a statement-only save appends no configuration version and leaves Ready standing) and is snapshotted at Session start with the rest of the policy, so an edit cannot change an in-flight judgement.
- The Config View seeds the textarea with the derived statement when the policy is blank, exposes the reset action, and saves `null` when the value is blank or equal to the derived statement so a later statement or Material edit still updates it.
- The Prompt-Injection Guardrail is unchanged: independent, always blocking, fail-closed, no warn option. Both cards are quiet — a checkbox row and its controls, no prose descriptions, no status stamps — and share one Classification model.

The derived-scope contract of the egress relevance policy (ADR-0037) is unchanged; that policy remains separate and hidden at the pilot.

