# ADR-0066: Legacy cleanup and an extensible classification taxonomy

**Status:** accepted (16 December 2026; tickets #387 and #388, the T-20261216 pilot-cleanup batch). Spec:
[Classification taxonomy and legacy cleanup](../specs/classification-taxonomy-and-legacy-cleanup.md).

## Context

The pilot carried two layers of historical vocabulary that no longer matched the product. Question
configuration still accepted the retired `sourceRef` and `elicitation` fields, the assessment
snapshot carried a `report_granularity` value, and several source and catalogue modules duplicated
the lists of feedback behaviours, Assessment types, Learning categories and courses. The duplicate
`data/instruments/conversation-default.json` catalogue and the per-Question report-granularity
surface kept dead concepts alive in the UI, API and fixtures.

At the same time the assessment model needed one extensible classification vocabulary: six feedback
behaviours used by field feedback and Next steps, three Assessment types / Learning categories used
by the employee journey, and the ten-course catalogue with its behaviour links. Adding a behaviour
or course had to be a data edit in one place, not a search across components.

## Decision

1. **Remove retired configuration and presentation fields.** `rubric_fields.elicitation` and
   `rubric_fields.source_ref` are dropped; the Assessment `report_granularity` support, the
   report-granularity control, the delivered-assessment copy helpers and the old schema fields are
   gone. Historical fixtures that still carry them remain readable and are never rewritten.
2. **One taxonomy module owns the vocabulary.**
   `src/lib/classification-taxonomy.ts` is the single source for the six feedback behaviours, the
   three Assessment types / Learning categories, the ten courses and their category/behaviour links,
   the default field-key → behaviour mapping and the MCQ course mapping. Components and read models
   read it; they do not keep private copies.
3. **Taxonomy-derived behaviour is honest.** `resolveFieldBehaviour` prefers an authored Behaviour
   tag, then the explicit default mapping, and returns Unclassified for an unknown non-empty
   authored behaviour (it never falls back to a key guess). The employee Assessment report, field
   feedback, Key takeaways and Next steps resolve courses through the same module.
4. **Old files and copies are deleted.** `src/lib/rubric-library.ts`, `src/lib/feedback-behaviour.ts`,
   `src/lib/course-catalogue.ts`, the duplicate conversation-default JSON catalogue, the unused
   delivery scripts and the root `project-harbour-action-list-config-v1.json` are removed; the
   Meeting notes v1 config is consumed by #396 and then deleted.

## Consequences

- A new feedback behaviour or course is one taxonomy entry, and the employee report, seed catalogue
  and dashboard follow it without copying lists.
- Historical API payloads and snapshots carrying retired fields are tolerated on read but never
  written again by the current save path.
- The generated instrument catalogue and the docs reference the code-owned taxonomy, not a JSON
  mirror.
