# ADR-0085: Validation resolves the owning Assessment's dimension weights

**Status:** accepted (17 December 2026; ticket #428, parent #413). Amends
[ADR-0059](0059-assessment-container-owned-scoring.md)'s implementation decision
that the validation certificate presents resolved Assessment values, extends
[ADR-0044](0044-two-token-numbers-session-limit-and-goal.md) (Token Efficiency
stays outside the Reference Score) and
[ADR-0041](0041-three-dimension-scoring.md) (the three-dimension model). Spec:
[Assessment-owned scoring weights and attempt policy](../specs/assessment-owned-scoring-and-attempt-policy.md).

## Context

The Assessment owns the Deliverable / Prompting / Token Efficiency dimension
weights (ADR-0059) and an Attempt scores a weighted Question under the published
version's frozen split. Validation was the remaining scoring path still reading a
Question's stored `dimensionWeights`: its Reference Score used the per-field
weights across both judged dimensions, and its dimension roll-up and weighted
total used the Question row. That meant a certificate could present a different
weighting from the Assessment its Question is scored under, and a later
Assessment weight edit left the certificate silently mislabelled. The accepted
spec already required the validation certificate and replay log to present the
resolved Assessment values; the implementing decision is recorded here.

## Decision

1. **Validation resolves the owning Assessment's current dimension weights at
   replay time.** Both Single prompt and Conversation Validation read the owning
   Assessment (`questions.owner_assessment_id`) and its current
   Deliverable / Prompting / Token Efficiency split when the replay runs, not the
   Question's stored legacy columns and not the published snapshot an Attempt uses.
   Per-rubric-field weights are unchanged and still aggregate inside each judged
   dimension.
2. **The Reference Score and the dimension roll-up use the resolved weights.**
   The Reference Score aggregates Deliverable and Prompting from their per-field
   weights and then combines those dimension scores by the resolved dimension
   weights; Token Efficiency stays outside the Reference Score (ADR-0044). The
   validation dimension roll-up and weighted total use the same resolved split,
   with Token Efficiency measured against the resolved Goal token usage as
   before. The Reference Score remains a suggestive baseline, never a pass line.
3. **The effective weights and their source are stored on the Validation record.**
   A nullable JSON column `validations.effective_weights_json` carries
   `{weights, source, assessmentId, reason, resolvedAt}`. `source` is
   `"assessment"` when the owning Assessment resolved, or `"question"` on the
   explicit fallback. The queued settle path propagates the outcome's effective
   weights the same way it propagates the fingerprint. Migration 0042 adds the
   column; no shipped migration is edited.
4. **A missing or unresolvable owner falls back explicitly.** A Question with no
   owning Assessment, an owning Assessment that cannot be resolved, or one whose
   weights are not a valid split uses the Question's stored weights with a named
   reason stored on the record. Answer-key Questions have no Validation and are
   untouched.
5. **Legacy certificates read honestly and are never rewritten.** A stored
   Validation without effective weights keeps reading: its surface shows the
   Question's recorded weights (marked as recorded/legacy) or a clear unknown where
   no weights exist, never a fabricated Assessment set. A stored Reference Score
   is historical truth and is returned as stored; old certificates are not
   re-scored. Historical results are never rewritten.
6. **Weight drift is a stale marker, not a re-score.** When the owning Assessment's
   current weights differ from the stored/used effective weights, the Config View
   Validation rail and the Replay log show a visible **Needs revalidation** marker.
   The marker changes neither the stored result nor Ready, and the Reference Score
   stays a suggestive baseline. Re-running Validation records the new effective
   weights.

## Consequences

- A certificate and its replay log now explain which weight split produced the
  Reference Score, the dimension roll-up and the weighted total, including the
  explicit fallback when no owning Assessment resolved.
- Editing an Assessment's weights no longer hides a mismatch behind the Question's
  stored columns: the stale marker names it, while the stored Result and Ready
  status stay as issued.
- Existing Validation, scoring and Conversation suites gain Assessment-weighted
  Reference Score/roll-up, queued-settle propagation, legacy read, stale marker
  and no-owner fallback coverage. Older records without effective weights continue
  to read; no backfill migration is required.
- Answer-key Questions, the published Attempt snapshot and the live Attempt
  scoring path are unchanged; only Validation's weight resolution changes.
