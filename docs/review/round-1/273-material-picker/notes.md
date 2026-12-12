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
- narrow (390) — the picker stays floating, with the content window below the list.

## Decisions in the design

1. **The always-listed chip row is retired.** Above the field there is a compact insertion toolbar:
   **Insert material** (plus chevron) and **Question variables** (plus chevron). The toolbar only
   exists while an identifier can be inserted; there is no permanent row of tokens.
2. **The picker is a floating popover anchored to the insertion toolbar.** It overlays the editor
   and does not take layout space; opening and closing it never moves the prompt or the caret.
   It keeps the flat language (1px hairline, 2px ink top rule) and no shadow.
3. **The list offers only insertable Materials.** It shows each title, its kind and a one-line lead;
   a Material toggled out of the agent's context is not offered. The count line reads **2 materials
   shared with the agent**.
4. **Moving over a material opens a floating content window.** The picker itself stays a compact
   list; hovering or focusing a row shows the exact value that will be inserted in a second floating
   panel beside the list (below it on narrow screens). The value scrolls inside a capped panel.
5. **The insertion state is the caret, not a toast.** Selecting inserts the identifier at the saved
   caret, closes the picker, returns focus to the field and leaves the caret after the token. The
   PNG draws the caret so the review can check the placement. There is no confirmation line — the
   token itself is the confirmation.
6. **The preview does not disappear from the product.** Re-opening the picker and hovering or
   focusing a row shows the full material; the preview is the picker's, not the token's. (A textarea
   cannot carry a hover target on a substring, and inventing a token-highlighting editor is out of
   scope for #274.)
7. **One Insert control, with the two kinds grouped inside the floating window.** The toolbar has a
   single **Insert** button. Its window has a **Materials** group and a **Question variables** group
   (**Problem statement** as `{{problemStatement}}`, renamed from question context, and
   **Materials** as `{{materials}}`), each row labelled so the difference is visible before
   inserting. There is no second Question variables button. The right-hand content window renders
   the problem statement text and the full Material content the agent would see, not just the
   token.
8. **No insertable material is a state, not an empty dialog.** When no Material is shared with the
   agent, Insert still opens the window with the empty Materials group and the Question variables
   group; the line under the toolbar names the empty state.
9. **Click to insert.** There is no Enter/Esc instruction; every row in the floating window is a
   plain button, and clicking it inserts at the caret. The picker preview is still focusable and
   scrollable.

## Revision after the #236 review

- **Browse defaults is removed from the Assessment criteria context's Scoring tab** (and from the
  Question config's Scoring tab) as part of the #236 configuration-templates revision. The `+` add
  field action remains; configuration selection moves to the templates portal.
- **The rubric field editor gains Description (Optional)**: the old read-only `Source` line is now
  an editable, optional Description, prefilled with the provenance
  (`Anthropic's 4D Framework · Delegation #9`). The same field appears in the template editor in
  #236. The screenshot `273-material-picker-criteria-1440.png` shows it.

## Open questions for the client

- The group treatment inside the one Insert window (shown) — Materials first, then Question
  variables; confirm the order.
- Search inside the picker: not shown. The seeded Question has two insertable Materials; the
  library could grow, in which case a search field should be added when the list exceeds a screen.
- Whether the picker should open on the last-used material.
- The Session token limit hint is hidden behind the info tooltip (`Caps the whole Session, hidden
  reasoning included`).
- Whether the content window should follow the pointer or stay anchored beside the picker (the
  prototype anchors it beside the list).
