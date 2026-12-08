# PROTOTYPE — Admin cleanup target UI

**Throwaway. Demonstrative only. Not imported by the app, not production code.**

Answers the question: *after the admin-surface cleanup (spec #114), what should the Admin UI look like?*
It is a single self-contained HTML file so it can be judged without touching `src/` while the
implementation tickets are in flight.

**Template A was chosen on 7 Dec 2026** (tabs + Validation rail). Variants B and C were removed; the
remaining screens show the chosen template plus the decided Dashboard / Question Log / People renders.
Iteration 2 folds the first review batch (see *Review notes* below).

> **Newer prototype (8 Dec 2026) — `dashboard-redesign.html`.** A second, separate throwaway answers
> *"what should a simple, clean Dashboard overview look like?"* It renders the real seeded demo data
> over the real chrome with three structurally different dashboards plus today's screenshot:
>
> - `?variant=A` — **Ledger**: one function table carrying every headline number; two footnote lines. No charts.
> - `?variant=B` — **At a glance**: flat summary band, function chart + score distribution, readiness/attention rail.
> - `?variant=C` — **Triage**: attention items first, programme facts as one line, function standing as a quiet list.
> - `?variant=current` — the dashboard as it ships today (full-page screenshot for comparison).
>
> Same static server and proxy instructions as below. The floating bottom bar cycles with `←`/`→`.
> Its own header comment carries the snapshot date and the clean-up note. Do not fold it into `src/`
> until a variant is chosen.

## Run

From the repository root:

```bash
python3 -m http.server 4400 --bind 0.0.0.0
```

This workspace is a **code-server** container, so view it through code-server's path proxy
(the same pattern as the `/proxy/3079/` GUI), not `127.0.0.1`:

```
http://localhost:8080/proxy/4400/prototype/admin-cleanup.html?screen=config&variant=A
```

Substitute your code-server origin if it is not `http://localhost:8080` (e.g. a forwarded Docker
host or domain). The static server binds `0.0.0.0` so the proxy can reach it, and the font URLs are
relative so they resolve under the `/proxy/4400/` prefix. Opening `/proxy/4400/` in the Ports
panel's "Open in Browser" gives the same prefix.

(Opening the file directly also works, but the app fonts won't load and the URL param switching can
be blocked by browser file-origin rules — use the server.)

## URL keys

| Param | Values | Meaning |
| --- | --- | --- |
| `screen` | `config` (default) · `dashboard` · `log` · `people` | Which surface to show |
| `variant` | ignored | Kept only so old bookmarked links still open; template A is the chosen layout |

Navigation links and the gear button also switch screens; the Config View keeps the chosen variant.

## Chosen template (A)

Tabs plus a right Validation rail: the four sections stay tabs, and the Validation result is the only
thing in the rail (no Configuration provenance, no History).

All other screens are the decided target renders: quiet chrome, no explanatory subtitles, no
"Reading the log" panel, no ready-row mechanism detail, three scoring dimensions.

## Review notes — batch 1 (applied)

- Removed the Question-type mark beside **Question design**.
- Materials gain **Preview text**, which renders the extracted text as the examinee sees it.
- Guardrail enables use checkbox rows, not custom switches; the **What counts as on-task** view sits
  under **Task relevance**; the `2 of 2 on` / `Blocks` stamps are gone.
- Attempt policy takes a typed number and an **Unlimited attempts** option (aggregation stays a select).
- Validation drops the Reference Score drift note.
- The Reference Conversation replay is hidden behind **View replay** (Validation tab and the result
  case); **Edit replay** opens the editor.
- Scoring renders like the evidence scoring view: a three-cell dimension strip with editable weights
  and bars, and rubric fields grouped by Deliverable / Conversation.
- The `sum 100%` stamp and the allocation-ruler hint are gone.

## Review notes — batches 2–3 (applied)

- Source references are spelled out: `Anthropic's 4D Framework · Delegation #9`, `Anthropic's 4D
  Framework · Description #1`, `This case's brief`, `Self-designed`; the exact raw reference stays in
  the expanded editor.
- The Validation rail collapses entirely to one **View replay log** button. It opens a log-like dialog
  with the examinee Turns, the declared Submission, the Agent Under Test output and the field
  judgements — readable at full width.
- The Validation tab is fully expanded again (every Turn input and the declared Submission visible,
  no expand/collapse buttons) and the `3 Turns · Submission declared` stamp is gone.
- Materials: a Text Material can be viewed as text; disclosure channels are plain-language checkboxes.
- The weights ruler uses the original drag interaction (arrow keys work); the `sum 100%` stamp and
  drag hint stay removed.

## Review notes — batch 4 (applied)

- The replay-log popup now interleaves **each examinee Turn with the Agent Under Test's reply to it**,
  then the declared Submission, then the field judgements.
- The Validation tab can **add Turns** and **move a Turn up/down** (edges disabled); edits survive a
  move because the editor is state-backed.
- **What counts as on-task for this Question** is now an editable textarea with **Reset to the derived
  default**. (In the real app it is not hardcoded: it is derived from the Question statement plus the
  Material titles/excerpts at the pinned configuration version. Making it authored is a new decision
  for the spec.)

## Review notes — batch 5 (applied)

- **Elicitation** is renamed **Applies to** in the rubric editor, with values **Every task** and
  **When the task calls for it**. The stored values stay `required` / `conditional`.
- The replay-log popup now carries the evidence scoring detail: a **Dimension scores** table
  (Dimension and how it is measured · Score · Weight · Earned · Available · Full marks requires · Total),
  per-dimension **field evidence** (judge instruction, measurement, score bar, weight within the
  dimension, full-marks requirement, judge evidence quote) and a judge identity footer
  (model · protocol · passes · agreement).
- Replay-log replies are labelled **Agent** (was `Agent Under Test · reply to Turn N`).
- The prototype's Reference score moved to **89** so the dimension roll-up (94/89/68 × 45/45/10)
  adds up; the earlier 78 was illustrative.

## Open question from batch 1

The on-task text is **derived, not authored**: the Question statement plus the titles and leading
excerpts of its Material Items, resolved for the configuration version a Session pins. It is read-only
on purpose, so a Session's relevance judgement cannot depend on a value edited later. If the product
wants an authored on-task statement instead, that is a new decision (and would join the configuration
fingerprint).

## Clean up

Once a direction is chosen, delete this whole `prototype/` directory. Fold only the winning structure
into the real Config View (tickets #116, #118, #119, #121); the losing variants and this file do not
belong on `main`.## Clean up

Once a direction is chosen, delete this whole `prototype/` directory. Fold only the winning structure
into the real Config View (tickets #116, #118, #119, #121); the losing variants and this file do not
belong on `main`.
