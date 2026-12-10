# #228 — Rubric rule metadata row

**Ticket:** design the row hierarchy; a PNG is the review artefact.
**Files:** `surface.html` · `228-rubric-rule-row-1440.png` · `228-rubric-rule-row-390.png` ·
`228-rubric-rule-row-comparison-1440.png` · `228-metadata-directions-1440.png`

## What the PNGs show

- `?view=scoring` (1440 and 390) — the Scoring tab in context: dimension weights, the
  Deliverable group and five rule blocks whose title lines carry the proposed metadata row with the
  Assessment criteria underneath. This is the same page and the same five seeded Deliverable fields
  the current build renders.
- `?view=anatomy` — today's treatment against the proposed one at the same block width.

## The problem

Today the title line carries one 12px run-on: `Scoring rule Full at target · Target 4 Weight 1`,
with the values bold. Three consequences:

1. The values shout louder than the title even though the title is the thing the author scans for.
2. The separator dots stand in for structure, so the three facts do not line up between rows: a
   Yes / No rule has no target and its weight slides left.
3. The 12px micro type and the bold values put the metadata row below the 13px helper role while the
   separate `.faint` label and `.ink` value split reads unevenly.

## Alignment correction

The Assessment criteria is indented to the title's left edge — it starts after the drag grip
(40px), not on the block's left border. The comparison's "Current" block keeps the old edge so the
difference is visible.

## Metadata directions to choose from

The current label-above-value group still reads oddly. Two bolder presentations are proposed in
`?view=directions` (PNG: `228-metadata-directions-1440.png`):

- **Direction A · the inline ledger.** One baseline at the right: `Scoring rule Full at target |
  Target 4 | Weight 1`; inline labels, bold tabular values, hairline separators. The quietest and
  most compact; the row reads as one piece of data.
- **Direction B · the metric stack.** Values first, labels underneath, sitting under a 2px ink rule
  at the right edge. More emphatic and easier to scan as a scorecard; the rule and larger numbers
  give the metadata a distinct block.

Recommendation: **A** for a calmer rule list, **B** if the metadata should be the visual anchor of
the row. Neither changes the data or the row's one-line title/metadata/buttons structure.

## Proposed treatment (revision 3)

- **The head is one row: title, metadata, buttons.** The title is at the left; the metadata is a
  compact group right-aligned beside the pencil and remove at the far right. There is no long empty
  space between the three facts and no full-width distribution.
- **Labels above values.** `Scoring rule`, `Target`, `Weight` are 12px faint labels; the values are
  13px regular ink with tabular figures. The label is a caption, not a bold value.
- **Stable placement between rows.** A Yes / No rule keeps the Target position and prints `—`
  (the rule has no target), so the group does not collapse or shift between rule shapes.
- **The row spans the block.** The title flexes to fill the bar, which is why the group sits at the
  right edge rather than stopping short of it.
- **The rubric field is reorderable.** A drag grip leads the row; drag to reorder the fields (a
  keyboard alternative on the grip is required in implementation). The group tabs and the field
  order share the app-wide drag convention.
- **The Assessment criteria uses the same full width**, beneath the head.

The Assessment criteria is aligned to the title's left edge (after the drag grip), not to the
block's left border.

**Browse defaults is removed from this Scoring tab** per the #236 review: rubric fields are now added
directly (the `+` remains), and configuration templates are the future default-selection path. The
group tabs and the editor card are otherwise untouched.

At 390px the metadata row wraps with the same label/value shape; it does
not scroll sideways.

## Why this fits the block

The Criteria is the paragraph; the metadata is the record of how the assessor will score it. Making
the metadata a quiet caption row gives the title the loudest weight and the criteria the reading
measure, and it survives the three rule shapes without special-casing.

## Open questions for the client

- The `—` in the Target column for a Yes / No rule: accept it as the absence marker, or hide the
  Target column entirely on those rows (which breaks the shared right edge)? The PNG shows the
  former.
- Whether the Weight should carry a unit (`1`) or the word for a full weight (`Full`) — the stored
  value is a number and the ticket says the weight remains correct and tabular, so the PNG prints
  the number.
