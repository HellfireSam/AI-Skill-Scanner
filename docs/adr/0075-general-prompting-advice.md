# ADR-0075: General prompting advice for employee feedback surfaces

**Status:** accepted (17 December 2026; issues #406 and #412). Amends
[ADR-0071](0071-employee-dashboard-analytics.md) (Key takeaways wording) and
[ADR-0047](0047-judge-protocol-v4.md) (the employee report no longer renders the judge's stored
commentary; the admin Session report and stored commentary are unchanged), and extends
[ADR-0066](0066-legacy-cleanup-and-classification-taxonomy.md) (the explicit field-key mapping and
Behaviour resolution now also select general prompting advice). Specs:
[Employee Assessment attempt and result](../specs/employee-assessment-attempt-and-result.md) and
[Employee dashboard analytics](../specs/employee-dashboard-analytics.md).

## Context

The employee **Assessment report**'s two coaching cards and the employee home's **Key takeaways**
used per-question wording stored by the judge: the employee-facing `overview`, the stored `tip`,
the Rubric Field label and, on the report, the Question number and title. That made the employee's
feedback read as a correction about one Question, leaked Question and Rubric Field detail, and left
seeded and historical Attempts (which store field scores but no commentary) with label-and-status
fallbacks or an empty Key takeaways card. The issuer asked for general, transferable prompting
advice on both employee surfaces while keeping the judge's stored commentary for the admin Session
report.

## Decision

1. **One code-owned advice catalogue.** `src/lib/prompting-advice.ts` owns every general prompting
   sentence pair: a strength sentence for **What you did well** / a strength takeaway and an
   imperative improvement sentence for **What to work on** / an improvement takeaway. Every entry is
   one sentence with no em-dash, and the wording is transferable practice (for example "You included
   the context in your prompts." / "Include the context in your prompts."), never a correction about
   a Question or submission.
2. **Explicit seeded-bank inventory, then Behaviour fallback.** Every Rubric Field key the seeded
   bank can emit has an explicit catalogue entry; an inventory guard test fails when a bank field is
   unmapped so no new field can silently fall back to question-specific wording. A custom or
   unclassified field resolves through `resolveFieldBehaviour` to a behaviour-level advice pair,
   with a safe general fallback when no behaviour resolves. The report and Key takeaways share the
   same resolution helper.
3. **Advice items, not field or Question items.** Each coaching card renders only its advice
   sentences: no Rubric Field label or key, no Question number, title or content, no stored
   per-question overview, no separate prompting-tip line and no met / not-met status. Repeated
   occurrences of one field across Questions and different fields that resolve to the same advice
   group into one item. Strengths stay best-first and gaps worst-first, and each card keeps its
   three-item cap.
4. **Recorded gaps stay complete for Next steps and coverage.** The model keeps every advice item
   beyond the card cap and each contributing field's behaviour. Next steps still selects courses
   from every recorded gap's behaviour, including when two fields share one advice item but map to
   different behaviours. Token Efficiency remains a dimension-level point under its existing
   threshold and behaviour with its own catalogue advice pair.
5. **Plain feedback copy, honest states.** Empty-state and coverage notes use plain feedback
   language and never name a Rubric Field, Question or met / not-met status. Missing stored
   commentary is no longer a coverage caveat: an Attempt with scored field outcomes produces advice
   from those outcomes even when it stores no commentary, while an answer-key-only or
   field-outcome-free Attempt keeps its honest empty state.
6. **Employee payload only rendered wording.** The employee client projection carries each point as
   `{ text }` only; coverage counts, field keys and behaviour tags stay internal. The admin Session
   report, the judge's stored overview/criteria/evidence/tip and the Assessment preview's report
   model are unchanged except for the shared feedback wording.
7. **Key takeaways use the same catalogue.** The employee home selects up to two strengths and two
   improvements from the latest completed Attempt that yields advice from scored field outcomes,
   using the strength wording for strengths and the improvement wording for improvements, and
   de-duplicates by advice. No takeaway is fabricated when there are no scored field outcomes.

## Alternatives rejected

- **Keep the stored judge commentary on employee surfaces and add general advice beside it.** It
  would keep Question-specific wording, field names and Question titles on the employee cards and
  leave historical Attempts with no advice.
- **Generate advice per field at judge time.** The employee surfaces would still depend on stored
  commentary, historical Attempts would remain empty, and new Questions could produce
  question-specific wording; one code-owned catalogue is reviewable and deterministic.
- **Deduplicate by Rubric Field key instead of advice.** Different fields sharing one practice would
  still repeat the same sentence, and repeated Question occurrences would not collapse by wording.
- **Drop the per-field behaviours when advice merges.** Next steps would lose a course behaviour
  when two fields share one advice item; the model keeps the contributing behaviour list.
- **Remove the judge's commentary entirely.** The admin Session report still needs the stored
  overview, criteria, evidence and tip; only the employee surfaces stop rendering them.

## Consequences

- A new seeded-bank field needs an explicit entry in `FIELD_PROMPTING_ADVICE`; the guard test fails
  otherwise. A custom field gets behaviour-level or safe general advice with no extra authoring.
- Seeded and historical Attempts with scored field outcomes now receive general coaching advice on
  both the Assessment report and Key takeaways; Attempts with no scored field outcomes keep their
  honest empty states.
- The employee report and home payloads contain only rendered advice wording; the admin Session
  report and the judge contract are unchanged.
- `test:employee-assessment-report`, `test:assessment-report-body`, `test:assessment-preview`,
  `test:employee-home` and `test:persistence` cover the catalogue inventory, de-duplication,
  ordering, caps, behaviours, payload shape and no-commentary cases.
