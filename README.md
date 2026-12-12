# Repository archive — retired review history

This branch is a read-only snapshot of material that was retired from `main`. It exists so the
history stays recoverable without paying for it on every clone of `main`. Do not merge it back.

## What it holds

| Path | What it is |
|---|---|
| `docs/review/round-1/` | The first design round: surface HTML, rendered PNGs, notes and shared review assets |
| `docs/review/flow/` | The legacy application-flow walker |
| `docs/review/tickets/T-R1-*` | The round-1 reviews imported as consideration/rejected tickets |
| `docs/review/tickets/T-20261210-001/` | The implemented site-header ticket and its proposal captures |
| `docs/review/rework/design-only.json` | The "Template settings · design only (not shipped)" rework nodes |
| `docs/review/README-round-1.md` | The old review README, including the retired round-loop, flow wiring and round-index sections |
| `docs/review/` (rest) | A frozen snapshot of the live review surfaces at archive time, so the archived pages resolve their relative assets |
| `scripts/review/capture.mjs`, `import-round1.mjs`, `sync-css.mjs` | The legacy tooling that produced the round-1 artefacts and its CSS mirror |
| `docs/research/pwc-hk-shots/` | The third-party PwC-HK reference screenshots, except two provenance shots kept on `main` |
| `docs/screenshots/` | The hand-captured product screenshots, except two provenance shots kept on `main`; no script ever produced this set |

## Serving it

From a `main` checkout:

```bash
git worktree add ../pfe-review-archive repo-archive
REVIEW_ARCHIVE_DIR=../pfe-review-archive npm run review:serve
```

Then `/docs/review/round-1/…` and `/docs/review/flow/…` are served from this mount; the live surfaces
continue to come from `main`. See `docs/review/ARCHIVE.md` on `main`.

## Why

At audit time the review history was 51% of `docs/review` by bytes and 44 of the last 50 commits
touched that tree, while the live surfaces only need the source tree, rework space, ticket board and
kit. History is preserved here, not deleted; `main`'s git history is not rewritten.
