# #263 — Consolidated Multiple Choice workbench

**Ticket:** design the consolidated workbench; PNGs are the review artefact.
**Files:** `surface.html` · `263-mcq-workbench-1440.png` · `263-mcq-workbench-390.png` ·
`263-mcq-workbench-multi-select-1440.png` · `263-mcq-workbench-not-ready-1440.png`

## What the PNGs show

- `?view=desktop` — the whole workbench on one tab, ready and single-select, with the seeded
  `it-json-incident-extraction` Question. Desktop (1440) and narrow (390).
- `?view=multiselect` — two correct options marked; the multi-select control is on and locked, and
  the option letters fill black for both correct options.
- `?view=blocked` — not ready: one blank option text, no correct option, the ready line naming the
  blocking reason and the inline error under the option.

## Decisions in the design

1. **One tab.** Question and Scoring are one reading surface. There is no tab strip at all (a
   one-tab ARIA tab set is chrome for nothing). The page still reads as one column of section heads
   with a 2px rule each: Question design → Materials → Answer options → Why this is correct.
2. **The Validation rail is gone, replaced by a ready line.** A Multiple Choice Question has no
   asynchronous scoring pipeline, so the rail's only useful information was the readiness word and
   its reason. The page header meta now carries both: `Ready — deterministic answer key` with the
   ready marker, or `Not ready — answer key incomplete; mark at least one correct option`. No
   status is repeated elsewhere.
3. **The Scoring dimensions plate is gone.** Multiple Choice carries Output Scoring at 100 and
   nothing else, so the dimension boxes, the weight ruler and the dimension table were a control
   that could only be wrong. The type is fixed at creation and the dimension is fixed by type.
4. **Runs per evaluation is gone.** It is a repeat-count control for evaluated prompt work; on a
   deterministic answer key it changes nothing an author can see.
5. **The answer-options sub-line is gone.** The author does not need the old "Mark every option
   that is correct. The examinee's selection is scored against the key" sentence; the Correct
   checkbox and the header carry the behaviour.
6. **Options are a list, not four boxed forms.** The automatic letter is a fixed 28px square that
   fills black when the option is correct — the correct-key read is visible before reading any
   checkbox. Option text is a growing field. Remove is an icon action pinned to the row, disabled
   at two options; `Add option` stays in the section head.
7. **The multi-select control is one checkbox labelled `Enable multiple selection`**, directly
   above the options list. The old two-part "Allow examinee to select more than one" label and the
   `Off — one correct option` state line are gone. The control is checked and locked in the
   multiselect view.
8. **Materials use the conversation-question configuration card design.** Each item is a bordered
   block with a header (drag grip, `01 · text` / `02 · file`, editable title, remove) and a body
   (text or file details). There is no `Shown to examinee` control: Multiple Choice Materials are
   always shown to the Examinee. `Add item` and `Upload file or image` sit in the plate head.
9. **The rationale replaces Expected output on Multiple Choice.** The seeded Multiple Choice
   Question already authors its explanation in `desiredAnswer` ("Option B is correct because…"), and
   #266 adds a rationale the examinee sees **after** answering. Keeping both fields would give the
   author two overlapping explanations and the examinee two places to read the same thing. The
   design therefore retires the generic Expected output field for Multiple Choice and authors one
   optional **Why this is correct** field, shown after the answer. The review notes flag this as a
   behaviour change to approve; the alternative is to keep Expected output as a pre-answer worked
   example and label the rationale differently.
10. **Blank input is refused at the field.** A blank option text shows the inline error under the
    field and the ready line names the blocking reason; the statement and every option text are
    required at save and Ready (#264).

## Per the seed data

The mock uses the real seeded Question (`it-json-incident-extraction`): the statement, the four
option texts and the explanation. The second text material is a placeholder example of a file item
(no seeded Multiple Choice Question has one yet, because Materials for Multiple Choice is #265).

## Revision after the #236 review

- **Attempt policy is not on this workbench.** Per the assignment-time policy decision, attempt rules
  are configured when an Assignment is created (#242/#245), not on the Question. The consolidated
  workbench therefore has no Attempt policy section, and a Configuration template (#236) does not
  carry one either.


- **Materials and answer options can be reordered by dragging.** Both lists carry the drag grip;
  the keyboard alternative on the grip is required. The move buttons are retired.
- **The individual `Function` config is removed** from Question design. Function belongs to the
  Assignment/Examinee context, not to the Question.
- **`Shown to examinee` is removed** from the Multiple Choice Materials: they are always shown.
- **`Enable multiple selection`** replaces the old two-part label and state line.
- **The answer-options explanatory line is removed.**

## Revision after the review

- **The workbench uses the #242 vertical left panel**: a sticky section navigator (Question design,
  Materials, Answer options) with scrollspy on the same long page. This pattern is the shared
  question-config navigation.
- **Rationale is merged into Answer options.** The separate Why this is correct plate is gone; the
  rationale field sits at the bottom of Answer options as **Rationale (Optional)**.
- **The visibility helper is removed** — whether the rationale is shown is subject to the assessment
  configuration, not stated here.
- The Function config remains removed, Materials use the conversation card design, and Materials /
  options are draggable.
- **Validation is a section at the end of the page** (after Answer options), with Ready/result/replay.
  Template configuration pages use the same layout without this section.

## Open questions for the client

- The rationale replacement above.
- Confirm that the material-card header title is the only required material field and that the
  order shown is the disclosure order on the Examinee's problem screen.
- Whether the ready line belongs in the page-header meta (shown) or as a thin strip under the save
  bar. The header placement keeps it beside the type; a strip would make it a third stacked bar.
