# Agent policy — running Wireframe Reworker efficiently

This is the working agreement for AI agents doing **Wireframe Reworker** review work. It exists
because concurrent, long-running, self-verifying agents made iterations slower than building the
mock directly. The workflow itself is unchanged (`docs/review/WORKFLOW.md`); this file governs
**how** an agent is assigned and how long it may take. Bootstrapping is in
[`BOOTUP.md`](BOOTUP.md).

## The unit of work

One agent = **one proposal screen = one decision**. No composite tickets, no "one agent per
ticket with four screens unless the ticket is a candidate". If a ticket needs two independent
answers, split the brief into two sketches.

A sketch is done when:

- the page loads in a browser at 1440 with no console errors,
- the variants switch and the one or two interactions that *are* the decision work,
- one URL and one screenshot are reported.

A sketch is **not** done when it also has: 15 verified states, committed evidence PNGs,
`ticket.json` registration, an index rebuild, or a written implementation plan. Those are
promotion work.

## Assignment rules (Lead)

1. **One writer per file.** Never run two agents over the same ticket directory. If a second
   agent is useful, give it a disjoint file or read-only scope.
2. **Cold context beats inherited context for mocks.** Brief the agent with this file, the
   kit README, the ticket brief and the specific component snippets — not the full chat.
   Forked context is reserved for work that genuinely depends on the conversation.
3. **Timebox.** Sketch: **20 minutes**. Candidate: **45 minutes**. If the box is exceeded,
   reduce scope and report; do not push through.
4. **Define the deliverable in one sentence** and list the exact files the agent may write.
5. **No evidence/index work in the brief.** Evidence and registration are promotion steps,
   owned by the Lead or done in one command.
6. **Parallelise only independent candidates.** Exploration and sketches run as a single
   focused worker; parallel writers multiply reconciliation cost.

## Work rules (agent)

- Read `docs/review/kit/README.md` and compose from `docs/review/kit/snippets/`. Do not
  rebuild the product chrome from captured pages, and do not add a new framework or asset.
- **Do not add iframe-specific CSS/JS** (body zoom, `in-frame` classes, breakpoint
  neutralisers). The ticket viewer renders proposals at full width; design at 1440.
  The same page must work opened directly in a tab.
- **Backend-shaped decisions stay out of the mock.** Judge payload/protocol, storage,
  migrations, validation semantics and data model go to a one-page `docs/specs/` draft. The
  mock shows the surface. If the decision is not visual, it is not a sketch.
- **No self-QA theatre.** Check "loads, no console errors, variants switch, screenshot at
  1440 (and 390 only if the decision is responsive)". Do not build a 17-state test matrix,
  do not capture evidence PNGs into the ticket directory, do not re-capture after cosmetic
  changes.
- **One final write.** Finish the file, report, and stop. Do not keep polishing after
  reporting. If you notice an issue after reporting, say so in the report; the Lead decides
  whether to reopen.
- **Descriptions are a person's edit.** Ticket titles and descriptions are changed by a person
  through the ticket board's *Edit* button (the `POST /api/review/tickets/:id` seam). An agent
  updates its *proposal* inside the ticket directory and reports; it never uses the edit seam to
  change ticket identity and never changes status.
- **Stay in your write scope.** Never touch another ticket, `ticket.json`, generated indexes,
  `docs/review/src/**`, `docs/review/rework/**`, `docs/review/kit/**` (unless asked to
  extend the kit) or `src/**`.
- **Report format:** files written · how to switch variants/states · what to look at ·
  known gaps. No implementation essay.

## Promotion (Lead, after the issuer picks a direction)

1. Create/update the ticket (`ticket.json`, `proposal.screens`), write `notes.md`.
2. Capture evidence PNGs from the final HTML into the ticket directory.
3. Run `npm run review:build-tickets`; verify the ticket board renders full width.
4. If the direction carries backend work, make sure the `docs/specs/` draft is linked from
   the ticket notes and reflects the chosen direction.
5. Leave status to the issuer; agents never confirm, reject or mark implemented.

## Anti-patterns this policy outlaws

- Three parallel agents each rebuilding a 100 KB captured page.
- A mock that also specifies a protocol version, a migration and a fixture plan.
- A "final" file rewritten after the report, invalidating evidence and QA.
- Evidence capture and index rebuilds on every exploratory round.
- Designing inside a 790 px iframe and then patching the page to look desktop.
- An agent asked to "verify everything" with screenshots for states the decision does not
  involve.
