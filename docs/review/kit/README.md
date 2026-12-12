# Review kit — build a UIUX proposal in ~10 minutes

The kit is part of **Wireframe Reworker** ([bootup guide](../BOOTUP.md), [workflow](../WORKFLOW.md)).
It is the fast path for proposal mocks. It gives you the product's real chrome
(from the captured source) plus the review-only components the product does not ship
(review bar, rubric rows, material picker, three-column session shell, file viewers,
icon actions). Compose from the kit instead of rebuilding a 130 KB captured page.

Live gallery: **`http://127.0.0.1:4175/docs/review/kit/`** (run `npm run review:serve`).

## Files

| Path | What it is |
| --- | --- |
| `kit.css` | Review-only component styles. Link it **after** `captured.css`. |
| `kit.js` | Dependency-free helpers: logo/icon hydration, chrome hiding, variant switches, picker, tabs. |
| `snippets/` | Copy-paste HTML fragments (the gallery renders these live). |
| `index.html` | Live gallery — every component at 1440. |
| `README.md` | This cookbook. |

Product chrome (header, buttons, tables, panels, typography) is **not** duplicated here —
it comes from `docs/review/src/assets/captured.css`, which is the shipped stylesheet.

## The 10-minute sketch recipe

1. **Frame one decision.** One screen, one question, 2–3 variants. Not a composite ticket.
2. **Create one file** under the ticket's `proposal/` directory (sketches may live in a
   scratch path if the ticket does not exist yet — see "Promotion").
3. **Link three sources** (paths resolve from `docs/review/tickets/<id>/proposal/`):

   ```html
   <link rel="stylesheet" href="../../../src/assets/captured.css" />
   <link rel="stylesheet" href="../../../kit/kit.css" />
   <script src="../../../kit/kit.js"></script>
   <script>KIT.init();</script>
   ```

4. **Compose from snippets:** review bar → app header → page shell (or config workbench
   shell / session shell) → the component under discussion. Copy the fragment; keep the
   classes; change the content.
5. **Wire variants** with `data-kit-set="group:value"` buttons, and branch CSS on
   `body[data-group="value"]`. `?group=value` preselects (e.g. `?design=B`).
6. **Check it at 1440** in a full browser tab. Screenshot to `/tmp` if you want a visual
   record; `?chrome=0` hides the review bar for clean captures.
7. **Report one URL + one sentence** ("A recommended, B and C available in the bar").

No ticket registration, no evidence PNGs, no index rebuild, no `notes.md` for a sketch.
Those happen at promotion.

## Component catalogue

| Snippet | Use it for |
| --- | --- |
| `snippets/review-bar.html` | The dark review strip: ticket id, title, variant buttons, note. |
| `snippets/app-header.html` | Full-bleed left-aligned product header (brand + nav + utilities). |
| `snippets/page-shell.html` | Page head, rule, section, proposal annotation. |
| `snippets/config-workbench.html` | Save bar, four task tabs, main column + Validation rail. |
| `snippets/rubric-rows.html` | Rubric field row: index, title, Locked marker, metadata, description, guidance. Variants A/B/C on `data-design`. |
| `snippets/material-picker.html` | Insert toolbar + floating picker + hover content preview; inserts at the caret. |
| `snippets/session-workspace.html` | Three-column Conversation session: brief, tab strip, viewer, chat; two-column empty state. |
| `snippets/viewers.html` | Spreadsheet grid, Markdown document, image, PDF page, plain-text gutter. |
| `snippets/chat-actions.html` | Icon-only chat actions: edit previous prompt, copy, regenerate. |
| `snippets/annotations.html` | Proposal annotation strip and quiet helper/hint lines. |
| `snippets/info-tip.html` | Info hint `(i)`: the shipped FieldInfo switch, for defaults and formulas shown on hover/focus. |
| `snippets/icons.html` | Icon reference (hydrated from `data-kit-icon`; includes `info`). |

### Variant switching

```html
<button type="button" data-kit-set="design:A" aria-pressed="true">A · Inline ledger</button>
<button type="button" data-kit-set="design:B" aria-pressed="false">B · Metric stack</button>
```

```css
body[data-design="B"] .kit-rubric-meta { /* ... */ }
```

`aria-pressed` is managed by `kit.js`; `?design=B` preselects.

### Icons and logo

```html
<span data-kit-logo></span>                    <!-- full 2025 PwC lockup -->
<span data-kit-icon="copy"></span>             <!-- 24px grid, 1.75 stroke -->
<span data-kit-icon="lock" data-size="sm"></span>
```

Icon names: `lock edit copy refresh close download chevronDown chevronRight plus
external file zoomIn zoomOut fit search grip`.

### Material picker

```html
<button type="button" class="kit-btn-tool" data-kit-picker-toggle>Insert</button>
<div class="kit-picker" data-kit-picker data-design="A" hidden> ... </div>
<textarea data-kit-editor></textarea>
<button type="button" class="kit-picker-row" data-kit-pick="Vendor policy" data-token="{{Vendor policy}}" data-preview="…">…</button>
```

Hover/focus shows the preview, click inserts the token at the saved caret. `data-design="B"`
makes it a persistent two-column panel; `data-design="C"` the type-ahead strip.

### Tabs and the two-column state

```html
<div class="kit-tabstrip" data-kit-tabstrip>
  <button class="kit-tab" data-kit-tab="panel-a" aria-selected="true">File.csv <span class="kit-tab-close" data-kit-tab-close>…</span></button>
</div>
<section id="panel-a">…</section>
```

Closing every tab sets `body.kit-no-tabs`; the `.kit-cols.is-two` class (wired via
`data-kit-toggle-cols`) hides the viewer and widens the chat.

## Rules that keep it fast

- **One decision per sketch.** If you need two independent answers, make two sketches
  or put two switches in one page. Never bundle a spec with a visual direction.
- **Do not rebuild product chrome.** If a component you need is missing, add it to the
  kit (`snippets/` + `kit.css`) in the same pass. The kit only grows; it never forks.
- **No iframe-specific CSS or JS.** The ticket viewer renders proposals at full width.
  Do not add body zoom, in-frame classes or breakpoint neutralisers. Design at 1440.
- **No evidence capture or index rebuild for a sketch.** Screenshots live in `/tmp`; they
  are only committed at promotion.
- **Backend-shaped decisions go to `docs/specs/`.** Judge payload/protocol, migrations,
  storage, validation semantics: write a one-page spec and link it. The mock shows the
  UI surface only.
- **Promotion rule.** Only after the issuer picks a direction does the work become a
  ticket: add `ticket.json` + `proposal.screens`, write `notes.md`, capture evidence,
  run `npm run review:build-tickets`. See `docs/review/WORKFLOW.md`.
- **Agent policy.** One writer per file, one final write, 20-minute sketch timebox. See
  `docs/review/AGENT-POLICY.md`.

## Extending the kit

1. Add the fragment to `snippets/` and its styles (prefixed `kit-`) to `kit.css`.
2. Add it to the gallery section list in `index.html`.
3. Keep it review-only: no product code, no new dependencies, no network assets.
4. Vendor the visual language from `captured.css` — sentence case, hairlines, zero radius,
   no shadows, tabular numerals.
