# #236 — CONTEXT vocabulary proposal: configuration templates

Proposed additions and amendments to `CONTEXT.md`, revised after the client's review. The first
proposal (platform defaults, defaults library, defaults version) is superseded and should not be
added.

## Additions

**Configuration template**:
A named, saved, partial configuration for a Question, belonging to one Assessment and one Question
Type. A template may set any subset of the Question configuration; unset fields are completed when a
Question is authored from it. It is content, not a deployment setting: it has no version chain, no
history and no displayed author, and saving overwrites it.
_Avoid_: default config, preset, template version, config profile, pack

**Default template**:
The Configuration template selected as the default for new Questions of one Assessment and Question
Type. New Questions of that Type start from it unless the Admin picks another template or starts
fresh. Exactly one template is the default. The selected default sits at the **top of the list**; the
remaining templates are alphabetical. **Make default** moves the selected template to the top. There
is no promoted indicator, per-row Default tag, Default column or right-hand inspector. Drag
reordering is not part of this library.
_Avoid_: primary config, master template, default settings

**Template library**:
The ordered, searchable list of an Assessment's Configuration templates for one Question Type, and
the page that maintains them. It is reached from the **Question log**, not from an Assessment page.
It is the only default-authoring surface; Browse defaults is retired.
_Avoid_: defaults library, template bank, global library

**Template description**:
The optional one-line Description of a Configuration template, used to tell templates apart in the
library. It is editable and not required.
_Avoid_: summary, blurb, label

## Amendments to existing entries

**Rubric Field** — replace the Browse-defaults sentence with:
> A framework-derived field may carry its provenance as an optional **Description** on the field
> (for example "Anthropic's 4D Framework · Delegation #9"). The field editor authors Title,
> Description (Optional), Assessment criteria, Scoring rule, Target Value and Weight. **Browse
> defaults is retired**: rubric fields are added from a Configuration template or authored directly
> on the Question.

**Config View** — append/amend:
> The Scoring tab and the rubric fields no longer offer Browse defaults or any defaults library. A
> rubric field's provenance line is the optional Description of the field. Configuration templates
> are chosen when a Question is created (default template, another template, or fresh), not from the
> Config View.

**Question** — append:
> A Question may be created from a Configuration template of its Assessment and Question Type. The
> template is copied into the Question's draft; the two are not linked, so editing either never
> changes the other.

**Attempt Policy** — amend:
> The Attempt Policy is authored **on the Assignment** as its Shared Attempt Policy (#242/#245). It is
> not authored on a Question and never appears in a Configuration template; a Question authored from
> a template receives its attempt rules from the Assignment. The interface label is **Attempt
> policy**, singular.

**Operator Console** — amend:
> Configuration templates are Admin-owned content attached to an Assessment; they are not an
> Operator Console surface. The old platform-defaults proposal (operator-owned, deployment-wide,
> versioned) is retired and must not be implemented.

## Terms retired by this revision

Do not add the first proposal's vocabulary to CONTEXT.md:

- **Platform default** — replaced by Configuration template / Default template.
- **Defaults library** — replaced by Template library.
- **Defaults version** — removed; templates are not versioned.
- **Rubric-field default** — replaced by a rubric field authored in a template or on a Question.
- **Default domain** — no longer a separate surface; weights, thresholds and Target token usage are
  template sections; Attempt policy is assignment-time configuration and is not a template section.

## Wording rules this establishes

- Say **Configuration template**, **Default template**, **Template library**; never "default config",
  "preset", "master template" or "version".
- Say **start from** a template, and **copy** it into the Question; never "link", "inherit" or
  "sync".
- The **Make default** template is the default and sits at the top; the action moves it there. The
  other templates stay alphabetical. No promoted indicator.
- Templates are **partial** and may be incomplete; never call an incomplete template invalid.
- Say **Description (Optional)** for both a template's description and a rubric field's provenance
  line; the old rubric-field **Source** label is retired.
- Say **Attempt policy**, singular, for the Assignment's shared policy only. It is never a Question
  config section, a template section or "Attempt policies".
- Ordered lists use a **drag grip** with a keyboard alternative; never describe up/down arrow
  buttons as the reorder control. The **template library** is the exception: alphabetical order, no
  drag.
