# T-R1-271 — Single-turn session views — MCQ and Single prompt

Consideration ticket. The proposal is `proposal/session.html`; the round-1 prototype
(`round-1/271-single-turn-session-prototype/`) stays as reference and is not edited.

## The decision

Single-turn Sessions use the **shipped Conversation question session UIUX**: a focus-mode header
(back link, serif title + type subline, Time remaining, one primary submit) over three columns —

1. case-file rail: Problem statement + Materials,
2. material viewer: tab strip, viewer toolbar, rendered content,
3. answer surface.

**The only change is the third column.** The chat column is redesigned as the answer input place:
"Your selection" with four options for Multiple choice, "Your prompt" with a textarea for Single
prompt. The header's one primary action stays disabled with a stated reason until an answer exists.

## Copy removed (the point of the ticket)

Multiple choice, right column:

- the selection counter line — ~~"No option selected"~~ / ~~"Option B selected"~~ — gone entirely;
- the hint ~~"Select one option · auto-submits at 0:00"~~ — gone entirely.

Single prompt, right column:

- the token estimate in the character counter — the counter now reads **"N characters"** only,
  with no ~~"· ≈NN tokens"~~;
- the hint ~~"One submission · auto-submits at 0:00"~~ — gone entirely;
- the pane header meta ~~"One submission"~~ — gone (the pane head is just "Your prompt"; nothing in
  the right pane says "One submission").

Multiple choice keeps its pane header meta **"Single-select"**, which the round-1 prototype showed
next to "Your selection" — it is the only remaining constraint marker in that pane.

## Files

- `proposal/session.html` — the whole proposal (one file, both question types).
- `ticket.json` — `proposal.screens` now points at `proposal/session.html?type=mcq` (session-mcq)
  and `proposal/session.html?type=single` (session-single); summary and `updatedAt` updated.
  Status is unchanged (consideration); `proposal.nodes` untouched.

Composition: `../../src/assets/captured.css`, `../../../kit/kit.css`, `../../../kit/kit.js` +
`KIT.init()`. The shell is the kit's `snippets/session-workspace.html` (`.kit-session` / `.kit-cols`);
the viewer is the kit's `snippets/viewers.html` (plain-text gutter for the export, `.md` markdown for
the two documents). The answer surface reuses the shipped MCQ option markup (utility classes from
`captured.css`) and the shipped `.input` textarea. Proposal-local CSS in the page is limited to the
full-height frame, the answer-surface layout, the pressed option state and the closed-viewer
two-column state — no kit file was edited.

## Closed-viewer two-column state (revision)

