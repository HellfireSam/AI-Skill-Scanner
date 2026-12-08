---
name: Prompting Fluency
description: A quiet PwC-HK-corresponding enterprise assessment product — white ground, serif headings, flat hairline surfaces, one meaningful orange, and state as a word plus a small square.
colors:
  white: "#FFFFFF"
  band: "#F5F7F8"
  ink: "#000000"
  text: "#2D2D2D"
  muted: "#4C5056"
  faint: "#6B7280"
  hairline: "#DFE3E6"
  hairline-strong: "#CBD1D6"
  orange: "#FD5108"
  orange-deep: "#C52B09"
  orange-tint: "#FFE8D4"
  orange-wash: "#FFF5ED"
  error: "#DC2626"
  error-deep: "#B32618"
  error-wash: "#FDECEC"
  error-text: "#7F1D1D"
  success: "#059669"
  success-text: "#047857"
  pending: "#8A4B00"
  series-1: "#2D2D2D"
  series-2: "#FD5108"
  series-3: "#EB8C00"
  series-4: "#787E8A"
typography:
  display:
    fontFamily: "Charis SIL, Charter, Georgia, serif"
    fontSize: "44px"
    fontWeight: 400
    lineHeight: 1.14
    letterSpacing: "0"
  display-mobile:
    fontFamily: "Charis SIL, Charter, Georgia, serif"
    fontSize: "34px"
    fontWeight: 400
    lineHeight: 1.14
    letterSpacing: "0"
  section:
    fontFamily: "Charis SIL, Charter, Georgia, serif"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0"
  markdown-heading:
    fontFamily: "Charis SIL, Charter, Georgia, serif"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: "0"
  title:
    fontFamily: "Arimo, Arial, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0"
  body:
    fontFamily: "Arimo, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.7
    letterSpacing: "0"
  small:
    fontFamily: "Arimo, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0"
  micro:
    fontFamily: "Arimo, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0"
  control:
    fontFamily: "Arimo, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0"
rounded:
  every-surface: "0px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "3.5": "14px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "7": "28px"
  "10": "40px"
  "14": "56px"
  "16": "64px"
components:
  button-primary:
    backgroundColor: "{colors.orange}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    height: "44px"
    padding: "0 22px"
  button-primary-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.white}"
  button-secondary:
    backgroundColor: "transparent"
    border: "2px solid {colors.ink}"
    textColor: "{colors.ink}"
  panel:
    backgroundColor: "{colors.white}"
    borderTop: "2px solid {colors.ink}"
  band-surface:
    backgroundColor: "{colors.band}"
  state-marker:
    width: "9px"
    height: "9px"
  focus:
    outline: "2px solid {colors.ink}"
    outlineOffset: "2px"
  dialog:
    backgroundColor: "{colors.white}"
    rounded: "{rounded.every-surface}"
---

# Prompting Fluency — design record

