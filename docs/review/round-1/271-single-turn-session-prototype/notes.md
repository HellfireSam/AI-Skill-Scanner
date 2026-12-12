# #271 — Unified single-turn session experience (prototype)

**Ticket:** clickable prototype aligning the single-turn Session with the Conversation run; the
prototype is the review artefact.
**Files:** `index.html` (clickable) · PNGs: `271-mcq-preview-1440.png` ·
`271-single-prompt-preview-1440.png` · `271-submit-confirm-1440.png` · `271-report-1440.png` ·
`271-mcq-390.png`

## Run it

Open `index.html` at `http://127.0.0.1:4175/docs/review/round-1/271-single-turn-session-prototype/`
(or run `npm run review:serve`). The bar above the surface is the prototype's controls:

1. **Question type** switches between Multiple choice and Single prompt.
2. **Mode** switches between **Preview** (an admin Preview Session) and **Employee**.
3. Select an option / type a prompt, press **Submit for evaluation**, then **Submit for evaluation**
   in the shared confirmation; the Session scores and lands on the report.
4. **Time is up** simulates the timer expiring: the same scoring state, then the report.
5. **State** (right) names the type, mode and phase.

The product surfaces are the proposed unified runner (focus-mode session header, Question with
Materials below it on the left, answer surface on the right) and the existing Session report shell.

## Inconsistencies found and how the prototype resolves them

| Today (single-turn) | Conversation runner | Resolution in the prototype |
| --- | --- | --- |
| App chrome with a "Back to config / Exit" toolbar, a page title block and a second title under it | Focus mode: no app chrome, 2px orange session header, back link, serif title + sub-line | Single-turn adopts the **focus-mode shell**: same header, same back link, same title/sub-line (`Multiple choice · answer-set` / `Single prompt · model`), same timer placement |
| Timer sits inside the response pane | Timer is a header measure | Timer is a **header measure**, beside the submit action |
| Primary action is a pane-bottom **Submit & evaluate** button; header has only contextual buttons | Primary **Submit for evaluation** in the header, disabled with a stated reason until there is something to submit | One primary action in the header; the pane keeps only the hint and the auto-submit line. The reason sits beside it (`Select an option to submit` / `Write a prompt to submit`) |
| No confirmation | Shared dialog: excerpt of what will be scored, the read-only statement, Cancel / Submit | The **same shared confirmation** for both types: read-only excerpt, "The submission will be scored and the Session becomes read-only", Cancel / Submit for evaluation |
| Finish lands on an inline result view, then **New attempt / View report** | Finish navigates **directly to the Session report** | Finish navigates **directly to the Session report**; the inline result view and its New attempt / View report pair are retired |
| Preview has its own result/exit behaviour | Preview lands on the same report; it never becomes an Attempt | Preview behaves **identically**: same shell, same submit, same report; Session details reads **Not attributed — Preview Session**; back link is Question log (preview) or Home (employee) |
| Timer finish treatment differs | Time-limit finish goes to the report | At 0:00 the Session auto-submits and goes **straight to the report**, with the same scoring state; no extra finish dialog |
| Buttons differ in size and label | 44px primary, 34px secondary | Primary 44px in the header; Session details and Exit are the same 34px secondary in both modes; the back link is the same 14px/700 |

## Revision after the review

- **The session uses the entire screen.** The runner is no longer a centred 1280px block; the
  split panes run edge to edge under the session header.
- **The split follows the conversation-question reading model directly**: the **left pane is the
  Question, with the question statement on top and Materials below it**; the **right pane is the
  answer surface** — **Your selection** (Multiple choice options) or **Your prompt** (Single prompt).
  The right-hand chat is replaced by the answer surface, not by the question.
- The header, timer, submit confirmation and report flow are unchanged.

## Why the focus-mode shell

The Conversation surface already answers the two questions a timed task needs — how long and how do
I finish — in one persistent header. The single-turn runner asks the same questions from inside a
pane, under two titles and an app chrome, so its finish action moves as the content flows. Adopting
the focused shell gives every Question Type one place for the timer and the one irreversible action,
removes a header row and a duplicated page title, and means a Preview Run and an employee Session
look the same. The body is a full-screen split: the Question with Materials below it on the left,
and the MCQ/single-prompt answer surface on the right, with the resizable divider on desktop and
the same stack on narrow.

## What the report resolution means

- The Session report is the only destination. It already carries the Score, the breakdowns, the
  transcript (Conversation) or the scored answer, and the Session details; nothing in an inline
  result view was not already there.
- **New attempt** is not a report action. Retaking belongs to the employee's assigned work (the
  assignment/employee home, #246/#261) or, for an admin, to a new Preview Run from the Question log.
- **View report** disappears with the result view: finishing is the navigation.
- The employee's back action reads **Back to Home**; the admin preview's reads **Back to the
  Session register**/**Back to Sessions**. The report itself never offers a retake.

## Open questions for the client

- **Narrow header crowding.** At 390 the header wraps to three rows (title, timer + submit, Session
  details + Exit). The mock uses the full labels; the shipped component can shorten
  **Session details** to **Details** below 640px. Confirm the intended mobile treatment: keep all
  controls visible (shown) or move Session details behind the account-style menu.
- **Where Exit goes.** The prototype keeps the Conversation roles: the back link returns to the
  origin list (Question log for preview, Home for employee) and **Exit** leaves the run. For a
  preview, Exit should return to the Question config; for an employee, to Home. Confirm the two
  destinations or drop Exit from the employee shell (the back link already leaves).
- **The materials rail.** The prototype now adopts the conversation reading order exactly: Question
  first, Materials below it on the left. A future shared rail (with **Brief** opening a full-screen
  sheet on narrow) can replace the panel once the Conversation surface lands; the ordering is the
  part that must stay coherent.
- **Expected output.** #226 already hides Expected output until the run finishes. The prototype
  therefore shows no Expected output in the take screen; confirm where it appears after finishing
  (the report, or not at all for Multiple Choice).
- **Auto-submit with nothing entered.** If the timer reaches 0:00 with no answer, the recommendation
  is no Attempt and the report reads no score; this is the same edge #269 lists and should be settled
  once for both types.
