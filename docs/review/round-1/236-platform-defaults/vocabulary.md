# #236 — CONTEXT vocabulary proposal: platform defaults

Proposed additions and amendments to `CONTEXT.md`. The ticket requires the vocabulary for
**default** to be recorded in CONTEXT.md; these entries are the review proposal, to be applied when
the ADR draft is accepted.

## Additions

**Platform default**:
A starting value or library entry owned by the deployment Operator for every Organization. A
default is consumed once, when a Question or an Assignment is created or when an Admin copies a
library entry into a Question; no scoring, judging or Session-start path reads a default. A default
has no effect on existing work.
_Avoid_: template, preset, system setting, global config, master value

**Defaults library**:
The Operator-owned set of platform defaults for the deployment: the rubric-field library, the
dimension weights, the guardrail confidence thresholds, the Target token usage and the
attempt-policy defaults. One library exists per deployment and every Organization consumes it.
_Avoid_: default catalogue, global library, master list

**Defaults version**:
An immutable, numbered snapshot of the Defaults library with its actor, timestamp and change
summary. Saving appends a version; restoring an old version appends a new one from the old
snapshot. A Defaults version is not a Question Configuration Version and never invalidates a
Validation certificate.
_Avoid_: settings version, config snapshot, release

**Rubric-field default**:
One framework-derived field in the Defaults library. Browse defaults lists it; adding it copies it
into the Question's authored Rubric Fields as an independent custom field. It is not linked to the
copied field, so editing the default never changes an authored Question.
_Avoid_: template field, standard field, stock criterion

**Default domain**:
One area of the Defaults library with its own validation and its own consumption point: the
rubric-field library, the dimension weights, the guardrail confidence thresholds, the Target token
usage or the attempt-policy defaults. A new domain must state its validation, its consumption
point and whether it seeds from a code constant.
_Avoid_: settings section, defaults tab

## Amendments to existing entries

**Rubric Field** — append:
> Browse defaults reads the current **Rubric-field default** library (one deployment-wide library,
> ADR-00xx); adding a default copies it into the Question's authored revision. The copy is
> independent: the Question's fields, configuration version and Validation certificate never change
> when the library changes.

**Scoring Dimension weights** — append (where the dimensions/weights are defined in _Scoring
Dimension_ and the Scoring tab): a new Question starts from the deployment's current dimension-weight
defaults; an existing Question keeps the weights it saved.

**Guardrail Policy** — append: a new Question starts from the deployment's current guardrail
confidence-threshold defaults; an existing Question keeps the thresholds it saved, and a historical
Session keeps the policy it pinned.

**Token Efficiency / Target token usage** — append: a new Question starts from the deployment's
current Target token usage default; the Session token limit still caps the Session, and an existing
Question keeps the target it recorded.

**Attempt Policy** — append: the default maximum attempts and aggregation in the Defaults library
seed a new Assignment (not a Question) from #245 onward; an existing Assignment keeps the policy it
saved and every Attempt snapshots it.

**Operator Console** — append: the Operator Console includes the **Platform defaults** portal, one
deployment-wide defaults library behind the operator flag. Organization Admins read it only through
Browse defaults.

## Wording rules this establishes

- The noun is **default**, never "template", "preset", "setting" or "global config".
- The library is **deployment-wide**, not Organization-scoped; say "for every Organization" when the
  scope needs stating.
- A default is **consumed** as a starting value and **never read at runtime**; do not write that a
  Question "uses" a default once it is authored.
- **Save version** / **Defaults version** name the audit record; "save settings" is not used.
- The operator **owns** the defaults; an Admin **copies** a default into a Question. Do not write
  that an Admin "edits" or "owns" a default.
