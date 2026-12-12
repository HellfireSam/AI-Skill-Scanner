# Review archive

The retired review history lives on the **`repo-archive` branch**, not on `main`. The branch is a
small orphan branch (two commits: the review history, then the capture corpus) carrying the
artefacts exactly as they were when they left the live tree:

| Path | What it is |
|---|---|
| `docs/review/round-1/` | The first design round: surface HTML, rendered PNGs, notes and the shared review assets |
| `docs/review/flow/` | The legacy application-flow walker |
| `docs/review/tickets/T-R1-*` | The round-1 reviews imported as consideration/rejected tickets |
| `docs/review/tickets/T-20261210-001` | The implemented site-header ticket and its proposal captures |
| the rework `design-only` nodes | The "Template settings · design only" nodes that pointed at flow screens |
| `scripts/review/` legacy tools | `capture.mjs`, `import-round1.mjs` and `sync-css.mjs` for the round-1 artefacts, plus the old review README |

Browse it on GitHub:
<https://github.com/HellfireSam/AI-Skill-Scanner/tree/repo-archive>

## Serve the archived pages

The review server can mount the archive checkout and serve the legacy paths from it:

```bash
git worktree add ../pfe-review-archive repo-archive   # or: git checkout repo-archive in another clone
REVIEW_ARCHIVE_DIR=../pfe-review-archive npm run review:serve
```

Then `/docs/review/round-1/…` and `/docs/review/flow/…` resolve from the mount; they return 404 when
no archive is mounted. The live surfaces (source tree, rework space, ticket board) never depend on
it.

## Reviving a ticket

A ticket may be **deliberately revived** onto `main` when work on it resumes. The archive branch is
never rewritten; the live tree gets the ticket back and the revival is recorded here.

On 2026-12-12 these tickets were revived for continued work: `T-R1-242` (assessments list and
builder), `T-R1-271` (single-turn session views) and `T-R1-273` (question configuration). Their
legacy `round-1/` asset references were migrated to the current `docs/review/src/assets/captured.css`
and the review kit; T-R1-242's archived list screen was recreated locally on the current assets.

To revive another ticket:

```bash
git checkout repo-archive -- docs/review/tickets/<id>
# fix any archived asset references (round-1/ -> src/assets + kit), then
npm run review:build-tickets
```

Record the ticket id and date here, and commit the restored directory together with the generated
indexes.

## Why it moved

The live review tree is small on purpose: the history was 51% of `docs/review` by bytes and 44 of the
last 50 commits at audit time touched it, while the current surfaces only need the source tree,
rework space, ticket board and kit. History is preserved, not deleted — nothing that records a
decision is lost. Do not rewrite `main`'s git history for it, and do not copy the archived artefacts
back into the live tree wholesale — a ticket explicitly revived for continued work is the one
exception, recorded in **Reviving a ticket** above.
