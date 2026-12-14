# ADR-0064: One Reference prompt per Single prompt Question

**Status:** accepted (14 December 2026; T-20261214-001 implementation). Spec:
[docs/specs/reference-prompt-model.md](../specs/reference-prompt-model.md).

## Context

A Single prompt Question's configuration stored a list of Test Cases — each with a label, id, input
material, Reference Answer and a live-run flag — while the live Question only ever used one prompt
and the judge scored the agent response against the rubric. The confirmed T-20261214-001 design
replaces that list with one **Reference prompt**. The configuration contract, the exported file and
the Validation replay all read the Test Case list, so the change is backend-shaped and needed its
own spec.

## Decision

1. **One authored Reference prompt.** `QuestionConfigurationDocument` carries
   `referencePrompt?: string` for `open_ended`; the workbench authors it in one plate and the
   configuration fingerprint includes it when present.
2. **One derived internal replay case.** With `referencePrompt` present the contract derives a
   single `testCases` entry (`reference-prompt`) so Validation, the judge payload and the Validation
   report keep their shape and report one case. The retired per-case input material is replaced by
   the Question's own Materials as the replay input.
3. **Legacy compatibility.** A document without `referencePrompt` keeps its stored Test Cases and
   reads its live/first Reference Answer in the editor. The first save under the new editor migrates
   it, appending one configuration version.
4. **File contract stays `pfe-question-config/1`.** `referencePrompt` is an optional string in the
   exported snapshot; older files import unchanged.

## Consequences

- Existing rows and old exported files stay readable; no migration script runs.
- A legacy multi-case Question collapses to its live/first case on its first re-save.
- The configuration hash changes once for a re-saved Question; Ready requires re-validation.
- The Validation report and exported file keep the per-case wrapper even though it now always
  holds one case; simplifying that shape is a later decision.
