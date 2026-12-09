# #236 — Platform defaults portal wireframes

**Ticket:** design the platform defaults portal; wireframes + ADR draft + CONTEXT vocabulary, no
implementation.
**Files:** `surface.html` · `adr-draft.md` · `vocabulary.md` · PNGs:
`236-defaults-rubric-library-1440.png` · `236-defaults-field-editor-1440.png` ·
`236-defaults-weights-1440.png` · `236-defaults-guardrails-1440.png` ·
`236-defaults-target-tokens-1440.png` · `236-defaults-attempt-policy-1440.png` ·
`236-defaults-history-1440.png` · `236-defaults-rubric-library-390.png`

## The portal in one paragraph

Settings → **Platform defaults** is the Operator's home for the one deployment-wide defaults
library. The page title, one line of scope ("Starting values for new Questions and Assignments") and
a version strip answer what the page is and what state it is in; the domain tabs are the five
default areas; the body is the current domain in the same flat reading language as the workbench.
**History** and **Save version** are the only page actions. The dialog primitive edits one field or
shows the version history.

## What each wireframe settles

| View | Settles |
| --- | --- |
| `library` (1440 + 390) | The portal shell, the version strip, the domain switcher, the rubric-field list, the Conversation/Deliverable filter and the reorder/edit/remove actions |
| `editor` | The field editor: Title, Assessment criteria, Scoring rule, Weight, Dimension and the read-only 4D source; Save appends a defaults version |
| `weights` | A second domain (dimension weights) reading the existing dimension cards + weight ruler, with the "new Questions only" rule stated |
| `guardrails` | The guardrail confidence thresholds domain; both guardrails stay always-enforced, so this domain edits only the threshold |
| `target-tokens` | The Target token usage domain and the one-line scoring rule |
| `attempt-policy` | The attempt-policy defaults domain (consumed by new Assignments, #247) |
| `history` | The append-only version list: version, actor, time, change, Restore; the current version is marked |

## Decisions to approve

The full record is [the ADR draft](adr-draft.md). In short:

1. **Operator-owned, deployment-wide.** One library per deployment, shared by every Organization;
   Admins consume it through Browse defaults and never edit it. The alternative (Organization-Admin
   owned) is rejected because the library is framework-derived, not case content.
2. **A default is not an instrument.** Defaults are consumed as starting values and copied; no
   runtime scoring path reads them. Existing work never changes when a default changes.
3. **Append-only versions with an actor.** Save appends a defaults version; History is visible;
   Restore appends a new version from the old snapshot. It is not part of any Question's
   configuration hash and never invalidates a Validation certificate.
4. **Seed migration is byte-identical.** Version 1 is written from today's code constants with the
   actor **Initial setup**; the constants stay the seed source.
5. **Five domains in build order:** rubric fields (#238), weights, guardrail thresholds, Target
   token usage (#239), attempt-policy defaults (#247).

The vocabulary proposal records the noun ("default", never "template/preset/setting"), the scope
and the ownership verbs ([vocabulary.md](vocabulary.md)).

## Why the portal looks like this

- **No KPI cards, no dashboard.** The library is a list to maintain, not a report; the list is the
  page. The version strip is the only summary, and it answers the one question an operator has
  before editing: which version am I changing and who saved it.
- **The row is the same quiet metadata language as #228.** The header row carries the labels once
  (Scoring rule / Target / Weight) and the values line up; the title, one-line criteria lead and 4D
  source make the field identifiable without opening it. At 390 the meta columns collapse into one
  inline line under the field.
- **The Conversation/Deliverable filter is a segmented control, not a second tab strip.** It is a
  view of one library, not another domain; a segmented switch keeps the hierarchy readable.
- **The editor is the shared dialog primitive.** One field, a 2px black top rule, a secondary
  Close/Cancel and the primary Save field; no floating panel and no drawer.
- **History is a plain list, not a diff viewer.** The decision needed is "what changed, when, by
  whom, and can I go back"; a diff viewer is a follow-up if the audit needs it.
- **The other domains are deliberately small.** Weights reuse the existing dimension cards and
  ruler; guardrails show only the two thresholds; Target token usage is one number and its rule;
  the attempt policy is the two fields an assignment will inherit. Each states when it is consumed
  and that existing work is untouched.

## Open questions for the client

- **Operator vs Organization Admin:** the recommended owner is the Operator. If the client wants an
  Organization Admin to be able to extend a framework library for their own tenant, that is a
  different product decision (per-tenant libraries) and needs a new ADR; the portal as drawn does
  not support it.
- **History detail:** is version + actor + time + a one-line change summary enough, or does the
  reviewer need a field-level diff?
- **Restore:** the draft allows restoring an old version by appending a new one. If restore should
  be operator-only beyond the portal role, say so; otherwise it is the same role as editing.
- **Library size:** the list scrolls; is there a need for search or grouping once the library grows
  beyond the 15 framework fields? Search is not drawn.
