# T-R1-263 — Multiple choice question config — vertical navigator and rationale

Round-1 review #263. Source: round-1/263-mcq-workbench/notes.md.

Imported as a **consideration** ticket: it does not enter the rework space until confirmed.

## GitHub tickets covered

This board ticket is the review home for the consolidated Multiple Choice workbench and its
follow-on work. The matching GitHub tickets are:

- **#264 Implement the consolidated Multiple Choice workbench** — implementation of this design:
  one tab, ready line instead of the Validation rail, no Scoring dimensions plate, no Runs per
  evaluation, auto A/B/C option letters, icon Remove, and required statement/option text at save
  and Ready.
- **#265 Materials for Multiple Choice, end to end** — the workbench Materials plate (conversation
  card design, always shown to the examinee, no channel control) plus the examinee Materials rail;
  the examinee-side rendering is prototyped in `T-R1-271`.
- **#266 Add an optional 'Why this is correct' rationale** — the rationale merged into Answer
  options, shown to the examinee after answering.
- **#267 Prototype the Multiple Choice multi-select toggle and settle its scoring semantics** —
  the `?view=multiselect` screen already shows the control; the remaining work on this ticket is
  the clickable prototype and the scoring-semantics decision (single-correct with negative marking,
  Ready/validation and examinee behaviour), recorded as an ADR-0041 amendment.
- **#268 Implement the Multiple Choice multi-select toggle** — implementation downstream of #267;
  the design target is this ticket's multi-select control.

The review artefact is `round-1/263-mcq-workbench/surface.html` (views `desktop`, `multiselect`,
`blocked`); source notes: `docs/review/round-1/263-mcq-workbench/notes.md`.
