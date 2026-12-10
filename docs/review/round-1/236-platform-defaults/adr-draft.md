# ADR draft revision 2 — Configuration templates

**Status:** draft for review (ticket #236). Supersedes the first draft of this ADR (the
operator-owned, deployment-wide **platform defaults** library) after the client's review of the
first artefact round. Number to be assigned on acceptance (next free after ADR-0056).
No product code, schema, seed or stored score is changed by this record.

**Decision in one line:** a **Configuration template** is a saved, partial, question-level
configuration attached to one Assessment and one Question Type; the first template in the list is
the default a new Question can start from; there are no versions, history or authors, and the old
Browse defaults / platform defaults library is retired.

## Why this replaces the first draft

The first draft proposed one deployment-wide, operator-owned defaults library with append-only
versions, history, an actor and a set of global default domains. The client's review rejected that
shape:

- the history, versioning and authorship of defaults are unwanted;
- the portal should be a place to set **configuration templates** for future Questions, not a
  global settings register;
- the narrative is **Assessment → Question type → template list**, with the first template as the
  default, searchable, editable and renameable;
- templates are **question-level configurations**, may be partially filled, and can be
  supplemented later when the actual Question is designed;
- all configurations must be exportable and importable;
- **Browse defaults** is removed from the Question config's Scoring tab and rubric fields;
- a rubric field's **Source** becomes an optional, editable **Description**;
- **Attempt policy is not configured on a Question or a template**; it is configured at assignment time (#242/#245). The singular name stays only for the Assignment's policy.
- the old default history/versioning/authoring surfaces are removed, not hidden.

This revision records the model those comments imply. The visual direction (one safe and two bold
directions) lives in [notes.md](notes.md); it is not an ADR decision.

## Decision

### 1. The entity is a Configuration template

A **Configuration template** is a named, saved, partial question-level configuration.

- It belongs to exactly one **Assessment** and one **Question Type** (Multiple choice, Single
  prompt, Conversation).
- **Name** is required; **Description** is optional.
- Its body mirrors the Question configuration in sections: **Question design · Materials ·
  Capabilities · Guardrails · Scoring · Agent · Reference content**. Every field
  and every section is optional; a template may be incomplete. Saving never requires completeness,
  and the editor says which sections are set and which are not.
- It is content the Organisation authors for its own Assessment; it is not a deployment setting.
- It has no version chain. Saving overwrites the template. The interface shows no version, history,
  author, saved-by or saved-at, and there is no restore. (If an operational timestamp is stored for
  maintenance, it is not product content, vocabulary or UI.)

### 2. The hierarchy is Assessment → Question type → templates

The first step is choosing the Assessment (**AI Prompting Assessment** in the demo). The second is
choosing the Question Type. The third is the ordered list of that Assessment's templates for that
Type, with search. A template is edited on its own page; the list stays the home.

The portal is reached from the **Question log** in the Admin View; the Assessment remains context
(the page subtitle), not the entry point. It is not an Assessment page and not the operator console.
The exact navigation placement is a review point; the hierarchy is not.

### 3. The default is the selected, first template

The first template in the ordered list is the **Default template** for new Questions of that
Assessment and Question Type. Exactly one template is selected:

- selecting another template makes it the default and moves it to the top;
- the default is always the top row; dragging a template to the top is the same action, so the
  control follows the position, and the selected row cannot be dragged below the top while selected;
- the remaining templates can be reordered below the default with the drag grip (keyboard
  alternative: arrow keys on the grip);
- a selected template is edited like any other template; editing it does not change its default
  status;
- the order and default are per Assessment + Question Type. The selection writes the position; there
  is no independent "default flag" that can disagree with the first row.

The **control that expresses the selection** is a UI choice: a single-select **radio column** or a
**Default tag with a Make default action** (two alternatives in the review artefact). The model is
the same either way.

The app-wide reorder convention changes with this record: ordered lists use a **drag grip** with a
keyboard alternative, not up/down arrow buttons. The template order, Materials, reference turns,
Question order and rubric field order adopt it. Keyboard operation is required: focus the grip and
use the arrow keys (or the equivalent menu action) so drag is never the only path.

### 4. Consumption is copy-on-apply

When a Question is created, the Admin can:

1. start from the default template,
2. search the list and start from another template, or
3. start fresh with no template.

Applying a template **copies** its set values into the new Question's draft. There is no live link:
editing a template never changes an existing Question, and a Question's later edits never change the
template. Unset fields stay unset on the Question and are completed there.

### 5. Browse defaults is retired

The Question config's Scoring tab (and every other config tab) no longer offers **Browse defaults**
or any defaults library. Authors add rubric fields directly on the template or on the Question, and
a framework-derived field can carry its provenance in the optional **Description** ("Anthropic's 4D
Framework · Delegation #9"). This supersedes ADR-0052's Browse-defaults surface; the 15 framework
fields may seed templates, but there is no library browser in authoring. #240/#241 (the Browse
defaults redesign) are superseded by this ticket's scope.

### 6. Import and export are first-class

Every template can be exported and imported through the interface:

- **Export template** in the editor writes one template file.
- **Export templates** on the list writes the current Assessment + Question Type's templates.
- **Import config** reads a template file (or the exported collection) and creates templates in the
  current Assessment + Question Type, validating the file first and naming a refusal rather than
  silently overwriting.

The template file carries the name, optional description, Question Type and the partial
configuration; it carries no version, history or author. The existing Question-config export/import
(`pfe-question-config/1`) is unchanged and remains a separate user-facing feature.

### 7. Ownership

**The Organization Admin owns the templates of their Assessment.** The templates are question-level
content attached to an Assessment, so they follow Assessment/Question authoring permissions; they
are not operator-owned deployment settings. The operator console keeps its deployment powers; it
does not own templates. This is the "who may edit" decision for the ticket and a review point.

### 8. Attempt policy is not part of a template

A Configuration template does not carry an Attempt policy, and neither does the Question config.
The Assignment owns one **Attempt policy** (the Shared Attempt Policy), authored when the Assignment
is created (#242/#245). Templates can be created without any attempt settings; a Question authored
from a template receives its attempt rules from the Assignment it belongs to. The singular
**Attempt policy** name survives only on the assignment surface.

## Alternatives rejected

- **One deployment-wide, operator-owned defaults library (the first draft).** It made framework
  content a global setting, added versioning/history the client does not want, and could not express
  "Assessment → Question type → template" or partial question-level configuration.
- **Versioning, history and authorship.** Explicitly rejected by the client: templates are working
  content, not a governed configuration record; save overwrites.
- **A separate required/default flag.** The order already carries the meaning; a second flag can
  disagree with it.
- **An Attempt policy in the template.** Rejected: attempt rules are assignment-time configuration;
  a template or Question default would reintroduce the per-Question policy this revision removes.
- **Live-linked templates.** A template that updates Questions would change authored content and
  scores under the author.
- **Required completeness.** Templates are starting points; requiring every field would make them
  mini-Questions and defeat the "someone else supplements it later" use.
- **Keeping Browse defaults in the Question config alongside templates.** Two default paths with
  two different sources of truth; the client asked for one.
- **Per-Organization libraries nested under the operator console.** The Assessment is the natural
  owner of its templates; deployment-wide libraries were the wrong scope.

## Consequences and follow-ups

- The build tickets need re-scoping: **#237** stores templates rather than deployment defaults;
  **#238** is template CRUD and default ordering; **#239** distributes the template sections
  (weights, thresholds, Target token usage) inside the template editor; **#240/#241** Browse defaults
  are superseded/retired; **#247** must be re-scoped or retired — attempt-policy defaults belong to
  the assignment-time flow, not the template portal.
- The Question-creation flow needs the three starts (default template, another template, fresh) and
  the eventual screen is a follow-up design (not in this ticket).
- The Scoring tab and rubric-field editor lose Browse defaults and gain the optional Description;
  #229/#274/#264 and the related config tickets need to reflect it.
- The app-wide reorder pattern changes from up/down buttons to a drag grip with a keyboard
  alternative; the implementation tickets that carry ordered lists update with it.
- Existing Questions, Attempts, scores, Validation certificates and the demo seed are untouched.

## Review points for the client

1. **The chosen layout direction** is **Bold 2 · The Ledger**; the remaining visual choices are the
   default control (radio or Make default action) and the search placement (inline or full-width) —
   see [notes.md](notes.md).
2. **Ownership:** Organization Admin (recommended) rather than the operator.
3. **Default by selection + top position** (selecting moves the template to the top; dragging to the
   top selects it) rather than a separate default toggle, with the radio or Make default action as
   the expression.
4. **Import/export shape:** one template file and one collection for the current scope; no
   versioning or author in the file.
5. **Navigation placement:** the mock reaches the portal from the **Question log**; confirm that
   entry and the primary-nav label (it interacts with #242).
6. **Attempt policy is excluded from templates and Question configs** — confirm the assignment-time
   **Attempt policy** editor (#242/#245) is the only place it is authored.
7. **No versioning/history/authorship** is confirmed; this revision removes it entirely.
