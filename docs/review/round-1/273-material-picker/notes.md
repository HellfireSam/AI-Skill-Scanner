# #273 — Material picker for template insertion

**Ticket:** design the Material picker; PNGs are the review artefact.
**Depends on:** #215/#216 (landed: Material titles are identifiers and Assessment criteria offers
the same insertion interaction).
**Files:** `surface.html` ·
`273-material-picker-closed-1440.png` · `273-material-picker-open-1440.png` ·
`273-material-picker-inserted-1440.png` · `273-material-picker-criteria-1440.png` ·
`273-material-picker-empty-1440.png` · `273-material-picker-390.png`

## What the PNGs show

- `?view=prompt-closed` — the Agent tab's system prompt with the new insertion toolbar; no chip row.
- `?view=prompt-picker` — the picker open: the two Materials shared with the agent, the selected row
  and the full-material preview. This is the "picker with material titles and previews" state.
- `?view=prompt-inserted` — the identifier inserted at the caret, focus returned to the editor and
  the caret drawn after the token; the picker is closed. This is the insertion state.
- `?view=criteria-picker` — the same interaction inside the Scoring tab's **Assessment criteria**
  editor (the one shared component).
- `?view=empty` — no material is shared with the agent: **Insert material** is disabled and says
  why on the same line.
- narrow (390) — the toolbar wraps, the picker stacks list over preview.

## Decisions in the design

1. **The always-listed chip row is retired.** Above the field there is a compact insertion toolbar:
   **Insert material** (plus chevron) and **Question variables** (plus chevron). The toolbar only
   exists while an identifier can be inserted; there is no permanent row of tokens.
2. **The picker is an inline panel, not a popover or a modal.** It opens between the toolbar and
   the field, with a 2px black top rule and the same flat language as the rest of the workbench.
   This keeps the caret and the fixed copy visible while choosing, keeps the keyboard path simple,
   and avoids a floating surface in a design world with no floating panels.
3. **The list offers only insertable Materials.** It shows each title, its kind and a one-line lead;
   a Material toggled out of the agent's context is not offered. The count line reads **2 materials
   shared with the agent**, which explains the absence of the third, examinee-only Material without
   a second note.
4. **The preview shows the exact value that will be inserted**, in the same mono voice as the
   prompt editor: the title header plus the material's stored content. Hover and keyboard focus both
   open the preview, exactly as the retired chip preview did (#215/#216); a long value scrolls and
   is capped so the panel does not jump.
5. **The insertion state is the caret, not a toast.** Selecting inserts the identifier at the saved
   caret, closes the picker, returns focus to the field and leaves the caret after the token. The
   PNG draws the caret so the review can check the placement. There is no confirmation line — the
   token itself is the confirmation.
6. **The preview does not disappear from the product.** Re-opening the picker and hovering or
   focusing a row shows the full material; the preview is the picker's, not the token's. (A textarea
   cannot carry a hover target on a substring, and inventing a token-highlighting editor is out of
   scope for #274.)
7. **Reserved variables keep one explicit control.** `{{questionContext}}` and `{{materials}}` are
   not Materials and never appear in the material list; the **Question variables** control on the
   same toolbar keeps them one click away without re-introducing the chip row. This is the decision
   to approve; the alternative is putting the two variables in a footer group of the material
   picker, which makes a button labelled "Insert material" insert a variable.
8. **No insertable material is a state, not an empty dialog.** When no Material is shared with the
   agent, the button is disabled and the line beside it says **No materials are shared with the
   agent — add one on the Question tab**. The variables control remains usable.
9. **Keyboard.** The toolbar buttons are ordinary buttons; the picker rows are buttons with a
   selected state; Enter inserts and Esc closes (the footer names both). The picker preview is
   focusable and scrollable, as the chip preview is today.

## Revision after the #236 review

- **Browse defaults is removed from the Assessment criteria context's Scoring tab** (and from the
  Question config's Scoring tab) as part of the #236 configuration-templates revision. The `+` add
  field action remains; configuration selection moves to the templates portal.
- **The rubric field editor gains Description (Optional)**: the old read-only `Source` line is now
  an editable, optional Description, prefilled with the provenance
  (`Anthropic's 4D Framework · Delegation #9`). The same field appears in the template editor in
  #236. The screenshot `273-material-picker-criteria-1440.png` shows it.

## Open questions for the client

- The **Question variables** control: keep it as a separate control (shown) or fold the two
  variables into the material picker as a secondary group?
- Search inside the picker: not shown. The seeded Question has two insertable Materials; the
  library could grow, in which case a search field should be added when the list exceeds a screen.
- Whether the picker should open on the last-used material.
