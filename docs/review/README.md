# Wireframe Reworker — design review

This folder is how design work is brainstormed and approved before it becomes implementation
tickets. Nothing in `docs/review/` ships; the approved decision goes into an issue and an
implementation ticket, not into these files.

Start with [`BOOTUP.md`](BOOTUP.md) to serve the surfaces, then [`WORKFLOW.md`](WORKFLOW.md) — the
authoritative, AI-readable contract — and [`AGENT-POLICY.md`](AGENT-POLICY.md) before creating,
editing or confirming anything review-shaped. The reusable components live in [`kit/`](kit/README.md)
with a live gallery at `/docs/review/kit/`.

## The three live surfaces

- **Source tree** (`src/`) — static captures of the current shipped implementation, with real visuals
  and dummy data. See [`SOURCE-CAPTURE.md`](SOURCE-CAPTURE.md). Refreshed with
  `npm run review:capture-src`.
- **Rework space** (`rework/`) — the source tree plus **confirmed** tickets only.
- **Ticket board** (`tickets/`) — every current proposal, including unconfirmed ones. The generated
  `tickets/index.json` and `rework/manifest.json` are rebuilt with `npm run review:build-tickets`;
  `npm run review:check-tickets` fails if they are stale (and runs from `prelint`).

A proposal is a ticket; unconfirmed tickets never enter rework, and a rework enters the source tree
only after the src change ships. AI agents work only inside `docs/review/tickets/<id>/` and never
change ticket status. Ticket titles and descriptions are edited by a person on the board behind an
Edit button.

## Running it

```bash
npm run review:serve          # http://127.0.0.1:4175/docs/review/
REVIEW_PORT=4176 npm run review:serve
```

No build, no database and no seeded login. The VS Code web / code-server proxy path is optional; see
[`BOOTUP.md`](BOOTUP.md). The server is local to your checkout: raising, editing or confirming a
ticket writes to your working tree, so commit and push the ticket and the generated indexes.

## History

The retired round-1 design revisions, the legacy application flow, the tickets that produced them and
the legacy capture/import tooling are **not in this working tree**. They are preserved on the
`repo-archive` branch — see [`ARCHIVE.md`](ARCHIVE.md) for what it holds and how to serve it.
