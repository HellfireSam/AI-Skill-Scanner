# Agent notes

## Agent skills

### Issue tracker

Issues for this repo live in GitHub Issues (`HellfireSam/Prompting-Fluency-Evaluation`), managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage labels, default strings: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Design review rounds

Design brainstorming lives under `docs/review/` and does not ship. The review server has two
features: an **application flow** tree (`docs/review/flow/`) for walking every screen with dummy
data, and the **design revisions** for the current round (`docs/review/round-N/`). Every round offers
one safe direction and two bold directions for the same model, is served through the code-server
proxy (`npm run review:serve`, port 4175, home `/docs/review/`), and is reviewed in the GitHub issue.
After the client approves a direction, post the implementation tickets; never merge the review HTML
into product code. See `docs/review/README.md` for the workflow.
