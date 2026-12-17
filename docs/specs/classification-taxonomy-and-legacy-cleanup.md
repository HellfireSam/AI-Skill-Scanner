# Specification: classification taxonomy and legacy cleanup (#387, #388)

**Status:** implemented 16 December 2026. Decision: [ADR-0066](../adr/0066-legacy-cleanup-and-classification-taxonomy.md).

## Purpose

One taxonomy owns the feedback behaviours, Assessment types / Learning categories and the
ten-course catalogue; retired configuration and presentation fields are removed without rewriting
historical snapshots or fixtures.

## Vocabulary source

`src/lib/classification-taxonomy.ts` exports the canonical object and pure helpers:

- `feedbackBehaviours`: Prompt structure, AI output validation, Evidence discipline,
  Audience and purpose, Token efficiency, Handling ambiguity (the CONTEXT.md authority order);
- `assessmentTypes` / `courseCategories`: Foundational AI Skills, Using AI Skills, Building AI
  Skills (journey order);
- `courses`: the ten-course catalogue with category and linked behaviour;
- `fieldBehaviourByKey`: the explicit default mapping for seeded/legacy field keys;
- `answerKeyCourseBehaviour`: the behaviour tag used for the answer-key concept course in Next steps (Multiple choice and Ordering).

`resolveFieldBehaviour` order: authored Behaviour tag → explicit mapping → Unclassified. An unknown
non-empty authored value is Unclassified, never a key fallback. `coursesForBehaviour` and
`relatedCourseNamesForBehaviour` drive Next steps/report links; `courseLibraryHref` owns the
Course Library route.

## Removed legacy surface

- `rubric_fields.elicitation`, `rubric_fields.source_ref` and `assessments.report_granularity`.
- the retired `rubric-library`, `feedback-behaviour`, `course-catalogue` and
  `delivered-assessment-copy` modules, the duplicate conversation-default JSON catalogue and the
  root `project-harbour-action-list-config-v1.json`.
- The Related-course "coming soon" copy; the report derives course names from the taxonomy.

## Compatibility

Historical configuration files and snapshots carrying retired fields still load; reads tolerate
them and the current save path never writes them. Seed profiles and the generated instrument
catalogue read the taxonomy.
