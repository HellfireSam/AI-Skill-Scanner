# Agent notes

Start with the [documentation map](docs/README.md) — it says which document is authoritative for what.

## Agent skills

### Issue tracker

Issues for this repo live in GitHub Issues (`HellfireSam/AI-Skill-Scanner`), managed with the `gh` CLI. See [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

Five canonical triage labels, default strings: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See [docs/agents/triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Single-context: `CONTEXT.md` and `docs/adr/` at the repo root. See [docs/agents/domain.md](docs/agents/domain.md).

### Wireframe Reworker (design review)

Design rework lives under `docs/review/` and does not ship. The workflow is **Wireframe Reworker**;
boot it with `docs/review/BOOTUP.md` (direct or VS Code web proxy). The authoritative workflow is
`docs/review/WORKFLOW.md`; read it, `docs/review/AGENT-POLICY.md` and `docs/review/kit/README.md`
before creating, editing or confirming a review artefact. Build proposals from the review kit, not
from scratch; the ticket viewer renders proposals at full width, so never add iframe-specific CSS/JS.
Backend-shaped decisions (assessor protocol, storage, migrations, validation semantics) go to a
one-page spec in `docs/specs/`, linked from the ticket notes — not into the UIUX mock. The
current surfaces are the **source tree** (`docs/review/src/`, shipped truth only), the **rework
space** (`docs/review/rework/`, confirmed tickets only) and the **ticket board**
(`docs/review/tickets/`, every proposal). A proposal is a ticket; unconfirmed tickets never enter
rework, and a confirmed rework enters the source tree only after the src change ships. AI agents work
only inside `docs/review/tickets/<id>/` and never change ticket status. The retired flow and round-1
revisions, and the tickets that produced them, are archived on the `repo-archive` branch — see
`docs/review/ARCHIVE.md`; do not copy them back wholesale, except a ticket explicitly revived for
continued work and recorded there. Serve with
`npm run review:serve` (port 4175, home `/docs/review/`); the code-server proxy is optional. Ticket
titles and descriptions are edited by a person on the ticket board behind an Edit button, not by
agents. Never merge review HTML into product code.
