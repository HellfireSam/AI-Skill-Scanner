# Wireframe Reworker — bootup guide

**Wireframe Reworker** is the UIUX rework workflow for this repo: a static source tree of what
ships, a rework space of confirmed changes, and a ticket board for every proposal. The
authoritative contract is [`WORKFLOW.md`](WORKFLOW.md); this page only gets you running.

Use this guide before your first ticket. It covers **two boot paths** — a direct local boot
(no proxy) and the **VS Code web / code-server path proxy** — and the everyday loop after that.

---

## 1. What you are booting

Reviewing needs **no application build, no database and no seeded login**. The review surfaces
are static HTML/CSS/JS plus one small Node server that serves the checkout and writes ticket
changes back to the same files:

| Piece | Path | What it is |
| --- | --- | --- |
| Review home | `docs/review/index.html` | Entry point to the three surfaces |
| Source tree | `docs/review/src/` | Captured shipped screens (read-only truth) |
| Rework space | `docs/review/rework/` | Source tree + **confirmed** tickets |
| Ticket board | `docs/review/tickets/` | Every ticket; confirm/edit lifecycle lives here |
| Review kit | `docs/review/kit/` | Reusable proposal components + live gallery |
| Server | `scripts/review/serve.mjs` | Static server + the local review API |

The server is **local to your checkout**. Raising, editing or confirming a ticket writes to your
working tree only; a colleague sees it after you commit and push the ticket directory and the
generated indexes.

---

## 2. Prerequisites

- **Node 20 or newer** — `node --version`.
- A checkout of this repository on a branch you can push.
- `npm install` once per checkout (needed for the Playwright-based capture scripts; the review
  server itself uses only Node built-ins).
- Optional, only if you will refresh the source tree: `npx playwright install chromium`.

---

## 3. Path A — direct boot (no proxy)

Run everything from the repository root:

```bash
git pull
npm install                 # first time only
npm run review:serve        # prints the URLs, then stays in the terminal
```

Open **`http://127.0.0.1:4175/docs/review/`** in a normal browser. Stop the server with
`Ctrl+C`.

Useful variations:

```bash
npm run review:build-tickets              # regenerate tickets/index.json + rework/manifest.json
REVIEW_PORT=4176 npm run review:serve     # different port (macOS / Linux)
REVIEW_HOST=127.0.0.1 npm run review:serve  # narrow the bind if the OS firewall prompts
```

Windows PowerShell:

```powershell
$env:REVIEW_PORT=4176; npm run review:serve
$env:REVIEW_HOST="127.0.0.1"; npm run review:serve
```

Quick health check while the server runs: `http://127.0.0.1:4175/health` returns
`{"ok":true}`.

---

## 4. Path B — VS Code web / code-server proxy

The same server works through the code-server **path proxy**; there is no separate proxy server
and no CORS setup.

1. Open the repository in the VS Code web client (or code-server) whose filesystem contains this
   checkout.
2. Open an integrated terminal **on that host** and start the server there:

   ```bash
   npm run review:serve
   ```

3. Open the proxied URL for the port it printed:

   ```text
   https://<your-code-server-host>/proxy/4175/docs/review/
   ```

   The `/proxy/<port>/` prefix is supplied by code-server; everything after it is the same
   relative review tree. The server binds every interface by default so the proxy can reach it
   on `127.0.0.1` or `::1`; `REVIEW_HOST` narrows that if you need to.

4. Keep that terminal running — closing it stops the review server. If you press `Ctrl+C`
   the proxied pages stop responding too.

Notes:

- If `REVIEW_PORT` changes, the proxy URL changes with it: `/proxy/4176/docs/review/`.
- The review navigation, the proposal iframes and the board's Edit/Save calls all discover the
  `/docs/review/` root from the current URL, so they work identically under the proxy prefix
  and on plain localhost.
- Never expose the review port beyond your own review network: the API has **no authentication**
  and writes to the checkout.

---

## 5. What to open first

| Surface | URL |
| --- | --- |
| Review home | `/docs/review/` |
| Source tree | `/docs/review/src/` |
| Rework space | `/docs/review/rework/` |
| Ticket board | `/docs/review/tickets/` |
| Review kit gallery | `/docs/review/kit/` |
| Workflow contract | `/docs/review/WORKFLOW.md` |
| This guide | `/docs/review/BOOTUP.md` |

