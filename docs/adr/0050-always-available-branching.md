# ADR-0050: Branching is always available for a Conversation

**Status:** accepted (8 December 2026; ticket #181, part of the UI-refresh wave #173–#185). Removes the per-Question Branching toggle from the Config View; the stored capability value is normalised on save and historical Sessions keep their pinned behaviour.

## Context

Branching — editing or regenerating an earlier Turn, which moves the Active Path — was modelled as one of the per-Question Capabilities alongside Files In, Images In and Files Out. But a Conversation whose examinee cannot revise an earlier message is not a different assessment configuration; it is a broken chat surface. The product's claim is that the examinee prompts until the Agent's reply is the output they want (ADR-0045), and branching is how that happens. A toggle that is always on in practice added a configuration decision, a toggle in the workbench and a second "Branching" statement per Question.

## Decision

1. **Always available, never authored.** A Conversation always permits editing and regenerating earlier Turns. The Config View does not render a branching toggle and the Capabilities section names only the file capabilities — **Attach documents**, **Attach images**, **Download files the agent creates** — with one-line descriptions.
2. **Normalise on save.** A Conversation's saved capabilities normalise `branching: true`; the stored capabilities shape keeps the field so a historical configuration parses.
3. **Historical enforcement is pinned.** A Session that started under a configuration that recorded branching off keeps the behaviour it snapshotted. No stored Attempt is re-scored or re-run.
4. **The engine seam is unchanged.** Editing a Turn still creates a sibling and moves the Active Path exactly as ADR-0020 decides; nothing about the Turn tree, displaced Turns or the Active Path changes.
5. **Capabilities remain real for files.** Files In, Images In and Files Out stay per-Question and stay enforced by the engine and the upload path; only Branching loses its authored toggle.

## Alternatives rejected

- **Keep the toggle for configurability.** It expresses a state the product would never deliberately choose, and its off state breaks the confirm-and-submit model the Conversation is built on.
- **Drop the stored field entirely.** That is a stored-shape change with no product gain; historical pinned Sessions would lose the behaviour they started with.
- **Gate branching by Model capability.** Editing a Turn is a Conversation-surface behaviour, not a provider feature; no Model capability models it.
- **Let the engine refuse an edit when the stored flag is off.** That keeps a defect reachable through a historical configuration for no benefit; the flag is normalised away on save instead.

## Consequences

- The Capabilities plate has three file capabilities and no branching choice; the Question tab is shorter by one switch.
- A legacy configuration with branching off still parses; a new save normalises it on. The pilot Questions are re-seeded and re-certified once.
- The chat surface's edit/regenerate controls are available on every new Conversation (a saved configuration normalises branching on); the engine still honours a pinned historical capability, and its edit/regenerate guards read that snapshot rather than an authored toggle.
- `test:configuration` covers the normalisation and the historical pinned behaviour.
