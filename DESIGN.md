---
name: AI Skill Scanner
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

# AI Skill Scanner — design record

**Authoritative for:** the built visual world — tokens, surfaces, typography, component patterns and the state vocabulary. Product intent is [PRODUCT.md](PRODUCT.md), domain vocabulary is [CONTEXT.md](CONTEXT.md), decisions are indexed in the generated [ADR index](docs/adr/README.md), and current status is generated in [STATUS.md](STATUS.md). Start at the [documentation map](docs/README.md).

**Status:** the built world, refreshed for the 2026 UI-refresh review set (spec #63 Waves 1–2, the
#114/#124 direction, the #131 Impeccable pass, then tickets #173–#184) and updated for the Employee
walkthrough (#337–#347, ADR-0065: Assessment-level Attempts, the per-Attempt Assessment report and
the admin Assessment preview). This document describes what ships in `src/app/styles/`
(`tokens.css`, `base.css` and the per-surface `session.css`, `report.css`, `admin.css`),
`tailwind.config.ts` and `src/components/ui.tsx` plus the employee and admin surfaces it names;
where prose and code disagree, the code is normative and this file is the bug. The UI-refresh
decisions are recorded in ADRs 0047–0051; the employee-walkthrough decisions in ADR-0065.

## 1. The world

The product is a measured assessment platform an enterprise would put in front of executives: a PwC Hong
Kong–corresponding visual system, used under the client's authorisation of the PwC brand. The direction is **pinned**, not rolled: white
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
audit facts (provider model, Target token usage, Session status/policy, start/finish).

The theme source is `docs/research/pwc-hk-visual-identity.md` (PwC Hong Kong's measured palette, type
scale, geometry and component patterns, captured from served CSS and computed styles). Only the general
theme is borrowed: palettes, flat material, restraint and typography. The site's marketing layouts, mega
menus and hero patterns are deliberately **not** adopted — with one recorded exception: the two
confirmed dashboards (T-20261211-001 Employee home, T-20261211-002 Organisation overview) were
agreed with the issuer against supplied reference screens, so they use the editorial type scale, the
faceted orange hero and their own scoped CSS Module palettes. The rest of the product does not.

## 2. Tokens

All values live once in `src/app/styles/tokens.css` (`:root`) and are mirrored in `tailwind.config.ts`.
Shared base elements and primitives live in `src/app/styles/base.css`; session-only, report-only and
admin-only rules live in their own stylesheets and are imported by the surfaces that render them, so a
surface edit invalidates only that surface's route stylesheet.
Legacy names (`paper`, `plate`, `measure`, `signal`, `ready`, `graphite`, `rule`) remain as aliases so a
surface being restyled cannot break mid-flight; new work uses the canonical names. The two confirmed
dashboards are the recorded exception: their approved reference palettes are local `--heat*` /
`--rf-*` / case tokens inside their scoped CSS Modules. The Employee home's **Upcoming
Assessments** and its four analytics cards are live, with no static course counters after
T-20261217-001; the admin Organisation overview stays the approved static screen until the
level/assignment model lands, when the scoped tokens graduate into `:root`.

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

The refreshed surfaces share **one role-based type scale** (#173). Every step is a named role in
`src/app/styles/tokens.css` (`--text-*`) and mirrored in `tailwind.config.ts`; a surface uses the role class
rather than an ad-hoc size.

| Role | Size / weight | Class |
| --- | --- | --- |
| Page title | 40px serif 400 (38px ≤1023px, 34px ≤639px) | `.page-title` |
| Section title | 20px sans 700 | `.section-title` |
| Sub-title | 16px 700 | `.sub-title` |
| Question/entity title and table header | 15px 500 | `.row-title`, `table.data th` |
| Table row | 14px | `table.data td` |
| Body | 15px | `.body-copy` |
| Section sub-line | 14px muted | `.section-sub` |
| Field label | 13px 700 | `.label` / `.field-label` |
| Helper | 13px muted | `.hint` / `.helper` |
| Micro metadata (non-interactive only) | 12px | `.micro` |

Table headers are larger than their rows. Table column headers and row title links are sentence case at
medium/500 weight; no table cell is a whole-line bold block, while inline emphasis (`strong`/`b`) keeps
bold. The role scale floors at 12px; the only sub-12px exceptions in the
shipped code are compact metadata styles that predate the scale (the chat token ring's centre percentage, the
replay log's subline and the flagged-message status). Serif display is for
display only (page titles and the chat session title); UI and body copy are Arimo. **No uppercase, no
letter-spacing, no text-transform anywhere** in interface copy. Labels are sentence case and bold, not
caps. Numbers are tabular wherever they are compared in a column (`num`/`tnum`). Mono is used only for
code blocks, the examinee's authored prompt and stored replay content, never for labels or provenance.

Fonts are self-hosted WOFF2 in `public/fonts/` (`@font-face` in `src/app/styles/tokens.css`). They are free stand-ins
for PwC's proprietary ITC Charter / Helvetica Neue; if a licence is confirmed, swap the two faces without
changing the type scale. **The PwC logo is used under the client's authorisation** (#219, ADR-0056): the
header and signed-out surfaces carry the PwC lockup followed by the quiet serif **AI Skill Scanner** wordmark
and a hairline divider, and the favicon crops the PwC colour mark from the same lockup.

**Geometry and space**

- `border-radius: 0` and `box-shadow: none` on every surface. Depth comes from 1px hairlines, 2px rules
  and flat colour blocks only. No cards, no pills, no floating panels. Two controls are deliberate,
  approved exceptions, each a small functional affordance rather than a surface: the dimension-weight
  boundary grip (#189) is a rounded white pill with two vertical grip lines, a hairline and a soft
  shadow, and the Rubric Field editor's info chip (#191) is a circular ⓘ whose rule-hint list floats
  on hover/focus (the list is not a panel and carries no border radius of its own).
- A 2px black rule opens a panel or a table head; a 2px orange rule separates page sections; 1px
  hairlines divide. **One rule per section title**: a panel's own head is the section head, so no
  group-label-plus-rule band sits above another rule and no titleless rule opens a page footer (a
  dialog's own footer rule belongs to the dialog frame, not to a section). The one-line
  head is reused by the Question, Scoring, Agent and Reference conversation tabs, the in-Assessment
  Add question flow, the Question-Session register and the Evaluation result view; a group head survives only where it genuinely
  groups sub-content, never as an orphaned label.
- 8px base spacing. 40px page gutters at desktop (28px tablet, 20px phone); 56–64px between sections;
  generous whitespace inside tables and panels.
- Content container 1280px; prose measures cap around 68–78ch. The **Employee home** stays
  full-bleed at every viewport with its 1440 design type/card sizes (no 1450px frame and no
  proportional scaling). The **Admin Organisation overview** carries the page-scoped T-20261214-005
  **variant A max-width cap**: above 1440 its content frames at 1450px and centres while type,
  cards and spacing keep their 1440 design sizes. The shared recurring header (52px employee, 56px
  admin) stays full-width/fixed and is never part of a content cap.
- **Width stability**: the root reserves the vertical scrollbar gutter (`scrollbar-gutter: stable`) so
  short and long lists share one content width; each surface keeps one consistent max width; active
  filter, tab and index states change colour/underline only and never font weight; and an empty state
  takes the same content width as the table it replaces, so switching tabs or filters never shifts the
  page.
- Focus is a 2px black outline with 2px offset. The composer focus is a double black hairline. Selection
  uses the warm orange tint.
- **Motion is one grammar, not decoration**: `--ease: cubic-bezier(0.2, 0.7, 0.2, 1)` with 150ms for
  border/colour state changes, 200ms for chevrons and short fades, and no entrance animation on content.
  Nothing bounces, nothing floats, nothing loops. The only authored moment is the in-progress Turn state
  (a measured pulse) and the streamed reply arriving in place.
- `prefers-reduced-motion: reduce` collapses every animation and transition and disables smooth scroll.

## 3. Icons

One authored SVG set on a 24px grid, 1.75 stroke, drawn paths only (`src/components/icons.tsx`): chevron,
arrow, sliders, settings, copy, edit, refresh, paperclip, download, file, document, check, alert, info,
close, clock, plus, external, terminal, agent mark, sign-out, menu, eye, bin and list. The pen icon is
the existing Edit icon (`EditIcon`). No emoji, no Unicode glyph icons, no icon dependency. Icons size by
class (`icon` 20px, `icon-sm` 16px, `icon-lg` 24px); an icon that is the only content of a control carries
an explicit accessible name and the decorative ones are `aria-hidden`.

The icon-only row-action mapping is fixed: **Eye** = Preview / Open examinee view, **Bin** = Delete,
**Edit (pen)** = Edit / Config, **List** = Sessions, **Document** = Reports. Icon-only row actions render
through `IconActionLink` / `IconActionButton` as a 32px square with both a `title` tooltip and an
accessible name; Delete keeps its confirmation dialog. Primary actions, form and dialog buttons and the
Assessment builder bar's Save draft / Publish stay text.

## 4. Chrome and navigation

`src/components/AppTopbar.tsx`, `EmployeeTopbar.tsx`, `NavLinks.tsx`, `Menu.tsx`, `AccountMenu.tsx`, `PublicShell.tsx`.

- **Admin header** (56px white, `AppTopbar`): the PwC logo and the quiet serif AI Skill Scanner wordmark
  on the left — no role, no page title; primary navigation
  **Dashboard · Assessments · Manage Accounts**; a **Settings** menu (operator console only: Usage & cost,
  Configuration register, Platform record) and an **account avatar menu** (name, email, role,
  Organization, Sign out) on the right. Role appears **only** in the account menu. The 56px admin
  header is shared by every admin page so moving between admin surfaces never changes the chrome.
- **Employee header** (52px white, `EmployeeTopbar`): the PwC logo and the sans **AI Skill Scanner**
  wordmark, one primary navigation — **Dashboard · Assessments · Course Library** — and the same
  account avatar menu (round 34px). Insights is removed in v1. Every employee surface (home,
  Assessments, Assessment report, Course Library) renders this same `EmployeeTopbar`; it is fixed at
  52px and is not scaled by a dashboard sizing layer.
- **Active navigation** is a 3px orange underline flush with the header edge. Admin primary navigation
  is three places (Dashboard, Assessments, Manage Accounts); operator views live behind Settings and
  never compete with daily navigation.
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
plain text; an idle *marker* is used explicitly only where the word is still state (an abandoned Session).

A marker is allowed only for state that changes and drives a decision:

| Marker | Meaning |
| --- | --- |
| green | Ready / passed / validated / active / executed / Finished / Scored |
| orange | pending: in progress, resume only, awaiting assessment, Archived, limit or budget warning, validation in flight |
| red | blocked, failed, error, guardrail block |
| grey/idle | neutral: abandoned |

Everything else is **plain text**: question type, counts, programme versions, model ids, certificate state,
Material identifiers (`{{material_1}}`), text-format hints, "design claim", a directory's normal login
states, and a **No score** Session record. Fingerprints stay in the evidence and configuration version; admin copy
prints no hash (#167). `Archived` is normalised to the pending tone wherever it appears. The same fact is
stated once — version/readiness/model once per workbench — and provenance goes into a **details
disclosure**: Session details on the chat surface (its operational facts only) and on the Session report
(its operational facts too), while the Config View no longer surfaces a provenance aside at all. The
Preview-not-an-Attempt status marker and its disclosure copy are retired (#194): a Preview Session stays
structurally distinct without a stamp.

The enum→copy mapping is centralised in `src/lib/vocabulary.ts` and is the only source of interface
words for stored values (#174, ADR-0051):

- Session `active|finished|expired|abandoned` → In progress / Finished / **Finished** / Abandoned. A
  Session that reached its time limit reads **Finished**, with the same ready marker as an explicit
  finish; the stored `expired` token stays frozen for historical records and analytics, and "Expired" is
  retired as a current state word. The mapping stays total over every enum value.
- Assessment-level Attempt `in_progress|submitted` is stored on `assessment_attempts`; the employee
  surfaces show the derived row state **Not started** / **In progress** / **Scoring** / **Completed**
  (a time-limit end is still Completed, with `submission_reason = time_limit`). The Final Score always
  carries its Attempt context. There is no per-Question Attempt state word: a Session record's own
  status maps as below.
- Session record (the per-Question `attempts` row) `unscored|scoring|scored|failed` → **No score** /
  Scoring in progress / Scored / Assessment failed. A finished Conversation Session whose Question has
  no instrument reads **No score** as plain text with **no marker** — never a fabricated score and
  never a promised assessment. The words "Not assessed" are retired; the stored `unscored` token stays
  frozen. In an Attempt result a Question with no scored Session counts 0 without a per-Question
  explanation.
- guardrails `allow|warn|throttle|block` → Allowed / Warned / Throttled / Blocked.
- validation `passed|failed` → Executed / Execution failed — the certificate is an execution record, not
  a pass line. A replay case reads Judged / No judgement.
- Artifact kinds and scan states read as phrases (Generated file, Scanned clean, …).

**Raw database tokens never appear as interface copy.** The refused-prompt label is the report's
**Examinee · Blocked message** with its **Message blocked** notice, and the two guardrails are named by
their configuration names, **Prompt injection** and **Relevance check**.

## 6. Primitives

- **Buttons**: primary = orange fill with a black 16px/700 label, height 44px; hover becomes black/white.
  Secondary = transparent with a 2px black rule, hover inverts. Ghost/quiet and link buttons for tertiary
  actions. No radius, no shadow, no icons-without-labels unless the control is an icon action with an
  `aria-label`.
- **Icon actions** (`icon-btn`, `IconActionLink` / `IconActionButton`): 32px square, hairline hover, with
  a `title` tooltip and an accessible name; the row-action mapping is Eye Preview / Open examinee view,
  Bin Delete, pen Edit / Config, List Sessions and Document Reports, and Delete keeps its confirmation
  dialog. Message copy/edit/regenerate controls are icon buttons visible on hover and focus on pointer
  devices and always visible on touch viewports. The field info chip is the one smaller visual (18px)
  that keeps the 32px pointer target (#191). Primary actions, form/dialog buttons and the builder bar's
  Save draft / Publish stay text.
- **Fields**: 1px hairline, 46px height, focus is a 2px black inset ring. Textareas grow. Labels are
  sentence-case bold 13px (`field-label`); hints are 13px muted. Errors sit beside the action that
  produced them.
- **Panels**: a 2px black rule opens the block (`panel`/`panel-head`); inside, flat hairline tables and
  definition lists (`kv` rows). No box around a panel.
- **Tables**: `table.data` — 2px black head rule, 1px row hairlines, no zebra strips, tabular numerals,
  right-aligned numeric columns; table column headers are sentence case at medium/500 weight, row title
  links are medium and no table cell is a whole-line bold block; narrow screens stack rows into
  labelled blocks instead of scrolling the page sideways.
- **List controls** (`ListControls`, pure helpers in `src/lib/list-controls.ts`): the one shared toolbar
  for lists — keyword search, facet filters, `Sort by` and a result count. **URL-held mode** serves
  server-driven lists with a GET/navigation that preserves the query; **controlled mode** serves
  client-side lists through caller-owned state. The pure helpers parse and serialise the canonical
  query, resolve sort order and match keywords and facets. List filters render as labelled selects with
  an All option; active state is colour/underline only. The admin Assessments list, Manage Accounts,
  the Session register and the employee Assessments list all use the shared toolbar (#415–#417).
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
- **Guardrail cards** (Guardrails): two flat cards, **Prompt injection** and **Relevance check**, always
  enforced so neither carries an enable checkbox or an "Always on" badge. Each card is its name, one
  line of what it does, only its controls, and (Relevance check) the threshold hint, the always-block
  action stated in words and the required **What counts as task-relevant for this question?** statement.
  There is no classifier choice and no reset action.
- **Rubric rule blocks and editor** (Rubric Fields): one stacked list of full-width rule blocks per group.
  A rule block's title line carries the field Title on the left and, on the right, the **Scoring rule**
  in plain words (with its **Target Value** where the rule uses one) and the Weight, with the pencil and
  cross actions pinned to the block's top-right corner. The Assessment criteria renders multi-line
  underneath across the whole panel width, with the author's line breaks preserved. The
  **rubric editor card** opens under the rule at full width as a bordered white card with a 2px top rule
  and the fields Title, Assessment criteria, Scoring rule (Yes / No, Full at target, Zero at target; a
  retired Count at most field keeps its historical wording), Target Value (count rules only; hidden
  for Yes / No) and Weight; Title and Assessment criteria span the panel while Scoring rule / Target
  Value / Weight keep their three-up row. At narrow widths the title line wraps — title first, then the
  metadata — while the actions stay top-right and the criteria stays full width, so nothing scrolls
  sideways. A Conversation field's Assessment criteria offers the same click-to-insert template-identifier
  chips (reserved variables and Material titles) and hover/focus preview as the system prompt (#216),
  inserting at the criteria caret;
  a reference that no longer resolves (renamed title, item toggled out of the Agent's context, unknown
  name) warns inline before Save with the save path's wording. The Scoring rule's info chip lists every
  rule's one-line hint at once — what each Target Value means — and marks the field's current rule (#222);
  a stored retired rule keeps its own historical wording in that list. There is no Dimension control (the
  group defines it) and no source-reference authoring; stored plain-word provenance is displayed only. The
  **Browse defaults** dialog is one global library of the framework-derived fields, read as
  **Delegation** / **Description** / **Discernment** / **Diligence** tabs; case-specific Deliverable
  fields and self-designed composites are not offered there.
- **No read-it-inline action** (Materials): the former `View text` / `Preview text` toggle is retired.
  The original file is the download for a file item, so there is nothing to expand inline; an item
  carries its two channel switches, **Shown to examinee** and **Shared with agent**, plus the two
  independent permissions **Allow download** and (on both weighted Question Types, Single prompt and
  Conversation) **Attachable to prompt**, each with an explanatory info tooltip (#389, #399, #408).
- **Replay log**: the wide dialog is sectioned rather than one appended column, using the shared section
  switcher and never writing the URL hash. A Conversation replay opens on **Overview** (validation
  status, issued date, **Assessor model** and assessor identity, plus its stored validation dimension
  roll-up: dimension and how it is measured · score · weight · earned · available · full marks
  requires), then **Transcript** (the stored replay Turns — each examinee input and the Agent reply; the
  final reply is the judged deliverable) and **Scoring**. The header sub-line reads
  `Reference conversation replay · issued <date> · <model>` (the model falls back to "model not
  recorded") and never prints the word "assessor" or the protocol version. A Conversation replay's
  **Scoring** section mirrors the Session report's Scoring tab (#192): the stored weighted total as the
  **Score** hero and the **Dimension · Weight · Weighted Score** table closed by its **Total** row, then
  **Breakdown of Deliverable score** / **Breakdown of Prompting score** with the report's shared
  subtitle and its collapsed field rows (title, stored overview, scoring rule immediately left of the
  percentage; expanded, **Instructions given to the assessor** → **Scoring Criteria** → the counted/found
  evidence). The replay log also prints the certificate's **effective weights** and their **source**
  (owning Assessment, Question fallback or recorded legacy Question weights, #428, ADR-0085); when the
  owning Assessment's current weights differ from the stored ones it shows a **Needs revalidation**
  marker without changing the stored Reference Score, roll-up or Ready status. The report-only aids are absent: no **Feedback** block (no tip, no-action line or Related
  course line) and no peer comparison at any level. A certificate that stored no dimension roll-up or no
  judged field evidence explains the gap instead of printing a fabricated score or field. There is no
  declared-submission entry: Validation judges the replay's own final response (#145). A Single prompt
  replay keeps **Replay** (the reference prompt as the replay input, Reference Answer and Agent
  output) and **Field evidence** unchanged. The failed-validation note and the "no replay log stored" state sit in the
  section they describe. The modal head (title, subtitle, status stamp, one Close) is unchanged, and the
  footer carries **exactly three edit links** — **Edit scoring rubric**, **Edit system prompt** and
  **Edit reference turns** on a Conversation (Edit reference prompt on a Single prompt) — that close the
  log, switch the workbench to the matching tab and scroll its section into view.
- **Rail Result head** (Validation): the settled certificate reads **Result** with its status on the
  left edge beside the label, then Issued, **Assessor model**, Reference score and one **View replay
  log** action.

## 7. Admin surfaces

`/admin/dashboard`, `/admin/questions` (redirects to Assessments), `/admin/questions/new` (redirects to
Assessments), `/admin/questions/[key]/config`,
`/admin/questions/[key]/sessions`, `/admin/questions/[key]/examinee`, `/admin/assessments`,
`/admin/assessments/[id]`, `/admin/assessments/[id]/preview`, `/admin/people`, `/admin/cost`,
`/admin/configuration`, `/admin/platform`.

- **Dashboard**: the confirmed **Organisation overview** (T-20261211-002). A full-width page head
  (serif title, Organization · quarter · headcount, a Function segmented control, a team select and
  Export — the filters and Export are illustrative in this cut), then one aligned 2x2 grid: two
  ring-stat tiles over the individual-score plot (one dot per assessed employee inside the
  Foundational–Fluent bands, pattern-coded company/Business/IT benchmark lines, level pills and a
  0–100 axis); three 270-degree target gauges with the 60% tick; a Function x Department heat map
  with a five-step orange scale and legend; and the Employees list whose Complete / In progress /
  Not started tabs and level badges open an assigned-work window (shared Dialog primitive;
  Escape, backdrop and Close return focus). The page stays the **approved static screen** until the
  level/capability/assignment model is specified: every figure comes from the approved static
  figure module, not from stored Sessions, and the client surfaces carry no provenance label. It
  fits one screen with no page scroll at 1440x900, 1440x1080 and 1280x800, and stacks with normal
  scrolling below 1081px.
- **Assessments list**: `/admin/assessments` — the shared **List controls** toolbar (keyword over
  the name, **Status** All / Published / Draft, **Assessment type** All types plus the three types,
  and `Sort by` Updated newest default / Name A–Z / Status) held in the URL, over one table of
  **Assessment · Assessment type · Examinees · Questions · Submission · Status** and the eye Preview /
  bin Delete / pen Edit row actions. **Submission** is the distinct submitted-employee count out of
  the named Examinees (`N of M`): employees with at least one submitted Assessment-level Attempt
  (Preview Runs never count). The monitoring read model also carries Started, in-progress and
  submitted Attempt counts. There is no Reports column. Each row's **Preview** action is an eye icon
  button that opens the material-valid Assessment preview, or stays disabled with the first blocker's
  reason when the gate is closed; Delete is a bin icon button that confirms, and Edit is a pen icon
  button into the builder. A **New assessment** action creates a draft immediately (`Untitled assessment`, default Assessment type `Foundational AI Skills`) and opens the builder on Details; the old `/admin/assessments/new` form redirects to the list. The Assessment name cell
  carries only the name link into the builder.
- **Assessment builder**: `/admin/assessments/[id]` — a left Index of label-only sections (**Publish ·
  Details · Questions · Scoring · Examinees · Attempt policy · Report granularity**) beside one open
  section page under a persistent builder bar (**Preview assessment · Save draft · Publish**). No
  tab prints a descriptive lede or subtitle; field hints, validation messages, blocker lists and
  empty-state copy remain. Details authors the name, description and the optional display-only
  **Due date**; Attempt policy authors the required **Time limit (minutes)** (5–180 minutes for
  300–10800 s, one clock from Start) plus **Maximum attempts / Unlimited attempts** and the
  **Final score** aggregation. Questions adds placeholder Questions in place with **Add question**
  (`New {Question type} question`, Not ready, appended to the order) without dropping unsaved
  builder edits; the row title / pen opens Config View and the row actions are pen Config, eye
  Preview, list Sessions and the remove icon. The **Examinees** section shows the selected named
  Examinees in one table (**Name · Email · Job title · Function · Department · Remove**) under the
  `N Examinees selected` count and **Add examinee**; there is no inline search, filter or result
  list. **Add examinee** opens a right-hand drawer on the shared **Dialog** primitive with the shared
  **List controls** toolbar (Keyword, Function and Department facets, `Sort by` Name A–Z / Job title /
  Function / Department), a scrolling directory table of every Employee with a checkbox per row,
  **Select all matching** / **Clear matching** over the filtered set and a live selected count.
  Selection applies live to the builder draft; **Done**, Escape and a backdrop click close the drawer
  and return focus to **Add examinee**. Function and Department remain convenience filters only —
  delivery is still to explicit named Examinees, and account / invite semantics are untouched.
  Publishing freezes the Questions and order, weights,
  Attempt policy, time limit, due date, Examinee snapshot and report granularity into an immutable
  version. **Preview assessment** follows the same material-valid gate and previews the saved
  Assessment.
- **Assessment preview**: `/admin/assessments/[id]/preview` — the admin **Preview Run** journey. It
  walks the version's Questions in order through the shared Examinee View runners (a never-published
  Draft previews its saved Questions; a published Assessment previews its latest published version),
  shows the Assessment time limit for reference without enforcing an Attempt clock, and discloses
  itself with one persistent word-only shell line **Preview Run — no Attempt recorded**. Entry is the
  Preview action on the Assessments list row and **Preview assessment** in the builder bar. The gate
  is **material-valid** (Ready gates employees only): each Question is checked with the same rule
  and reason as the Assessments list, Session register and Examinee preview page; a blocked gate shows
  the reason and the blocker list. The journey offers **Next question** and on the last Question
  **Finish preview**, ending on the **Assessment report in preview mode**, computed in memory from
  the Preview Sessions with the same aggregation, learner label, strengths/gaps and **Next steps** — no
  cohort, no percentile, no Final Score and no Attempt context — with **Back to Assessments**, **Open
  builder** and **Preview again**. Preview Runs never create an Attempt, a report row, a monitoring
  count, a peer or a percentile; their Preview Sessions remain in the Session register's **Preview
  Runs** table.
- **Manage Accounts** (`/admin/people`, T-20261214-004): a **Directory-led** page with the page-head
  **Manage Accounts** title/subtitle and one **New account** primary action; the always-expanded
  Employee access form is retired from the page flow. **New account** opens the add-account workflow
  in a **right-hand drawer** (the ticket's recommended placement A), a right-hand panel of the shared
  **Dialog** primitive: the current shipped **Employee access** heading and copy (including the
  Account-column guidance), Name / Email / Job title / Function → Department selects and **Create
  account & invite**, plus Cancel and a secondary **Close** button (icon plus label). The shared
  Dialog carries the backdrop, focus trap, Escape/backdrop close and scroll lock; the caller focuses
  Name and returns focus to New account; a failed submit retains the typed fields and shows the
  shipped error. The invite-link result is a state of
  the drawer (sub-heading, copy, link, **Copy link**, **Done**, **Create another account**); **Done**
  closes it and leaves the link in the **Invite links to pass on out of band** band above the
  Directory, and the new account appears in the Directory with its **Invite pending** state and
  Reissue link action. The Directory table keeps the Account column and the Invite / Reissue
  semantics (Not invited · Invite pending · Active), and uses the shared **List controls** toolbar
  (#416): a Keyword search over name, email, job title, Function and Department, Function and
  Department facets (Function narrows Department), `Sort by` Name A–Z / Function / Department /
  Account state held in the URL with client-side filtering over the loaded Directory, the live
  `Showing … people` status and the honest empty state.
  The retired `/admin/employees` path permanently redirects to `/admin/people`.
- **Config workbench (Config View)**: one save bar above four task tabs, with the **Validation** rail
  fixed in the aside. Reading down, the save action bar (**Save** · **Save & validate** · **Archive /
  delete**) and its **Saved** / **Not saved** message come first, then the tab strip, then the active
  tab panel. An imported configuration adds a neutral **Imported** draft note in that same slot (it is
  not a save result), and import refusals render as an alert beside the config-file actions. A right-aligned config-file cluster holds **Import config** immediately left of
  **Export config**: Export downloads the last saved version as `<key>-config-v<version>.json`, a
  `pfe-question-config/2` file carrying the immutable snapshot plus provenance (Question key and
  type, version, saved-at, actor and the three fingerprints) and an `assets` array with the bytes
  of every referenced file Material, image Material and reference upload (#426, ADR-0084), and is
  disabled with its reason until a version exists; Import validates the picked file against the
  same contract, asks before discarding unsaved edits and loads it as an **unsaved draft**, so
  Save remains the only writer and import never appends a version by itself. A v2 import recreates
  the content-addressed immutable Question Assets from the embedded bytes, so it works without the
  source deployment; legacy `pfe-question-config/1` files still import while their Asset ids
  resolve. The file cap is 10 MiB. Answer-key files carry no Materials or assets (#421). The tabs are **Question · Scoring ·
  Agent** and, on a Conversation, **Reference
  conversation** (a Single prompt keeps **Reference Prompt** there because its tab stores Test cases, not
  a conversation). Every section opens with exactly one **one-line section head**: a single 2px rule,
  the title, a short sub-line and then the controls — identical on every tab (the Validation rail is the
  one flush exception: it opens the aside with no rule above it). The **Question** tab carries Question
  design, the weighted Question Types' Materials, Capabilities and Guardrails, and no Question type
  control (the type is fixed at creation) and no type-change warning. An **Answer-key Question**
  offers no Materials plate and no Materials copy control (#421, ADR-0082). **Materials** are their own
  plate on the weighted Question Types with head actions
  **Add file** and **Upload file**, the supporting-materials sub-line, the per-item type and provenance
  (Authored in the app / Uploaded file), drag reorder alongside the keyboard move controls, the two
  channel switches **Shown to examinee** and **Shared with the agent**, and the per-item permissions
  **Allow download** (default off) and, on both weighted Question Types (Single prompt and
  Conversation), **Attachable to prompt** (default off, independent of download). Both permissions
  carry an info tooltip explaining what they mean; the
  per-item identifier chip and the `View text` / `Preview text` action are retired.
  Each title is the Material's prompt identifier (#215), so the editor flags a blank, duplicate,
  brace-containing, reserved or legacy-alias-shaped title inline with the exact words Save and Ready
  refuse with; the hidden `{{material_N}}` alias is never shown or offered.
  **Capabilities** names the three file capabilities in plain words — **Attach documents**, **Attach
  images**, **Download files the agent creates** — with one-line descriptions; editing and retrying
  earlier messages is always available, so branching is not a toggle. **Guardrails** are the two
  always-enforced cards described in §6 (Prompt injection, Relevance check) with no checkboxes, badges
  or classifier choice and the required task-relevant statement. An **Answer-key Question** (Multiple
  choice or Ordering) offers no Agent, rubric, Guardrails, Limits or Reference surface: Multiple choice
  keeps Question design and **Answer options** (auto-lettered options with the correct toggle and the
  optional Rationale), while Ordering offers Question design and **Ordering items** — plain-text rows
  with a position number and no correct/incorrect flag, authored top-to-bottom as the answer key, under
  the subtitle **The top-to-bottom order is the answer key**, with the optional Rationale. Both item
  lists use the shared grip drag and keyboard reorder, show the specific Ready reason inline while the
  key is incomplete, and carry no Materials (#421, ADR-0082). The Question no longer authors a
  Function, dimension weights, an Attempt policy or a time limit (#325, #341): those are
  Assessment-owned (ADR-0059, ADR-0062, ADR-0065) and an inline note on the Scoring tab says so,
  while stored legacy values stay readable for historical Sessions. The **Scoring** tab opens directly on the
  rubric section, which holds the group switcher — **Deliverable (N)** / **Prompting (N)** /
  **Token Efficiency** on a Conversation, **Output (N)** / **Prompt (N)** on a Single prompt, the first
  group default, with each count the live number of fields in that group and Token
  Efficiency uncounted. The five locked Conversation rubrics read as labelled blocks — a small-caps
  **Criteria** label over the platform-owned wording and a separate **Question-specific guidance**
  block under a hairline; their editor offers only the guidance. Authored Deliverable rows show Title,
  Assessment criteria, Scoring rule, Target Value and Weight, open the shared editor in place, and can
  be reordered by dragging or with the keyboard move controls. Both editors' prose fields open the same
  **Insert** picker (Material titles and the reserved Question variables) with a preview of exactly what
  the chosen identifier inserts (#216/#274). One icon-only **+** action (accessible name and title
  **Add field**) sits in the section head. **Browse defaults** and its global 4D field library are
  retired from the view (ADR-0057). The **Token Efficiency** group has no rubric fields:
  it authors the **Target token usage**, shows the read-only **Session token limit** ("set on the Agent
  tab") and states the rule that the target must not exceed it. The **Agent** tab holds Agent
  configuration, the optional **Files in the deliverable** capability (CSV / TXT / MD / XLSX,
  default off; the chosen subset bounds the agent's file Tool, with the empty-selection warning
  and the note that created files are assessed with the deliverable) and one always-visible
  **Limits** section: the **Session token limit** (the hard cap, no
  Turn cap) with its one-line explanation, then Output characters, Turn input characters, Submission
  characters, Max file bytes and Files per Submission. The Target token usage is **not** authored here any
  more; **Reset to defaults** restores the numbers this section authors and leaves a recorded target
  untouched rather than dropping or inventing one (#183). **Temperature** carries the one-line range
  hint `0 = deterministic, 2 = creative · Default 0.3`, associated with the input through
  `aria-describedby`; a newly created Question's Harness Profile starts at that 0.3, while a saved
  profile keeps its recorded temperature. Advanced sampling is retired from the console: Top-p and
  Reasoning effort stay stored engine values. The system prompt is **optional** on a Conversation and a Single prompt
  (empty means no system prompt is sent), with the **Preview the final system prompt** disclosure
  showing the rendered prompt with no explanatory line and no identifier blocks; the same one **Insert**
  picker inserts a reserved Question variable or a Material title at the caret and previews exactly the
  text it would insert (#215/#274). The hidden legacy `{{material_N}}` and `{{questionContext}}` aliases
  validate and resolve for an already-saved prompt but are never offered. A goal larger than the Session token limit is refused with both numbers beside the save
  actions and nothing is saved. The **Reference conversation** tab holds, on a Single prompt, one
  **Reference prompt** — the prompt Validation inserts and the judge scores the agent response
  against, with the one-line description **The one prompt Validation inserts and replays; the judge
  scores the agent response against this Question's rubric**; there is no case list, count, Test
  Case id, per-case input material or live-run radio (T-20261214-001, ADR-0064) — plus, since #410,
  an attachments list offering a local **Attach file** upload and, since #419, one **Attach material**
  picker per Reference prompt and per Reference conversation Turn — eligible forwardable Materials
  only, with a two-pane list and preview (file metadata plus an extracted-text excerpt, an image
  thumbnail when a signed Asset URL exists, or an honest empty state), multi-select checkboxes,
  checked-disabled **Attached** rows, **Attach**/**Done** and the attached list with **Remove** —
  replaying with the prompt during Validation and never shown to examinees (ADR-0077). On a Conversation the tab holds the ordered reference turns a
  Validation replay runs, with the one-line description **Validation replays this conversation**.
  An icon-only **+** in the section head (accessible name and
  title **Add turn**) appends a Turn; each Turn shows only its input under a **Turn X input** heading —
  the optional per-Turn Label is retired (#198), a legacy stored label is dropped on re-save and
  Validation's Turn cases read **Turn N** — while Turn removal is a cross icon in the row's top-right
  corner and the row reorders by its grip. There is no authored submission field, because
  Validation judges the replay's own final Agent reply and generated Artifacts (#145). The **Validation**
  rail keeps its name, shows readiness, **Run validation**, and the settled **Result** with the status on
  the left edge, Issued, **Assessor model**, Reference score and one **View replay log** button (§6).
  Version, readiness reason and certificate state appear once each; the provenance aside, its
  History/rollback list and the seed attribution are retired. Helper copy stays functional;
  warnings are reserved for actions that need one; archive / delete opens in the shared **Dialog** from a
  quiet save-bar trigger (the Lifecycle explanation, archive/restore, permanent delete with its
  confirmation steps, the archived-state note and action errors inside the dialog body); action errors
  stay beside their action.
- **Configuration register / Platform record**: read-only operator views behind Settings. One row per
  Question with readiness, instrument, agent, budgets, certificate and Reference Score; provider mode,
  secrets-configured and screening/egress flags are explicit state. The register stacks on phones.
- **Session register**: the per-Question list of terminal Sessions — **Employee Sessions** and **Preview
  Runs** in two flush tables under one 2px rule each, sharing one fixed
  Employee/Score/Submission Time/Report column grid with left-aligned headers and cells, the preview
  table reading **Preview run · Score · Submission Time · Report** with stable finish-order **Preview 1
  / Preview 2** values. The header is the Question title with its type, readiness and the counts
  **N Employee Sessions · N Preview Runs**; the Sessions filter offers **All Sessions / Employee
  Sessions / Preview Runs**. Score-only rows for scored Sessions, a plain unmarked status word for a
  no-score row, no Conversation stamp and no duplicate rule above the first table. No statuses link or
  route is offered. Abandoned work is excluded and no internal Session or Attempt number is printed.
  Employee Sessions are one Question's record inside an Assessment Attempt (or a legacy direct
  Session), never Assessment-level Attempts. Every row links to the shared admin Session report. A
  URL-held filter bar above the tables narrows by employee name or email, Session origin, score state
  and finished date (#225); a filtered view never renumbers the Preview Runs. The Evaluation result
  view's **Rubric evidence** grouping uses the same one-title-per-rule rule.

## 8. Session report

`src/components/report/SessionReport.tsx` is the admin's read-only per-Question **Session report** for a
stored Session record — one Question's Session inside an Assessment Attempt, a legacy direct Session,
or a Preview Run — mounted at the `/sessions/<session id>` route. It is an admin surface: an employee
visiting the route is redirected to the per-Attempt **Assessment report** for the Attempt the Session
ran under (a legacy direct Session is refused). Its one action is the admin-only **Export CSV** download
(#418); it never recalculates a score and never fabricates one.

- The page header owns the Session's state (a finished Session reads **Finished** whether it finished
  explicitly or hit its time limit; a `pending` Session record in an in-progress Attempt reads
  **Pending scoring** until Submit assessment scores it; abandoned reads Abandoned; the
  "Not calibrated — evidence attached" label). The report does not restate its own read-only nature: the closing read-only sentence and the
  page footer are retired. The active-session screen keeps its own "Session report is frozen at finish"
  footer, which explains a different state.
- The record is **sectioned, not one long scroll**: `ReportSections` renders **Scoring · Transcript ·
  Deliverable · Interrupted attempts · Session details** in that order for a Conversation, and
  **Scoring · Transcript · Interrupted attempts · Session details** for a Single prompt (#411), with
  only the sections that apply to the Question Type and stored data present. **Scoring is the default**
  (the first rendered section); an unscored Conversation or Single prompt opens on Transcript.
  **Overview is retired** (#178), and a stale `#overview` deep link falls back to the first rendered
  section. A section is deep-linkable (`#scoring`), follows browser back/forward, and is a proper ARIA
  tab set with a roving tab index and Left/Right/Home/End keyboard operation. Only the active section
  is mounted. Single prompt adds no **Deliverable** tab.
- **Score** is the measured result, not an explanation of the scoring model: the hero prints the stored
  total out of 100, and one flat table with the columns **Dimension · Weight · Weighted Score** prints
  each dimension's weight share and weighted contribution (`14.1 / 45`), closed by a **Total** row
  (`100%`, `N / 100`). Numeric headers and cells are right-aligned. No subtitle, computation or
  full-marks sentence is printed here, and there is no separate field "Not elicited" label — the
  field evidence states it.
- **Peer comparisons** sit on the same single 0–100 track used at field and breakdown level: a fill, a
  dashed **Peer average** marker, the peer Session count and a signed delta line (`+5.7 points above peer
  average`, `Level with peer average`). An **Overall peer comparison** sits beside the Score hero. The
  seam only counts other employees' stored **scored** Sessions at the **same Question in the same
  Organization** (Preview Sessions can never contribute), averages the stored dimension/field results and
  blanks a measure the viewed Session did not store. Under **3** peer Sessions the track renders the fill
  and count with **Not enough peer attempts yet** and no marker or delta (ADR-0048).
- **Field evidence** is the report's own presentation (#180, ADR-0048): each rubric field is a collapsed
  row with the Title, the assessor's one-line overview when stored, and the Scoring rule immediately left
  of the percentage. Expanded, the order is **Instructions given to the assessor** (a nested disclosure
  carrying two labelled sanitised-markdown blocks, **Assessment criteria** from the stored field
  description then **Question-specific guidance** when authored, both verbatim with template identifiers
  unresolved, #418) → **Scoring Criteria** (the
  assessor's explanation) → the counted/found evidence (**# / Item / Description** with verbatim quotes
  for count rules; one description for Yes / No; a not-elicited field explains why) → **Feedback** with
  the **Prompting tips** or the full-marks no-action line, the field's peer track and one **Related
  course** line (a documented placeholder marked "(coming soon)"). The stored tip is general prompting
  guidance the employee can apply in any session — not a correction about this field (#193, ADR-0047
  amendment) — so the Feedback block labels it **Prompting tips:**. Breakdown sections are headed
  **Breakdown of Deliverable score** / **Breakdown of Prompting score** with the shared subtitle and
  a percentage + field-count aside. A historical
  Session record renders only the content it stored; no overview, criteria, tip or peer figure is ever
  fabricated. The Admin Preview result view keeps its older `ScoreSummary` presentation; a Conversation
  replay log reuses this Scoring presentation (the Score plate and the field breakdown rows) without the
  Feedback block or peer comparisons (#192), and its Overview keeps the validation dimension roll-up and
  assessor model row.
- **Transcript** holds the Conversation active path with per-Turn tokens/latency/model and Turn
  Artifacts, labelled **Examinee · Turn n** / **Agent** with Agent replies through the sanitising
  markdown renderer. For a Single prompt, the Transcript holds the recorded Turn's submitted prompt,
  every Agent Under Test run/reply (each Repeat Count run separately, with its tokens, latency and
  model; or the stored aggregate reply when per-run evidence is unavailable), file inputs attached or
  forwarded, generated Artifacts and the guardrail, refused and interrupted facts in Event order. The
  Single prompt Scoring section no longer repeats the Agent output panel; a historical record that
  stored only a result-level Agent output shows it in the Transcript without inventing other evidence,
  and a record with no frozen Turn or Agent-output evidence shows the honest no-transcript note
  (ADR-0078). Guardrail facts are read **inline where they happened**, in the Session Event order:
  one notice per recorded **warn** or **block** verdict carrying the outcome word, the shared
  human-readable rule or screening-category copy, the reason, the source label where recorded and the
  screening-unavailable marker for a classifier outage. Cap alerts (Session token warning/exhaustion,
  reply-length block, Tool-step-limit block) are ordinary guardrail verdicts and appear the same way.
  Allow verdicts are never rendered. A guardrail-refused input appears verbatim labelled **Examinee ·
  Blocked message**, with no Turn number, under one **Message blocked** notice that names the
  configuration guardrails **Prompt injection** / **Relevance check** with their reasons and states no
  Session bookkeeping. Tool calls and Skill invocations stay recorded in the Event log and the frozen
  evidence but are not rendered, and there is no separate guardrail-verdict table.
- **Deliverable** holds the confirmed final response — the last Agent reply on the Active Path — with
  signed download links for the files the Agent generated on it (a historical Session shows the
  Submission it stored, never recomposed); its explanatory subtitle is retired.
- **Interrupted attempts** prints each Turn the examinee stopped mid-reply with its input verbatim and
  how long it ran, marked not counted.
- **Session details** holds the operational facts as plain rows: Question, Function, Question type,
  Examinee (or "Not attributed — Preview Session"), Started, Finished, provider model, **Target token
  usage** when recorded, Score out of 100, and the stored Attempt policy in words. The Question key, the
  delivered image-materials row and the closing evidence sentence are retired. It prints no internal
  Session or Attempt number, and no configuration version, hashes, Harness Profile, effective prompt or
  Materials list.
- A Preview Session reuses the same report; when its pinned instrument has rubric fields it is judged like
  a Session record and shows its preview score in Scoring, while it still never becomes an Attempt.

## 9. Examinee View — the Session runner surfaces and the chat surface

The Examinee View is what an employee takes and what an admin previews: identical behaviour. One
shared **Session runner** owns both Question surfaces across the direct, Attempt and Preview
deliveries; a delivery-mode seam carries only what differs between them (the Session start payload,
whether the Attempt clock applies, resume, where finishing goes and the Preview
disclosure), and the policies that follow from the mode derive from it. Inside an
Assessment Attempt the runners carry the shared **Attempt band**: it keeps only the Question
position (`Question N of M`) with **Previous** and **Next** and **Exit assessment** (#423). The
Assessment name and the Attempt position no longer appear in the band; Assessment/Attempt context
stays on the Assessment report and the Assessments list. The one **Time remaining** countdown
lives in the session header, derived from the
server's Attempt deadline and never pausing; expiry asks the server to auto-submit and opens the
per-Attempt Assessment report. **Exit assessment** opens a truthful confirmation dialog: leaving keeps
the Attempt in progress and the timer running, and the Attempt resumes from the Assessments list or
home (there is no abandon action and no submit-and-exit). **Every Attempt is the quiz journey**
(#372, extended by #376/#377): the Attempt band carries **Previous** and **Next** arrows either side
of the Question position, there is no per-Question **Submit & evaluate**, **Submit conversation** or
handoff overlay, and the header's one **Submit assessment** submits the whole Attempt — there is no
per-Question report link in the journey and no Attempt overview page (Start / Resume / New attempt
resolve straight into the current Question). Moving with an arrow records the answer as a pending
Session (Multiple choice selection, the Ordering arrangement, the Single prompt run, or the finished Conversation) with no
score and no judge; an answered Question reopens with its saved answer (Multiple choice, Ordering and Single
prompt editable and re-answerable; an unanswered Ordering Question reopens in its stable scrambled order and an answered one in the submitted order; a finished Conversation read-only). **Next always advances when navigation is ready** (#420, ADR-0083): an empty Multiple choice, untouched Ordering, empty Single prompt or zero-Turn Conversation is a skip — no Session record is created and the Question stays unanswered, counting 0 at Submit with no new skipped state — while a valid Single prompt, touched Ordering or Conversation with Turns saves; a non-empty Single prompt below its 10-character minimum keeps its block. **Submit assessment** is always available in an in-progress Attempt; when unanswered Questions remain it opens one confirmation dialog (**Keep working** primary, **Submit assessment** secondary) and otherwise proceeds directly, saving the current answer first and settling live Sessions. Judging starts only at **Submit assessment** or the deadline auto-submit; the report then opens in its scoring or completed state.

**Single-Turn runners** (Multiple Choice, Ordering, Single prompt) keep the page shell: a serif question title and
ledge, the Statement and one response surface, a countdown, and (for Admin Preview Runs only) the result
view. An **answer-key Question** (Multiple choice or Ordering) renders the **simple single-column surface** on
every mount (#422): one centred card with the Question statement at the top and the option buttons or
Ordering grip list below, and no left case-file rail, Materials viewer, Expected output or Brief/Materials
header controls; the trimmed header (title, time, Submit), the Attempt band and Exit, and the quiz
skip/Next/Submit behaviour stay. The Question-type marker is the label only (`Multiple choice`,
`Ordering`, `Single prompt`, `Conversation`) and the single-turn header carries no sub-line (#423);
Conversation keeps its `Conversation · <model>` sub-line. A weighted **Single prompt** keeps the
resizable workspace: the rail
with Statement, Materials and Expected output, and the split below. On desktop the
Materials | Response split is resizable — a 24px drag handle with a 1px hairline, keyboard operable as a
vertical separator (Arrow keys, Home/End) and restored from browser storage per surface; double-click
restores the designed 5/12 split. Below 1280px the panes stack and the handle is not rendered.
**Expected output** is shown in the brief rail throughout a weighted Single prompt and Conversation Session
(an answer-key Question has no rail and shows none); the earlier hidden-while-working rule (#226) is
superseded (#343, ADR-0065). The
result view (Admin Preview Runs) shows the weighted total, the dimension scores as a labelled flat strip,
the answer key or the same explanatory field sections the Session report's Scoring section uses
(measurement, formatted score and progress, full-marks requirement, judge evidence), and the agent
output, all read-only. An **Ordering** response surface shows the same items in a stable scrambled
order — positions 1..N, no item labels from the answer key and no editable item text — in a reorderable
list with the shared grip drag and keyboard fallback; its Preview result and the admin Session report
show the **Answer key** plate: the submitted sequence against the answer key, position marks, the
exact-order outcome and the optional Rationale, with no judge evidence panel (#402). The Score
explanation uses Ordering wording — full marks means every item is in the correct position and no judge
is involved. A Preview finish keeps its **View report** path. Inside an Attempt the quiz
journey never shows a per-Question finished handoff or result: moving saves the answer and the
report waits for **Submit assessment**. A legacy direct employee finish shows no immediate
per-Question result, answer key, feedback or Session-report link and returns to the employee home.

**The Conversation chat surface (focus mode; `src/components/examinee/Chat*`, Variant A "case file")**
has no app chrome:

- **Session header**: 2px orange rule, back link, question title (serif) and the one sub-line
  **Conversation · <model>** — there is no separate harness/version line. The time remaining,
  **Session tokens** as a small circular ring whose filled arc is used/limit and whose
  centre is the percentage used, and the **Submit conversation** primary action sit in the header.
  Hovering or keyboard-focusing the ring opens a tooltip with the exact used, limit and remaining
  figures and the one-line explanation, and the ring's accessible name carries the same numbers. A
  warning from 80% and the exhausted state keep the shared state colour plus a visible state word with
  the square marker and the polite live region; with no recorded limit the ring degrades to a
  used-tokens measure with no percentage. A keyboard-operable **Session details** popover (model, Session
  token limit, tokens used, started), **Brief** and Exit follow. **Time remaining** and **Session
  tokens** sit on one line. There is no Turn counter on the examinee surface (ADR-0043).
- **Case-file rail** (336px by default, grey, resizable on desktop by dragging its trailing edge or with
  the keyboard; double-click restores the default): the **Problem statement** and **Expected output**
  (through the sanitising markdown renderer) and the Materials, with **Download** (Allow download) and
  **Attach to prompt** (Forwardable) offered independently in the viewer.
  Text Material Items render as sanitised Markdown too, and a Markdown or plain-text file Material shows
  its extracted content under a disclosure through the same renderer while its filename/MIME/size row
  and **Download original** action stay unchanged; image and richer file formats keep their current
  presentation (#211). The former materials rail note is removed. On narrow screens the rail becomes a
  full-screen dialog sheet opened from **Brief** and closed from inside.
- **Submit conversation** lives in the top bar as the primary action while the Session is active on
  the direct and Preview mounts. It is blocked only until a Turn exists, with the stated reason
  beside it. The action opens the unchanged
  shared Dialog — a read-only excerpt of the final Agent reply, the generated files that will be
  attached, and the statement that the last reply and every Active-Path Turn will be assessed and the
  conversation becomes read-only; Cancel returns focus to the trigger and **Submit for evaluation**
  finishes. In a Preview Session, finishing navigates **directly to the Session report**; a legacy
  direct employee Session returns to its back route (the employee home or Assessment overview) because
  the per-Question Session report is admin-only. The intermediate submitted screen (Session finished
  notice, View report step, Conversation submitted card) is retired, and a terminal Session address
  redirects accordingly. Inside an Attempt the top bar instead carries the one **Submit assessment**
  and the band the Previous/Next arrows: moving or submitting finishes the open Conversation (with
  at least one Turn) as the saved answer; there is no per-Question **Submit conversation**, handoff
  or report link, and a finished Conversation reopens read-only. There is no Submission editor,
  revision or attachment control.
- **Session started** is the title of a title-only system notice: no body, no terminal full stop.
- **Transcript** (independently scrolling, ≈820px max): user Turns are right-aligned tinted blocks with
  their files/Materials inside, `You · Turn n` metadata and an edit icon. Agent replies carry a 28px
  outlined agent mark, token/latency metadata, copy and regenerate icon actions (new configurations always
  enable branching; the engine still honours a pinned historical capability), the
  sanitised GFM markdown body (serif headings, lists, tables, code, tinted quotes, safe links), and
  generated deliverables as bordered download cards. The working state reads **Thinking…** while the
  reply streams, then a **Show N steps** activity disclosure (Reading your message, Writing the
  response…, Preparing the document) afterwards.
- **System messages** have no avatar and no Turn number: a tinted full-width row with an icon and product
  vocabulary for Session started, the Preview/not-ready case, branch/active-path explanation,
  guardrail notices, the dismissible "That Turn was not recorded", finish, abandoned and connection
  failure. They are the only place a branch is explained; only the active path is shown.
- **Refused prompts** (#113): a guardrail-refused input renders as an **ordinary examinee message** —
  verbatim, with no Turn number, timestamp, guardrail label, warning or notice — followed by an ordinary
  Agent reply reading **I can't help with that request.** A refusal never also shows the generic "That
  Turn was not recorded" notice, and warnings that let the Turn through keep their own inline system row.
- **Composer**: sticky, a double black hairline on focus, Enter sends and Shift+Enter adds a line, focus
  returns after send, and it stays editable while a Turn is in flight so the examinee can draft the next
  message: Send/Enter are disabled with the stated reason, typed text, caret and focus survive, and a
  visible **Stop** control interrupts the running Turn (recorded as an interrupted attempt, not a Turn)
  so the next Turn can be sent. Its accessible name is **Message** and its placeholder is the one plain
  **Message the agent…** in every state — default, streaming, file-capable and edit mode; the rest of the
  tray — hint line, edit strip, attachment control and Send / Resend / Stop labels — carries the
  state-specific copy. The Enter hint line is unchanged. Attachments, edit and regenerate stay gated with
  the sending rule; removable attachment/Material chips sit before send; the composer closes after finish.
- **Terminal Session**: the composer closes with "This Session is closed. The conversation is read-only
  evidence." A finished or time-limit Preview Session has already moved to its report; a finished direct
  employee Session returns to its back route (the per-Question Session report is admin-only); inside an
  Attempt the Question-complete bar takes over; only an abandoned Session keeps an inline notice,
  because an abandoned Session has no frozen record to open.
- **Markdown is sanitised**: model output is untrusted, raw HTML never renders and `javascript:`/`data:`
  URLs are dropped. Tables scroll inside their message, never the page.

**Live behaviour is quiet.** The SSE stream reconnects silently with capped exponential backoff; the
planned 55-second rotation is a `stream_end` sentinel, not an error, and never shows a dropped-connection
message or replays the log. Only repeated real failures produce one inline system notice.

## 10. Employee View

The employee surfaces share the settled primary navigation **Dashboard · Assessments · Course Library**
(Insights is removed in v1) and derive their live figures from the Assessment Attempt read models. The
client-facing report name is **Assessment report**, never "Assessment result", and no client-facing copy
mentions "demo".

- **Employee home** (`/employee`, T-20261211-001; revised T-20261217-001): the single-screen
  AI-fluency dashboard on the shared fixed 56px employee header, above the faceted orange hero; the
  white top bar sits above the art. The page head carries the greeting, the employee's real
  Organization/Department/Function and the live status strip (`N Assessments outstanding`, the
  latest completion, or the empty wording); it has **no action buttons** — Course Library lives in
  the shared navigation and the actions live on the Upcoming Assessments rows. The five-card grid
  places **Your AI Fluency Score** with **Learning progress** in row 1, **Key takeaways** (left)
  with **Upcoming Assessments** (right) in row 2, and **Your Performance** bottom-left; the
  bottom-right slot is intentionally empty. All figures derive from stored Attempts; there are no
  static course counters.
  - **Your AI Fluency Score** shows the score dial (no "Score" caption), the aggregate learner label,
    the peer line **Above {n}% of peers** from the Department percentile (or **No peer comparison
    yet**), and the four-band standing ladder with a marker 5px below the bar and the current band
    washed. The four issuer definitions sit in a **1×4 row under the ladder**, each starting with the
    verb (the repeated "A/An … AI user" prefix is dropped on the home; the Assessment report keeps
    the full sentences). The movement line and the Department / Function / Organization percentile
    columns are removed from the page.
  - **Learning progress** shows two stats — **Upcoming Assessments** (the outstanding not-started /
    in-progress rows) and **Assessments completed** — and the real **Your assessment journey** by
    Assessment type. The static Courses completed counter, its meta line and the course journey are
    removed. Each journey row is one link (chevron as its affordance, no nested controls) to the
    Assessments list on the Outstanding tab filtered to that Assessment type
    (`/employee/assessments?tab=outstanding&type=<encoded type>`); the accessible name names the
    type and destination.
  - **Upcoming Assessments** shows only upcoming rows: state marker, Assessment name and an equal-width
    96px orange **Start** / **Resume** button, with vertical padding around the row divider. There are
    no due-date or Assessment meta lines, no completed or scoring rows, no Question/Attempt counts,
    no View report, no Retake and no per-Question report link; completed reports and New attempt live
    on the Assessments list. **All Assessments →** follows the home state as shipped — Outstanding
    while work remains or nothing is delivered, Completed once only completed results remain. The
    empty state says **No Assessments outstanding**, with an in-card **View Assessments →** link to
    the same target. On the desktop two-column dashboard the list is the one internal scroll region
    when its rows exceed the card height: the outer region is keyboard-focusable with a visible
    scrollbar, the inner list keeps short/empty states vertically centred, and a long list starts at
    the top so every row from first to last is reachable. Short and empty lists show no scrollbar;
    the stacked narrow layout keeps normal page scrolling.
  - **Your Performance** shows **Your score** (the overall average of completed types) in a narrow
    left block, and a **Score** chart against the peer average and the **80** target with the
    You / Peer average legend and side-by-side bars; there is no "Your performance vs peers" heading,
    no overall peer-average number and no per-category count/target meta. The chart columns follow
    the completed types shown.
  - **Key takeaways** has three columns: **What you do well** and **What to improve** (up to two
    de-duplicated general-prompting-advice items each, terminal full stops dropped, no source meta)
    and **Next Steps** with the three **Foundational AI Skills** courses once the employee has a
    completed Assessment (length shown; the first reads **Prompting Foundations** on the home while
    the catalogue and report names stay full, linking to the Course Library anchor). With no result
    the list is empty and, with no coaching feedback, the card keeps its honest **No feedback yet**
    empty state; a populated card shows an honest hint in an empty coaching column.
  The desktop two-column home stays one screen at every height — including 1440×900, 1920×1080,
  1280×800, 1366×768, 1440×790 and 1390×720 — with the Upcoming list scrolling internally rather
  than the page growing; only the stacked layout below the desktop breakpoint scrolls as a normal
  page. **Home type and colour system:** the whole dashboard keeps four
  font sizes and three text colours declared once in `Dashboard.module.css` — display 30px (page
  title and headline figures), heading 19px scaled to ~17.5px for card and coaching titles, body
  15px and small 13px, with short-viewport `--ts`/`--vs` scaling; text colours are **ink** `#14171a`,
  **muted** `#575e64` and **accent** `#c52b09`. The grid row ratio is 1.09 / 0.91 / 1.
  The design-ticket mock's extra Building AI Skills score, in-progress Assessment and sample
  coaching copy are not hardcoded; the live home renders the stored data it has.
- **Assessments list** (`/employee/assessments`): the shared 52px header, a white hero ("Assessments"
  + **Back to home** over the faceted art), two tabs **Outstanding / Completed** (`?tab=outstanding|completed`,
  with legacy `?tab=scoring` resolving to Completed, each with an honest empty state), the shared
  **List controls** toolbar (keyword, Assessment type, Status, `Sort by` Due date / Completion date
  most recent / Score high-to-low / Name A–Z, URL-held and client-side) and one flat table —
  **Assessment · Assessment type · Attempts · Time limit · Due · Status · Completion date · Score
  (Completed only) · View report · New attempt**, with an **Action** column (Start / Resume) on
  Outstanding rows (#417). The Assessment cell carries only the name link; description and state copy
  are gone. Attempts read `N of N` or `Unlimited`; Status reads Not started / In progress / Completed
  / Scoring in progress. View report and New attempt are separate aligned columns whose buttons stay
  present and grey out when unavailable; New attempt is enabled only on completed rows where the
  Attempt Policy allows it (never while scoring). **Score** is the normal header with no Attempt or
  aggregation context; **Final Score** stays the report and domain term. Attempts are reached from the
  report's Attempts selector; no per-Question scores exist here.
- **Attempt entry** (`/employee/assessments/[assessmentId]`): resolve-only — there is no overview page.
  An in-progress Attempt resumes straight at its current Question (or the last-Question Submit state);
  a not-started Assessment starts its Attempt and opens Question 1; `?action=start` and
  `?action=retake` (list links) run the same lifecycle; a finished/scoring Assessment opens its report;
  a deadline/limit refusal redirects to the report or list. Retake/New attempt is never offered from the
  journey or report.
- **Attempt journey** (`/employee/questions/[key]?assessmentId=<id>&attempt=<n>`): the shared Examinee
  View runners inside the session-header/Attempt-band layout. Session header: **Employee home** back
  link, title, the one **Time remaining** clock, submit reason/action (Conversation also keeps its
  model sub-line and Session tokens/details; single-turn headers carry no sub-line #423). Band:
  Question X of Y | **Exit assessment**; the Question position sits between **Previous** and **Next**
  arrow buttons and the header action is the one **Submit assessment** (always available in an
  in-progress Attempt, briefly inert only while a save or submit request is in flight). The band carries no
  Assessment label/name and no Attempt position. Exit opens the truthful resumable confirmation
  dialog (Keep working / Exit assessment; leaving keeps the Attempt in progress and the clock
  running), with only the Question-position fact. On a weighted
  Question the Materials viewer starts closed and Expected output stays in the rail; an answer-key
  Question uses the simple single-column card with no rail, Materials or Expected output (#422).
  Moving with an arrow records the answer as a
  pending Session — Multiple choice selection, the Ordering arrangement, the Single prompt run, or the finished Conversation —
  and opens the next Question with no handoff overlay; an answered Question reopens with its saved
  answer (Multiple choice, Ordering and Single prompt editable/re-answerable; a finished Conversation
  read-only), and the one **Submit assessment** submits the whole Attempt. The deadline auto-submits
  and opens the report; a Not-Ready Question shows the newest unavailable plate while the Attempt
  stays resumable. There is no per-Question Submit & evaluate, Submit conversation, handoff overlay,
  per-Question score or Previous-question link outside the arrows.
- **Assessment report** (`/employee/assessments/[assessmentId]/result`, `?attempt=<n>`; the bare route
  opens the latest Attempt) wired to real data on the shared 52px header. Hero: **Assessment report**,
  identity line, composition strip naming **Multiple choice** and **Ordering** separately, Final Score
  context, and only **Back to home** + **Return to Assessments** (tab-aware; no View Attempts, no
  Retake/New attempt). The **Attempts** selector sits in the content area under the hero: Attempt N,
  score, date, selected state, the **Highest score** (or other aggregation) flag on the Final Score
  source. A completed report has two layouts:
  - **Weighted or mixed Attempt — Dossier C** (T-20261214-002 / T-20261214-006): a full-height left
    rail carries the overall score ring, the Assessment comparison (peer average and percentile at
    their thresholds, or the honest fallback), and the learner label — the four **Foundational /
    Emerging / Practicing / Fluent** bands with their issuer definitions stacked at their natural
    height. The right column carries **Next steps** (up to three course rows from the recorded gaps,
    with plain `1 2 3` numerals, category · length, and the **Open Course Library** footer; fallback
    **No recommended next steps for this Attempt.**), **Result breakdown** (a small **Weighting** line
    names each dimension's question share; dimension rows carry their weights — a mixed Attempt shows
    the Multiple choice and/or Ordering row beside the weighted rows — and, when the cohort qualifies,
    peer value + marker + "Peer average" legend; otherwise no peer markers), and two-up **What you did
    well** / **What to work on** general prompting advice, each card showing at most its three
    highest-priority advice sentences from the shared catalogue (never a field label or key, Question
    detail, stored overview, prompting-tip line or met / not-met status). A below-full answer-key
    Question in a mixed Attempt offers the answer-key concept course only while that dimension is
    active. Empty-feedback and coverage notes use plain feedback language: answer-key Questions
    (Multiple choice and Ordering) are scored against their answer keys and record no field outcomes,
    and missing stored commentary is not a coverage caveat. Any dimension with weight 0 is removed
    entirely from the report — no breakdown row, no related gap and no related course.
  - **Completed answer-key-only Attempt (Multiple choice and/or Ordering, no weighted Question) — the
    one-card answer-key layout** (T-20261216-001, approved option G): one card in three columns. The
    left column carries the score wheel under the **Overall score** overline and the **Assessment
    comparison** below the wheel (the same peer average/percentile wording and thresholds, or the
    honest no-peers fallback), never beside the wheel. The middle column carries **Your learner label**
    with the active band name and all four band definitions (one highlighted card naming the range and
    the issuer definition). The right column carries **Next steps** with the three **Foundational AI
    Skills** courses (category · length, plain `1 2 3` numerals, **Open Course Library** footer) —
    always those three regardless of score, and never the answer-key concept course. There are no
    dimension rows, feedback cards, zero note, no-label/no-breakdown/no-feedback notes or Next steps
    fallback; only the **Attempts** selector and Final Score context remain outside the card. Every
    completed Attempt shows its learner label, including answer-key-only and Ordering Attempts.
  States: **incomplete**, **scoring**, and completed (with the zero-flag note on Dossier C only); no
  per-Question detail. Context wording is `first score` / `latest score` / `highest score` /
  `average score`; the source Attempt is named when the Final Score comes from a different Attempt.
  At 1440×900 the report fits one screen with no page scroll; the weighted/mixed rail and score ring
  scale with the viewport and short screens (max-height 800px) hide the Next steps footer; the
  answer-key-only layout's type follows the approved 14px answer-key
  scale (42px score, 26px label name, 15px titles, 14px definitions, 11.5–12px meta/overline at the
  1.02 employee scale). Both layouts declare the three report text colours (`#000`, `#4c5056`,
  `#c52b09`) as report-scoped custom properties in `ReportBody.module.css`, with the design's
  legibility floors; this is the documented report-surface exception to the global token sheet,
  matching the locked T-20261214-006 / T-002 and T-20261216-001 proposal.
- **Course Library** (`/employee/course-library`): the shared 52px header, white hero ("Course
  Library" + subtitle + **Back to home** over the art), "All courses" heading/description/count
  (**10 courses · 3 categories**), and the ten-course grouped table — category group rows **Foundational
  AI Skills** (3 courses) / **Using AI Skills** (5 courses) / **Building AI Skills** (2 courses) over
  **Course · Length · Behaviour** columns — with numbered rows, category group counts, behaviour tags,
  inert rows carrying stable fragment anchors and no per-course detail page. The report's **Next steps**
  links target `/employee/course-library#<slug>`.
- A **Session report** is admin-only (§8): an employee never reads a per-Question Session report.

## 11. Accessibility and responsiveness

- Every control has a visible focus ring; menus, disclosures and sheets are keyboard operable; the
  sheet exposes dialog semantics and moves focus to its close control; messages announce politely
  (`aria-live`), and state is never carried by colour alone (the word accompanies the marker). Drag
  reorders (Materials rows and Deliverable fields) also expose keyboard move controls.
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
`CONTEXT.md` (Session, Turn, Submission, Material, Attempt, Preview Run, Assessment report, Session
report, Session register, Manage Accounts, Chat surface). An **Attempt** is Assessment-level and a
**Session** is one Question's record inside it; the client-facing report is the **Assessment report**,
never "Assessment result". **No client-facing copy mentions "demo"** and no client surface labels its
figures as demo data (the approved static home cards and admin dashboard carry no provenance label).
**Interface copy carries no terminal full stop** (#173): labels, helpers, empty-state lines, notice
titles and button text end without a period; authored and assessment content (Problem statement,
Expected output, Criteria, stored evidence) and reference pages keep their own punctuation. Refreshed
config and chat copy say **examinee** for the person in the interaction and **assessor** for the LLM that
judges a replay (the Validation rail reads Assessor model, the replay log Assessed by); a few older report
lines still use judge/employee and the code contracts keep the `judge` name. A Rubric Field's rule reads
**Scoring rule** — Yes / No | Full at target | Zero at target — never "Scoring type"; a retired Count
at most field keeps its historical wording (#205). Avoid "employee tab", "candidate", raw database tokens, and any word that
reads as a marketing claim. Empty states say what happened and what to do next. A warning names the
problem and the recovery; education prose is page copy, not a warning.

## 13. What is deliberately not here

Dark mode, high-contrast theme, i18n, RTL, token-level streaming, branch-navigation UI and marketing
layouts. Those are out of scope by spec #63, not omissions. (The PwC logo itself is in the product under
the client's authorisation; ADR-0056.)
