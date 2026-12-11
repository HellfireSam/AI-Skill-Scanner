# Grandfather/reseed policy for existing Conversation Questions

Issue **#289** (follow-up to #281/#284) · implementation notes, shipped with the fixed
five-rubric instrument and the Deliverable-from-blank Ready gate.

This page records how the platform treats Conversation Questions that were authored
before the fixed instrument: what is grandfathered, what the next save forces, and the
one-off reseed/convert path for the pilot and dev banks. The deployment checklist that
runs it is in [deployment notes](./deployment-notes.md) (#290).

## Policy (three rules)

1. **Stored history is grandfathered, never rewritten.** A Conversation Question keeps
   the rubric rows its stored configuration versions were saved with. Configuration
   versions are immutable, a historical Attempt or Validation resolves against the
   version it pinned, and no migration rewrites a stored score, evidence row or
   certificate. An old Attempt whose instrument had nine prompt rubrics still renders
   the nine rows it stored.
2. **The next save forces the fixed model.** Every Conversation save normalises the
   instrument to the five locked Conversation rubrics (each carrying only the
   Question's own per-rubric guidance) plus that Question's authored Deliverable
   rows — `withFixedConversationRubrics` in `src/lib/conversation-fixed-rubrics.ts`,
   shared by the configuration route's parser and the reseed path. A save also
   converts legacy inline text Material Items into immutable text-authored Question
   Assets (#291), so the file-only Material model is the only model for new versions.
3. **The pilot/dev bank is reseeded once, repeatably.** `npm run
   reseed:conversation-rubrics` walks every Conversation Question in the targeting
   Organization and writes one new configuration version for each Question that still
   has pre-fix prompt rows, has no Deliverable row, or still has a non-empty inline
   text Material. A Question that is already on the fixed model is untouched, so a
   second run reports zero changes and writes nothing.

## Why grandfather instead of migrating in place

Rewriting a stored configuration version would change what a historical Attempt was
scored under and invalidate every certificate that pinned it. The instrument's hash and
the pinned version are the evidence trail (ADR-0026, ADR-0036); a migration that
silently edits them would make a past score unexplainable. A new configuration version
is how every other instrument change is recorded, and it is exactly what the reseed
writes.

## What the reseed produces

For each changed Conversation Question:

- the five fixed Conversation rubrics, in fixed order, with locked titles,
  descriptions and rules (any stored per-rubric guidance for a fixed key is carried
  forward);
- the Question's authored Deliverable rows unchanged;
- if the Question had no Deliverable row at all, one demo Deliverable row
  (`del_delivers_response`) so the seeded/legacy Question can still become Ready under
  the Deliverable-from-blank gate (#284). This row is deliberately generic pilot/dev
  authoring, not a platform default and not case-specific: **a real deployment must author
  the case's own Deliverable criteria (and revalidate) before the pilot**, just as a new
  Question does;
- legacy inline text Material Items converted into immutable text-authored Assets,
  keeping each item's id, title and channels, with the same text extracted (so the
  Agent context and the `{{<title>}}` identifier keep resolving to the same content);
- a new material hash and configuration version, which is what drops Ready until the
  Question is revalidated.

A reseeded bank satisfies two invariants, asserted by the test suite: **exactly five
Conversation rubrics** per Question and **at least one Deliverable field** per
Question.

## Running it

```bash
# Report what would change without writing anything.
npm run reseed:conversation-rubrics -- --dry-run

# Apply to the demo Organization in the DATABASE_URL database.
npm run reseed:conversation-rubrics
```

The path needs only the database: no provider key, no network, no judge worker and no
token spend. It calls the same `saveQuestionConfiguration` service the Config View
uses, so validation, Material conversion, hashing, the actor and the immutable version
are identical to a manual save. The actor is recorded as `Conversation rubric reseed`.

## Verifying

```bash
npm run test:reseed-conversation-rubrics   # real Postgres, offline
npm run test:validation                    # the fixture suites on the regenerated fixtures (#287)
npm run test:conversation-assessment
```

The reseed test creates a pre-fix 12-row Question (with a legacy text Material), a
fixed-five Question with no Deliverable, and an already-migrated Question, then proves:
pinned versions still resolve with their old rows; the reseed writes the fixed five plus
at least one Deliverable; the Material converts with its content and title intact; and a
second run is a no-op.

## What it deliberately does not do

- It does not backfill or re-score historical Attempts (ADR-0036/ADR-0017). They stay
  unscored or scored exactly as they were; a Question's older Attempts remain readable.
- It does not re-issue Validation certificates. A reseeded Question is Not Ready until a
  fresh Validation passes, exactly like any other configuration change.
- It does not touch a Question with no database configuration; such a Question is
  reported as skipped and must be configured in the Config View first.
- It does not edit the committed developer material (`questions/<key>/rubric.json`). Those
  revisions still list the superseded prompt rubrics, but the seed applies only their
  **Deliverable** rows and the fixed five always come from
  `src/lib/conversation-fixed-rubrics.ts`; the committed prompt rows are historical
  authoring input, not a runtime instrument.
