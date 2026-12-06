---
name: Prompting Fluency
description: A measurement instrument, not a dashboard — annotated figure plates, hairline rules and printed evidence.
colors:
  paper: "#f2f4f1"
  plate: "#fbfcfa"
  panel: "#edf0ec"
  panel-strong: "#e4e9e3"
  zebra: "#f5f7f3"
  sunk: "#e9ece8"
  ink: "#15191a"
  graphite: "#333b39"
  muted: "#59635f"
  faint: "#5d6762"
  rule: "#c9d0cb"
  rule-strong: "#98a29c"
  measure: "#1f4e79"
  measure-deep: "#143a5c"
  measure-tint: "#e4edf2"
  signal: "#b33a28"
  signal-tint: "#f6e7e2"
  ready: "#2e6b4a"
  ready-tint: "#e4ede6"
  pending: "#6e5010"
  pending-tint: "#f4ecd8"
  series-1: "#1f4e79"
  series-2: "#1f6b76"
  series-3: "#7a4e2d"
  series-4: "#59635f"
typography:
  figure:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "56px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.375
    letterSpacing: "-0.01em"
  measure:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.625
    letterSpacing: "0em"
  small:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.625
    letterSpacing: "0em"
  label:
    fontFamily: "Fragment Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0.09em"
  data:
    fontFamily: "Fragment Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.625
    letterSpacing: "0.01em"
  control:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1
rounded:
  square: "0px"
  control: "2px"
spacing:
  "1": "4px"
  "1.5": "6px"
  "2": "8px"
  "2.5": "10px"
  "3": "12px"
  "3.5": "14px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
components:
  button-primary:
    backgroundColor: "{colors.measure}"
    textColor: "#ffffff"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.measure-deep}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "36px"
  button-danger:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.signal}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "36px"
  button-danger-hover:
    backgroundColor: "{colors.signal-tint}"
    textColor: "{colors.signal}"
  button-small:
    rounded: "{rounded.control}"
    padding: "0 10px"
    height: "28px"
  input:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
  plate:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "16px 20px"
  plate-head:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    padding: "14px 16px"
  plate-foot:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.muted}"
    padding: "12px 16px"
  plate-focus:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "16px 20px"
  plate-focus-head:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    padding: "14px 16px"
  panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.square}"
    padding: "16px 20px"
  panel-head:
    backgroundColor: "{colors.panel-strong}"
    textColor: "{colors.ink}"
    padding: "14px 16px"
  panel-foot:
    backgroundColor: "{colors.panel-strong}"
    textColor: "{colors.muted}"
    padding: "12px 16px"
  group-head:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
  stamp-ready:
    backgroundColor: "{colors.ready-tint}"
    textColor: "{colors.ready}"
    typography: "{typography.label}"
    rounded: "{rounded.square}"
    padding: "2px 6px"
  stamp-neutral:
    backgroundColor: "transparent"
    textColor: "{colors.graphite}"
    typography: "{typography.label}"
    rounded: "{rounded.square}"
    padding: "2px 6px"
  measure-cell:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "16px"
  data-table-head:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    padding: "10px 12px"
  data-table-row-even:
    backgroundColor: "{colors.zebra}"
  data-table-row-hover:
    backgroundColor: "{colors.panel}"
  nav-link:
    textColor: "{colors.muted}"
    padding: "0 12px"
    height: "40px"
  nav-link-active:
    textColor: "{colors.ink}"
  section-rail:
    backgroundColor: "{colors.plate}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.square}"
    width: "196px"
  rail-anchor:
    textColor: "{colors.graphite}"
    typography: "{typography.small}"
    padding: "8px 12px"
---

# Design System: Prompting Fluency

