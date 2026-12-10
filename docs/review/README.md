# Design review rounds

This folder is how design work is brainstormed and approved before it becomes implementation
tickets. Nothing in `docs/review/` ships. The artefacts are throwaway: the PNGs are the review
evidence, the HTML is the source they were rendered from, and the notes record what each round asks
the client to decide. Implementation tickets consume the approved decision, not these files.

## The loop

1. **Frame the ticket.** Read the issue and the domain docs (`CONTEXT.md`, `docs/adr/`,
   `DESIGN.md`). State the decision the round must settle and the constraints that are not up for
   debate (brand, wording, data model, existing components).
2. **Make one safe direction and two bold directions.** Every design round produces three complete
   options for the same model:
   - the **safe** direction stays closest to the shipped product and is the low-risk fallback;
   - the **two bold** directions may each make one or two deliberate structural or visual moves
     (a new spatial metaphor, density, an ink surface, a different interaction model) while keeping
     the product's tokens, voice, accessibility and domain rules.
   The options share the same data and the same domain model, so the client can compare direction,
   not scope. Name them (e.g. `Safe · The Register`, `Bold 1 · The Studio`, `Bold 2 · The Ledger`)
   and make the recommendation explicit in the notes.
3. **Build reviewable surfaces, not production code.** Put the artefact in
   `docs/review/round-N/<ticket>-<slug>/` as:
   - `surface.html` — the mock, reusing `docs/review/round-1/assets/` (the app CSS copy, self-hosted
     fonts, chrome and review helpers); review-only components live in `assets/review.css`;
   - `notes.md` — what the round asks, how the options differ, the recommendation and the open
     questions;
   - ADR draft / vocabulary / taxonomy where the ticket needs them;
   - rendered PNGs for desktop and narrow where the surface is responsive.
   These files never become the product implementation.
4. **Render and check.** Run `npm run review:capture [ticket...]` and look at the PNGs. For each
   surface, follow the design review discipline: run the design detector, check the type ramp,
   contrast, focus states, keyboard paths, and mobile wrapping. Capture with `chrome=0` and hide the
   review bar; PNGs show only the product surface.
5. **Host it through the proxy.** Start the review server (`npm run review:serve`) — it binds every
   interface and serves `docs/review/round-N/` on port 4175 — then open it through the code-server /
   VS Code web proxy:
   `http://<the-host-you-use-for-vscode-web>:8080/proxy/4175/docs/review/round-N/`.
   The index links each artefact; a folder's `README.md`/`notes.md` says what to approve.
6. **Post the round to the ticket.** Put the options, the recommendation and the raw PNG links in the
   GitHub issue, and link the ADR draft / vocabulary / notes. Say explicitly what is being asked
   (choose a direction, approve a model, confirm a copy line). The comment is the durable review
   record; the proxy server is only the viewing surface.
7. **Iterate in the issue.** Review comments change the artefact, not the product. Re-render, update
   the notes and the ADR draft, and post a short follow-up comment explaining what changed and
   linking the new images; keep the branch commit in the comment when the images need stable raw
   URLs.
8. **On approval, post the tickets.** When the client confirms a direction or model, record the
   approval in the ticket (a comment with the chosen option and the linked commit), then create or
   update the implementation tickets. The design round is done at that point; do not keep polishing
   the throwaway HTML.
9. **Clean up the review branch if asked.** The round artefacts stay on the review branch for
   reference; they are not merged into product source.

## Rules of the round

- **One safe + two bold, always.** The safe option is not a straw man; it must be shippable in the
  current system. The bold options are not cosmetic skins: each must make a clear positional bet
  that can be discussed and rejected.
- **Same model across options.** Do not hide scope differences inside a visual direction; the ADR /
  notes own the model, the options own the expression.
- **Only confirmed design decisions become tickets.** Until the client confirms, work stays in the
  review folder. After confirmation, the ticket links the approval comment and the chosen artefact.
- **No fake production edits.** The round does not change product code, the database, the seed or
  the test suites; the product files stay untouched.
- **Wording is part of the design.** Copy follows `CONTEXT.md` and `DESIGN.md`; every element must
  earn its place. Do not add text just to fill a layout.
- **Review with the real medium.** The client reviews via the proxy and the issue comments; the
  static PNGs are the record. Test the interactive mock in a browser at desktop and narrow widths
  before posting.

## Round index template

```
docs/review/round-N/
  README.md              # index: tickets, links, what each round asks
  index.html             # clickable index served through the proxy
  assets/                # app.css copy, fonts, chrome.js, review.js, review.css
  <ticket>-<slug>/
    surface.html         # reviewable mock (+ ?view= / ?option= states)
    notes.md             # what is asked, options, recommendation, open questions
    adr-draft.md         # when the ticket needs a decision record
    vocabulary.md        # when the ticket introduces or amends domain terms
    <ticket>-<state>-1440.png / -390.png
```

See `docs/review/round-1/` for the first round and `docs/review/round-1/README.md` for its index.
