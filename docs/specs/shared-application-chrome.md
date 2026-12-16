# Specification: shared application chrome (#398)

**Status:** implemented 16 December 2026. Decision:
[ADR-0072](../adr/0072-shared-application-chrome-and-underline-convention.md).

- Employee surfaces (home, Assessments list, Assessment report, Course Library) render
  `EmployeeTopbar`, which delegates to the shared `AppTopbar`/`site-header`: admin wordmark
  treatment, height, primary navigation and account menu; Dashboard / Assessments / Course Library;
  no operator Settings menu.
- Primary navigation (`.nav-link`) uses the 3px orange underline for hover and `aria-current` in
  both roles.
- In-page tabs/filter strips use the black underline: admin `FilterLink`, config `mode-tab`, admin
  dashboard tabs, session tabs/sheets and the Employee Assessments tabs.
- The summary band has no opening black rule under the orange page rule; black panel/table opening
  rules elsewhere and orange section separators remain.
- Approved employee dashboard/report/Course Library hero heads are preserved; no page redesign.
