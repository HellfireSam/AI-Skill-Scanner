# ADR-0072: Shared application chrome and the tab underline convention

**Status:** accepted (16 December 2026; ticket #398). Extends
[ADR-0056](0056-ai-skill-scanner-identity.md). Spec:
[Shared application chrome](../specs/shared-application-chrome.md).

## Context

The employee surfaces and the admin surfaces had drifted into two separate chromes: the employee
header was a custom 52px bar while the admin used the shared `AppTopbar`/`site-header` chrome with a
different wordmark treatment, height, navigation underline and account menu. In-page active states
were also mixed: some employee tabs and session tabs used an orange underline while admin filter
strips used black; some bands rendered a black opening rule immediately below the long orange page
rule.

## Decision

1. **One header chrome for both roles.** `EmployeeTopbar` renders the shared `AppTopbar` with the
   admin wordmark treatment, height, navigation and account menu. It keeps Dashboard / Assessments /
   Course Library and never renders the operator Settings menu.
2. **Top navigation uses the orange underline.** Both roles' primary navigation uses the shared
   `.nav-link` 3px orange underline for hover/current; there is no role-specific underline style.
3. **In-page tabs and filter strips use the black underline.** Admin filter links, config mode tabs,
   admin dashboard tabs, session tabs and the Employee Assessments tabs use the black underline.
   The Employee Assessments tab active rule is black, not orange.
4. **No black rule immediately below a long orange rule.** The summary band's opening black rule is
   removed where it sits directly under the orange page rule; black panel/table opening rules
   elsewhere and the orange section separators remain.
5. **Bespoke employee hero heads stay.** The approved Employee dashboard, Assessment report and
   Course Library hero heads are kept; only recurring chrome, tabs and buttons are aligned, with no
   page redesign.

## Consequences

- Moving between admin and employee surfaces keeps one header height, wordmark, navigation
  convention and account menu.
- The active-state vocabulary is simple: orange for top navigation, black for in-page tabs/filters.
