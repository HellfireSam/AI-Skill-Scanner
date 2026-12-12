# ADR-0054: Three scoring rules — Yes / No, Full at target and Zero at target

**Status:** accepted (9 December 2026; ticket #203, the rubric-rule wave). Adds one Rubric Field scoring rule end to end and records the curve, the Target Value convention and the migration equivalence. Supersedes nothing: `boolean` and `count_at_least` are unchanged, and `count_at_most` keeps its curve and behaviour for saved instruments and historical Session snapshots. Amended by the relabel decision in [ADR-0036](../adr/0036-conversation-assessment-instrument.md) (#205) and by the catalogue migration (#206).

## Context

A Rubric Field's **Scoring rule** (the stored `kind`) is data: admins author it per field, the assessor returns a value, and the deterministic curve turns that value into 0–100. The field kinds were:

- `boolean` — a behaviour that is present or absent (full marks or zero);
- `count_at_least` — a count that earns more the higher it goes, full marks at or above the target;
- `count_at_most` — a count of violations, full marks up to the target and −25 points per occurrence above it.

`count_at_most` was doing two different jobs. At **target 0** it expresses "no defects at all, and the score falls as defects are found" — the common case in the catalogue. At **target 1+** it expresses a tolerance band, which almost nothing authors. The rule's wording ("Count at most") also hides the one thing a reader needs: whether the target is where the score reaches full marks or where it reaches zero. The negative-count behaviour was therefore understandable only through the field's description and the curve in code.

The platform needs an explicit rule for the defect-count shape: each occurrence is a defect, the best result is none, and the authored Target Value is the count at which the score reaches zero. This is the rule most of the authored catalogue actually means.

## Decision

1. **A third authored rule, Zero at target (`zero_at_target`).** It is a counted rule: the assessor counts distinct occurrences of the defect the field describes (not repetitions inside one Turn). The curve is `clamp(1 - value / target, 0, 1) * 100`. A Target Value of 4 scores 100 / 75 / 50 / 25 / 0 for 0 / 1 / 2 / 3 / 4-or-more occurrences; values above the target floor at 0. Full marks is exactly zero occurrences and carries the explicit no-action signal; any occurrence is short of full marks and carries a tip.
2. **The Target Value convention is ≥ 1 for Zero at target.** A target of 0 would mean "zero is full marks and the score is already zero at zero", which is what Yes / No (or the retired Count at most at target 0) is for; the editor refuses it, the save parser refuses it and Ready re-checks it. This is the same reason `count_at_least` scores a zero target against an effective target of 1.
3. **Count at most is retained, not removed.** Saved configuration versions, historical Session snapshots and their frozen judgements must keep opening, rendering and scoring exactly as they did. Removing the rule would force a backfill of stored attempts (which ADR-0017/ADR-0023 forbid) or silently change a stored score. It keeps its current curve and its `count_at_most` token; only new authoring stops offering it (#207). The report shows its historical wording wherever it appears.
4. **The migration is score-identical.** A `count_at_most` field at target 0 and a `zero_at_target` field at target 4 produce the same score for every integer value: `100 - 25v = 100 × (1 - v/4)` for v = 0…3, and both floor at 0 from v = 4. The authored catalogue can therefore migrate from one to the other without changing any Validation Reference Score or scored demo Attempt (#206); the work is a data migration, not a re-score.
5. **The new rule is wired through the whole stack.** The canonical scoring-rule definition (`src/lib/scoring-rules.ts`, #202) carries the rule, its label, validity and report copy; the API parser, save-time validator, Ready check, developer-material catalogue check, Scoring tab select and Session report derive from it. The judge worker mirrors the full-marks rule in Python (`_meets_target`) so its `tip`/`noAction` signal agrees with the client's curve; the parity is pinned offline against the loopback stub. Postgres accepts the new token through a migration (`drizzle/0025_zero_at_target_rule.sql`) that replaces `rubric_fields_kind_check`; existing rows are untouched.
6. **The report explains the rule in plain words.** A Zero at target field measures as "2 found; zero at 4" and states full marks as "Full marks: none found." (not "4 or fewer"). Yes / No and both count rules keep their existing sentences.

## Alternatives rejected

- **Keep only Count at most and document the target-0 meaning.** It leaves the rule's name and the target convention contradicted by the common case, and an author still cannot tell whether the target is a threshold for full marks or for zero.
- **Redefine Count at most's curve to the Zero at target curve.** That moves stored instruments and historical snapshots silently and breaks the replay guarantee; a new token plus a score-identical migration is the only honest change.
- **Add a new Scoring Dimension.** The rule is a field-level curve, not a new thing to weight; a dimension would change the weighted total and every stored score.
- **Allow a Target Value of 0 for Zero at target ("zero tolerance").** It duplicates Yes / No and makes the linear fall degenerate; the editor rejects it instead.
- **Rewrite stored snapshots to the new token.** Stored Attempts are never re-scored and historical snapshots must keep their evidence; the old token stays readable forever.
- **Derive the database constraint from TypeScript.** A Postgres check constraint cannot be generated from app types; the canonical definition and the check are kept in step by a test, with the migration as the deliberate second edit (#202).

## Consequences

- An admin can author a defect-count field whose meaning is explicit, and the Scoring tab offers four kinds until new authoring retires Count at most (#207).
- No score, Validation Reference Score or stored Attempt changes: the curve for the retired rule is untouched and the catalogue migration is provably score-identical.
- The Session report can explain the new rule without special-casing prose: the full-marks and measurement sentences are part of the canonical rule definition.
- The protocol carries one more `kind` token; the Python worker's full-marks rule must stay in step with TypeScript, pinned by the conversation-assessment parity test.
- Documentation records the curve and convention: `docs/pipeline-contract.md`, `docs/history/tech-stack-walkthrough.md`, `CONTEXT.md` and this record.

## Amendment (#207, December 2026): Count at most is retired from authoring, not from the platform

The catalogue migration (#206) left no authored source using Count at most, so new fields can no longer be authored with it: `SCORING_RULES.count_at_most` now declares `authorable: false` and `retired: true`, the Scoring tab's select offers only Yes / No, Full at target and Zero at target, and `isAuthorableFieldKind` is false for it.

The rule itself stays **permanently** in the engine and in the read path. A stored configuration version or historical Session snapshot that carries `count_at_most` must keep opening, rendering its historical "Count at most" wording and scoring by the original curve; removing the token would either force a re-score (against ADR-0017/ADR-0023) or break a stored instrument. The database's `rubric_fields_kind_check` therefore still accepts the token. On an existing saved field the editor shows the historical label with a note that the rule is no longer authorable, but the select never offers it again for a new or changed field.

This narrows decision 1's "three rules" phrasing: **three authorable rules, four readable kinds**. A regression test in `test:scoring` fails if the retired kind stops validating, loses its curve, or is offered for authoring again, and a rendered-editor test in `test:rubric-display` pins the legacy read path.
