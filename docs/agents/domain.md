# Domain docs

How to consume this repository's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root — the vocabulary authority. Names in issues, tests and refactors come from it.
- **`docs/adr/`** — the ADRs that touch the area you are about to work in. The generated index at `docs/adr/README.md` lists each record's own status and supersession links; read the body of any record that constrains the change.
- **`STATUS.md`** — the generated current status, gates and seed counts. Do not restate those facts by hand; link there.
- **`docs/README.md`** — the map of which document is authoritative for what.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_

## This repository is single-context

There is one `CONTEXT.md` at the root and one `docs/adr/` tree. There is no `CONTEXT-MAP.md` and no
per-context ADR tree; do not invent one.