**Status:** the built world, refreshed for the config design wave (spec #63 Waves 1–2, then the #114/#124
design direction and the #131 Impeccable pass). This document describes what ships in
`src/app/globals.css`, `tailwind.config.ts` and `src/components/ui.tsx`; where prose and code disagree, the
code is normative and this file is the bug.

## 1. The world

The product is a measured assessment platform an enterprise would put in front of executives: a PwC Hong
Kong–corresponding visual system without PwC trademarks. The direction is **pinned**, not rolled: white
ground, charcoal type, a serif display voice, flat hairline surfaces, generous white space, and one
orange used sparingly enough to stay meaningful.

**Creative North Star: "The Measured Instrument."** Everything on the screen should read as something a
firm would put its name to and an examiner would trust: quiet, exact, and legible from a metre away in a
screen-shared demo. The interface never performs; the measurement is the performance. That is why the
palette is almost monochrome, why every number is tabular, why state is a word plus a small square, and
why the one warm colour is rationed to four jobs.

It replaces the retired "Evidence Plate" world — mono annotation labels, numbered figure/table
references, uppercase micro-caps, hairline box-everything and square data plates. That world read as a
bespoke measuring instrument; it was unfamiliar, over-annotated and hard to scan in a screen-shared
demo. Nothing from it survives as a visual instruction. The evidence it carried is preserved, in plainer
clothes: provenance sits in one **Session details** disclosure per report surface, and the words carry
the meaning the annotations used to. On the chat surface the Session details popover keeps only the
operational facts — Model, Session token limit, tokens used, Started — while the Session report keeps its
audit facts (provider model, Goal token usage, Attempt status/policy, start/finish).

The theme source is `docs/research/pwc-hk-visual-identity.md` (PwC Hong Kong's measured palette, type
scale, geometry and component patterns, captured from served CSS and computed styles). Only the general
theme is borrowed: palettes, flat material, restraint and typography. The site's marketing layouts, mega
menus and hero patterns are deliberately **not** adopted.

## 2. Tokens

All values live once in `src/app/globals.css` (`:root`) and are mirrored in `tailwind.config.ts`.
Legacy names (`paper`, `plate`, `measure`, `signal`, `ready`, `graphite`, `rule`) remain as aliases so a
surface being restyled cannot break mid-flight; new work uses the canonical names.

**Colour, and what each is allowed to do**

| Token | Value | Role |
| --- | --- | --- |
| `--white` / `--grey-50` | `#FFFFFF` / `#F5F7F8` | Ground; section bands, rails, recessed surfaces |
| `--ink` / `--text` | `#000000` / `#2D2D2D` | Headings and rules; body copy |
| `--muted` / `--faint` | `#4C5056` / `#6B7280` | Secondary copy; the smallest metadata |
| `--line` / `--line-strong` | `#DFE3E6` / `#CBD1D6` | 1px hairlines; fields and stronger separators |
| `--orange` / `--orange-deep` | `#FD5108` / `#C52B09` | **Exactly four jobs**: primary CTA fill (black label), 2px section rule, active-nav underline, link/action hover |
| `--orange-tint` / `--orange-wash` | `#FFE8D4` / `#FFF5ED` | Selection, warm notice surfaces, the Submit conversation card, warning systems |
| `--error` / `--error-wash` / `--error-text` | `#DC2626` / `#FDECEC` / `#7F1D1D` | Error and destruction only |
| `--success` / `--success-text` | `#059669` / `#047857` | Validated, passed, ready, active |
| `--pending` | `#8A4B00` | Pending/warning words and markers |
| chart `--series-1..4` | charcoal, orange, tangerine `#EB8C00`, faint grey | Charts — always labelled, never colour alone |

Orange may fill a small surface only where the prototype does (primary CTA, active nav underline, the
Submit conversation card's warm field, warning systems). It is never a background for a whole section, never a
chart-only signal, and never decoration.

**Type**

- Display: **Charis SIL** (the open Charter relative), 400. `h1` = 44px desktop / 34px mobile, `h2` =
  28px, conversation session title 21px, markdown `h3` 22px. Serif display is for display only.
- UI and body: **Arimo** (Arial-metric sans). `h3` 20px/700, body 16px/1.7, small 14px, micro 13px,
  buttons 16px/700.
- The shipped size steps are 44 / 34 / 28 / 24 / 22 / 21 / 20 / 16 / 15 / 14 / 13 / 12 / 11.5 px. The
  11.5–13px steps are the metadata and helper range (never interactive control text), the 10px end is only
  for non-interactive legal smallprint, and nothing functional goes below 11px. The frontmatter lists the
  named roles; these are the literal steps the built surfaces use.
- **No uppercase, no letter-spacing, no text-transform anywhere** in interface copy. Labels are sentence
  case and bold, not caps.
- Numbers are tabular wherever they are compared in a column (`num`/`tnum` classes).
- Mono is used only for code blocks and the examinee's submitted prompt, never for labels or provenance.

Fonts are self-hosted WOFF2 in `public/fonts/` (`@font-face` in `globals.css`). They are free stand-ins
for PwC's proprietary ITC Charter / Helvetica Neue; if a licence is confirmed, swap the two faces without
changing the type scale. **No PwC logo, wordmark or trademark is used.** The product wordmark is its own:
a quiet serif "Prompting Fluency" with the authored chevron mark.

**Geometry and space**

- `border-radius: 0` and `box-shadow: none` on every surface. Depth comes from 1px hairlines, 2px rules
  and flat colour blocks only. No cards, no pills, no floating panels.
- A 2px black rule opens a panel or a table head; a 2px orange rule separates page sections; 1px
  hairlines divide. **One rule per section title**: a panel's own head is the section head, so no
  group-label-plus-rule band sits above another rule and no titleless rule opens a footer. The one-line
  head is reused by the Question, Scoring, Agent and Validation tabs, the New Question form, the
  Question-Session register and the Evaluation result view; a group head survives only where it genuinely
  groups sub-content, never as an orphaned label.
- 8px base spacing. 40px page gutters at desktop (28px tablet, 20px phone); 56–64px between sections;
  generous whitespace inside tables and panels.
- Content container 1280px; prose measures cap around 68–78ch.
- Focus is a 2px black outline with 2px offset. The composer focus is a double black hairline. Selection
  uses the warm orange tint.
- **Motion is one grammar, not decoration**: `--ease: cubic-bezier(0.2, 0.7, 0.2, 1)` with 150ms for
  border/colour state changes, 200ms for chevrons and short fades, and no entrance animation on content.
  Nothing bounces, nothing floats, nothing loops. The only authored moment is the in-progress Turn state
  (a measured pulse) and the streamed reply arriving in place.
- `prefers-reduced-motion: reduce` collapses every animation and transition and disables smooth scroll.

## 3. Icons

One authored SVG set on a 24px grid, 1.75 stroke, drawn paths only (`src/components/icons.tsx`): chevron,
arrow, sliders, settings, copy, edit, refresh, paperclip, download, file, check, alert, info, close,
clock, plus, external, terminal, agent mark, sign-out, menu. No emoji, no Unicode glyph icons, no icon
dependency. Icons size by class (`icon` 20px, `icon-sm` 16px, `icon-lg` 24px); an icon that is the only
content of a control carries an explicit `aria-label` and the decorative ones are `aria-hidden`.

## 4. Chrome and navigation

`src/components/AppTopbar.tsx`, `NavLinks.tsx`, `Menu.tsx`, `AccountMenu.tsx`, `PublicShell.tsx`.

- **Utility strip** (grey, 34px): the synthetic-data disclosure on the left; Organization and "Pilot" on
  the right. It states the demo fact once, quietly, on every page.
- **Header** (72px white): the wordmark only on the left — no role, no page title; primary navigation
  **Dashboard · Question log · People**; a **Settings** menu (operator console only: Usage & cost,
  Configuration register, Platform record) and an **account avatar menu** (name, email, role,
  Organization, Sign out) on the right. Role appears **only** in the account menu.
- **Active navigation** is a 3px orange underline flush with the header edge. Primary navigation is three
  places; operator views live behind Settings and never compete with daily navigation.
- **Menus** are plain disclosures, not ARIA menus: opening moves focus to the first control, Escape
  closes and returns focus to the trigger, clicking outside closes.
- **Footer**: a slim grey band with one-line provenance statements, never a second navigation.
- **Signed-out surfaces** (`login`, `invite`, `not-found`) share one `PublicShell` so there is no visual
  seam between signed-out, admin and evidence experiences.

The **Examinee View is the exception**: a Conversation runs in focus mode with no app chrome (see §9).

## 5. State language

**State is a word first, with a 9px square marker** (`status status-ready|pending|blocked|idle`, decided
in one place by `statusMarkerClass()` in `src/lib/vocabulary.ts` and rendered through `Stamp`/
`StatusStamp`). A marker is a square swatch, never a pill, badge or icon. `Stamp`'s `neutral` tone renders
plain text; an idle *marker* is used explicitly only where the word is still state (a not-assessed Attempt).

A marker is allowed only for state that changes and drives a decision:

| Marker | Meaning |
| --- | --- |
| green | Ready / passed / validated / active / executed |
| orange | pending: in progress, resume only, awaiting assessment, preview-not-recorded, Archived, limit or budget warning, validation in flight |
| red | blocked, failed, error, guardrail block |
| grey/idle | neutral: abandoned, not assessed |

Everything else is **plain text**: question type, counts, programme versions, model ids, certificate state,
Material identifiers (`{{material_1}}`), text-format hints, "design claim", and a directory's normal login
states. Fingerprints stay in the evidence and configuration version; admin copy prints no hash (#167).
`Archived` is normalised to the pending tone wherever it appears.
The same fact is stated once — Preview is explained once per screen, version/readiness/model once per
workbench, and provenance goes into a **details disclosure**: Session details on the chat surface (its
operational facts only) and on the Session report (its operational facts too), while the Config View no longer
surfaces a provenance aside at all.

The enum→copy mapping is centralised in `src/lib/vocabulary.ts` and is the only source of interface
words for stored values: Session `active|finished|expired|abandoned` → In progress / Finished / Expired /
Abandoned; Attempt `unscored|scoring|scored|failed` → Not assessed / Awaiting assessment / Scored /
Assessment failed; guardrails `allow|warn|throttle|block` → Allowed / Warned / Throttled / Blocked;
validation `passed|failed` → Executed / Execution failed; Artifact kinds and scan states read as
phrases. **Raw database tokens never appear as interface copy.** `Archived` is consistently the neutral
Archived marker wherever it appears.

## 6. Primitives

- **Buttons**: primary = orange fill with a black 16px/700 label, height 44px; hover becomes black/white.
  Secondary = transparent with a 2px black rule, hover inverts. Ghost/quiet and link buttons for tertiary
  actions. No radius, no shadow, no icons-without-labels unless the control is an icon action with an
  `aria-label`.
- **Icon actions** (`icon-btn`): 32px square, hairline hover; message copy/edit/regenerate controls are
  icon buttons visible on hover and focus on pointer devices and always visible on touch viewports.
- **Fields**: 1px hairline, 46px height, focus is a 2px black inset ring. Textareas grow. Labels are
  sentence-case bold 14px; hints are 13px muted. Errors sit beside the action that produced them.
- **Panels**: a 2px black rule opens the block (`panel`/`panel-head`); inside, flat hairline tables and
  definition lists (`kv` rows). No box around a panel.
- **Tables**: `table.data` — 2px black head rule, 1px row hairlines, no zebra strips, tabular numerals,
  right-aligned numeric columns; narrow screens stack rows into labelled blocks instead of scrolling the
  page sideways.
- **Summary band**: one flat grey band of measured facts with units and n (`SummaryBand`/`SummaryCell`) —
  never a KPI-card grid and never four separate cards.
- **Charts**: flat horizontal bars on a hairline grid, charcoal/orange/tangerine/faint-grey, labelled with
  values and n. The scale runs 0–100 with no band cut-lines.
- **Links/actions**: underlined on hover in ink; the orange-deep hover colour is one of orange's four jobs.
  A chevron-right marks a row action that navigates.
- **Disclosures**: native `details`/`summary` with a chevron that rotates, no default triangle, one
  boundary. Used for provenance, history, worked examples, advanced limits.
- **Dialog** (`src/components/Dialog.tsx`): the one modal primitive, extracted in the #131 pass. A dimmed
  ink backdrop and a flat white panel with a 2px black top rule; 820px default and a 1180px wide variant for
  the replay log. On open focus moves inside, Tab is contained, Escape and a backdrop click close it, the
  page scroll locks, and the calling surface returns focus to its trigger. Content sits under a
  serif title and a one-line metadata subline; the close action is a secondary button, never an icon-only X.
- **Section switcher** (`src/components/SectionSwitcher.tsx`): the one sectioned-reading control — an ARIA
  tab set with a roving tab index, Left/Right/Home/End traversal, exactly one mounted section and a polite
  announcement of the section change. Hash syncing is opt-in: the Session report deep-links to its sections
  and follows browser back/forward, while the Scoring tab's rubric groups and the Validation replay log
  switch inside their surface without touching the URL.
- **Quiet setting cards** (Guardrails): a full 1px border around a set of controls, a checkbox row for the
  setting's name, then only its controls. No prose description, no on/off stamp, no shadow — the settings
  are read, not explained.
- **Grouped record table** (Rubric Fields): one flat table per group under a sentence-case bold group
  heading with a count; the summary row carries label, Scoring type, weight and plain-word source, and the
  full editor opens under it.
- **Read-it-inline action** (Materials): a secondary button that toggles the item's text open beneath its
  row — `View text` for authored text, `Preview text` for extracted file text — presented as the examinee
  reads it; an image says it has no text.
- **Replay log**: the wide dialog is sectioned rather than one appended column, using the shared section
  switcher and never writing the URL hash. A Conversation replay opens on **Overview** (validation status,
  issued date, model, dimension roll-up and judge identity), then **Transcript** (the stored replay Turns
  — each examinee input and the Agent reply; the final reply is the judged deliverable) and **Scoring**
  (the per-dimension and per-field judge evidence). There is no declared-submission entry: Validation
  judges the replay's own final response (#145). An Open-Ended replay offers **Replay** (each Test Case's
  input, Reference Answer and Agent output) and **Field evidence**. The failed-validation note and the
  "no replay log stored" state sit in the section they describe, and the modal head (title, subtitle,
  status stamp, Close) is unchanged. Transcript entries use hairline-separated rows with a sentence-case
  bold role label (Examinee · Turn n / Agent), with Agent entries through the sanitising markdown
  renderer.

## 7. Admin surfaces

`/admin/dashboard`, `/admin/questions`, `/admin/people`, `/admin/cost`, `/admin/configuration`,
`/admin/platform`, and the per-Question config and Session register routes.

- **Dashboard**: the **Ledger** — serif page title and actions, an orange rule, then one Function table
  with the columns Function, Average (the Weighted Total with a proportional bar), Attempts, Assessed
  and Questions ready, closed by an all-functions totals row. Three plain lines below it state the Question that is not
  ready to take, the Questions with no Attempts and the Attempts awaiting assessment, with one action to the
  Question log. No summary band, no chart, no record tables, no dimension profile, no Function scope filter
  and no KPI cards; the column count reduces on narrow screens.
- **Question log**: flat table of Questions by Function with composable **Function**, **Question Type** and
  **Keyword** filters (keyword searches title and Question key), readiness as a marked word with its reason,
  attempts/average as plain numbers, and a neutral Archived marker. The filter state lives in the query string:
  every facet link and the search form rewrite it, a copied URL restores the view, and clear-filters returns to
  the unfiltered log; the summary band and the attempts footnote count the filtered set. "Reading the log"
  education copy is page copy, not chrome.
- **People**: one page with the **Employee access** invite form and the **Directory**. Login status is
  plain text — Active / Invited / Not set up — with a marker only on exceptions. The tab and page title are
  People; `/admin/employees` permanently redirects to `/admin/people`.
- **Config workbench (Config View)**: four task tabs — **Question, Scoring, Agent, Validation** — under one
  save bar, with the Validation rail fixed in the aside. Every section opens with exactly one **one-line
  section head**: a single 2px rule, the title, then the controls — identical on every tab (the
  Validation rail is the one flush exception: it opens the aside with no rule above it); the former
  group headings and duplicated "Budgets"/"Limits" blocks are retired. The **Question** tab carries
  Question design with the **Expected output** worked example (display content, never scored), Materials,
  Capabilities, Guardrails and Attempt policy; section heads carry no status stamps, so the Branching
  checkbox and the typed Attempt-policy maximum are the single statement of each value. Materials are an
  ordered list of text and file items under a heading that reads simply **Materials** with its item count;
  each item has plain-language Disclosure checkboxes (**Shown on problem screen**,
  **Downloadable**, **Sent to the Agent**) and a **View text** / **Preview text** action; an image states it
  has no text. Guardrails are two quiet cards — **Prompt injection** and **Task relevance** — each a
  checkbox row plus only its controls, one shared **Classification model**, and the authored **What counts
  as on-task for this Question** statement with **Reset to the derived default** (ADR-0042 addendum).
  Attempt policy is a typed non-negative maximum with an explicit **Unlimited attempts** option. The
  **Scoring** tab carries the dimension weight ruler (Output, Prompt, Token Efficiency) first, then a
  section switcher over Rubric Fields — **Deliverable {count}** / **Conversation {count}** on a
  Conversation, **Output {count}** / **Prompt {count}** on an Open-Ended Prompt, the first section
  default. Only the active group's table, empty state and **Add blank field** action render; the
  collapsed row shows label, **Scoring type**, weight and the plain-word source reference, and the
  expanded editor shows label, judge instruction, dimension, Scoring type, target for count types only,
  weight and the plain-word source reference (a legacy machine tag is resolved to those words before it is
  shown or edited; there is no Applies-to field, because every configured field is required). **Browse
  defaults** stays in the rubric section head and opens the **constant documented template** — the same
  21-field catalogue for every Conversation Question, independent of its key (#165) — as a flat list of
  field name and instruction, grouped by the 4D indicator behind each field's source reference: an
  already-added row is a checked, disabled checkbox and an addable row a normal checkbox, and the footer
  counts the selected and the not-added fields; weights and unsaved field edits survive switching. A
  Question's own stored fields are its authored revision, not a library entry. The **Agent** tab holds
  Agent configuration and one always-visible **Limits** section — the two authored token numbers lead,
  **Session token limit** (the hard cap, no Turn cap) first and **Goal token usage** second, each with one
  line of helper copy that keeps a cap and a target apart ("Caps the whole Session, hidden reasoning
  included" / "Token Efficiency is scored against this target; it never blocks the Session"), then Output
  characters, Turn input characters, Submission characters, Max file bytes and Files per Submission; the
  Tool-step cap stays an Engine limit, not authored here. Advanced sampling is retired from the
  console: Top-p and Reasoning effort stay stored engine values, no longer authored here. The System
  prompt's identifier chips insert at the caret and, on hover or keyboard focus, open a scrollable
  preview of exactly the content the identifier would insert. A goal larger than the Session token limit is
  refused with both numbers beside the save actions and nothing is saved; **Reset to defaults** restores the
  section's authorable numbers and leaves the Question with no explicit goal, so the goal resolves to the
  limit. The Session token limit keeps every enforcement decision, while Token Efficiency is scored against
  the separate **Goal token usage** target that resolves to the Session token limit when the Question
  records none (ADR-0044). The
  **Validation** tab holds the Test Cases and Reference Answers (Open-Ended) or the fully expanded
  **Reference Conversation** with Add Turn and move-up/move-down controls (Conversation) — Turn inputs
  only; there is no authored submission field, because Validation judges the replay's own final Agent
  reply and generated Artifacts (#145). The Validation
  rail shows readiness, **Run validation**, Issued, Classification model, Reference score and one **View
  replay log** button. Version, readiness reason and certificate state appear once each; the provenance
  aside, its History/rollback list and the demo-seed attribution are retired. Helper copy stays functional;
  warnings are reserved for actions that need one; archive / delete opens in the shared **Dialog** from a
  quiet save-bar trigger (the Lifecycle explanation, archive/restore, permanent delete with its confirmation
  steps, the archived-state note and action errors inside the dialog body); action errors stay beside their
  action.
- **Configuration register / Platform record**: read-only operator views behind Settings. One row per
  Question with readiness, instrument, agent, budgets, certificate and Reference Score; provider mode,
  secrets-configured and screening/egress flags are explicit state. The register stacks on phones.
- **Session register**: Employee Attempts separated from Preview Sessions, each opened by exactly one 2px
  rule under its own title; abandoned work excluded, one status word per row, links to the shared Session
  report. No internal Session or Attempt number is printed. The Evaluation result view's **Rubric evidence** grouping uses the same one-title-per-rule rule.

## 8. Session report

`src/components/report/SessionReport.tsx` is the shared read-only record of a stored Attempt or Preview
Session, mounted at the `/sessions/<session id>` route that the admin Session register and an employee's
own Attempt history both link to. It never offers an action, never recalculates a score, and never
fabricates one.

- The page header owns the Session's state (finished/expired/abandoned word plus marker, the single
  Preview disclosure and the "Not calibrated — evidence attached" label). A Preview
  Session's disclosure reads **Preview, not an Attempt**. The report does not restate its own read-only
  nature: the closing read-only sentence and the page footer are retired. The active-session screen keeps
  its own "Session report is frozen at finish" footer, which explains a different state.
- The record is **sectioned, not one long scroll**: `ReportSections` renders
  **Overview · Scoring · Transcript · Deliverable · Interrupted attempts · Session details**, and only the
  sections that apply to the Question Type and stored data appear. **Interrupted attempts** prints each
  Turn the examinee stopped mid-reply with its input verbatim and how long it ran, marked not counted.
  Overview is the default; a section is deep-linkable (`#scoring`), follows browser back/forward, and is a
  proper ARIA tab set with a roving tab index and Left/Right/Home/End keyboard operation. Only the active
  section is mounted.
- **Overview** answers "what happened and what did I get?": the measurement certificate (weighted total,
  model and run facts), the dimension readout, and — for a Conversation — the active-Turn, displaced
  Turn and Session-token (used against the Session token limit) counts. An unscored record explains
  itself here.
- **Scoring** explains the result rather than printing numbers; for an Open-Ended Attempt it also holds the
  Agent Under Test output that was scored. It opens with the weighted total, the
  computation in one sentence and what full marks means, then a dimension readout (score, weight share, points earned, points still available, how measured, full marks
  requires) whose earned + available points account for the whole scale. Token Efficiency is explained
  against the **Goal token usage** the Attempt was scored against (not the Session token limit), so its
  "full marks requires" line and its measured basis state the goal. Each judged field follows in its
  own units: description, plain-language measurement ("3 of 5 required", "0 found (limit 0)",
  "Present/Absent"), formatted score with a progress bar, the full-marks requirement, and the judge's
  evidence (a Turn-anchored verbatim quote for Conversation fields; a quote from the confirmed final
  response or a counted-items note for Deliverable fields). A field the task never occasioned reads **Not elicited** and is excluded
  from its dimension, never zero. An unscored Conversation Attempt is **Not assessed** — never a score or
  weight, and no Scoring section is offered. The calibration/judge footer is not printed here; the
  shared `ScoreSummary` keeps it for the examinee's result view, where it belongs.
- **Transcript** holds the Conversation active path with per-Turn tokens/latency/model and Turn Artifacts.
  Guardrail facts are read **inline where they happened**, in the Session Event order: one notice per
  recorded **warn** or **block** verdict carrying the outcome word, the shared human-readable rule or
  screening-category copy, the reason, the source label where recorded and the screening-unavailable
  marker for a classifier outage. Cap alerts (Session token warning/exhaustion, reply-length block,
  Tool-step-limit block) are ordinary guardrail verdicts and appear the same way. Allow verdicts are never
  rendered. A guardrail-refused Turn input appears verbatim in the Transcript with **Not counted toward
  the Attempt** and one grouped violation notice beneath it, never as a Turn. Tool calls and Skill
  invocations stay recorded in the Event log and the frozen evidence but are not rendered, and there is
  no separate guardrail-verdict table. **Deliverable** holds the confirmed final response — the last
  Agent reply on the Active Path — with signed download links for the files the Agent generated on it (a
  historical Attempt shows the Submission it stored, never recomposed); its explanatory subtitle is
  retired. **Session details** holds the operational facts
  (Question/Function/examinee, Started/Finished, provider model, **Goal token usage**, Attempt
  status/score and Attempt policy, and delivered Image Materials when any). It prints no internal
  Session or Attempt number, and no configuration version, hashes, Harness Profile, effective prompt or
  Materials list.
- A Preview Session reuses the same report, flagged once; when its pinned instrument has rubric fields it is
  judged like an Attempt and shows its preview score in Overview and Scoring, while it still never becomes
  an Attempt.

## 9. Examinee View — the two runners and the chat surface

The Examinee View is what an employee takes and what an admin previews: identical behaviour, one Preview
disclosure for the admin.

**Single-Turn runners** (Multiple Choice, Open-Ended) keep the page shell: a serif question title and
ledge, the Statement/Materials, one response surface, a countdown, and the result view. On desktop the
Materials | Response split is resizable — a 24px drag handle with a 1px hairline, keyboard operable as a
vertical separator (Arrow keys, Home/End) and restored from browser storage per surface; double-click
restores the designed 5/12 split. Below 1280px the panes stack and the handle is not rendered. The result view
shows the weighted total, the dimension scores as a labelled flat strip, the answer key or the
same explanatory field sections the Session report's Scoring section uses (measurement, formatted score
and progress, full-marks requirement, judge evidence), and the agent output, all read-only.

**The Conversation chat surface (focus mode; `src/components/examinee/Chat*`, Variant A "case file")**
has no app chrome:

- **Session header**: 2px orange rule, back link, question title (serif) + one harness/model line, the one
  Preview disclosure, time remaining, **Session tokens** as a small circular ring whose filled arc is
  used/limit and whose centre is the percentage used; hovering or keyboard-focusing the ring opens a tooltip
  with the exact used, limit and remaining figures and the one-line explanation, and the ring's accessible
  name carries the same numbers. A warning from 80% and the exhausted state keep the shared state colour plus
  a visible state word with the square marker and the polite live region; with no recorded limit the ring
  degrades to a used-tokens measure with no percentage. A keyboard-operable **Session details** popover
  (model, Session token limit, tokens used, started) and Exit follow unchanged. There is no Turn counter on
  the examinee surface (ADR-0043).
- **Case-file rail** (336px by default, grey, resizable on desktop by dragging its trailing edge or with
  the keyboard; double-click restores the default): the Question brief with the desired-answer disclosure;
  Materials with download and forward-into-a-Turn; the **Submit conversation** card while the Session is
  active (one line of explanation and one primary action, blocked only until a Turn exists) and the
  read-only record once it is terminal. The action opens the shared Dialog, which shows a read-only excerpt
  of the final Agent reply, the generated files that will be attached, and the statement that the last reply
  and every Active-Path Turn will be assessed and the conversation becomes read-only; Cancel returns focus to
  the trigger and **Submit for evaluation** finishes. There is no Submission editor, revision or attachment
  control. On narrow screens the rail becomes
  a full-screen dialog sheet opened from **Brief** and closed from inside.
- **Transcript** (independently scrolling, ≈820px max): user Turns are right-aligned tinted blocks with
  their files/Materials inside, `You · Turn n` metadata and an edit icon. A Turn that never became a
  Turn — guardrail-refused (#113) or stopped while replying (#108) — stays at its position with the text
  verbatim and the flagged words **Not counted toward the Attempt**, no Turn number and no
  edit/regenerate action, followed by its one notice. Agent replies carry a 28px
  outlined agent mark, token/latency metadata, copy and capability-gated regenerate icon actions, the
  sanitised GFM markdown body (serif headings, lists, tables, code, tinted quotes, safe links), a
  collapsible activity timeline ("Worked through n steps", or Live steps while working), and generated
  deliverables as bordered download cards. A working row shows "Working" with the live steps.
- **System messages** have no avatar and no Turn number: a tinted full-width row with an icon and product
  vocabulary for session started, branch/active-path explanation, budget/guardrail, Turn failure, finish,
  expiry and connection failure. They are the only place a branch is explained; only the active path is
  shown.
- **Refused prompts** (#113): a guardrail-refused Turn input stays in the transcript at the position it
  was written, as a right-aligned examinee block carrying the text verbatim and the flagged word
  **Not counted toward the Attempt** — no Turn number, no edit or regenerate action, and never part of the
  active path. Beneath it sits exactly one violation notice whose title comes from the central
  rule/category copy map (Prompt injection, Jailbreak, Data exfiltration, Unsafe content, Off-task use,
  Screening unavailable, Session token limit, Reply length limit, Tool step limit, Source notice; the map
  keeps `Turn limit` and `Reply token limit` for evidence frozen before ADR-0043, which new Sessions never
  emit); several verdicts from one attempt group into that notice, and a refusal never
  also shows the generic "That Turn was not recorded" notice. Warnings that let the Turn through keep
  their own inline system row.
- **Composer**: sticky, a double black hairline on focus, Enter sends and Shift+Enter adds a line, focus
  returns after send, and it stays editable while a Turn is in flight so the examinee can draft the next
  message: Send/Enter are disabled with the stated reason, typed text, caret and focus survive, and a
  visible **Stop** control interrupts the running Turn (recorded as an interrupted attempt, not a Turn)
  so the next Turn can be sent. Its accessible name is **Message** and its placeholder speaks the examinee's
  language rather than assessment vocabulary: **Message the agent…** by default, **Message the agent, or
  attach files…** when the Question accepts Turn files, **You can keep typing — sending resumes when this
  reply finishes…** while a reply is in flight, and **Edit your message and resend…** when editing an earlier
  message. The Send / Resend / Stop labels and the Enter hint line are unchanged. Attachments, edit and
  regenerate stay gated with the sending rule; removable attachment/Material chips sit before send; the
  composer closes after finish.
- **Markdown is sanitised**: model output is untrusted, raw HTML never renders and `javascript:`/`data:`
  URLs are dropped. Tables scroll inside their message, never the page.

**Live behaviour is quiet.** The SSE stream reconnects silently with capped exponential backoff; the
planned 55-second rotation is a `stream_end` sentinel, not an error, and never shows a dropped-connection
message or replays the log. Only repeated real failures produce one inline system notice.

## 10. Employee View

The employee home lists only the Ready Questions for the employee's Function: attempt counts, remaining
attempts and the derived Final Score as plain numbers, with a marker only for in-progress, resume-only and
awaiting-assessment states. The take page is the same Examinee View; a Conversation takes over the whole
viewport in focus mode, and a live Session resumes in place after a refresh, reconnect or deployment. Own
Attempts and evidence are read-only; a Conversation with no instrument reads **Not assessed**, never a
fabricated score.

## 11. Accessibility and responsiveness

- Every control has a visible focus ring; menus, disclosures and sheets are keyboard operable; the session
  sheet exposes dialog semantics and moves focus to its close control; messages announce politely
  (`aria-live`), and state is never carried by colour alone (the word accompanies the marker).
- Both resizable pane dividers are `separator` controls: focusable, Arrow keys step the size, Home/End reach
  the bounds, the current width is announced and storage restores it; a double-click resets the default.
  Their bounds keep both panes usable, and the divider is absent where the panes stack.
- `prefers-reduced-motion` is honoured globally.
- No page scrolls horizontally. Tables stack into labelled rows on narrow screens; the chat rail becomes a
  sheet; long markdown tables scroll within their own message.
- Contrast, measured: body `#2D2D2D` 13.8:1 on white and 12.8:1 on the band; muted `#4C5056` 8.1:1 /
  7.6:1; faint `#6B7280` 4.8:1 / 4.5:1 (small metadata only); primary orange as a fill carries a black
  label (6.4:1) and is never body text. Error text uses the darker `--error-text` on the surfaces that
  print it.
- The Impeccable pass checked the primitives mechanically: every table has a proper head, every visible
  control has an accessible name or label, and the focus ring is `2px solid #000` at `2px` offset on the
  first stop of every surface. Dialog semantics (`role="dialog"`, `aria-modal`, labelled, focus moved in
  and contained, Escape/backdrop close, focus returned) are exercised by the Playwright journey.

## 12. Copy

Plain, specific, sentence case. State words come from `src/lib/vocabulary.ts`; product nouns come from
`CONTEXT.md` (Session, Turn, Submission, Material, Attempt, Preview Run, Session report, Session register, People, Chat
surface). Avoid "employee tab", "candidate", raw database tokens, and any word that reads as a marketing
claim. Empty states say what happened and what to do next. A warning names the problem and the recovery;
education prose is page copy, not a warning.

## 13. What is deliberately not here

Dark mode, high-contrast theme, i18n, RTL, token-level streaming, branch-navigation UI, PwC brand assets
and marketing layouts. Those are out of scope by spec #63, not omissions.
