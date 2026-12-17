/**
 * The Manage Accounts Directory list contract (#416).
 *
 * The Directory is one client-side list over the already-loaded Employee rows,
 * adopting the shared List controls toolbar. This module is the pure seam:
 * building the toolbar spec from the Organization's Functions and Departments,
 * parsing and normalising the URL state (including the Function narrows
 * Department rule), filtering rows by keyword/facets and sorting them. The page
 * and the client component both call these helpers so the URL, the toolbar and
 * the table can never disagree.
 */

import {
  filterListRows,
  parseListControls,
  sortListItems,
  type ListControlsSpec,
  type ListControlsState,
  type ListSearchParams,
} from "./list-controls";
import { EMPLOYEE_ACCOUNT_ACTIONS, type EmployeeAccountState } from "../components/config/employee-account-actions";

/** The Directory's `Sort by` values, in toolbar order. */
export type EmployeeDirectorySort = "name" | "function" | "department" | "state";

export const EMPLOYEE_DIRECTORY_SORT_OPTIONS: readonly { value: EmployeeDirectorySort; label: string }[] = [
  { value: "name", label: "Name A–Z" },
  { value: "function", label: "Function" },
  { value: "department", label: "Department" },
  { value: "state", label: "Account state" },
];

export const EMPLOYEE_DIRECTORY_DEFAULT_SORT: EmployeeDirectorySort = "name";

/** The subset of a Function the toolbar needs. */
export interface DirectoryFunction {
  id: number;
  name: string;
}

/** The subset of a Department the toolbar needs. */
export interface DirectoryDepartment {
  id: number;
  name: string;
  functionId: number;
}

/** The row shape the Directory filters and sorts. */
export interface DirectoryRow {
  name: string;
  email: string;
  jobTitle: string;
  functionName: string;
  departmentName: string;
  accountState: EmployeeAccountState;
}

/** The Department names under a Function, in seed order; every Department when no Function is chosen. */
export function directoryDepartmentNames(
  functions: readonly DirectoryFunction[],
  departments: readonly DirectoryDepartment[],
  functionFilter: string,
): string[] {
  const functionNameById = new Map(functions.map((fn) => [fn.id, fn.name]));
  return [
    ...new Set(
      departments
        .filter(
          (department) =>
            functionFilter === "" || functionNameById.get(department.functionId) === functionFilter,
        )
        .map((department) => department.name),
    ),
  ];
}

/**
 * The toolbar spec for the Directory. When a Function is selected the
 * Department facet offers only that Function's Departments (#416).
 */
export function employeeDirectorySpec(
  functions: readonly DirectoryFunction[],
  departments: readonly DirectoryDepartment[],
  functionFilter = "",
): ListControlsSpec<EmployeeDirectorySort> {
  const departmentNames = directoryDepartmentNames(functions, departments, functionFilter);
  return {
    facets: [
      {
        name: "function",
        label: "Function",
        allLabel: "All functions",
        options: functions.map((fn) => ({ value: fn.name, label: fn.name })),
      },
      {
        name: "department",
        label: "Department",
        allLabel: "All departments",
        options: departmentNames.map((name) => ({ value: name, label: name })),
      },
    ],
    sortOptions: EMPLOYEE_DIRECTORY_SORT_OPTIONS,
    defaultSort: EMPLOYEE_DIRECTORY_DEFAULT_SORT,
    keywordLabel: "Keyword",
    keywordPlaceholder: "Search name, email, job title, Function or Department",
    sortLabel: "Sort by",
    controlLabel: "Directory controls",
  };
}

/**
 * Normalises a Directory toolbar state: an unknown or incompatible Department
 * (one that is not under the selected Function) clears to All departments.
 */
export function normalizeEmployeeDirectoryControls(
  state: ListControlsState<EmployeeDirectorySort>,
  functions: readonly DirectoryFunction[],
  departments: readonly DirectoryDepartment[],
): ListControlsState<EmployeeDirectorySort> {
  const functionFilter = state.filters.function ?? "";
  const departmentFilter = state.filters.department ?? "";
  const allowed = new Set(directoryDepartmentNames(functions, departments, functionFilter));
  return {
    ...state,
    filters: {
      ...state.filters,
      function: functionFilter,
      department: departmentFilter !== "" && allowed.has(departmentFilter) ? departmentFilter : "",
    },
  };
}

/** Parses the Directory's URL query into the canonical toolbar state. */
export function parseEmployeeDirectoryControls(
  source: ListSearchParams,
  functions: readonly DirectoryFunction[],
  departments: readonly DirectoryDepartment[],
): ListControlsState<EmployeeDirectorySort> {
  const parsed = parseListControls(source, employeeDirectorySpec(functions, departments));
  return normalizeEmployeeDirectoryControls(parsed, functions, departments);
}

/** The keyword haystack: name, email, job title, Function and Department. */
export function employeeDirectoryKeywordParts(row: DirectoryRow): string[] {
  return [row.name, row.email, row.jobTitle, row.functionName, row.departmentName];
}

/** Filters the Directory rows with the shared keyword/facet matchers. */
export function filterEmployeeDirectoryRows<T extends DirectoryRow>(
  rows: readonly T[],
  state: ListControlsState<EmployeeDirectorySort>,
): T[] {
  return filterListRows(rows, state, {
    keyword: employeeDirectoryKeywordParts,
    facets: (row) => ({ function: row.functionName, department: row.departmentName }),
  });
}

/**
 * A stable sorted copy of the Directory rows. Account state sorts by its visible
 * label (Active, Invite pending, Not invited); equal values keep the loaded order.
 */
export function sortEmployeeDirectoryRows<T extends DirectoryRow>(
  rows: readonly T[],
  sort: EmployeeDirectorySort,
): T[] {
  switch (sort) {
    case "function":
      return sortListItems(rows, (row) => row.functionName);
    case "department":
      return sortListItems(rows, (row) => row.departmentName);
    case "state":
      return sortListItems(rows, (row) => EMPLOYEE_ACCOUNT_ACTIONS[row.accountState].label);
    case "name":
    default:
      return sortListItems(rows, (row) => row.name);
  }
}
