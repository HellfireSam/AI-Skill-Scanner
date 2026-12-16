# Self-hosted fonts

Both families are served from this directory as WOFF2 (latin + latin-ext subsets), declared in
`src/app/styles/tokens.css` with `@font-face`. They are fetched with the Impeccable `font-fetch` helper so the
build has no runtime font dependency and no layout shift from a third-party host.

| Family | Role | Weights | Source | License |
|---|---|---|---|---|
| Charis SIL | Display headings (serif) | 400, 700 | [Google Fonts](https://fonts.google.com/specimen/Charis+SIL) | SIL Open Font License 1.1 |
| Arimo | UI, body, tables, controls (Arial-metric sans) | 400–700 (variable) | [Google Fonts](https://fonts.google.com/specimen/Arimo) | SIL Open Font License 1.1 |

Both are free stand-ins for the PwC-proprietary ITC Charter / Helvetica Neue pairing: if a PwC font
licence is confirmed, swap the two `@font-face` families without changing the type scale.

License text: <https://openfontlicense.org/open-font-license-official-text/>. Both families are
distributed under the SIL OFL 1.1, which permits embedding and self-hosting. Replace this directory and
the `@font-face` block together if either family changes.