If the board looks stale (a ticket you just changed is missing or an old title), run
`npm run review:build-tickets` and reload. The server also rebuilds after every board write.

---

## 6. The everyday loop

1. `git pull`, `npm run review:serve`, open the home page.
2. Check the **ticket board** for an existing ticket on the same node or a conflicting owner.
3. Raise a brief in the **rework space** (New rework brief) or open the existing ticket.
4. Paste the copied **AI prompt** into the agent doing the rework. It works only inside
   `docs/review/tickets/<id>/` and registers proposals in `ticket.json`.
5. Review the proposal at full width (the ticket detail embeds it; **Open screen** opens it 1:1).
   Iterate by updating the brief or prompting the agent again.
6. Fix the ticket's **title / summary / description** any time with the ticket board's or ticket
   detail's **Edit** button (see §7).
7. A person **confirms** or **rejects** on the ticket detail. Confirming moves the proposal into
   the rework space; it does not ship it.
8. **Commit and push** after every shared change — the ticket directory plus
   `docs/review/tickets/index.json` and `docs/review/rework/manifest.json`.
9. Implementation happens separately in `src/` on a product branch. After it merges, refresh the
   source snapshot and mark the ticket **implemented**.

---

## 7. Editing a ticket description

Titles and descriptions are editable in the review UI, deliberately behind an **Edit** button so
a stray click cannot rewrite a ticket:

- **Ticket board** — each row has an *Edit* button; it opens a drawer.
- **Ticket detail** — the actions bar has *Edit ticket*.

The drawer edits **Title**, **Summary** (the one-liner on the board) and **Description / brief**
(the Brief in the AI prompt). Saving:

- rewrites `docs/review/tickets/<id>/ticket.json`,
- bumps `updatedAt`,
- rebuilds `tickets/index.json` and `rework/manifest.json`,
- keeps the `notes.md` heading in step when it uses the standard `# <id> — <title>` first line.

It does **not** touch status, target, affected nodes or proposal screens — those stay separate
person/agent actions. The AI prompt and the board row update immediately; commit and push the
ticket directory plus the two generated files to publish the edit to colleagues.

Agents never confirm, reject or mark implemented, and never change ticket status through this UI
(see [`AGENT-POLICY.md`](AGENT-POLICY.md)).

---

## 8. Refreshing the source tree (only after `src/` ships)

Capturing the shipped app needs the application and its seeded login; **reviewing does not**.
Commands and credentials are in [`SOURCE-CAPTURE.md`](SOURCE-CAPTURE.md):

```bash
npx playwright install chromium
npm run review:reset-src-demo     # reset the two demo employees before recapturing sessions
npm run review:capture-src        # refresh docs/review/src/ from the running app
```

Then update the source manifest's `sourceCommit`/`updatedAt`, mark the ticket implemented, and run
`npm run review:build-tickets`.

---

## 9. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `EADDRINUSE` / port busy | Start with `REVIEW_PORT=4176 npm run review:serve` and open the new port (through the proxy too). |
| Page loads but CSS/JS or assets 404 under the proxy | Keep the trailing slash: `/docs/review/`, not `/docs/review`. Relative links resolve from that root. |
| Board shows old titles | `npm run review:build-tickets`, then reload. |
| *Edit* save says "Unknown review API endpoint" | An old server process is still running from before the edit API existed — restart `npm run review:serve`. |
| My edit/confirmation is invisible to a colleague | It is a local write. Commit the ticket directory plus `tickets/index.json` and `rework/manifest.json` and push. |
| Workflow/ticket documents appear as plain text | That is expected: `WORKFLOW.md`, `AGENT-POLICY.md` and this guide are served as Markdown. |
| Windows env vars ignored | Use the PowerShell syntax in §3; `VAR=value cmd` is POSIX-only. |

---

## 10. Who does what

| Role | Owns | Does not do |
| --- | --- | --- |
| Review owner | Creating, editing and confirming tickets; keeping briefs precise | Implement `src/` |
| Product UI | Implementing confirmed tickets in `src/`, refreshing the source snapshot, marking implemented | Edit review artefacts into product code |
| Design / agent | Proposals under `docs/review/tickets/<id>/` | Change status, edit `src/`, `rework/` or another ticket |

The repository is the shared source of truth; each person's `review:serve` is a local reader and
writer. There is no shared review database — pushing is what publishes board state.
