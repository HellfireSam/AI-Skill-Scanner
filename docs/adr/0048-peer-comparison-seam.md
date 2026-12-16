# ADR-0048: Peer comparison data source, scope and presentation

**Status:** accepted (8 December 2026; tickets #179, #180). Adds one Organization- and Question-scoped read model and one pure presentation formatter consumed by the Session report. It changes no stored score, no aggregate table and no other surface's data. Amended by [ADR-0069](0069-peer-comparison-and-assessment-type-named-audience.md): one peer Attempt now shows the average and percentile.

## Context

The refreshed Session report shows a small peer comparison at overall, dimension and field level. A comparison is only honest if four things are true: it compares like with like (the same Question, the same Organization), it never compares a person with themselves, it never treats a non-scored or Preview record as an attempt, and it can say plainly that there are too few peers to compare with. A stored benchmark table would go stale and would imply a normative target the pilot has not earned; a cross-Question or cross-Function average would compare different work.

## Decision

1. **The source is frozen evidence, not a new table.** The aggregate reads the Attempts the engine already stored. Overall and dimension averages use the stored Weighted Total and Dimension Scores; field averages use the stored per-field results. Nothing is recomputed and no mean is invented for a measure an Attempt did not store.
2. **Scope: same Organization, same Question, scored Attempts only.** The query is Organization-scoped and Question-scoped and counts only `scored` Attempts. Preview Sessions can never appear (a preview is not an Attempt), abandoned or unfinished Sessions never appear, and a failed assessment never contributes a number.
3. **Exclude the viewed employee.** The aggregate takes the viewed employee id (or a non-matching sentinel for a Preview Session) so a person's own Attempts are not in their own peer average.
4. **Count what stored a value.** Each sample carries `{average, count}`; `count` is the number of peer Attempts that stored a value for that measure, so a field the peers never stored is not silently averaged over zero. Field averages skip missing values rather than skewing toward zero.
5. **One low-sample threshold in one place.** A pure presentation module owns the threshold (**3** peer Attempts), the 0–100 track fill, the dashed marker position, the signed delta line (`+5.7 points above peer average`, `Level with peer average`) and the explicit **Not enough peer attempts yet** state. Below the threshold no marker and no delta are fabricated; the report still shows the fill and the count.
6. **The current instrument names the fields.** A field key the current instrument no longer defines is ignored; a historical Attempt renders its own stored field from its own stored result rather than borrowing a peer figure.
7. **No comparison without a stored score.** A measure the viewed Attempt did not store gets no track and no delta — absence is not zero.

## Alternatives rejected

- **A stored peer-benchmark table.** It duplicates data the Attempts already hold, goes stale on every new Attempt, and invites treating an average as a target.
- **Compare within a Function or across Questions.** Different Questions measure different work; the number would look authoritative and be meaningless.
- **Include unscored or Preview records.** That fabricates peer data: a no-score Attempt stored no measure, and a Preview Session is not an Attempt at all.
- **Lower the threshold to 1–2 or show the delta anyway.** A single peer is not an average, and a delta against a two-person sample reads as a benchmark while being noise.
- **Compute the average in the view.** The formatter is pure and separately tested so the report cannot drift from the seam's arithmetic.

## Consequences

- The report renders the comparison from a small read model; the aggregate query lives with the other Session-report reads and the presentation is its own pure module.
- `test:peer-comparison` pins the arithmetic, exclusions, threshold and formatter wording without a database; `test:peer-comparison-seam` pins the repository aggregate's scope and exclusions against Postgres.
- No stored schema change and no backfill.
