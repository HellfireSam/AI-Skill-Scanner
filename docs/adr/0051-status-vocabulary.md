# ADR-0051: The status vocabulary — Finished for time-limit Sessions and No score for an unscored Attempt

**Status:** accepted (8 December 2026; ticket #174, part of the UI-refresh wave #173–#185). Changes one enum→copy mapping in `src/lib/vocabulary.ts`; stored tokens, the API contract and every score are unchanged.

## Context

Two interface words described stored values with a meaning the product does not hold. A Session that reached its **time limit** was stored `expired` and printed **Expired**, which reads as a different terminal outcome from an explicit finish even though both end the Session and freeze the same record. A finished Conversation Attempt whose Question has no instrument is stored `unscored` and printed **Not assessed**, which reads as an assessment still awaited — but none is coming: the Question has no rubric fields, so the Attempt will never be scored. Both readings are the honest-sounding vocabulary for a state the product does not have, and both reached several surfaces through the central map.

## Decision

1. **One mapping, total over the enum.** `SESSION_STATUS_COPY` and `ATTEMPT_STATUS_COPY` in `src/lib/vocabulary.ts` stay the only enum→copy seam and stay total over every stored value.
2. **A time-limit Session reads Finished.** Stored `expired` maps to **Finished** with the same ready marker as an explicit finish. The stored token stays frozen for historical records and analytics; **Expired is retired as a current state word.**
3. **An unscored Attempt reads No score.** Stored `unscored` maps to **No score**, rendered as plain text with **no marker** — never a fabricated score, never a pending assessment. **Not assessed is retired.**
4. **No stored value changes.** There is no migration, no new enum value and no API-contract change. Analytics keep excluding no-score Attempts from score distributions, dimension averages and histograms; that rule already lived outside the copy map.
5. **Consumers inherit, then are checked.** The employee home, the chat surface's terminal rendering, the config copy, the Session register, the Question log, the report and the dashboards read the central map; the ticket that changed the map updated its own surfaces and the gates re-check the rest. The mapping is asserted against every key.
6. **No statuses reference page ships.** The vocabulary is documented in DESIGN.md §5 and exercised by the suite; there is no application route that prints the status table.

## Alternatives rejected

- **Keep "Expired" and explain it.** A word that reads as a second terminal outcome for the same record is a vocabulary fix, not a tooltip fix, and every surface would need the explanation.
- **Keep "Not assessed" with a "no instrument" explanation.** The phrase promises an assessment that will never happen; **No score** states the fact and needs no asterisk.
- **Add a new stored enum value (`timed_out`, `not_scored`).** That is a migration and an API change for a copy problem, and it would break the frozen-token contract the analytics rely on.
- **Mark No score with the grey idle marker.** A marker says the word is live state that drives a decision; a finished, permanently unscored Attempt drives none, so the word is plain text.
- **A per-surface custom string.** The whole point of the central map is that one surface cannot drift from another.

## Consequences

- The report, registers, employee home, dashboards and chat all print **Finished** and **No score**; a no-score row carries no marker.
- `test:vocabulary` asserts both retirements and the totality of both maps; `test:analytics`, `test:workspace`, `test:session-report` and the G5 journey (retargeted by #186) assert the surfacing.
- Historical records and analytics are untouched: the stored tokens are frozen and no Attempt is re-scored.