> **Migration note (spec #63):** the Evidence Plate world described below is **retired**. Wave 1 shipped the PwC-HK-inspired world — Charis SIL serif display, Arimo Arial-metric sans, white ground and `#F5F7F8` bands, flat 1px hairlines, zero radius and shadow, `#FD5108` orange doing exactly four jobs, state as a word plus a 9px square marker, sentence case with no letter-spacing — and it is now the app-wide system in `src/app/globals.css` and `tailwind.config.ts`. Wave 2a added the focus-mode chatbot Examinee View (Variant A "case file"): no app chrome, a session header with one Preview disclosure and a Session details provenance disclosure, a 336px case-file rail (brief/Materials/Submission; a full-screen sheet on narrow screens), an independently scrolling transcript with sanitising GitHub-flavoured markdown, copy/regenerate/edit icon actions, per-message attachments and generated-deliverable cards, a collapsible activity timeline, a live working state and inline, un-numbered system messages — see the `.focus-root`/`.chat-shell`/`.rail`/`.msg`/`.md`/`.system`/`.composer` components in `globals.css`. This document is rewritten from the built world at the Wave 2b finish (spec #63); until then read the shipped tokens/classes in code as normative.

## Overview

**Creative North Star: "The Evidence Plate"**

Prompting Fluency is built as a measurement instrument, and the instrument's printed output is the interface. Every headline number is an annotated figure: a plate with a figure reference, a title that says what was measured, the plot or table itself, band cut-lines at 60 and 80, a reading block in words, and a caption carrying `n`, the function count and the provenance of the scores. The category's KPI-card grid is refused rather than restyled — a number that cannot show the evidence that produced it has no place on the page.

The material world is cool plate-white on a slightly cooler paper ground, graphite ink, and hairline rules that do the separating work that shadows do elsewhere. Corners are square everywhere a datum lives; only controls that can be pressed carry a 2px radius. Surfaces are ranked, not equal: a plate is the ordinary bright working surface, a page may promote one plate to the focal surface with a hairline-strong edge and a paper head band, and anything whose job is to support, record or explain steps down to the panel tone for its body and a darker recessed band for its head and foot. Colour is a small, employed set: one measurement blue for interaction, selection, evidence links and the 60/80 band limits; one signal red for failure, error and a missed answer; a validated green that encodes only a gate that has passed, never a series; a pending ochre that likewise only encodes band state; and four series inks — blue, teal, umber, graphite — that exist only where a function or a dimension is being categorised. Type is a technical grotesque for language and a mono for data, and the mono is never a costume — it is where keys, units, hashes and figure references actually live.

The tone is laboratory, not terminal. Standard web controls stay standard: labelled buttons, native selects, checkboxes, disclosure rows, a sticky top bar. Nothing dresses up as an IDE, and nothing celebrates. A demo viewer reads the governing fact in ten seconds — each figure is one plate, each state is a word in a stamp, each eligibility claim has a gate column beside it. On the long pages the instrument then prints its own map: a numbered "On this page" rail in the left margin says where the evidence sits, and it is navigation only. The pages also name their own zones rather than leaving grouping to whitespace: an 11px mono label closed by a hairline rule opens each group of plates — Measurement, Record, Method on the dashboard — and the 48px between groups against the 24px inside one is what makes a zone legible before a single heading is read.

**Key Characteristics:**
- Cool plate-white ground, graphite ink, 1px hairline rules; no shadows on surfaces.
- One dominant figure plate per page; the measurement strip sits beneath it, never above it.
- Surfaces are ranked: an ordinary plate, at most one focal plate per page (hairline-strong edge, paper head band), and the recessed panel that carries evidence, reference and gate.
- Page zones open with one 11px mono label on a hairline rule and separate at 48px; surfaces inside a zone sit 24px apart.
- Long registers band every even row in the zebra tint and hover to the panel-strong tone, so rows scan without vertical rules.
- Every figure carries its unit, sample size and provenance in the same plate.
- Square corners on every data surface (0px); 2px radius only on buttons, inputs, selects and textareas.
- Measurement blue and signal red for work and failure; green and ochre are band state only; blue, teal, umber and graphite carry the series.
- A numbered section rail at `xl` on the dashboard and question log, navigation-only and absent below `xl`.
- Technical grotesque for language, tabular mono for data; 11px is the functional floor.
- Every icon is a drawn SVG path — chevron, disclosure sign, completed-run check, brand mark, favicon — never a glyph character.
- Figure/table references (`Fig. 01`, `Table 01`) are real identifiers cited in page copy, not decoration.

## Colors

A cool instrument palette: a paper ground and plate surfaces a shade apart, a panel tone a step below the paper for supporting surfaces, graphite ink, two hairline strengths, one measurement blue, one signal red, four series inks, and two band-state colours that only ever encode a value. The surface ramp orders the neutrals by measured luminance — plate white (0.97), the zebra stripe (0.92), paper (0.90), panel (0.86), recessed grey (0.83) and the panel's strong band (0.80) — so the ranking is a measured ramp rather than a set of near-identical whites. The system is light-only (`color-scheme: light`); no dark variant exists in the build. Every enabled text pairing clears 4.5:1 — the faintest is faint slate on a panel's recessed head band (4.76:1), and the 11px figure reference that sits there is exactly the pairing that forced the faint tone darker; disabled controls, which are dimmed to 45%, are the only exemption.

### Primary
- **Measurement Blue** (#1f4e79): the working colour. Primary buttons, the active nav and filter underline, links and evidence links, `:focus-visible` outlines, the caret and the checked checkbox, the dashed 60/80 band cut-lines in `Fig. 01`, the "Proficient" band state, the first dimension ink in the scoring-weight bar, and the first categorical series.
- **Deep Instrument Blue** (#143a5c): the primary button's hover fill and the second dimension ink in the scoring-weight bar. It is a state and an ink, not a second brand blue.
- **Instrument Wash** (#e4edf2): selection background, focus ring fill, the "measure" stamp ground, and the tinted highlight on an active answer option.

### Secondary
- **Signal Red** (#b33a28): failure and error only — a failed validation, a validation error message, an examinee's incorrect selection, the timer's urgent clock, and the "Developing" marker in a legend. It is never used for a hover, a CTA or an accent.
- **Signal Wash** (#f6e7e2): the ground of a danger stamp or a danger note, never a page surface.

### Tertiary
- **Validated Green** (#2e6b4a): "Ready", "Pass", "Advanced", the completed step in a live run, and the Advanced segment of a proficiency-mix bar. It is band and gate state and nothing else; no chart series is drawn in it.
- **Validated Wash** (#e4ede6): the ready stamp's ground and a completed run step's fill.
- **Pending Ochre** (#6e5010): "Not ready", "Archived", the "Developing" band and a caution note. Dark enough to be read as text, not as a highlighter.
- **Ochre Wash** (#f4ecd8): the pending stamp and warning note ground.
- **Series Blue** (#1f4e79): the same ink as measurement blue, aliased as the first categorical series (Sales in the seeded data) and the first dimension ink (output) — so a function's swatch can be chosen without naming an interaction colour.
- **Series Teal** (#1f6b76): the second categorical series (Finance) and the third dimension ink (token efficiency). A cool, mid-lightness teal chosen to sit apart from both the interaction blue and the validated green.
- **Series Umber** (#7a4e2d): the third categorical series (IT) and the fourth dimension ink (time spent).
- **Series Graphite** (#59635f): the fourth categorical series (Operations) and the fifth dimension ink (execution time) — the muted slate doing double duty as an ink.

### Neutral
- **Cool Paper** (#f2f4f1): the page ground, table head fill, note fill, every mono block's ground, and the focal plate's head band. It is the instrument's paper, slightly cooler and darker than a plate.
- **Plate White** (#fbfcfa): every plate, the sticky top bar, and every input. One step lighter than paper, which is what makes a plate read as a printed sheet laid on the desk.
- **Panel Grey** (#edf0ec): the supporting surface, one tonal step below the paper ground and two below a plate — the dashboard's readiness gate and five-dimension model, both section rails, the question log's reference note, a config workbench's provenance, history and lifecycle blocks, the examinee's materials panel, the result's agent-output appendix, the employee aside, and the new-question explainer. A surface that only supports, records or explains takes this tone and recedes.
- **Recessed Panel Band** (#e4e9e3): the head and foot band of a panel, one step below the panel's own body and the darkest surface tone in the palette — the ground a panel title, a readiness stamp and a panel foot sit on. It is a band, never a page or a plate.
- **Band Tint** (#f5f7f3): the stripe on every even table row, one step under plate white and one over paper — so it darkens a plate's rows and lightens a panel's, and either way a long register or an evidence table scans by row with no vertical rules. It is a tint on the row's cells, not a surface of its own.
- **Recessed Grey** (#e9ece8): disabled input fills and the ghost button's hover — the only "sunken" control tone in the system; a panel's band is a surface step, not a control fill.
- **Graphite Ink** (#15191a): page titles, section titles, primary numerals, active navigation, and the text colour of a pressed-or-selected control.
- **Soft Graphite** (#333b39): table cell copy, note body copy, rail link text, and quiet body text inside a plate.
- **Muted Slate** (#59635f): page ledes, captions, secondary cell text, inactive navigation, and the text of the ghost button.
- **Faint Slate** (#5d6762): the smallest meta — figure references, units, placeholders, mono keys, footer lines, reading notes, group notes, and a rail link's number. Darkened from the retired #646e69 so it still clears 4.5:1 on every surface it lands on: 4.76:1 on a panel's recessed band, 5.10:1 on a panel, 5.30:1 on paper, 5.70:1 on a plate. The retired value measured 4.29:1 on the recessed band — the one pairing the new tonal step broke.
- **Hairline** (#c9d0cb): every 1px divider, an ordinary plate's or a panel's border, table rule and chart gridline.
- **Hairline Strong** (#98a29c): the focal plate's edge and the rule beneath its head band, the hairline a zone label draws, input and stamp borders, the checkbox border, the scrollbar thumb, and the dashed border of an empty state.

### Named Rules

**The One Blue, One Red Rule.** Measurement blue is the only colour interaction, selection and evidence links may use; signal red is reserved for failure, error and a missed answer. A second blue or a second red is a defect, not a variant.

**The Green Means Passed Rule.** Validated green is only ever a gate that has passed — Ready, Pass, Advanced, a completed run step, the Advanced segment of a band bar. It is never a chart series, a button, a link or a highlight; a chart's second series is teal, and teal is not a green state.

**The Colour Only Does Jobs Rule.** Green and ochre appear only as proficiency-band or gate state inside a stamp, a band bar or a completed step; blue, teal, umber and graphite appear only where a function or a dimension is being encoded — a swatch, a histogram bar, a segment of the dimension-weight bar, a row in the dimension profile. If a colour is not encoding a value, a band or a series, it is not in the system.

## Typography

**Display Font:** Schibsted Grotesk (with ui-sans-serif, system-ui, sans-serif)
**Body Font:** Schibsted Grotesk (with ui-sans-serif, system-ui, sans-serif)
**Label/Mono Font:** Fragment Mono (with ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)

**Character:** A technical grotesque with tight, slightly negative tracking at display sizes, paired with a plain mono that reads as laboratory annotation rather than code costume. Schibsted Grotesk carries everything a person says; Fragment Mono carries everything the instrument records.

Both faces are self-hosted as woff2 from `/fonts`, each with a latin and a latin-ext subset. Schibsted Grotesk is a variable face from 400 to 700; Fragment Mono ships a single 400 weight — which is why every mono label is regular weight and emphasis in mono comes from case and tracking, never from bold. Headings get `text-wrap: balance` and paragraphs `text-wrap: pretty`.

### Hierarchy
- **Figure** (500, 56px / 1, -0.035em): the one weighted-total value on the measurement certificate. Tabular numerals, with a mono `/ 100` set beside it on the baseline.
- **Headline** (600, 30px at `sm` and up, 26px on mobile / 1.1, -0.025em): the page title, one per page, in the page header above a hairline rule.
- **Title** (600, 17px / 1.375, -0.01em): plate and section titles, with a 12px muted subtitle capped at 70ch beneath.
- **Measure** (500, 30px / 1, -0.02em): a measurement strip's value, always tabular, with its unit at 11px mono and its note at 11–12px. The result certificate's dimension cells set the same value at 22px beside the cell label.
- **Body** (400, 13px / 1.625): table cells and general interface copy; ledes run at 13px with a 72ch cap, section subtitles at 12px with a 70ch cap. Field text runs at 13.5px, table primary cells at 13px, secondary and judge-evidence cells at 12px.
- **Small** (400, 12px / 1.625): notes, figure captions, reading bullets, hints, and any secondary sentence inside a plate. Captions cap at 64ch; evidence cells at 46ch.
- **Label** (400, 11px mono, uppercase, 0.09em): field labels, table heads, stamps, breadcrumbs, figure references, units, keys, rail numbers and zone labels — the zone label runs a touch wider, at 0.1em. The floor of the system.
- **Data** (400, 12px mono, 0.01em): question keys, hashes, model names, manifest paths, and preformatted evidence blocks.
- **Control** (600, 13px / 1): every button label. Small buttons drop to 12px.

### Named Rules

**The 11px Floor Rule.** No functional type in the DOM is smaller than 11px: mono labels, stamps, table heads, breadcrumbs, figure references and rail numbers sit at 11px. Body type starts at 12px and page copy at 13px. The floor applies inside SVG too — chart text is sized in viewBox units so the rendered band, tick, bin and axis labels clear 11px. The floor is absolute — a label that would need 10px is a label that is doing too much.

**The Two-Voice Rule.** Schibsted Grotesk carries language — titles, prose, buttons, values. Fragment Mono carries data — labels, keys, hashes, units, figure references, model names, timestamps. Mono is never used for a paragraph, and the grotesque never for a key.

**The Tabular Figure Rule.** Every printed number is tabular: scores, counts, weights, times, tokens and hashes share one column width, so two rows of figures can be compared straight down without jitter. Tables get `font-variant-numeric: tabular-nums` globally; individual numerals use the `tnum` utility.

## Layout

A 1440px maximum frame, a 16px page gutter on mobile and 24px at `sm`, with 28px vertical page padding on mobile and 36px at `sm`. The page opens with a page header — title, a 13px lede capped at 72ch, an optional meta row of stamps, and right-aligned actions — closed by a 1px hairline and 20px of padding.

The long pages carry a section rail. At `xl` the dashboard and the question log open a two-column frame — a 196px rail and the content column, 32px apart — and the rail is one sticky panel, held 80px below the top of the viewport, headed `ON THIS PAGE` and listing numbered anchor links: five on the dashboard (`01` Fig. 01, `02` Table 01, `03` Table 02, `04` Fig. 02, `05` Fig. 03) and two on the question log (`01` Table 01, `02` Reading the log). The rail is navigation only — no stamps, no counts, no summary plates, no second copy of a number. The config workbench retired its numbered panel when it moved to a four-tab mode strip (Question, Assessment, Agent, Validation); a config page has no rail. Below `xl` the rail is not rendered at all; the page stacks in source order and the sections keep their anchor ids. Anchored sections carry a 96px scroll margin so a jump clears the sticky bar.

Page-level composition then uses the same 12-column grid at `xl` with a 24px gap: measurement in the left eight columns and an evidence column in the right four (dashboard, config, employee). The examinee page inverts that to 5/7 — materials left, the response surface dominant right — and the new-question form runs full width as a stack of form plates with their own internal grids. Below `xl` columns stack full width in source order, measurement first.

The plate rhythm is the layout's real grammar. A plate is flush to its column, drawn with a 1px border — hairline, or hairline-strong when it is the focal plate — and divided into head, body and foot by 1px rules. Surfaces stack at a 24px gap inside a zone; zones separate at 48px, so the grouping is legible before a heading names it. Within a figure, the plot takes the full body width and the reading sits beneath it as a hairline-separated block — an 11px mono `READING` label, then a two-column list of 12px reading bullets at `sm` that stacks to one column on mobile. Tables that cannot compress get a `min-width` (680–900px) inside a horizontally scrolling wrapper rather than crushed cells; columns disappear at `sm`, `md` and `lg` in a fixed order — the least load-bearing first. Where a row cannot survive even that, it reflows instead: the question log's register becomes stacked records below `md`, the result's rubric tables become per-field records below `md`, the employee specification becomes a divided list below `sm`, and `Fig. 01` becomes a five-row band reflow below `sm`.

Zones are labelled, not inferred. A zone opens with a group head — an 11px mono uppercase label at 0.1em in muted slate, a 1px hairline-strong rule that takes the remaining width, and, when the zone needs its scope named, a 12px mono note in faint slate at the right, hidden below `sm` — set 16px above what it names. The dashboard runs three: Measurement (Fig. 01, the readiness gate, the five-cell measurement strip), Record (Table 01 Function record, Table 02 Question record, Fig. 02) and Method (Fig. 03). The question log runs Register (Table 01) and Reference (Reading the log). A question's config workbench labels each tab's zones for what they hold (Authoring on Question; Scoring, Rubric and Policy on Assessment; Harness and Limits on Agent; Test cases, Certificate and History on Validation) and keeps the execution certificate in a fixed aside as the page's one focal plate. A result labels its rubric block Rubric evidence. A label is a zone name and nothing else: it is not a heading for the plate beneath it, and it never repeats that plate's title.

The measurement strip is the layout's one deliberate rhythm break: a full-width band between hairline rules with 2-up cells on mobile and 4-up at `lg`, each cell padded 16px. The certificate's five-dimension strip runs 2-up below `lg` and 5-up at `lg`, its odd last cell spanning the row. The top bar is sticky, 56px tall at `sm`, with the navigation wrapping to its own scrolling row beneath the brand below 640px and the "synthetic demo data" note appearing only at `md`. Density is demo-scale: roughly 28–36px of page padding, 12–20px inside a plate, 10–14px in a table row — tight enough to read from a distance when screen-shared, open enough to take in at a glance.

### Named Rules

**The Figure-First Rule.** Every page is built around one dominant plate — `Fig. 01` on the dashboard, `Table 01` on the question log, `Form 01` on a question's configuration — and everything else is subordinate to it. A page whose first element is a grid of equal boxes has no thesis.

**The Evidence Column Rule.** A page that splits at `xl` gives the measurement the eight columns and gives the four to evidence — readiness gate, execution certificate, reading notes — answering "what proves this number?". It never holds a second measurement of equal rank; the examinee page is the one inversion, 5/7, because there the materials are the evidence and the response surface must dominate.

**The Rail Is Navigation Rule.** The section rail holds numbered anchors and nothing else — no stamps, no counts, no miniature figures, no summary plates. It exists to say where the evidence sits, so a rail that starts reporting numbers is a second dashboard growing in the margin. Below `xl` it disappears rather than compressing.

**The Labelled Zone Rule.** Every zone carries exactly one label — 11px mono uppercase on a hairline rule that runs to its column's edge — and the label names the zone, never the plate. It is a section mark beside the headings, not a kicker stacked above the heading that already names the thing. Zones separate at 48px and the surfaces inside a zone at 24px. A group head on a single plate is noise; a zone without one is an unmarked region.

## Elevation & Depth

The system is flat. Depth is tonal and drawn, not cast: a cool paper ground, and three surface roles ranked by tone and edge. An ordinary plate is plate white inside a 1px hairline. The focal plate is the same white body drawn with a hairline-strong edge and a `--paper` head band, which makes it the strongest-edged object on the page's brightest surface tone — a plain plate has the same white body but a hairline edge and no head band. A panel sits a step below the paper ground: a panel-grey body inside the light hairline, with its head and foot on panel-strong, the darkest surface tone in the palette — so a panel's edge stays quiet while its bands visibly recess. Recessed grey remains for state alone: disabled fills and the ghost hover. A plate sits on the paper because its ground is lighter and its border is visible, not because it floats. Focus is an outline, not a glow: a 2px measurement-blue ring offset 2px, plus a 2px wash ring on inputs. The rail is flush with the page: no shadow, no sticky backdrop, and the panel tone, so it reads as navigation rather than as a figure.

Exactly one shadow exists as a token — the popover shadow — and no shipped surface currently casts it. It is reserved for a true overlay layer above the page; it is never used to lift a plate, a table, a stamp, a button or the rail.

### Shadow Vocabulary
- **Popover** (`box-shadow: 0 10px 24px rgba(21, 25, 26, 0.14), 0 1px 2px rgba(21, 25, 26, 0.08)`): the single declared elevation, for a floating layer over the page. Offset and soft blur, ink-tinted rather than black.

### Named Rules

**The One Focal Surface Rule.** A page promotes at most one surface to the focal treatment — plate-white body, hairline-strong edge, paper head band — and never two in the same zone. In the build that is the dashboard's `Fig. 01`, a question's execution certificate, the examinee's response surface, a result's measurement certificate and the new-question commit bar and the question log's register. Focal is a treatment, not a size: on a config workbench the active tab's form still owns the most area, and the execution certificate in the fixed aside carries the edge because it is the claim that settles the page, in every tab. Two focal surfaces are two theses, and the reader has to choose between them.

**The Receding Evidence Rule.** A surface whose job is to support, explain, record or gate takes the panel tone, never the focal one: the readiness gate, both section rails, the method and model plate, the question log's reference note, a config workbench's provenance, history and lifecycle blocks, the materials panel, the agent-output appendix and the employee aside. Evidence recedes one step; it never competes with the figure it proves.

**The Flat-Plate Rule.** Surfaces are flat at rest. Depth comes from the paper, plate, panel and sunk tonal steps and 1px hairlines; the only shadow token belongs to overlays above the page. A shadowed or lifted plate is a card and is not this system.

## Shapes

The form language is ruled paper: rectangles on a hairline grid, corners square wherever a datum lives. Plates, tables, chart bars, swatches, stamps, status marks, checkboxes, band bars, progress bars, the answer-letter box and the brand mark all sit at 0px radius. The only radius in the system is the 2px on buttons, inputs, selects and textareas — the pressable affordance, and the only place a curve is allowed to appear.

Borders come in three weights of intent: a 1px hairline for every separator and for an ordinary plate's or a panel's edge, a stronger 1px for the one focal plate's edge, inputs, stamps and the dashed border of an empty state, and a 2px coloured underline for an active tab or nav item, inset 8px from the item's edges. There are no pills, no circles, no clipped corners, no rounded avatars. Progress and proportion are drawn as flat square-ended bars inside a 1px frame, with 6px square status marks rather than dots. Even the scrollbar is squared: a 10px track with a hairline-strong thumb inside a 3px paper border, no rounding.

Every mark is drawn rather than typed. The select chevron is a 10×6 SVG path (1.4px stroke), the disclosure sign a 10×10 path that becomes a horizontal rule when open (1.2px), the completed-run check a 12×12 path (1.8px), the status mark a 6px square, and the brand a 24-unit square frame with an L rule and two tick pairs (1.5px, `currentColor`). The same brand geometry is the favicon (`src/app/icon.svg`, inked #15191a). No icon font, no glyph character and no raster asset stands in for a mark.

### Named Rules

**The Square Data Surface Rule.** Plates, tables, chart bars, swatches, stamps, status marks, checkboxes, bars and the rail are square (0px radius). A radius on a data surface reads as decoration and is refused.

**The 2px Pressable Rule.** Only controls that can be pressed — buttons, inputs, selects, textareas — carry a radius (2px). The radius is the affordance; it never appears on anything a figure lives on.

**The Drawn Mark Rule.** Icons are drawn SVG paths at 10–24px with 1.2–1.8px strokes, stroked in `currentColor` so they inherit the text colour of their context. A glyph character or an icon font standing in for a mark is a defect, not a shortcut.

## Components

### Buttons
- **Shape:** square-ish and pressed-feeling — 2px radius, 1px border, 36px tall, 14px horizontal padding, 13px semibold label, 150ms colour transition.
- **Primary:** measurement blue fill, white label, blue border; hover deepens the fill and border to deep instrument blue. This is the page's one strong action ("New question", "Open examinee view", "Run pipeline validation", "Save changes").
- **Secondary:** plate fill, ink label, hairline-strong border; hover darkens the border to ink and the fill to paper. Used for the second action in a pair.
- **Ghost:** transparent, muted label, no border; hover fills with recessed grey and darkens the label. Declared for dense toolbars; no shipped surface uses it yet.
- **Danger:** plate fill, signal-red label and border; hover fills with signal wash. Destructive actions only ("Remove", "Delete permanently").
- **Small:** 28px tall, 10px padding, 12px label, same 2px radius — the table-row action size ("Config", "Preview", "Remove").
- **Disabled:** 45% opacity and `cursor: not-allowed`, never a new colour. A link rendered as a disabled preview button keeps the secondary treatment with 40% opacity.

### Stamps
- **Style:** an 11px mono, uppercase, 0.07em label with a 1px border, 2px/6px padding, square corners, and a tinted ground where state applies. `Ready` = validated green on validated wash with a 6px square status mark; `Not ready` = ochre on ochre wash; `danger` = signal red on signal wash; `measure` = blue on instrument wash; `neutral` = graphite on transparent with a hairline-strong border.
- **State:** a stamp always prints its word. There is no dot-only or colour-only status anywhere in the interface; the square status mark inside the readiness stamp is an addition to the word, never a substitute. Counts that ride in a stamp ("4 shown", "sum 100%", "3 of 4 ready") are words too, not badges.

### Plates (the container)
- **Corner Style:** square (0px), flush to its grid column.
- **Surface roles:** three roles share one geometry. The ordinary plate is the bright working surface. The focal plate (`.plate-focus`) is the page's one focal surface — the same plate-white body, a hairline-strong edge, and a head band on `--paper` with a hairline-strong rule beneath it. The panel (`.panel`) is the supporting surface — a panel-grey body, a light hairline edge, and head and foot bands on panel-strong.
- **Which role:** the focal role goes to the surface that carries the page's claim or the act that settles it; the panel role to anything that supports, records, explains or gates another surface; an ordinary plate to everything else — a middle-rank figure, a register, a form.
- **Background:** an ordinary plate is plate white on the paper ground; the focal plate is the same white body under a paper head band; a panel is panel grey with bands one step darker than its own body.
- **Shadow Strategy:** none — see Elevation & Depth. Depth is the tonal step and the border.
- **Border:** 1px hairline on all sides of an ordinary plate or a panel, with 1px rules between head, body and foot. The focal plate swaps its edge and its head rule to hairline-strong.
- **Internal Padding:** head 14px vertical and 16–20px horizontal; body 16–20px; foot 12px vertical and 16–20px horizontal. The head holds a figure reference, title, subtitle and an aside (legend, stamp or action); the foot holds a caption and a quiet link.
- **Figure header:** an 11px mono uppercase reference (`FIG. 01`, `TABLE 01`, `FORM 01`, `RESULT`, `APPENDIX`, `SPECIFICATION`) 4px above a 17px title, a 12px subtitle beneath, and the legend or stamp pushed to the right.

### Inputs / Fields
- **Style:** plate fill, hairline-strong 1px border, 2px radius, 8px/10px padding, 13.5px text, placeholder in faint slate. Labels are 11px mono uppercase above the field with 6px of space; hints are 12px faint below. Selects are native with an appearance reset and a drawn chevron (a 10×6 SVG with a muted stroke), 32px right padding.
- **Focus:** border shifts to measurement blue plus a 2px instrument-wash ring, with the outline removed — the only place a border changes colour for state.
- **Error / Disabled:** errors are carried by a note inside the plate — a signal-red 1px border on a signal wash with an 11px mono title — or, for a single field rule, an 11px signal-red sentence beneath the table. The field's own border is never recoloured to red. Disabled fields take a recessed grey fill and faint text with `cursor-not-allowed`.
- **Checkboxes:** square, 14px, hairline-strong border, measurement-blue checked fill.
- **Auto-grow field:** the judge instruction on a rubric field is a single-row textarea that measures its own `scrollHeight` on every input and sets its height to it, so the prose is readable in full at every viewport and no inner scrollbar appears. It starts at a 44px minimum, keeps the 2px radius, hairline-strong border, plate fill and 13.5px text, and disables the resize handle — the content, not the pointer, sets the height. It is used in both the config workbench and the new-question form.
- **Prose fields:** the problem statement and the worked example stay fixed-height with a vertical resize handle and a minimum height (200px and 120px on the config workbench, 180px and 100px on the new-question form); they are not auto-grown.

### Navigation
- **Style:** a sticky plate-white top bar, 56px tall at `sm`, closed by a 1px hairline. Brand mark is a 24px drawn SVG (1.5px square frame, L rule, two tick pairs); the wordmark is 15px semibold at -0.01em; the section word ("Admin", "Employee") is 11px mono uppercase at 0.09em. Links are 13px medium, 40px tall (full height at `sm`), muted and turning ink on hover.
- **Active:** ink label plus a 2px measurement-blue underline inset 8px from each edge. `aria-current="page"` is the state, not a class handed out by hand.
- **Mobile:** the nav takes full width beneath the brand on its own row, hairline-separated, horizontally scrollable, while the meta stamp stays right; the section word is hidden below `sm`. Page actions stay in the page header rather than moving into the bar. A "Soon" tag is an 11px mono bordered label.
- **Favicon:** the same brand geometry as `src/app/icon.svg`, so the tab and the bar carry one mark.

### Section Rail

The instrument's table of contents: a 196px panel, sticky 80px below the top of the viewport on the dashboard and question log, opened by an 11px mono uppercase `ON THIS PAGE` head closed by a hairline and continued by a column of numbered anchor links divided by hairlines. A link is 12px graphite with its number at 11px mono faint on the right, padded 8px by 12px, and hover fills the row with paper. The dashboard and question log place it in the left frame column at `xl`. The config workbench retired its numbered panel in favour of a four-tab mode strip (see Config Workbench); a config page has no rail. The rail takes the panel tone in every position, so a navigation object never reads as a figure. It is navigation only, and it is not rendered below `xl`.

### Config Workbench (mode strip)

A config page opens with a four-tab mode strip beneath the page header: `Question`, `Assessment`, `Agent`, `Validation`, set in 11px mono uppercase at 0.09em, 40px tall, hairline-divided, with the active tab carrying the same 2px measurement-blue underline as the top bar (`aria-selected`). It is a standard tablist — arrow-key navigable, not a section rail — and renders below `xl` as a horizontally scrollable row. The active tab's form is an ordinary plate. At `xl` a fixed aside holds the readiness gate, the Reference Score with its drift note, the execution certificate (the page's one focal plate) and the configuration version with its actor; below `xl` the aside becomes a disclosure above the active tab's content. Tabs are filtered by question type: Open-Ended Prompt has no Agent prompt editor, Multiple Choice Selection has no Agent or Validation-content tabs.

### Zone Labels

Each zone opens with a group head: an 11px mono uppercase label at 0.1em in muted slate, a 1px hairline-strong rule that takes the remaining width, and an optional 12px mono note at 0.02em in faint slate pinned right. The head sits 16px above the first surface of its zone and draws no rule above itself — the rule it carries is the only line. Notes are hidden below `sm`, so a zone is labelled by the word alone on a phone. Labels are zone names (`Measurement`, `Record`, `Method`, `Register`, `Reference`, `Authoring`, `Evidence`, `Developer-owned`, `Lifecycle`, `Rubric evidence`), never a heading for the plate beneath them: the plate's figure reference and 17px title do that job. The label is a section mark on a rule, not a kicker stacked over a headline — the label names a region, the heading names an object, and the two never swap jobs.

### Measurement Strip

The system's signature figure element. A full-width band between hairlines, 2-up on mobile and 4-up at `lg` on the dashboard, each cell carrying an 11px mono uppercase label, a 30px tabular value on the baseline, an optional 11px mono unit (`/ 100`), and a note or band stamp beneath. The certificate's five-dimension strip uses a 5-up variant — 2-up below `lg`, the odd last cell spanning the row — and sets each dimension's value at 22px beside its label over a 6px band-coloured bar and a `weight 35% · 4 fields · weights sum to 4` basis line at 11px mono; a 2-up variant covers a result with only two applicable dimensions. Cells are square, bordered by hairlines only, with no fill difference from the plate. This is where the refused KPI grid went: identical numbers, re-set as instrument readouts with their context attached.

### Data Tables

Hairline-bordered rows, no vertical rules. The head is 11px mono uppercase in muted slate on a paper fill with a 1px rule above and below; body cells are 13px in soft graphite with 12px vertical padding and a 100ms colour-only transition. Rows are banded: every even row puts the zebra tint (#f5f7f3) on its cells, so a long register or evidence table scans by row without gaining a vertical rule, and hover moves any row's cells — striped or not — to the panel tone (#edf0ec). The stripe is a tint, not a border: no row draws an extra line. Numeric cells are right-aligned and tabular, with the number in ink and its band or weight beside it at 11px mono. A table that cannot compress scrolls horizontally inside its plate rather than collapsing; below `md` the question log's register reflows into one stacked record per question (title, readiness stamp, type mark, function, key, reason, then `attempts · average · band` beside the actions), and the result's rubric tables (Table 03 / 04) reflow into per-field records with a two-up Target / Judged pair and the judge evidence beneath a hairline.

### The Awaiting-Assessment Split (dashboard)

The pilot dashboard measures two kinds of finished work without ever mixing them. The measurement strip runs five cells at `lg` (the `measure-strip-5` variant): attempts analysed, **awaiting assessment**, average weighted total, employees assessed and ready questions. The awaiting cell is a count with no band stamp, because a Conversation Attempt is unscored by design; its note says so in 11px mono. `Table 01` adds an `Awaiting` column and an `Avg final score` column beside the scored attempt count, and its plate foot prints the scored total, the Function count and the awaiting total together. `Table 02 Question record` is the same table grammar per Question: title over type and key, attempts / scored / awaiting counts, the derived average Final Score, a `BandMiniBar` over the derived Final Score bands, and recorded Agent Under Test tokens at 11px mono tabular. The Question record includes a Question with zero Attempts (the not-ready one), prints `unscored` rather than a band for a Conversation Question, and its foot states that Preview Sessions are excluded from every analytic and that token usage counts examinee Sessions (including abandoned work) but never Preview Sessions. No colour is added: awaiting assessment uses the existing pending ochre stamp where a state word is needed and plain graphite figures everywhere else.

### The Figure Plate (histogram)

`Fig. 01` is the canonical composition: a viewBox-based SVG (820×320 units) inside a plate, band labels across the top margin, dashed 60/80 cut-lines through the plot, hairline y-gridlines and mono tick labels, grouped 20-point bars in the series inks (alternating bars carrying a plate-stripe hatch for texture at print weight), a `WEIGHTED TOTAL` / `ATTEMPTS` axis pair in 0.08em mono, and `n=` beneath each bin. The plate is the dashboard's focal surface — hairline-strong edge and a paper head band — so the figure is the strongest-edged object on the page's brightest ground. SVG text is sized in viewBox units so it renders above the floor: 12px band labels at 0.05em, 12px tick labels, 13px bin labels, 12px `n=`, 11px cut-limit numbers and 11px axis labels. Beneath the plot a hairline and an 11px `READING` label open the reading block, whose 12px bullets run two-up at `sm`. The plate foot carries the caption with `n`, the function count, the band limits and the provenance.

Below `sm` the figure is not scaled down — it is re-drawn as `HistogramBands`: five stacked rows, one per 20-point band, each with its band label and `n` at 11px mono above a 14px proportion bar divided into the series inks, closed by a mono note that bars are scaled to the busiest band and that the limits are 60 / 80. `Fig. 02` reflows the same way, from a dimension matrix table at `md` and up to one stacked block per function, each dimension a labelled 6px bar with the 60/80 marks drawn inside it.

### The Readiness Gate

A list panel used beside a measurement: each row is a question title as a quiet strong link, a readiness stamp on the right, and the function name in 11px mono with the blocking reason in 12px muted beneath. Rows divide by hairlines; the head carries an `x of y ready` stamp; the foot carries a link and a margin note. Complete as a single object, so a viewer can answer "what can be taken?" without leaving the page. It recedes rather than competes: the gate is evidence beside the figure, so it takes the recessed head and foot and never the focal edge.

### The Execution Certificate

On a question's config workbench the execution certificate prints its state in the head, its reason in 12px body, its issued timestamp and truncated harness and configuration hashes in a key/value list (11px mono keys over 12.5px values, hairline-divided), then per-Test-Case disclosure rows carrying the Reference Answer's score and a drift note against the previous run at the same configuration. It prints no pass/fail stamp for the reference score: a low score is a signal, not a gate; a missing judgement or an execution error is the failure state. It is the page's one focal surface — hairline-strong edge, head band on paper — because it is the claim that settles the page, and it stays fixed in the aside while the tabs change.

### The Not-Found Record

`src/app/not-found.tsx` is styled as one more record page, not an error screen: the standard shell and top bar with a `Not found` stamp in the bar, a page header titled `No such record` over a 13px lede naming the two likely causes, a primary action into the question log and a secondary back to the dashboard, and a footer that repeats `404 · no such record`. No illustration, no centred hero, no oversized numeral, no apology copy.

### Browser Surfaces

The parts not drawn still carry the design: text selection is instrument wash with ink text; the caret and `accent-color` are measurement blue; scrollbars are a 10px track with a hairline-strong thumb in a 3px paper border, squared; `:focus-visible` is a 2px measurement-blue outline offset 2px; link underlines sit 3px off the baseline and use a 35% measure decoration that goes solid on hover; placeholders are faint slate at full opacity.

### Motion

One authored moment for measurement: `.measure-sweep` runs a 2px blue bar left-to-right (scaleX 0.04 → 1, transform-origin left) on 2.4s `cubic-bezier(0.16, 1, 0.3, 1)` for as long as a validation or evaluation is actually running — the plate shows work being done, not a spinner. A `.pulse-mark` 6px square breathes at opacity 0.25 → 1 over 1.4s while a run is live. `.mark-in` is the stylesheet's only entrance animation (180ms, opacity plus a 2px drop) and is not yet wired to a surface: it is the reserved arrival for a result, not a section reveal. All state transitions are 100–150ms colour-only; everything is flattened to 0.01ms under `prefers-reduced-motion`.

### Named Rules

**The Evidence-First Rule.** A figure never ships alone. Wherever a score is printed, its unit (`/ 100`), its sample size (`n = 58 attempts`) and its provenance (`seeded fixture scores computed by the live engine`) sit in the same plate — in the caption, the measurement cell's note, or the figure's reading block.

**The No-Card Rule.** The container is a plate: flush to its grid column, hairline-bordered, square, with a head that names a figure and a body that holds the evidence. Its siblings are the same geometry a treatment apart — a panel that recedes for evidence, and the focal plate that carries the page's claim. It is not a rounded, shadowed card, and never one of four equal cards in a row — the KPI grid is refused.

**The State Is a Stamp Rule.** State is a bordered stamp that prints its word — Ready, Not ready, Pass, Fail, Archived, Preview · not recorded — with a tinted ground and a 6px square mark for readiness. Colour never carries the state alone.

## Conversation Surface (interaction model)

**Status:** built in Phase 3 as `src/components/examinee/ConversationRunner.tsx` over the pure reducer `src/lib/conversation-transcript.ts` (unit-tested by `npm run test:transcript`). The Submission plate is built (#19) as `src/components/examinee/SubmissionPanel.tsx` over the shared `src/lib/submission-draft.ts` rules (unit-tested by `npm run test:submission`): it sits beneath the transcript as the page's focal plate, with text and attachment revisions recorded as Events, remove/replace before finish, a blocked Finish action carrying its 11px reason, and a read-only stored-Submission view after the Session closes. The transcript, composer, branch controls, timer, Standard-harness stamp and guardrail limit messages are implemented here. The surface inherits every rule above; it adds no new colour, type or elevation.

**Read this as a record, not a messenger.** A Conversation is a sequence of Turns in a Session, and the transcript is evidence of how the examinee worked — so it is printed as plate records, not as chat bubbles. No avatars, no rounded message cards, no shadows, no typing dots; state is a stamp and work-in-progress is the existing `.measure-sweep`, not a spinner.

- **Session header:** Question title, the `Standard harness · v1` stamp (the fairness claim, visible), model id in 11px mono, and a measurement strip carrying the countdown timer and `TURN 3 · 20 MAX`. The header is the plate head, not a hero band.
- **Transcript:** one record per Turn, hairline-divided, square. Each record opens with an 11px mono zone label naming the speaker (`EXAMINEE`, `AGENT`, or a skill/tool name), then the body at 12.5–13px. Agent tool calls and Artifacts print as indented mono evidence rows with their own hairlines; a generated Artifact is a row with a drawn mark, filename, size and a download link, never a card.
- **Branch controls:** small mono links at the record's foot — `Edit`, `Regenerate`, and `Current path` when the Session has branched — plus a `BRANCH` stamp on records whose subtree is inactive (inactive records are not shown in the pilot; the tree lives in the event log). Focus returns to the edited record's field after a branch action.
- **Composer:** `AutoGrowTextarea` over a hairline rule, with an attachment control (chip row above the field, 2px inputs, file states as stamps: `UPLOADING`, `SCANNED`, `REJECTED`), a `chars · ≈tokens` measure at 11px mono, and one primary button. Enter sends, Shift+Enter newlines; the composer disables while a Turn streams.
- **Streaming:** the active Turn's record carries the `.measure-sweep` under its head for the duration of the stream; token text arrives in place. No separate "AI is typing" component.
- **Submission:** a focal plate beneath the transcript (the page's one focal surface), titled `Submission`, containing a text field, an attachment row (same chip grammar as the composer), a hairline list of what will be submitted, and the `Finish & submit` primary action. It is not a modal, not a drawer and not a second page. Until it has text or one accepted file the action is disabled with an 11px reason beneath it.
- **Scoring / assessment states:** Open-Ended Prompt result states use the existing `.measure-sweep` plus a `SCORING` stamp and the staged rows; when the score lands, the result plate replaces the state in place. A Conversation Attempt ends with the `AWAITING ASSESSMENT` stamp and the evidence view — never a score, weight or band.
- **Materials rail:** the Question's materials in the evidence-column treatment. At `xl` it sits left of the transcript at 4/8; below `xl` it collapses into a disclosure above the transcript. It is reference, never a second focal surface.
- **Small screens:** single column — header, materials disclosure, transcript, sticky composer above the safe area, Submission plate after the transcript. Never shrink the transcript into fixed-height panes.

## Evidence Plate (read-only record)

**Status:** built in Phase 3 (#22) as the server-rendered `src/components/evidence/EvidencePlate.tsx`, fed by the evidence read model in `src/lib/engine/evidence.ts` (`getSessionEvidence`). The admin register is `src/app/admin/questions/[key]/evidence/page.tsx`; the shared read-only record is `src/app/evidence/[sessionId]/page.tsx`, reachable by an admin for the Organization's Attempts and Preview Sessions and by an employee for their own examinee Attempts — the Employee home lists the employee's own Attempts and links here, and the route enforces own-record access; the Employee workspace (#24) adds the Ready Question list and taking/resuming Sessions (see below). `npm run test:evidence` covers the read model, Preview derivation, register separation and read authorisation. The plate adds no new colour, type or elevation — it is the same instrument printed as a record.

**The record is the page.** An Evidence Plate never offers an action, a control or a form: it prints what the engine froze and nothing else. It is not a results screen and it never recalculates a score. The page shell is the ordinary top bar, a breadcrumb back to the register (admin) or Employee home (employee), the standard page header with type, stored status and `Preview · not an Attempt` stamps, and one back action. Readiness is omitted because the plate records a historical Attempt, not a current gate; the stored status appears in both the header and the provenance head. The page's claim is the record itself, so there is exactly one focal surface: the active-path transcript for a Conversation, or the measurement certificate for a scored Attempt.

- **Provenance recedes.** The provenance block is a panel, not a plate: Question title over its key, Function and type, examinee (or `Not attributed — Preview Session`), Session id, started/finished timestamps, Harness Profile version, config hash, material hash, provider model id, Attempt id/status and the snapshot Attempt Policy. Hashes print in 11px mono with the full value in the title attribute; a missing model call prints `— (no model call)` rather than inventing one. The head carries the status and preview stamps; the foot repeats that a Preview Session is stored but never an Attempt.
- **Conversation evidence.** A four-cell measurement strip (active Turns, displaced Turns, session tokens, guardrail verdicts) sits beneath provenance, then the focal `Table 01 Active path`: one hairline-divided record per Turn, each opening with an 11px mono `EXAMINEE` label, the input at 13px, then an `AGENT` block with the reply and an evidence line carrying tokens, latency and model id. Tool calls print as indented mono `TOOL · name` rows with an explicit `None recorded in the pilot` line; per-Turn Artifacts print as filename/mime/size rows with signed download links. The plate foot names the displaced Turn ids and states they stay in the Event log outside the assessed path. A `Table 02 Guardrail verdicts` plate (rule, outcome stamp, reason) sits beside the read-only Submission plate at `xl` 7/5; `ALLOW` is a neutral stamp, `WARN`/`THROTTLE` pending, `BLOCK` signal red. The Submission plate prints the stored text and its attachments with signed downloads, and separates any other Session Artifacts beneath a hairline.
- **Scored evidence.** A scored Attempt (Multiple Choice Selection or Open-Ended Prompt) prints the same provenance panel, then reuses the measurement certificate: dimension strip, answer-key detail for Multiple Choice or both rubric-field tables for Open-Ended, the agent-output appendix and warnings. Every figure points back to the stored EvaluationResult; the subtitle says the result is the stored record that produced the score.
- **Previews are flagged, not disguised.** A Preview Session reuses the identical plate with `Preview · not an Attempt` in the provenance head and the page header. A scored Preview keeps its result but the register labels it `preview score · not an Attempt`; a Conversation Preview has no score, weight or band and derives its evidence from the Session projection because it never created an Attempt.
- **The register separates the two record kinds.** `Table 01 Employee Attempts` carries employee, outcome (score plus band, or `AWAITING ASSESSMENT`), Attempt id, finished time and an Evidence action; `Table 02 Previews, not Attempts` sits in a separate zone with its own `PREVIEW · NOT RECORDED AS AN ATTEMPT` stamp, origins, result wording, status and finished time. Empty states state what must happen for a row to appear. Abandoned Sessions never appear because they have no frozen evidence; employees see only their own examinee Attempts, and a Preview Session is admin-only.

## Employee Workspace (surface)

**Status:** built in Phase 3 (#24) as the server-rendered Employee home `src/app/employee/page.tsx` over the read model `src/lib/employee-workspace.ts`, with the take surface at `src/app/employee/questions/[key]/page.tsx` rendering the same `ExamineeRunner`/`ConversationRunner` an admin previews (now with resume support). The staff-facing part of the Evidence Plate (above) is unchanged; the Employee home is the employee's door to it. `npm run test:workspace` covers the read model, the Ready-only list, attempt counts/remaining, start/resume, the HTTP journey and the expiry rules. The surface adds no new colour, type or elevation.

**The list is the page; the task is elsewhere.** The Employee home answers "what may I take, and where am I?" — it is a register, not a dashboard and not a task surface. The take itself is the shared Examinee View, so there is no second design language for employees.

- **Two plates, in priority order.** `Table 01 Ready Questions` is the focal plate: Question (title over key, with `SESSION IN PROGRESS`, `RESUME ONLY` (its Question is being revalidated but the live Session must still be finishable) and `AWAITING ASSESSMENT` stamps where they apply), Type, Attempts as `used of max` with a `remaining` measure, Final Score (score plus band, or `AWAITING ASSESSMENT`, or `—`), and one action — `Start` when attempts remain, `Resume` when a Session is live, otherwise a mono `ATTEMPT LIMIT REACHED`. `Table 02 Your Attempts` reuses the evidence-register grammar: Question, Type, Outcome (score plus band, or `AWAITING ASSESSMENT`), Finished, Evidence action. Not-Ready and archived Questions are simply absent; the admin owns the reason.
- **The gate is explained, not enforced by hiding only.** A direct link to a Not-Ready Question or a spent Question renders an unavailable plate that names the state in plain language and offers one action, `Back to Ready Questions` — never a developer-owned readiness string and never another Function's Question.
- **The take keeps the Examinee View's identity.** The page header carries the type mark, `ATTEMPT n OF m`, attempts left and the minute limit; a resumed Session says `RESUMING SESSION` and explains that the transcript and Event stream continue from the last Event. The runner's finished state links to the read-only evidence and back to the assessments, and only a Preview is labelled as never becoming an Attempt.
- **Attempt arithmetic is stated plainly.** A Conversation Attempt prints `AWAITING ASSESSMENT` wherever a score would go; a scored Attempt prints its derived Final Score and band. The supporting panel states the three rules a Session obeys — one live Session per Question, real time limits (zero Turns abandoned without consuming an attempt; Turns becoming an Attempt), and caps that explain themselves — because those are the platform's promises, not implementation notes.

## Do's and Don'ts

### Do:
- **Do** print the unit, the sample size and the provenance in the same plate as every score (the Evidence-First Rule).
- **Do** build each page around one dominant annotated plate and demote the rest to a measurement strip or an evidence column (the Figure-First Rule).
- **Do** promote at most one surface per page to the focal treatment — hairline-strong edge, paper head band — and let everything that supports, records or gates it take the panel tone (the One Focal Surface Rule and the Receding Evidence Rule).
- **Do** open each zone with one 11px mono label on a hairline rule, separate zones at 48px and the surfaces inside a zone at 24px, and keep the label a zone name rather than a kicker over the plate heading (the Labelled Zone Rule).
- **Do** band every even table row with the zebra tint and hover rows to the panel tone, so a long register scans by row without vertical rules.
- **Do** reference plates by number (`Fig. 01`, `Table 02`) and cite those numbers in the page's own copy when a filter or a reading applies to them.
- **Do** open a long page with a numbered rail at `xl` — navigation only, no summary plates — and drop it entirely below `xl` (the Rail Is Navigation Rule).
- **Do** keep every data surface square (0px) and reserve 2px for buttons, inputs, selects and textareas (the Square Data Surface Rule and the 2px Pressable Rule).
- **Do** set labels, table heads, stamps, figure references and units in 11px mono uppercase at 0.09em, and keep body copy at 12px or larger (the 11px Floor Rule).
- **Do** let a prose field grow to its content instead of clipping it into a fixed row — the judge instruction is a single-row field that measures itself.
- **Do** make state a word in a stamp with a tinted ground, and use the square status mark only as an addition to that word.
- **Do** use measurement blue for interaction, selection, evidence links and band cut-lines, and signal red strictly for failure (the One Blue, One Red Rule).
- **Do** draw every mark as an SVG path — chevron, disclosure sign, completed-run check, brand, favicon — instead of typing a glyph (the Drawn Mark Rule).
- **Do** reflow a figure on a phone instead of shrinking it: stacked band rows for the histogram, per-function dimension rows, per-field records for the tables.
- **Do** theme the browser surfaces — selection, caret, scrollbar, focus ring, underline offset, placeholders — from the palette.
- **Do** keep controls standard: labelled buttons, native selects and checkboxes, disclosure rows, a sticky top bar.
- **Do** render Conversation Turns as hairline-divided transcript records with 11px mono speaker labels — the transcript is evidence of how someone worked.
- **Do** stamp the `Standard harness · v1` claim in the Session header, and use the existing `.measure-sweep` for streaming and scoring in progress.
- **Do** make the Submission a focal plate on the page, with its attachment rows visible before the examinee commits.
- **Do** print stored evidence as a read-only record with its provenance beside it — the Evidence Plate reuses the transcript and measurement-certificate grammar rather than inventing an admin-only table of scores.

### Don't:
- **Don't** build a KPI-card grid, a row of equal metric cards, or a hero-metric band at the top of a page. Numbers belong in a plate with their evidence, or in the measurement strip beneath one.
- **Don't** put a shadow, a lift, a gradient or a rounded corner on a plate, table, stamp, chart bar, strip cell or the rail.
- **Don't** give two surfaces on one page — or two in one zone — the focal treatment; a second focal plate makes the first ambiguous.
- **Don't** dress evidence in the focal treatment or a figure in the panel tone: the readiness gate, the rails, the reference notes and the appendices recede.
- **Don't** put a group head on a single plate, repeat a zone name as the heading beneath it, or leave a zone unlabelled.
- **Don't** introduce a second blue, a second red, or a decorative accent. Green and ochre are band and gate state; blue, teal, umber and graphite are series encoding.
- **Don't** use validated green as a chart series, a button or a highlight — the second series is teal (#1f6b76), and green only ever means a gate passed (the Green Means Passed Rule).
- **Don't** let the rail summarise the page: no stamps, counts, badges or duplicate figures in it (the Rail Is Navigation Rule).
- **Don't** print a score, percentage or count without its unit and its `n` somewhere in the same plate.
- **Don't** use colour as the only state carrier, and don't replace a stamp's word with a dot.
- **Don't** use mono for running prose, or the grotesque for keys, hashes, units or figure references (the Two-Voice Rule).
- **Don't** reduce functional type below 11px — in the DOM or inside an SVG — or let a label shrink instead of shortening its wording.
- **Don't** clip a prose field into a fixed row where the sentence is the evidence.
- **Don't** dress the interface as a terminal or an IDE: no shell prompts, no ASCII frames, no blinking cursors as decoration, no monospace-everything screens.
- **Don't** import editorial cream-and-serif styling, gamification, mascots or celebration states into this instrument.
- **Don't** draw the Conversation as chat bubbles, rounded message cards, avatars or typing dots — it is a record surface, not a messenger app.
- **Don't** hide the Submission behind a modal or a second page, and don't print a score, band or weight on an unscored Conversation Attempt.
- **Don't** recalculate, edit or bury stored evidence, and don't let a Preview Session look like an Attempt in the register or the plate.
