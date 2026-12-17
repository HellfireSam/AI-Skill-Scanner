# One Reference prompt per Single prompt Question

**Status:** **accepted** · 14 December 2026 · related UIUX ticket **T-20261214-001** (Question
configuration — page cleanup and the app-wide drag-to-reorder interaction). Accepted with the
confirmation of T-20261214-001 and implemented in the same change; the durable decision is recorded
in [ADR-0064](../adr/0064-one-reference-prompt.md). Amended 17 December 2026 by
[ADR-0077](../adr/0077-single-prompt-materials-attachments.md): the Reference prompt may carry
reference-only attachments (#410).

## Decision

A Single prompt (`open_ended`) Question authors **one Reference prompt** instead of a list of Test
Cases. The Reference prompt is the examinee prompt Validation inserts and replays; the judge scores
the agent response against the Question's rubric. The configuration document gains a canonical
`referencePrompt: string` field:

- **The authored field is canonical.** `referencePrompt` is what the editor authors and the
  configuration fingerprint includes (when present). It is written only for `open_ended`.
- **One internal replay case is derived.** The existing Validation pipeline still consumes a
  `DeveloperTestCase` list. With `referencePrompt` present the contract derives exactly one case
  (`id: "reference-prompt"`, `label: "Reference prompt"`, `goldenAnswer: referencePrompt`,
  `isLiveCase: true`) and stores it in `testCases` as before, so the replay, the judge payload and
  the stored Validation result keep their shape and report one case.
- **The replay input is the Question's Materials.** The retired per-case `input` has no replacement
  field: the derived case's input material is the Question's authored Materials text
  (`agentMaterialText`), which is also what the harness receives. A Question with no Materials still
  fails readiness as before.
- **The Reference prompt may carry reference-only attachments (#410).**
  `QuestionConfigurationDocument.referencePromptAttachments` holds the same
  `ReferenceTurnAttachment` entries as a Reference conversation Turn: reference-only uploads and
  Forwardable file Materials forwarded by Material Item id. They enter the configuration
  fingerprint/material hash, round-trip through save/PATCH/workbench read/export-import, are
  replayed into the Agent Under Test input on every Repeat Count run with evidence stored on the
  Validation case, and never appear in the examinee Materials list or Examinee View. Eligibility
  follows the Single prompt forwarding rule (clean, shown-to-examinee, Forwardable file Material,
  deployment file gate) without requiring Files In / Images In; an image needs a vision-capable
  Model at save, Ready and replay. A blank Reference prompt still leaves the Question Not Ready for
  Validation even when attachments exist.
- **Legacy documents are untouched until re-saved.** A configuration document without
  `referencePrompt` keeps its authored `testCases` and `testCases[0]/live` Reference Answer exactly
  as it was; the editor shows that live/first Reference Answer as the Reference prompt. The first
  save under the new editor writes `referencePrompt` and collapses the list to the derived single
  case, appending one new configuration version.
- **The exported configuration file stays `pfe-question-config/1`.** A new save carries
  `referencePrompt` (optional string) plus the derived `testCases` array; an older file carries only
  `testCases` and imports unchanged. The file parser accepts either and refuses a non-string
  `referencePrompt`.
- **UI.** The Single prompt Reference surface is one **Reference prompt** plate with one textarea; no
  case list, no Add/Remove, no Label, no Test Case id, no per-case input material and no live-run
  radio. The Index label is sentence case: `Reference prompt`. The Conversation Reference
  conversation is unchanged.

## Why

The captured Test Case list modelled authoring, not the check the product actually needs: Validation
replays a prompt and the judge scores the answer against the rubric. A list of cases with an input
material per case made the author maintain variants that the live Question never used, and it
carried a live-run radio whose only effect was choosing which case to show. One Reference prompt is
the same surface the judge already scores and the same prompt the examinee writes.

## Constraints

- No data migration script: existing rows remain readable and are re-saved lazily.
- A legacy multi-case Question collapses to its live case (or first case when none is marked) on the
  first save under the new editor; the other cases are dropped, which is the accepted cost of the
  decision.
- Validation still records one case result and the Reference Score baseline; the case wrapper is
  kept in the report shape so existing fixtures, reports and tests remain valid.
- The configuration hash changes once for a re-saved Question (`referencePrompt` enters the
  canonical document); Ready is re-issued by re-validating as for any instrument change.

## Alternatives rejected

- **Rename Test Cases to "Reference prompt" in the UI only.** Cheapest, but the contract would still
  store a list, per-case input material and a live-run radio the design retired; export/import would
  keep lying about the model.
- **Replace `testCases` everywhere with `referencePrompt`.** Cleanest type, but rewrites the
  Validation pipeline, judge payload, fixtures and every test at once and breaks old documents and
  the exported file contract; the derived single internal case gets the same behaviour without that
  churn.
- **Keep a per-case input material field.** The design explicitly retires it and the Question
  Materials already carry the replay input.
- **Drop the Reference Answer model entirely and validate only against Materials.** Validation
  replays the authored prompt; without it there is no examinee prompt to replay.

## Implementation consequences

- `QuestionConfigurationDocument.referencePrompt?: string`; normalisation derives the single
  `testCases` entry; `buildDeveloperMaterial` turns it into the one replay case with the Materials as
  input; the fingerprint includes the field only when present.
- `src/components/config/ReferenceTab.tsx` authors the one prompt; `useConfigurationDraft` sends it
  and keeps the legacy Test Case state only for import compatibility.
- Validation reports keep the per-case shape with one case; any future simplification of the report
  shape is a separate decision.
- The Reference prompt's attachments are replayed by `planReferencePromptAttachments` and recorded
  as `ValidationCaseResult.inputs`; a Single prompt never claims the Conversation Files In
  certificate gap. See [ADR-0077](../adr/0077-single-prompt-materials-attachments.md).
- Open follow-up: whether the per-case wrapper should later be dropped from the Validation report
  and the exported file entirely once no legacy documents remain.
