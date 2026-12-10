# #269 — Guardrails on Single prompt Questions (prototype)

**Ticket:** clickable prototype for the authoring cards and a blocked run end to end; the
block-versus-refuse decision is recorded as an amendment draft.
**Files:** `index.html` (clickable) · `adr-amendment-draft.md` · PNGs:
`269-guardrails-authoring-1440.png` · `269-guardrails-validation-failed-1440.png` ·
`269-guardrails-blocked-1440.png` · `269-guardrails-report-1440.png`

## Run it

Open `index.html` at `http://127.0.0.1:4175/docs/review/round-1/269-guardrails-prototype/` (or run
`npm run review:serve`). The bar above the product surface is the prototype's controls, not product
UI:

1. **View — Authoring / Take / Report** jumps to a state; **Reset** returns to the start.
2. **Sample prompt — Prompt injection / Relevance check** chooses which guardrail the next submit
   trips.
3. **Reference Answer blocked** toggles the validation consequence (`Save & validate` fails).
4. **Use safe prompt** fills the editor with a compliant prompt so the flow can continue after a
   block.
5. **State** (right) names the current state, so every action is legible.

The product surfaces shown are: the Single prompt Config View Question tab (with the new
Materials and Guardrails sections and the Validation rail), the full-screen conversation-style Take
screen (Question and Materials on the left, prompt on the right), and the Session report.

## The flow to review

1. **Authoring.** The Question tab gains **Guardrails** after the Question design plate: the same
   two always-enforced cards as a Conversation (Prompt injection, Relevance check), each with its
   confidence threshold and the required **What counts as task-relevant for this question?**
   statement. The section sub-line says the guardrails are checked **before the agent runs the
   prompt**; the line under the cards states the consequence: **A blocked prompt is not run and
   uses no attempt**. The Validation rail says **Validation replays every Reference Answer through
   both guardrails**.
2. **Take.** The examinee writes a prompt and submits. If it trips Prompt injection or Relevance
   check, the same editor stays in place with one **Message blocked** notice: the guardrail name,
   the recorded reason, **Your prompt was not run and no attempt was used**, and **Edit the prompt
   and submit again**. The timer keeps running; the submit action is available again; no Turn and no
   score appear. Submit a compliant prompt to see the agent run, the scoring state and the report.
3. **Report.** The finished Single prompt Session report gains a **Blocked message** section after
   the scored sections: the refused prompt verbatim under **Examinee · Blocked message** and one
   **Message blocked** notice naming the guardrail and reason. The scoring shown is the accepted
   prompt's, scored as today; the refusal has no score effect.
4. **Validation.** Toggle **Reference Answer blocked** and press **Save & validate** (or use the
   `?view=author-blocked` capture): the Validation rail reads **Execution failed**, names the blocked
   Reference Answer and keeps the Question **Not ready**.

## Decisions to approve (full text in [the amendment draft](adr-amendment-draft.md))

1. **Block before the agent executes**, not refuse after. No tokens spent, no risky execution, no
   Attempt consumed.
2. Both guardrails are **always enforced** on Single prompt Questions, with the same thresholds,
   absence of toggles and required task-relevant statement as Conversation.
3. The examinee experience is **one inline notice, the editor stays, the timer runs, resubmission is
   allowed**; no Turn, no Attempt, no fabricated result.
4. The refusal is retained as **evidence on the Session** (the shared Refused Attempt shape, as
   Blocked message in the interface) but never as a Turn or an Attempt; no Attempt is consumed.
5. The Session report gains a **Blocked message** section for Single prompt Questions; it prints no
   attempt bookkeeping.
6. **Validation screens the Reference Answer**; a blocked Reference Answer fails validation and
   blocks Ready; a classifier outage fails closed.
7. **Prompt Scoring is untouched** for accepted prompts; a blocked prompt is simply never scored.

## Revision after the review

- **Materials are part of the Question configuration.** The Single prompt authoring page now has a
  **Materials** plate between Question design and Guardrails, using the conversation-question
  configuration card design: drag grip, item index and kind, editable title, remove, text/file
  body, and the two channel controls **Shown to examinee** and **Shared with agent** (the exact
  conversation-config wording). `Add item` and `Upload file or image` are in the plate head.
- **The `Function` config is removed** from Question design; the time limit stays.
- **The asterisk is removed** from `What counts as task-relevant for this question?`.
- **Attempt policy is removed from the Question config**: it is authored on the Assignment
  (#242/#245), not on the Question.
- **The Take screen is synced to the conversation-question taking UI**: full-screen focus shell,
  Question at the top of the left panel with Materials below it, and the prompt/answer pane on the
  right. The old in-page title block and nested run-page are gone.

## Revision after the review

- **The authoring page now uses the #263/#242 vertical left panel**, with sections Question design,
  Materials, Guardrails, Scoring, Agent, Reference prompt and Validation on one long page.
- **The right-hand Validation column is gone.** Validation is a full-width section at the end of the
  page (with the status, result, replay and Run validation). The editor uses the same plate/field
  language as the question-config pages.
- The save bar stays above the page; the tab strip is removed in favour of the one-page section
  navigation.
- The Take screen is synced to the conversation-question reading order.

## The wording that needs a signature

- **Message blocked** — the notice title, shared with the Conversation surface.
- **Your prompt was not run and no attempt was used** — the one new sentence in the employee
  experience.
- **Edit the prompt and submit again** — the recovery instruction.
- **Validation replays every Reference Answer through both guardrails** — the authoring consequence.
- **A blocked prompt is not run and uses no attempt** — the authoring consequence line.

## Open questions

- **Timeout with only blocked prompts:** recommended no Attempt, refused evidence retained, report
  reads no score with the Blocked message section; where that Session appears is settled with #270.
- **Should the notice show a count of blocked submissions?** Not shown; nothing is consumed, so the
  timer and the rate limiter are the only limits.
- **Single prompt Materials:** the prototype shows the current Materials pane (the live Test Case
  input). If #265 extends Materials to Single prompt, the task scope should include them; that is
  written into the amendment as the derived Task Scope rule.
- **The session shell is #271's.** This prototype deliberately uses the shipped Single-turn runner
  so the guardrail change can be reviewed independently; once #271 lands, this flow lives in the
  unified shell.
