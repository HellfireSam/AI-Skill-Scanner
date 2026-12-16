

## Round-4 revision — 14 December 2026

All decisions settled for the Course Library: row = name + level + length + behaviour tag; rows inert/anchor until URLs exist; report
recommendations link to the library rows; nav and home lead to the page; Insights removed from the employee nav in v1; no per-course
detail page. Screen generated with the settled model; list-layout variants stay switchable for the issuer to pick.

## Current-src chrome + three learning categories (2026-12-15)

`proposal/employee-course-library.html` is refreshed to the current shipped employee chrome
(current `EmployeeTopbar`, hero band, table styling from the current src) and the ten-course
catalogue is restructured under the three learning categories used on the Employee home
(T-20261214-005):

- **Foundational AI Skills** (3): Prompting Foundations: Role, Task and Context; Structuring AI
  Output: Formats and Sections; Defining Your Audience in AI Prompts.
- **Using AI Skills** (5): Validating AI-Generated Output; Grounding AI Output in Source Material;
  Prompting for Evidence: Figures, Quotes and Citations; Token Efficiency: Doing More with Fewer
  Tokens; Iterating with AI: Challenge and Regenerate.
- **Building AI Skills** (2): Working with AI Agents: Materials, Tools and Boundaries; Choosing the
  Right Prompt: Evidence over Folklore.

The old Foundation / Core / Advanced level taxonomy is replaced by these categories. Review-bar
**Layout** switch (`?layout=A|B|C`): **A · Grouped by category table** (default; current-src table
style with category group rows), **B · Flat table** (catalogue order with a Category column),
**C · Category cards**. **State** switch (`?state=full|unavailable`): full catalogue / the shipped
"Course Library is not available right now" panel. Rows keep their stable `#slug` anchors for report
recommendations; the screen is now registered in `ticket.json` as `employee-course-library`.
`proposal/assets/current-src.css` holds the current layout + employee-page CSS; the required older
`docs/review/src/assets/captured.css` is still linked (the page's own CSS is proposal-local).
Ticket brief updated; title/summary left for a person to edit.

## Implemented (#365 / #365–#369, 16 December 2026)

The Course Library shipped its **A · Grouped by category table** under the three learning
categories from `src/lib/classification-taxonomy.ts`, the one source for the page, the home journey and
report Next steps: **Foundational AI Skills** (3 courses), **Using AI Skills** (5) and **Building AI
Skills** (2), with the columns **Course · Length · Behaviour**, group header rows carrying the
category count, 01–10 numbering in catalogue order, the new lede and **10 courses · 3 categories**
count, and no Level column. Rows remain inert with stable `#slug` anchors and the target wash;
the hero, shared employee header, unavailable state and no-per-course-page behaviour are
unchanged. `e2e/course-library.spec.ts` and `test:employee-home.ts` cover the grouping and the
shared catalogue; the report's **Next steps** link to the row anchors with category and length.
