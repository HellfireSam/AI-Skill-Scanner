# #228 — Rubric rule metadata row

**Ticket:** design the row hierarchy; a PNG is the review artefact.
**Files:** `surface.html` · `228-rubric-rule-row-1440.png` · `228-rubric-rule-row-390.png` ·
`228-rubric-rule-row-comparison-1440.png`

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

## Proposed treatment

- **Labels above values, in fixed columns.** `Scoring rule`, `Target`, `Weight` are 12px faint
  labels; the values are 13px regular ink with tabular figures. The label is a caption, not a bold
  value; the eye reads the three facts as a small definition list.
- **The columns do not move.** Scoring rule is the wide column, Target and Weight are right-aligned
  fixed widths, so every block's numbers share one right edge and one rhythm. A Yes / No rule keeps
  the Target column and prints `—` (the rule has no target), rather than collapsing the column.
- **The actions keep the top-right corner.** Pencil and remove stay 32px icon actions pinned to
  the block's top-right; at narrow widths the title takes the full first row, the actions stay
  pinned, and the metadata sits under the title in the same three columns.
- **Nothing else changes.** Title, Assessment criteria, group tabs, Browse defaults, the `+` and the
  editor card are untouched. The block is still one full-width rule block per field.

At 390px the metadata grid reduces its column gaps and keeps the same label/value shape; it does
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
