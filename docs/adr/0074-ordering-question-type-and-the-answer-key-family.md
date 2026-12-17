# ADR-0074: Ordering Question Type and the answer-key family

**Status:** accepted (17 December 2026; tickets #400–#405); amended 17 December 2026
by [ADR-0079](0079-answer-key-only-assessment-report.md): a completed answer-key-only
Attempt now shows its learner label and uses the one-card answer-key report, and the
answer-key concept course is no longer offered for an answer-key-only Attempt;
further amended 17 December 2026 by [ADR-0082](0082-answer-key-family-no-materials.md):
Multiple choice and Ordering carry no Materials. Extends
[ADR-0041](0041-three-dimension-scoring.md) and
[ADR-0059](0059-assessment-container-owned-scoring.md); amends
[ADR-0065](0065-assessment-level-attempt-model.md) for the Attempt composition and
makeup vocabulary. Spec: the Ordering ticket stack (#400–#405).

## Context

The product decided "answer-key Question or weighted Question" by asking "is this
Multiple choice?" in many separate places: authoring, configuration, readiness, the
Session Engine, the canonical Attempt result, the report and the builder. That was
workable while Multiple choice was the only deterministic type, but a second
answer-key type would have to find and change every one of those branches, and any
missed one would silently treat it as a weighted Question (sending its Materials to
an agent, looking for a Harness Profile, requiring Validation, weighting its score).

The next Question Type is **Ordering**: the examinee arranges predefined items into
the order the statement requires, and that arrangement is the scored output. It has
no Agent Under Test, no rubric, no Validation and (as amended by
[ADR-0082](0082-answer-key-family-no-materials.md)) no Materials, which is
exactly the same family as Multiple choice. The settled scoring rule is strict:
the complete sequence must match the answer key for 100, and any other arrangement
scores 0.

## Decision

1. **One answer-key family definition (#400).** `isAnswerKeyQuestionType` in
   `src/lib/types.ts` is the single predicate for a Question with no Agent Under
   Test, deterministic scoring and no Materials (amended by
   [ADR-0082](0082-answer-key-family-no-materials.md)); `isWeightedQuestionType`
   is its negation. Every semantic decision — default configuration, rubric fields,
   guardrails/skills/egress/screening, Materials channels, the Ready and preview
   gates, runtime material resolution, applicable Scoring Dimensions, the
   deterministic/deferred scoring path, and the Attempt composition, makeup,
   dimension and report rules — tests the family, never a concrete type. Concrete
   type comparisons remain only for type-specific presentation, type enumeration,
   storage shape and type-specific answer-key validity shape (the Answer options
   editor and Multiple choice key check, the Ordering items editor and item key
   checks, Multiple choice wording and multi-select markers). A dedicated
   `answer-key` suite pins the family plus a static scan that fails on any
   un-allowlisted concrete-type comparison.
2. **Ordering is the fourth Question Type, in the answer-key family (#401).**
   `ordering` is accepted by the database type check (the migration only extends
   `questions_type_check`), the shared Question parser, the configuration-file
   contract and the API. A newly created Ordering Question owns a default set of
   empty items and opens its Config View, which offers only **Question design**,
   **Ordering items** and the optional **Rationale**; there are no Materials, and
   no Guardrail, Agent, Limits, rubric, Capability, Reference, weighting or Attempt
   surface appears. Items are plain text with no correct/incorrect flag. The
   authored top-to-bottom order **is** the answer key; items can be added, removed
   and reordered with the shared grip drag and keyboard fallback. Ready requires at
   least two distinct non-empty items, with a specific Not-ready reason otherwise
   (fewer than two items, an empty item, or duplicate item text). No Validation run
   is required or offered. Items are stored in the shared ordered option rows, so the
   configuration version, export and import round-trip items and Rationale (not
   Materials, per [ADR-0082](0082-answer-key-family-no-materials.md)); a file is
   refused by a Question of another type.
3. **Ordering's Session is scrambled and deterministically scored (#402).** The
   examinee and an Admin Preview Run see the items in a stable scrambled order that
   is never the answer-key order; the key is not present in the browser payload or
   page source before submission. The scramble is seeded by the Question key and the
   item set (not the authored key order), and stored item ids are ranked by item
   text and rotated off the key order when necessary, so neither the presentation
   order nor sorting the payload by id can reconstruct the key. The examinee rearranges them by the shared grip
   drag and keyboard fallback and submits an ordered list of item ids (the stored
   answer channel carries the order, not a set). The Ordering strategy rejects
   duplicate, missing, unknown and non-integer ids, accepts an empty submission as a
   recorded 0 (for example a timer expiry), and scores exact sequence match 100 else
   0, explaining that every item must be in the correct position and no judge is
   involved. The stored result carries the items, submitted order, correct order,
   correctness and optional Rationale; the Preview result and admin Session report
   show the submitted sequence against the key.
4. **An Attempt treats Ordering as an answer-key Question (#403).** The quiz journey
   saves the arrangement on Previous/Next, restores it on revisit and detects a pure
   reorder as a change. Submit assessment scores pending Ordering Session records
   synchronously exactly once, with the same idempotency and 0-rule as Multiple
   choice; the deadline auto-submit counts an unanswered Ordering Question as 0, and
   Preview Runs keep finish-time scoring. The canonical Attempt result counts the
   composition by Question Type (Multiple choice and Ordering separately), generalises
   the makeup to **answer-key**, **weighted** and **mixed**, includes Ordering in the
   cohort dimension scores, shows an Ordering breakdown row only in a mixed Attempt,
   and gives an answer-key-only Attempt (Multiple choice and/or Ordering) no weighted
   dimension rows; its learner label and report format are amended by
   [ADR-0079](0079-answer-key-only-assessment-report.md). Stored ordered answers and
   historical records stay readable and are never rewritten.
5. **Reports and the builder speak of the answer-key family honestly (#404).** The
   employee Assessment report, the Assessment preview report, the Report body, Next
   steps, feedback notes, the Assessment builder and admin labels generalise
   "Multiple choice-only" to **answer-key-only** (Multiple choice-only, Ordering-only
   or mixed answer-key-only), name Multiple choice and Ordering as answer-key,
   non-weighted Question Types, and show the Ordering composition count, the
   weighting line and the score/breakdown row.
   A below-full answer-key Question in a mixed Attempt offers the answer-key concept
   course when the answer-key dimension is active and never when it is inactive; an
   answer-key-only Attempt instead lists the three Foundational AI Skills courses
   ([ADR-0079](0079-answer-key-only-assessment-report.md)).
6. **The demo and the browser cover Ordering (#405).** One Ready Ordering Question is
   seeded in both the pilot and full profiles with correct and incorrect demo
   Attempts; the pilot keeps one Question per Question Type across all four types.
   A Playwright journey walks admin creation inside an Assessment, authoring the
   items, Ready and publish, the employee's scrambled reorder with save/resume and
   Submit assessment, the resulting Assessment report, and the admin Preview and
   Session report showing the answer key.

## Alternatives rejected

- **Add a second answer-key predicate beside the weighted helper.** Two definitions
  would drift; the weighted helper is now derived from the one answer-key
  definition.
- **Treat Ordering as a weighted type with a deterministic judge.** It has no Agent
  Under Test, no rubric and no judge; requiring a Harness Profile, rubric or
  Validation would be dishonest ceremony.
- **Score partial order or per-position credit.** The settled rule is exact order
  only: 100 when the complete sequence matches the key, otherwise 0.
- **Send the authored order to the browser and shuffle client-side.** That exposes
  the key before submission; the scramble is produced server-side and the key stays
  server-side until the result.
- **Add Ordering without changing the report/builder copy.** An Ordering Assessment
  would read as "Multiple choice-only" or be counted as weighted; the vocabulary and
  report surfaces are part of the feature.
- **Create a new table for Ordering items.** The ordered option rows already carry
  the text and order the answer key needs, so the migration only extends the
  Question type check and the existing configuration/export/import shape round-trips
  the list.

## Consequences

- A future answer-key Question Type only updates `isAnswerKeyQuestionType` (and its
  type-specific authoring/scoring surfaces); every semantic branch follows, and the
  `answer-key` suite fails if a concrete type comparison sneaks into a semantic
  module.
- Ordering is authored like Multiple choice and scored exactly: the answer key is the
  authored top-to-bottom order, the examinee sees a stable scramble, and an empty or
  wrong arrangement scores 0 with no judge.
- An Attempt's makeup is answer-key, weighted or mixed; an answer-key-only Attempt
  shows no weighted dimension rows and uses the one-card answer-key report with its
  learner label ([ADR-0079](0079-answer-key-only-assessment-report.md)), and the
  builder and pending surfaces call it answer-key-only rather than Multiple
  choice-only.
- The pilot and full seed profiles each contain one Ready Ordering Question with
  correct and incorrect demo Attempts; existing seeded Questions, Attempts, Session
  records and browser journeys are unchanged.
