# Self-hosted fonts

Both families are served from this directory as WOFF2 (latin + latin-ext subsets), declared in
`src/app/globals.css` with `@font-face`. They are fetched with the Impeccable `font-fetch` helper so the
build has no runtime font dependency and no layout shift from a third-party host.

| Family | Role | Weights | Source | License |
|---|---|---|---|---|
| Schibsted Grotesk | UI, headings, body, figures | 400–700 (variable) | [Google Fonts](https://fonts.google.com/specimen/Schibsted+Grotesk) | SIL Open Font License 1.1 |
| Fragment Mono | keys, hashes, units, labels | 400 | [Google Fonts](https://fonts.google.com/specimen/Fragment+Mono) | SIL Open Font License 1.1 |

License text: <https://openfontlicense.org/open-font-license-official-text/>. Both families are
distributed under the SIL OFL 1.1, which permits embedding and self-hosting. Replace this directory and
the `@font-face` block together if either family changes.
