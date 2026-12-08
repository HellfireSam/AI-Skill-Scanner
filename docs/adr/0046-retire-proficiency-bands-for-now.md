# ADR-0046: Retire Proficiency Bands for now

**Status:** accepted (8 December 2026). Retires the proficiency-band presentation that accompanied the three-dimension scoring model. The Weighted Total, the Dimension Scores, field judgements and readiness gates are unchanged. If bands return, they return under a new decision and a new ADR.

## Context

Every scored result carried a Proficiency Band derived from its Weighted Total: Developing below 60, Proficient from 60 to 79, Advanced from 80. The band appeared on the Dashboard, the Question log, the Employee View, the Session report and the result certificate, it coloured some score marks, and it sized the dashboard's proficiency mix. The labels were never calibrated — the Conversation instrument is explicitly shipped uncalibrated — so "Proficient" asserted a judgement about a person that the pilot cannot yet defend. The product needs to report the measured number without implying a proficiency verdict it has not earned.

## Decision

1. **Retire the band, keep the measure.** A scored result no longer carries a band. The Weighted Total (0–100), the per-dimension scores, the points arithmetic, the derived Final Score and the Attempt Policy all stay exactly as they are.
2. **No band on any surface.** No band word, marker, cut-line, colour, next-band distance or "banded" claim is computed or rendered. Scores are read as numbers.
3. **Delete the concept, not just the label.** The band type, the two thresholds, the derivation and next-band helpers, the per-Function and per-Question band counts, the band colour and the employee Final Score band are removed from the codebase.
4. **Old payloads stay readable.** A stored historical result JSON that still contains a `band` key is read normally: the extra key is ignored. There is no migration, no backfill and no recomputation of stored Attempts.
5. **Reintroduction is a product decision.** Any future proficiency label needs a new ADR, a calibration story and a reason to reintroduce the concept. It must not return silently as a display convenience.
6. **History stays history.** Historical ADRs and research notes keep their band language as records of what was decided then; live documentation describes the current behaviour.

## Consequences

- **The Dashboard is a Ledger.** The chosen overview is one Function table with the Weighted Total, Attempts, Assessed and Questions ready, plus three plain lines of what needs attention. It does not chart proficiency mix or cut the scale at 60/80.
- **The scoring contract narrows.** `EvaluationResult` and the session attempt summary expose the Weighted Total only; the score explanation exposes the total, dimension points and full-marks requirement, with no next-band gap. The G2 parity oracle and the frozen Multiple Choice cases are regenerated without band fields.
- **Tests follow the contract.** Band assertions are replaced by assertions on the totals themselves; the analytics suite still pins the score histogram, Final Scores and participation counts.
- **Calibration remains open.** The Conversation instrument's "not calibrated" label is unchanged; this ADR removes one place where an uncalibrated score looked more decisive than it was.
