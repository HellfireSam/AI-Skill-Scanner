# Parallel workstreams — assessment creation + Manage Accounts (2026-12-14, round 2)

Lead handoff for the two new Wireframe Reworker tickets raised from the issuer's 2026-12-14 brief:

| Stream | Ticket | Owner (agent) | Writes (exclusive) | Everything else is read-only |
|---|---|---|---|---|
| **A — Assessment creation** | `T-20261214-003` | assessment-creation agent | `docs/review/tickets/T-20261214-003/**` | `src/**`, `docs/review/src/**`, `docs/review/rework/**`, `docs/review/kit/**`, every other ticket directory, `docs/review/tickets/index.json`, `docs/review/rework/manifest.json` |
| **B — Manage Accounts** | `T-20261214-004` | manage-accounts agent | `docs/review/tickets/T-20261214-004/**` | same |
| **Lead** | both | this session | `docs/review/tickets/index.json`, `docs/review/rework/manifest.json` (one rebuild), this handoff | both agent scopes |

The two streams are **file-disjoint and node-disjoint**: A owns `assessments`, `assessment-builder` and
`employee-session-single`; B owns `admin-accounts`. No two agents touch the same file, ticket directory
or rework node.

> Ticket numbering: the issuer's brief called the two new tickets `T-20261214-001` / `T-20261214-002`.
> Those ids were already on the board (question-config cleanup + app-wide reorder; examinee report), so
> the new tickets are **T-20261214-003** (assessment creation) and **T-20261214-004** (Manage Accounts).
> `T-20261214-001` remains a read-only reference for the assessment ticket's reorder and left-Index
> coherence (issuer points 2 and 3). T-003's `assessment-builder` screen supersedes T-001's
> `assessment-builder` screen once confirmed; T-001 is still in consideration, so nothing changes on the
> rework tree until confirmation, and the later-created ticket wins when both are confirmed.

## Rules shared by both prompts (deliberate overrides of WORKFLOW.md / AGENT-POLICY.md)

1. **No `npm run review:build-tickets` from an agent.** `tickets/index.json` and
   `rework/manifest.json` are shared generated files; concurrent rebuilds overwrite each other. Agents
   register their own `ticket.json`/`notes.md` and preview by direct URL on the review server at
   `http://127.0.0.1:4175`; the Lead runs the one rebuild after both proposals land.
2. **The review kit is read-only this round.** Composing from `docs/review/kit/snippets/` and the
   captured stylesheet is expected; proposal-local CSS/JS is allowed (the T-20261214-001 precedent) and
   a genuinely missing reusable component is reported as a kit-promotion candidate.
3. **No `src/**` writes, no ticket-status changes, no ticket-title/brief edits, no git state-changing
   commands, no production dev/build servers, no second review server.** The review server on 4175 is
   already running; do not start, restart or duplicate it. Other agents' uncommitted work is in the
   tree; never stash, revert, reset or commit.
4. **One final write per file.** Finish the proposal, report, stop. No evidence PNGs, no index rebuild,
   no self-QA matrix beyond "loads at 1440, no console errors, variants/states switch, the decision's
   interaction actually works".
5. Each agent reads `AGENTS.md`, `docs/README.md`, `docs/review/WORKFLOW.md`,
   `docs/review/AGENT-POLICY.md`, `docs/review/kit/README.md`, then its ticket `ticket.json`/`notes.md`
   before composing.

## Runtime-safety notes (why the two agents will not collide)

- The only shared runtime is the review server at `http://127.0.0.1:4175`, used **read-only** by both
  agents. Proposals are static files in their own ticket directories, so both can be served and
  screenshotted at the same time.
- Playwright/Chromium is available for acceptance checks; launch it with a temporary user-data dir
  (or plain default) from `/tmp` and never write into the repo. Two headless browsers at once are fine.
- Do not run `npm run review:serve`, `next dev`, `next build`, `npm test` or `tsc` — none are needed for
  a proposal and each would contend with the other stream or with the Lead's final rebuild.
- After both agents report: Lead verifies each proposal at 1440, runs **one**
  `npm run review:build-tickets`, checks `npm run review:check-tickets`, and reports.

## Launch sequence

1. Create the two tickets (done: T-20261214-003, T-20261214-004) and this handoff.
2. Launch both agents together; each claims its shared task and works only inside its ticket directory.
3. When both report, the Lead verifies and runs the one rebuild; confirm/reject is the issuer's action
   on the board.
4. Publish only if the issuer asks: commit each ticket directory plus the regenerated
   `tickets/index.json` / `rework/manifest.json` and push.

## Things only the issuer can settle

- **T-003:** the examinee-picker interaction (A/B), the Publish layout, the add-question panel width and
  whether the Reports column links to per-Question Session lists or a rolled-up Assessment report; the
  backend consequences (assessment time limit, report granularity retirement, reports read model) that
  need a `docs/specs/` page.
- **T-004:** where the Add account button lives and which opening pattern wins (drawer/modal/inline).
- Any direction changes: re-prompt the **same** agent in its **same** ticket directory; never point two
  agents at one ticket.