The shipped Conversation session (#286) does not keep an empty viewer: when the last material tab is
closed the centre column and its separator collapse, and the right column re-centres in the space the
middle and right columns freed, capped at a readable 720 px. This proposal now does the same, so the
single-turn session interacts like the Conversation session it is aligned to:

- closing the **last** tab adds `.kit-cols.is-two`: the viewer and its handle collapse to 0 px over the
  kit's 200 ms grid transition and fade out, and the answer column becomes `width: 100%; max-width:
  720px; justify-self: center` in the freed middle+right space (at 1440: 340 px rail, 12 px handle,
  720 px answer, equal gutters — the same centre line as the Conversation two-column state);
- opening any file from the rail's **Materials** list recreates that tab and restores three columns, so
  a reviewer is never stuck after closing everything;
- the collapsed viewer is marked `inert` (no ghost focus targets) and the kit's one-column layout
  below 1100 px wins over the two-column tracks on resize.

This is interaction/layout only — no new copy. The shipped Conversation note ("Materials viewer
closed… Open …") is deliberately not added to the answer column because removing counter/hint copy
from that column is the point of this ticket; the rail file rows are the reopen affordance.
Proposal-local JS owns the tabstrip (capture-phase) so a closed tab's markup can be recreated and the
two-column state has one owner; `kit.js` still provides chrome hiding, icons and variant switching.

## What to look at

- Ticket viewer: `http://127.0.0.1:4175/docs/review/tickets/ticket.html?id=T-R1-271`
- Direct: `.../tickets/T-R1-271/proposal/session.html?type=mcq` and `?type=single`
- **Switch type from the page**: the dark review bar's *Question type* buttons
  (`data-kit-set="type:mcq"` / `type:single`). `?type=` preselects the same state.
- Choose an option (A–D, one active, `aria-pressed`) or type in the prompt: the header reason
  disappears, *Submit & evaluate* enables, and the prompt counter tracks "N characters".
- The rail file rows and the tab strip drive the middle viewer (Feedback export = plain text,
  Revenue & churn and CSM message = rendered markdown).
- **Close all three material tabs** (× on each): the centre viewer collapses and the "Your selection" /
  "Your prompt" column centres in the remaining middle+right space at 720 px, matching the Conversation
  two-column state. Click any **Materials** row in the rail to bring the viewer back (it reopens that
  file's tab and returns to three columns).

Both types use **one shared case file** — the Rivermark Q2 materials named in the Conversation demo
("Q2 2027 customer feedback export", "Q2 2027 revenue and churn summary", plus the examinee-only CSM
message) — so switching type visibly changes only the problem statement, the title/subline, the timer
and the right column.

## Calls made without asking

- **Same case file for both types.** The rail, materials and viewer are shared; only the question and
  the answer surface differ. It makes the decision legible (one column changes) and keeps the
  Conversation material names as the issuer asked.
- **Question copy is new.** The shipped MCQ ("JSON incident extraction prompt") and Single prompt
  ("Vendor invoice discrepancy audit") questions do not fit the Rivermark materials, so the two
  questions are written on that case, keeping the shipped structure and answer-surface copy.
- **Kept the "Single-select" meta on MCQ**, removed it only for Single prompt (see above).
- **No "Expected output" section in the rail** — #226 hides it during the run, and the round-1
  prototype did not show it either.
- **No header secondary actions** (Session details / Exit): the proposal keeps the kit's header with
  one primary action, because the decision is the answer surface.
- **Timer values** are the shipped limits: 2:58 for the 3-minute MCQ, 9:58 for the 10-minute Single
  prompt.
- **Export sample comments are truncated** so the plain-text viewer keeps one source line per gutter
  number; the note under the file says so.
- **Rail rows reopen the collapsed viewer; no "viewer closed" note.** The shipped Conversation puts a
  note and an Open button in the chat column. Here the answer column stays copy-free (removing its
  counter/hint lines is this ticket's point) and the rail file rows do the restore. Say if the note
  should be added anyway.

## Open questions for the issuer

1. **MCQ meta.** Keep "Single-select" in the right pane, or drop it as well now that the session
   subline already reads "Multiple choice · single-select"? (Currently kept.)
2. **Single prompt guidance.** The shipped pane also carried "One submission. It becomes the agent's
   system prompt exactly as written". Only the meta was named for removal; the pane here says
   nothing. If that sentence should survive in some form, it belongs under the textarea, not in the
   counter line.
3. **Empty right column.** With four options the MCQ answer surface is much shorter than the viewport;
   should it top-align (shown) or vertically centre, or should the options stretch to fill?
4. **No-answer state on the header.** The reason reads "Select an option to submit" / "Write a prompt
   to submit" (round-1 copy). Confirm that wording against the shipped submit reason.
5. **Preview parity.** This mock is the employee surface. The round-1 flow makes an admin Preview
   Session identical except for the back link and Session details attribution; that is not shown here.
6. **Timer finish with nothing entered.** Still unresolved from round 1: settling it needs a
   behavioural answer (no Attempt, report reads no score), not a visual one.
7. **Viewer-closed affordance.** Is the rail the enough way back, or should the shipped Conversation
   note ("Materials viewer closed · Open …") appear in the answer column?

## Implementation (2026-12-14)

The issuer approved the design and asked for it to be implemented directly and the previous single-turn
design retired. The `src/` change now sits in the working tree, uncommitted:

- `src/components/examinee/ExamineeRunner.tsx` — render replaced by the focus-mode Conversation
  workspace (header → Assessment context banner → `.chat-shell` rail · viewer · answer column);
  the state machine, Session start/resume, Turn POSTs, finish and judge poll are unchanged.
- `src/components/examinee/SingleTurnAnswerPanel.tsx` (new) — the answer column: pane head (+ the one
  constraint meta), scrolling body, optional footer.
- `src/components/examinee/ChatSessionHeader.tsx` — additive `variant?: "conversation" | "single-turn"`
  and `subline?`; conversation output unchanged. The single-turn variant drops the Session-token ring,
  Session details and Exit, and keeps the ≤1100px Brief/Materials sheet toggles.
- `src/lib/chat-view-model.ts` — `singleTurnSubline()` ("Multiple choice · single-select" / "·
  select all that apply" / "Single prompt"), pinned in `scripts/test-chat-view-model.ts`.
- `src/app/employee/questions/[key]/page.tsx` and the focus-route admin Examinee preview page —
  single-turn take/preview render the runner full-screen; the Assessment context and Attempt/limit
  facts ride above the columns in the banner. The Conversation branches and the not-ready/Unavailable
  gates are untouched.
- The retired two-pane layout's `MaterialList` component is deleted — the old layout was its only
  caller.

How the open questions above were settled in the implementation: MCQ keeps the "Single-select" meta
(1); Single prompt carries no guidance sentence (2); options top-align (3); the reason copy is
"Select an option to submit" / "Write a prompt to submit" (4); the admin Preview is the same focus
surface with a Preview banner (5); the 0:00 behaviour is untouched — only the hint copy is gone (6);
there is no viewer-closed note, and the shipped Conversation note was removed in the same session (7).

## Promotion (2026-12-14, on the issuer's behalf)

The issuer approved the design and asked for the standard promotion process to be run for them. Done:

- **Confirmed** on the board (`confirmedAt` 2026-12-14T04:57:49Z) and then **implemented**
  (`implementedAt` 2026-12-14T05:27:00Z).
- The `src/` change merged to `main` from the product branch `ui/single-turn-session` as
  `e5c4a03` (single-turn sessions on the Conversation focus shell) plus `5ae9a41` (retire the
  "Materials viewer closed" note in the Conversation chat).
- Source tree refreshed with `npm run review:capture-src` for `employee-session-mcq`,
  `employee-session-single`, `admin-demo-mcq` and `admin-demo-single`; `captured.css` was re-derived
  from the shipped stylesheet at HEAD. Committed as `e9cfe6f`; `manifest.json` records `5ae9a41`.
- `main` was pushed to `origin` (`739e0a6..e9cfe6f`), so the implementation is in production source.
- Gates: `npx tsc --noEmit`, `npm run lint` (incl. the docs/status/ticket/index checks), `npm run test`
  (25/25 fast suites), `npm run build`, `npm run review:test-src` all pass.

The local board indexes (`tickets/index.json`, `rework/manifest.json`) carry this ticket's implemented
state and are regenerated; they stay uncommitted while the in-progress T-20261211-001/002 dashboard
edits are still being written by their owner, because those generated files are built from every
ticket directory and would freeze their half-finished state.

