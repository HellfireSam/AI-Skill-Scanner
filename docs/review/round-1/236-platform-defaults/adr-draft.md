# ADR draft — Platform defaults portal

**Status:** draft for review (ticket #236). Number to be assigned on acceptance (the next free
number after ADR-0056). Amends the ownership claim in ADR-0024's operator console and ADR-0052's
one global rubric library; it does not change the scoring path, the seed data or any stored score.

**Decision in one line:** the deployment operator owns one versioned, deployment-wide set of
platform defaults; admins consume the current version as starting values when they create or author
work, and no runtime scoring path ever reads a default.

## Context

Defaults currently live as code constants scattered across the instrument: the 15-field 4D rubric
library (`data/instruments/conversation-default.json` filtered to framework provenance, ADR-0052),
the three scoring-dimension weights (`DEFAULT_WEIGHTS`, ADR-0041), the guardrail confidence
thresholds (`DEFAULT_GUARDRAIL_POLICY`, ADR-0042), the **Target token usage** resolution
(ADR-0044) and the Attempt Policy defaults (`DEFAULT_ATTEMPT_POLICY`, ADR-0017). Changing any of
them is a developer change and a deploy, even though they are content an operator can reason about.
Browse defaults reads the code-owned 15-field list directly.

Tickets #237–#239 move these values into data and build the portal that edits them; #247 adds the
attempt-policy defaults. This ADR fixes the decisions those tickets implement:

- who may edit;
- what the scope of a default is;
- how a save is versioned and audited;
- how authoring consumes a default;
- how the code constants seed the first version.

## Decision

1. **Defaults are operator-owned and deployment-wide.** The portal is an operator surface behind the
   existing operator flag and the Settings menu. One defaults library exists per deployment and is
   shared by every Organization; there are no per-Organization defaults, no per-Question override
   and no tenant-editable defaults. A customer-Organization Admin reads the library only through
   **Browse defaults** and copies a field into the Question they are authoring; they never edit the
   library.

   *Why:* the library is framework-derived (ADR-0052), not case content. Per-tenant libraries would
   let one customer weaken the framework the others are measured against, and would make the same
   provenance mean different things in different tenants. The operator is already the role that
   owns the Provider/Model catalog and the deployment configuration (ADR-0024), so it is the
   natural owner of the framework defaults.

2. **Defaults are not instruments.** A default is consumed once, when work is created or when the
   admin chooses to copy it. Nothing in the scoring, judging or Session-start path reads the
   defaults library; a stored Attempt keeps the configuration it pinned. Changing a default never
   changes an existing Question, an existing Assignment, a Session, a Validation certificate or a
   score.

   *Why:* the governance claim is that a score is traceable to the configuration it was scored
   under. A live default would be a second, invisible configuration input.

3. **Consumption is by copy, not by reference.**
   - **Rubric field defaults:** **Browse defaults** lists the current library; adding one appends an
     independent custom field to the Question's authored rubric (unchanged from ADR-0052 — no
     linked default, no added state, no duplicate guard).
   - **Dimension weights, guardrail confidence thresholds and Target token usage defaults:** a new
     Question starts from the current values. Editing a default does not touch an existing Question.
   - **Attempt-policy defaults (#247):** a new Assignment starts from the current values. Editing a
     default does not touch an existing Assignment.

4. **A save appends an immutable defaults version.** The portal always serves the current version.
   Every save (add, edit, remove, reorder, or a numeric default change) appends a new numbered
   version with the actor, the timestamp and a summary of what changed. The history is visible in
   the portal and is read-only. Rollback is not an in-place rewrite: restoring an old version
   appends a new version from the old snapshot, exactly like a Configuration Version rollback
   (ADR-0027). The defaults version is **not** part of a Question's configuration hash or version
   and never invalidates a Validation certificate.

5. **The seed migration is byte-identical, and the constant stays the seed source.**
   - Schema: a versioned defaults table plus the rubric-field rows with their 4D metadata,
     dimension, scoring rule, target and weight (#237).
   - Seed: version 1 is written from the current code constants — the same 15 rubric fields, the
     same weights, the same thresholds, the same Target token usage resolution and the same Attempt
     Policy defaults — with the actor **Initial setup**. Byte-parity is proven against the current
     code-owned library before the read service is switched (#237).
   - After the migration, the read service returns the seeded version; the constants remain the
     seed source and the fallback for a deployment that has not seeded, never a second editable
     source.

6. **The domains in scope, in build order:** the rubric-field library (#238), then the dimension
   weights, the guardrail confidence thresholds, the Target token usage (#239), then the
   attempt-policy defaults (#247, after #245 moves the policy to the Assignment). The portal's
   domain switcher is extensible; a new domain must define its validation, its consumption point
   and whether it seeds from a constant.

7. **Permissions are one role, checked server-side.** Only the operator may read or write the
   portal; the customer-Organization Admin role has no write path. The portal is hidden with the
   rest of the operator surfaces when the operator flag is off. Every write is refused server-side
   even if the client is tampered with.

## Alternatives rejected

- **Organization-Admin-owned defaults (the ticket's alternative).** The library is framework
  provenance, not case content; tenant-owned defaults would fragment the framework and make the
  same 4D field mean different things in two Organizations. It would also give a customer the power
  to change the measurement's starting instrument, which the governance story explicitly denies.
- **Per-Question defaults.** ADR-0036 already rejected a per-Question rubric library as a second
  source of truth; a per-Question default would be the same mistake with a different name.
- **Linked defaults (a Question tracks the current library entry).** Linked defaults make an
  existing Question change under the author: the configuration version, the Validation certificate
  and any attempt evidence would silently disagree with the fields the Question is scored under.
  Copy-on-add keeps the authored revision independent and auditable.
- **Editing the code constants only.** That is the current state: a deploy for a content change and
  no actor or version record. It fails the audit requirement the portal exists to meet.
- **A floating settings panel or a modal editor for the library.** The portal is a page with a
  domain switcher, the same flat reading language as the rest of the operator console, and the
  shared dialog primitive for one field at a time.

## Consequences

- The defaults become reviewable content: an operator can add a case-specific field to the library,
  change a starting weight or tune a threshold without a deploy, and the history names who did it
  and when.
- Adopting a new default version is never automatic for existing work; Questions and Assignments
  keep what they copied, so an author who wants the new starting values creates new work.
- Browse defaults changes from reading a code constant to reading the portal's current library
  (#238/#240/#241); the dialog's grouping, search and explainer are the separate #240 design.
- #237 must prove byte-parity before the read seam flips, or the demo's instrument changes under
  the committed Validation certificates.
- The seed data, the runtime scoring, the configuration hashes, the Session pinning and the Attempt
  evidence are unchanged by this ADR.

## Review points for the client

1. **Who may edit:** operator-only (recommended) versus Organization Admin.
2. **Scope:** one deployment-wide library (recommended) versus per-Organization.
3. **Versioning/audit:** append-only versions with an actor and a visible history; restore appends.
4. **Consumption:** copy-on-use starting values; defaults are never read at runtime.
5. **Seed migration:** version 1 written byte-identically from the code constants with the actor
   **Initial setup**.
