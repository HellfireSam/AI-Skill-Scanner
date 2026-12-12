# PwC Hong Kong — Visual Identity & UI/UX Reference

Research date: 2026-12-05. Method: headless Chromium (Playwright) against the live sites,
reading **computed styles** from the rendered DOM plus the served CSS bundles — not
screenshots alone. Two provenance screenshots are kept in `docs/research/pwc-hk-shots/`; the rest of
the captured set is archived on the [`repo-archive` branch](https://github.com/HellfireSam/AI-Skill-Scanner/tree/repo-archive/docs/research/pwc-hk-shots).

Everything is labelled **[LIVE]** (measured on the live site), **[CSS]** (read from PwC's own
served stylesheet), **[2ND]** (third-party/brand-guideline source) or **[INF]** (my inference).

---

## 0. Canonical URLs & platform

| Thing | Value | Status |
|---|---|---|
| `https://www.pwc.hk` | 301 → `https://www.pwchk.com` | [LIVE] |
| `https://www.pwc.com/hk/en.html` | cross-origin redirect → `https://www.pwchk.com` | [LIVE] |
| Canonical HK site | **https://www.pwchk.com/en.html** (`<title>`: "PwC Hong Kong: PricewaterhouseCoopers Hong Kong") | [LIVE] |
| China/HK sister site | https://www.pwccn.com/en/… — hosts **Careers**, Alumni, GBA, some Issues pages | [LIVE] |
| Global | https://www.pwc.com/gx/en.html, https://www.pwc.com/us/en.html | [LIVE] |

**Platform: Adobe Experience Manager (AEM).** All assets live under
`/etc.clientlibs/pwc/…` and `/content/pwc/…`, with `clientlibs` bundles, AEM author-layer
hooks (`.aem-AuthorLayer-Edit`), Experience Fragments (`.html-xf`), and image renditions served
by the AEM image servlet (`.pwcimage.150.100.jpg`). Confirmed by fetching the raw HTML.

Front-end stack visible in the served JS: jQuery, **AngularJS 1.x** (`ngRepeat`, `ngIf`,
`useInfiniteScroll` comments), Handlebars templates, Vue (a `clientlib-vue` bundle), Bootstrap-3
class names (`col-xs-12`, `col-md-9`, `pull-right`, `container`, `row`), and video.js.

Two coexisting style layers, both live on the same page:
- **Legacy** `rebrand-clientlibs` / `longform` bundles (Bootstrap-era, 2.5 MB CSS) — the
  old PwC palette (`#d04a02`, `#eb8c00`, `#6d6e71`).
- **New token layer** `bu-colors.css` — a CSS-custom-property design token set, `--bu-*`,
  which is what the current components actually use. *This is the file to read for the
  real design system.*

**No public design system.** `https://brand.pwc.com` returns **HTTP 401** (login-gated).
`https://www.pwc.com/gx/en/about/brand.html` returns **404**. No public PwC "Design System"
docs are reachable. [LIVE]

---

## 1. Colour

### 1.1 The token layer (authoritative) [CSS]

From `/content/pwc/script/network/bu-colors.css`, verbatim:

```css
:root{
  --bu-orange:#fd5108;  --bu-black:#000;      --bu-white:#fff;
  --bu-orange50:#fff5ed; --bu-orange100:#ffe8d4; --bu-orange700:#c52b09;
  --bu-grey50:#f5f7f8;  --bu-grey200:#dfe3e6; --bu-grey300:#cbd1d6;
  --bu-grey700:#787e8a; --bu-grey800:#4c5056; --bu-grey900:#303236;
  --bu-transparent:transparent;
  --bu-form-asterisk:var(--bu-orange);
  --bu-form-success:#059669; --bu-form-error:#dc2626;
}
```

**PwC Orange = `#FD5108`.** Independently confirmed three ways [LIVE]:
1. The section divider rule computes to `border-bottom: 2px solid rgb(253, 81, 8)`.
2. The primary CTA computes to `background-color: rgb(253, 81, 8)`.
3. The `PwC-logo.svg` mark resolves to `#fd5108`.

⚠️ `#D04A02` is **not** the current brand orange. It is only the `--orange` *page theme*
variant (see 1.3). Most third-party palettes report `#D04A02` or `#EB8C00`; those are the
pre-2022 palette.

### 1.2 Neutrals & text [LIVE]

| Token | Hex | Measured use |
|---|---|---|
| body/base text | `#2D2D2D` | `body{color}` = `rgb(45,45,45)`; also `#000` on most components |
| pure black | `#000000` | Nav links, footer headings, button labels, headings, borders, logo |
| white | `#FFFFFF` | Page canvas, header, mega-menu panel |
| grey50 | `#F5F7F8` | Mobile header, search overlay, footer, page-header bands, newsletter strip |
| grey200 | `#DFE3E6` | 1px card/list borders, 1px button border on "strip" buttons |
| grey300 | `#CBD1D6` | Footer disclaimer rule |
| grey700 | `#787E8A` | Video control text/mid-grey |
| grey800 | `#4C5056` | Video slider track |
| grey900 | `#303236` | Video control bar |

Two text colours coexist: `#2D2D2D` is the inherited body colour, but headings, nav, footer
and most component text are hard-set to `#000`. For emulation, **body copy `#2D2D2D`, UI/headings `#000`**.

### 1.3 Page-level accent themes [CSS]

PwC lets a page pick an accent via a `page-primary-col--*` modifier. Full set (352/346/346/340
rule occurrences each, so all four are genuinely in use):

| Class | Hex |
|---|---|
| `.page-primary-col--red` | `#E0301E` |
| `.page-primary-col--rose` | `#D93954` |
| `.page-primary-col--orange` | `#D04A02` |
| `.page-primary-col--burgundy` | `#A32020` |
| `.page-primary-col--grey` | (grey, 3 rules only) |

These drive quote cards, section accents and data-viz — **not** the logo or CTAs.
Legacy tangerine `#EB8C00` survives only in the WeChat/modal close button.

### 1.4 Semantic & misc [CSS]/[LIVE]

- Form error `#DC2626`, form success `#059669`, required-asterisk = the orange.
- Cookie banner: near-black bar `rgba(0,0,0,0.8)`, button fill **`#FFAA72`** with black bold label.
- Orange tints used as **section backgrounds**: `#FFE8D4` (`--bu-orange100`) measured on
  "Press room"/"Research and insights" webtiles; `#FFF5ED` (`--bu-orange50`) for lighter fills.

### 1.5 How colour is actually apportioned [LIVE, measured]

I sampled every pixel of the rendered full-page screenshots:

| Page | orange | near-black | near-white | grey50 |
|---|---|---|---|---|
| Home | **1.35 %** | 12.6 % | 57.3 % | 16.9 % |
| Services | **1.28 %** | 2.1 % | 78.9 % | 34.7 % |
| Research & insights | **4.55 %** | 1.9 % | 79.8 % | 22.7 % |

**Orange is 1–5 % of the page.** It is reserved for exactly six jobs:

1. The logo chevron.
2. **2px section divider rules** spanning the content width (the single most repeated orange element).
3. Primary CTA fill (`#FD5108` + **black** label).
4. Active/hover nav underline (3–4px under the current section).
5. Oversized angular shapes composited **into photography**.
6. Video progress bar / focus accents.

Nothing else is orange: no orange headings, no orange body links, no orange backgrounds at
scale. Dividers, borders and headings are **black**; only the thin rules are orange.

---

## 2. Typography

### 2.1 Families — confirmed, and the common guess is wrong

**[LIVE]** `document.fonts` and `@font-face` rules give exactly three text faces:

| Role | Family | Loaded weights | File evidence |
|---|---|---|---|
| Display / headings | **`PwC ITC Charter`**, fallback `Georgia, serif` | **400 only** | `style-colors-rebrand/resources/fonts/6f7f55b5…woff2` |
| UI / body | **`PwC Helvetica Neue`**, fallback `Arial, sans-serif` | 400 + **bold** | `08b57253…woff2`, `800da3b0…woff2` |
| Large light display | **`PwC Helvetica Neue Light`** | single | `HelveticaNeueLTW05-45Light.woff2` |

Plus non-Latin/utility faces: `th-sarabun-new` (Thai), `jw-pwc` + `jw-icons` (player),
`Glyphicons Halflings`.

- It is **not** "Helvetica Now for PwC", and **not** "PwC Sans". It is a licensed
  **ITC Charter** serif + **Helvetica Neue** pair, sublicensed and renamed with a `PwC ` prefix.
- **Serif is the headline face.** This is the single most important thing to copy: `h1`, `h2`
  and card titles are *serif*; only UI labels, nav and body are sans.
- Charter ships at **400 only**, yet headings compute `font-weight: 700` — so display bold is
  **synthesised/faux-bold**. When emulating, either accept synthetic bold or load a real
  Charter Bold; the live site has no real bold serif file. [LIVE + CSS]

### 2.2 Measured scale (desktop 1440) [LIVE, `getComputedStyle`]

| Element | Size / line-height | Weight | Face |
|---|---|---|---|
| Hero emphasis line (`em` inside hero h2) | **96px / 80px** (0.83) | 700 | Charter |
| Hero headline (h2) | 32px / 44px | 700 | Charter |
| Page H1 (inner pages: Services, Research…) | **55px / 65px** | 400 | Charter |
| Section display ("Editor's pick") | 38px / 49.4px | 400 | Charter |
| Featured card title | **34px / 44.2px** | 400 | Charter |
| h3 / secondary card title | 28px / 36.4px | 700 | Helvetica Neue |
| Secondary card title (`h4`) | 24px / 31.2px | 400 | Charter |
| Section label ("Featured", "What's trending") | **20px / 26px** | **700** | Helvetica Neue |
| Body | **16px / 27.2px** (1.7) | 400 | Helvetica Neue |
| Nav links | 18px / 27px | 400 | Helvetica Neue |
| Small body / cookie copy | 14px / 23.8px (1.7) | 400 | Helvetica Neue |
| Footer legal | 13.7px | 400 | Helvetica Neue |
| "Press room" style | 34px / 44px | **100** | Helvetica Neue Light |

Notes:
- **Line-height ratios**: body 1.7 desktop, but **1.5 (16/24) at 390px**. Headings ~1.18–1.3.
  The 96px hero line is unusually tight at **0.83**.
- **`letter-spacing: normal` on every element I sampled.** There is **no tracking**, no
  negative-tracking display style.
- **`text-transform: none` everywhere.** I found **no uppercase convention** — labels like
  "Featured" and "What's trending" are sentence/title case, bold and small, not uppercase
  micro-labels. This is a notable difference from the usual enterprise pattern.
- Heading scale is **not** a modular ratio: 55 / 38 / 34 / 32 / 28 / 24 / 20. It is a
  component-driven set of steps, and a given size is coupled to a component (34px = featured
  card, 24px = secondary card) more than to heading level.

### 2.3 Responsive type [LIVE]

Only the card scale shrinks measurably: featured card title 34px @1440 → **31.89px @390**;
body stays 16px; H1 stays 55px on inner pages. Desktop and tablet (1024) type are identical.

---

## 3. Layout & grid

**[LIVE]**

- **Fluid, no max-width.** `.container` width = viewport − 40px: **1400 @1440**, **984 @1024**,
  **350 @390**, **1880 @1920**. `max-width: none`. Content therefore gets *very* wide on large
  monitors — there is no 1280px editorial column. Content x starts ≈ **35px**; hero media insets
  further to ≈ **48px**.
- **Bootstrap-3 style grid**, 12 columns, `padding: 0 15px` per column → **30px gutters**.
- **Card grids**: 3-up (featured) and 4-up (trending/China focus) at desktop; 2-up tablet; 1-up mobile.
- **Vertical rhythm**: hero wrapper `padding: 30px 0 40px`; footer `padding: 40px 0`.
  Section transition = ~75px of white above a 2px orange rule, ~45px below it. Roughly
  **64–80px between sections** — generous but not extreme.
- **Header**: 90px desktop (60px mobile), white, `max-width: 1600px`, `padding: 0 30px`.
- **Radii: 0px.** A census of every visible element returned **zero** non-zero border-radius.
- **Shadows: none.** Same census returned **zero** box-shadow values. Depth comes only from
  colour blocks and 1px hairlines.
- **Borders**: `1px #DFE3E6` (list cards), `2px #000` (secondary buttons, footer column tops),
  `2px #FD5108` (section rules), `1px #CBD1D6` (footer disclaimer).
- **Image treatment**: full-colour editorial photography, 4:3-ish and 16:9, sharp square
  corners, no overlays except the orange angular shape and, for hero text, a subtle scrim.
  Never rounded, never masked, never duotone.
- **Hero patterns** — three distinct ones:
  1. **Home/immersive**: full-bleed photo, white text, three-line headline at *mixed sizes*
     (32px / 96px / 32px), transparent button with 1px/2px white border and a chevron.
  2. **Inner-page**: serif H1 *above* the photo, then a full-width photo with the orange band,
     then a `#F5F7F8` block holding the lead paragraph.
  3. **Listing/band**: grey `#F5F7F8` page-header band with a 55px serif H1, then content.

<section screenshots: home-top.png, services-top.png, insights-top.png>

---

## 4. Navigation

All [LIVE].

### Header (desktop, 90px, white, **not sticky**)
```
[logo 72×55 @x=30]   [Services Industries Issues Insights About us Careers]   [Hong Kong ⌄]
                                                                              [🔍 Search]
```
- Logo left; **primary nav optically centred** (starts x≈454 at 1440); utility cluster right,
  stacked: **territory selector on top (y=8)**, **search below (y=46)**.
- Exactly 6 top-level items: Services, Industries, Issues, Insights, About us, Careers.
  Four are `<button>` (open panels), "Insights" is a plain link.
- Nav link: 18px / 400 / `#000`, `padding: 4px 0 16px`.
- **Active section**: 3–4px **orange** underline flush to the header's bottom edge; hover shows
  the same underline + a black focus ring.
- **No account/login control** on the HK site (there is an empty `.login-data` slot).
- **Language switch**: only a language *slot* is present; HK ships English/Chinese as separate
  territory sites rather than an in-page toggle. The territory selector is the region control.
- **Sticky: NO.** `header` computes `position: static`; after `scrollTo(2000)` its top is
  `-680px`. There is no shrinking/"slim" on-scroll behaviour despite the `slim-header` class names.

### Mega-menu behaviour
- Triggered by **click** (not hover) on a top-level `<button>`; hovering alone did not open it.
- Opens a **full-width white panel directly beneath the header** — not a floating dropdown:
  no shadow, no radius, no card. The page behind is washed out (light scrim).
- Panel content: serif/sans **section title** ("Services") top-left, then a **single-column
  list** of level-2 links (Audit and assurance / Consulting / Deals / Tax), ~51px apart,
  regular 18px black text. **Close "×"** at top-right. Content is left-aligned at x≈31.

### Search
- Opens an **inline full-width overlay bar** (`.headerv2-container.is-search`, bg `#F5F7F8`,
  90px tall) *below* the logo line, with a **white input, 1px dark border, magnifier icon
  inside the right edge, and an "×"** to close.
- Placeholder: *"Search for industries, products, services and more"*.
- Submits a GET to **`/en/search-results.html`**. Results page has a `#F5F7F8` band with a
  serif "Search results" H1, an **underline-only input** with label "Search" above and a
  2px-black-bordered "Search" button; empty state reads in **serif**: "No search results found.
  Please try another search." Pagination component: `.srp-pagination`.

### Breadcrumbs
- Present on all inner pages, directly under the header: `PwC Hong Kong › Services`.
- **Small bold sans** (~13px), `#000`, separated by a chevron glyph, current page in the same
  bold black (no muted/underlined style). Container pads `6px 30px`.

### Mobile nav (<768px)
- Header shrinks to **60px**, background flips to **`#F5F7F8`**, logo + hamburger only
  (`.slim-hamburger-ico`, 30×18, right-aligned at x=345 on a 390 viewport).
- Tapping opens a **full-height panel** (`.slim-navigation`, absolute, top:60px, 390×784,
  bg `#F5F7F8`, no shadow) containing: level-1 list → **"More"** item → **territory/country
  list** (Hong Kong, Global, Albania, America, …) all in the same panel.
- Pattern: **full-height slide-down drawer with the same grey as the header**, not a
  white sheet or an off-canvas side panel.

### Footer
- Wrapper `.glb-footer`, bg **`#F5F7F8`**, `padding: 40px 0`.
- 5–6 columns, each with a **2px black top rule**, then a **serif column heading** at ~18px
  (Industries, Services, Issues, About us, Careers, E-newsletter), then **bold sans 13.7px**
  sub-links stacked in ~30px rows.
- A centrefold band above the columns: serif "Follow us" + **full-colour** social icons
  (LinkedIn blue, Facebook blue, X black, YouTube red, WeChat green, Weibo red — *not* monochrome).
- Bottom bar: 1px `#CBD1D6` rule, black PwC logo, 13.7px copyright + legal-entity disclaimer,
  then a row of legal links (Privacy, Cookies info, Legal, Site provider, Site map).
- External links carry a small **box-arrow** glyph; internal footer links have none.

---

## 5. Component patterns

### Buttons — three real variants [LIVE + CSS]

| Variant | Fill | Text | Border | Radius | Padding | Hover |
|---|---|---|---|---|---|---|
| **Primary** (`.cta-btn`, `btn-cta--orange/red/digitalrose`) | `#FD5108` | **`#000`** | 1px `#FD5108` | 0 | `0 25px`, **50px tall** | → `#000` bg, `#FFF` text |
| **Secondary** (`.btn` non-CTA) | transparent/white | `#000` | **2px `#000`** | 0 | `16px 46px` | → `#000` bg, `#FFF` |
| **On-dark** ("See how") | transparent | `#FFF` | 2px `#FFF` | 0 | `14px 23px` | — |

The hover inversion is stated explicitly in PwC's own CSS [CSS]:

```css
.btn:is(:hover,:focus){background-color:var(--bu-black);border-color:var(--bu-black);color:var(--bu-white)}
```

Distinctive details:
- **Primary orange buttons use BLACK text, not white.** Copy this — it is the brand's signature
  and it is also what passes contrast on `#FD5108`.
- Buttons are **sharp rectangles, 0 radius, no shadow**, bold 16px, **no uppercase**.
- Trailing **chevron icon** (class literally `cheveron-right`, sic) is standard — "Read more ›",
  "See how ›". Icons are outline style; on primary buttons the icon is filtered to black.
- A fourth "strip" button exists: full-width list row, white, `1px #DFE3E6` border, bold 18px,
  `12px 70px 12px 20px`, chevron at right.

### Links
- **Black, bold (700), no underline by default** (`text-decoration: none`, 16px). Underline
  appears for in-copy/hover and for certain list links; external links add the box-arrow icon.
- There is **no orange link colour** anywhere in content.

### Cards
- **Flat**: image on top (square corners), then eyebrow/meta, then **serif title**, then sans
  body. **No border, no shadow, no background, no radius** on editorial cards — separation is
  whitespace + the image edge.
- Two card backgrounds exist for "webtile"/CTA cards: **`#FFE8D4`** (warm tint) and
  **`#F5F7F8`** ("digital-gray"), or white with a `1px #DFE3E6` outline.
- Card titles are the serif at 34px (featured) or 24px (secondary); meta dates are 14px sans.
- A signature component is the **bordered list card**: 2-column list of white rows,
  `1px #DFE3E6` border, 0 radius, bold 16px label left, **chevron-right** at the right edge
  ("About us / Alumni / Careers at PwC …").

### Listing / filter
- Listings are **AngularJS-rendered with infinite scroll** (`useInfiniteScroll` template
  comments). A `facetednavigation-global.min.js` clientlib exists (faceted filter component),
  but the HK insights listing I inspected renders **no visible facet sidebar** — just
  "Featured" + card grids + a section label.
- **No chips/tags/badges/pills** were found on any page I inspected. PwC does **not** use
  badge "stamps" on these pages. Date/eyebrow text ("November 2026") is the only metadata
  pattern, as plain sans text — not a chip.
- **No tables, no tabs, no visible accordions** on the pages inspected (accordion markup
  exists in the footer for mobile but I did not see it render as a visible accordion).

### Forms
- Inputs are **underline-only** on search (bottom border, no box, no fill) with the label above.
- Where boxed inputs appear they are white, square, `#DFE3E6`/`#CBD1D6` border, 52px tall,
  18px text, generous right padding for the icon.
- Focus/validity uses the form tokens: error `#DC2626`, success `#059669`, asterisk orange.

### Alerts / callouts
- Cookie/privacy notice: **bottom-fixed near-black bar** (`rgba(0,0,0,0.8)`), 13–14px white
  copy, inline underlined link, and a single **`#FFAA72` peach button with black bold text**
  ("I understand"). Square, no radius.
- Inline callouts reuse the tinted blocks (`#FFF5ED` / `#FFE8D4` / `#F5F7F8`), never a
  coloured left-border stripe.

---

## 6. Overall feel & distinctive motifs

**Feel**: *editorial corporate* — a broadsheet, not a SaaS dashboard. White canvas, black
type, hairline rules, huge serif headlines, restrained warm accent. It reads authoritative and
institutional rather than "consulting-futurist". Density is **spacious**; there is a lot of
white and very little chrome.

Distinctive motifs, in order of recognisability:

1. **The PwC chevron/arrow mark** — the lowercase black `pwc` wordmark preceded by stacked
   orange chevron strokes. The mark's geometry is the source of everything else.
2. **The angular orange band on photography** — a flat `#FD5108` parallelogram/chevron ribbon,
   always at an angle, composited over 60–70 % of hero and card images. This is the
   single strongest brand signal and it is **baked into the images**, not drawn in CSS
   (the homepage DOM contains no orange SVG shapes at all).
3. **The 2px orange rule** as a section divider — the only orange in the flat UI layer.
4. **Serif headline + sans body** pairing, with the serif running at display sizes
   (55px page titles, 96px hero words).
5. **Mixed-size headline lines** — one statement set at 32px / 96px / 32px within the same
   block. No `<br>`-styled uniform headline blocks.
6. **Chevron-terminated controls** — every button/link row can end in `›`.
7. **Square everything**: no radius, no shadow, no gradients. Depth = flat colour blocks.

There are **no oversized numerals, no geometric line motifs, no grain, and no gradients** on
the pages inspected — the geometric energy comes entirely from the photographic orange shapes.

---

## 7. Chat / AI assistant UI

**[LIVE] There is no chat, agent, copilot or AI-assistant UI on any public PwC site I checked.**

- `pwchk.com` home, Services, Research & insights: no launcher, no panel, no iframe, no
  relevant network request. The only "chat" hits are a **WeChat QR-code modal**
  (`#modalbs-wechat`) — a static QR popup, not a conversational UI.
- `pwc.com/gx/en.html` and `pwc.com/us/en.html`: scanned DOM for chat/assistant/copilot/agent
  classes and listened for chat-vendor requests — **zero findings**, no iframes beyond the
  Adobe Audience Manager pixel.
- Therefore I cannot report message-bubble/composer/streaming details from the live site:
  there is nothing to observe. Anything about bubble shape, streaming indicator or citation
  chips would be invention.

**[2ND] `ChatPwC` is an internal enterprise assistant**, described in PwC press material
(https://www.pwc.com/us/en/about-us/newsroom/press-releases/chatpwc-empowers-workforce-transformation.html)
and referenced by member firms (e.g. https://www.pwc.be/en/news-publications/archive/hello-chatpwc.html).
It is an internal workforce tool, not a public website widget. I could not inspect its UI.

**[INF]** If a designer needs a PwC-consistent chat UI, the house style implied by this system
would be: white surface, `#F5F7F8` composer/panel, serif for assistant prose headings, sans
for message text, `#000` 2px borders, 0 radius, orange reserved for the send/primary button
(with a black label) and for a 2px rule above the transcript — and no avatar bubbles or
rounded tail shapes.

---

## 8. Copy-pasteable hex list

```
#FD5108   PwC Orange (brand primary; logo, 2px rules, primary CTA, nav underline)
#C52B09   Orange 700 (deep orange — pressed/hover accent on text links)
#FFE8D4   Orange 100 (webtile / CTA card warm background)
#FFF5ED   Orange 50  (lightest warm tint)
#FFAA72   Peach (cookie/consent button fill)

#D04A02   "Orange" page theme (legacy PwC Orange)
#E0301E   "Red" page theme
#D93954   "Rose" page theme
#A32020   "Burgundy" page theme
#EB8C00   Legacy tangerine (modals only)

#000000   Primary text, borders, buttons, logo
#2D2D2D   Body text (charcoal)
#303236   Grey 900
#4C5056   Grey 800
#787E8A   Grey 700
#7D7D7D   Legacy mid grey
#CBD1D6   Grey 300 (hairline rules)
#DFE3E6   Grey 200 (card/button borders)
#F2F2F2   Light grey surface
#F5F7F8   Grey 50 (footer, mobile header, search overlay, bands)
#FFFFFF   Canvas

#DC2626   Form error
#059669   Form success
```

---

## 9. Confidence ledger

### Confirmed from the live site / served CSS
Orange `#FD5108`; the full `--bu-*` token set; neutrals listed; the four page-theme accents;
the three font families and their weights (Charter 400 only); all measured sizes and
line-heights; `letter-spacing: normal` and `text-transform: none`; **0 radius, 0 shadow**;
fluid no-max-width container; 90px/60px header; **non-sticky** header; click-triggered
full-width mega-menu; full-height grey mobile drawer; `#F5F7F8` footer with 2px black column
rules; serif column headings; primary CTA = orange fill + **black** text; hover inversion to
black; AEM + Bootstrap 3 + AngularJS + Vue platform; orange is 1–5 % of pixels; no chat UI.

### Secondary sources (third-party / gated)
- `brand.pwc.com` → **401**, `pwc.com/gx/en/about/brand.html` → **404**: no public brand book.
- **[2ND]** https://extractbrand.dev/pwc.com — independently reports `#fd5108` sampled from the
  logo, plus `PwC ITC Charter` + `PwC Helvetica Neue`, "sharp corners", "no shadows",
  "editorial / corporate". Agrees with my live measurements. Its `#ffaa72` accent and
  `#2c2f2e "primary"` are artefacts; ignore the latter.
- **[2ND]** https://www.sokosumi.com/tools/design-md/analysis/pwc — an **AI-generated**
  "DESIGN.md". It claims primary `#e0301e`, orange-filled buttons with **white** text,
  2–4px border-radius, card shadows and a 1280px max-width. **Every one of those contradicts
  the live site** (which has 0 radius, no shadows, no max-width, black-on-orange buttons, and
  `#fd5108`). Treat as unreliable; cited only to warn against copying it.
- `ChatPwC` is internal per PwC press releases.

### Inference
Colour *intent* (orange = action/attention only); the rationale for black-on-orange (contrast);
the description of the photographic band as a system motif; the speculative chat-UI guidance
in §7; the claim that "34px = featured card" reflects component coupling rather than a ratio.

---

## 10. Ten rules to emulate this faithfully

1. Canvas is white; add `#F5F7F8` bands for chrome and grouping. Never a coloured page background.
2. Serif (Charter/Georgia) for every heading and card title; sans (Helvetica Neue/Arial) for
   everything else. Don't mix within one element.
3. Orange `#FD5108` only for: thin section rules, the active nav underline, the primary CTA,
   the logo, and shapes inside imagery. If orange appears in body text, it's wrong.
4. Primary button = `#FD5108` fill + **black** bold label + chevron. Secondary = 2px black
   border, transparent fill. Hover inverts both to black fill + white text.
5. **`border-radius: 0` and `box-shadow: none` everywhere.** Separation = whitespace + hairlines.
6. Body 16px / 27px (1.7). Headings 55/38/34/28/24/20 at weights 400 (serif) or 700 (sans).
7. No letter-spacing, no uppercase labels.
8. Full-width fluid layout, ~40px side gutter; no centred 1280px column.
9. Section rhythm: ~75px whitespace → 2px orange rule → ~45px whitespace.
10. Navigation is black text on white, 18px, non-sticky, with a full-width white panel that
    pushes content down; mobile collapses to a full-height `#F5F7F8` drawer.
