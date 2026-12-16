# ADR-0023: Attempt Policy snapshots and the derived Final Score

**Status:** accepted (Phase 3, ticket #21); the per-Question Attempt Policy snapshot and Final Score parts are superseded by [ADR-0065](0065-assessment-level-attempt-model.md) (Attempts are Assessment-level).
**Complements:** ADR-0003 (five-dimension scoring), ADR-0011 (Conversation unscored), ADR-0017 (Attempt Policy decision), ADR-0018 (retention deferred).

## Context

ADR-0017 decided the product semantics of Attempt Policy — `maxAttempts` 1–5 and `attemptAggregation` first/latest/highest/average, producing a derived Final Score — but left representation and lifecycle open. The pilot needed three concrete answers: where the policy lives, what "truthful history" means when an admin changes it, and how Conversation Attempts (unscored) behave under it.

## Decision

**The policy lives on the Question and is deliberately excluded from the config hash.** `questions.max_attempts` (default 1, check 1–5) and `questions.attempt_aggregation` (default `highest`, check first/latest/highest/average) are admin-editable through the Question API and the Config View. `computeConfigHash` does not include them: changing how many retries are allowed, or how they aggregate, does not change what the examinee experiences, so it must not invalidate the stored Validation. The admin trigger that changes policy therefore leaves Ready intact (verified by `test:policy`).

**Every Attempt snapshots the policy in force.** `attempts.max_attempts` and `attempts.attempt_aggregation` are copied when the Attempt row is created, and they travel in the finishing Event's Attempt snapshot so a G3 rebuild reproduces them. Stored Attempt scores, results and snapshots are never rewritten by a later policy change; the Final Score is a *derived* read over those stored facts.

**Only finished Attempts consume attempts.** `startSession` counts the employee/Question Attempt rows (any terminal Attempt status) before allowing a new examinee Session. Opening a Session consumes nothing; an expired zero-Turn Session is abandoned and consumes nothing; a finished Conversation Attempt is unscored but still a finished Attempt and therefore counts. Attempts beyond `maxAttempts` are rejected with `409 ATTEMPT_LIMIT_REACHED` naming the limit and usage.

**Final Score is a pure derivation.** `src/lib/attempt-policy.ts` resolves the policy over stored score facts: `first`/`latest` order by `createdAt` then id, `highest` takes the maximum Weighted Total, `average` takes the mean rounded to one decimal (the stored score precision). Unscored Attempts are counted in `attemptCount` but never enter `scoredAttemptCount` or the score; a Conversation with only unscored Attempts derives `null` until the assessment framework exists. The repository exposes `listAttemptScoreFacts` for a single employee/Question and `listFinalScoreFacts` for the organization; `buildDashboard` consumes the latter and returns a `finalScores` row per employee/Question, so the derived view has a caller before the full analytics redesign (#23) and employee workspace (#24).

## Consequences

- An admin can raise the retry limit after Attempts exist without corrupting history; lowering it blocks new starts while leaving existing Attempts and their scores untouched.
- The Final Score is always explainable: it names the Attempt it came from (`basedOnAttemptId`) except for `average`, which is a computed mean over the listed scored Attempts.
- Dashboard and employee-history work (#23, #24) consume the derivation rather than storing a second score; Conversation Attempts continue to appear as awaiting assessment, never banded.
- If a future assessment framework scores Conversations, it only needs to write a Weighted Total onto those Attempts; the policy derivation already handles them without a schema change.
- A partial Question PATCH (for example a policy-only edit) no longer recreates answer options unless the caller supplies them, so policy/config edits cannot renumber options referenced by stored Attempt selections.
