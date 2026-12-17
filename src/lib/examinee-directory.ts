/**
 * The Assessment builder Examinees drawer contract (#425).
 *
 * The drawer is one client-side directory list over the already-loaded Employee
 * rows. It adopts the shared List controls helpers: keyword search over Name,
 * Email, Job title, Function and Department, Function and Department facets
 * (Function narrows Department), `Sort by`, and selection operations over the
 * filtered set. The component owns the markup; this pure module owns the
 * filtering, sorting and selection transitions so the drawer and its tests can
 * never disagree.
 */

import {
  filterListRows,
  sortListItems,
  type ListControlsSpec,
  type ListControlsState,
} from "./list-controls";

/** The Examinees drawer's `Sort by` values, in toolbar order. */
export type ExamineeDirectorySort = "name" | "jobTitle" | "function" | "department";

export const EXAMINEE_DIRECTORY_SORT_OPTIONS: readonly { value: ExamineeDirectorySort; label: string }[] = [
  { value: "name", label: "Name A–Z" },
  { value: "jobTitle", label: "Job title" },
  { value: "function", label: "Function" },
  { value: "department", label: "Department" },
];

export const EXAMINEE_DIRECTORY_DEFAULT_SORT: ExamineeDirectorySort = "name";

/** The subset of a Function the drawer needs. */
export interface ExamineeDirectoryFunction {
  id: number;
  name: string;
}

/** The subset of an Employee row the drawer filters, sorts and tables. */
export interface ExamineeDirectoryRow {
  id: number;
  name: string;
  email: string;
  jobTitle: string;
  functionId: number;
  functionName: string;
  departmentName?: string;
}

/** The Department names under a Function, in seed order; every Department when no Function is chosen. */
export function examineeDirectoryDepartmentNames(
  rows: readonly ExamineeDirectoryRow[],
  functionFilter = "",
): string[] {
  return [
    ...new Set(
      rows
        .filter((row) => functionFilter === "" || String(row.functionId) === functionFilter)
        .map((row) => row.departmentName)
        .filter((name): name is string => Boolean(name) && name !== ""),
    ),
  ].sort((left, right) => left.localeCompare(right));
}

/** The drawer's toolbar spec. When a Function is selected the Department facet offers only that Function's Departments. */
export function examineeDirectorySpec(
  functions: readonly ExamineeDirectoryFunction[],
  rows: readonly ExamineeDirectoryRow[],
  functionFilter = "",
): ListControlsSpec<ExamineeDirectorySort> {
  const functionFacets =
    functions.length > 0
      ? functions.map((fn) => ({ value: String(fn.id), label: fn.name }))
      : [
          ...new Map(rows.map((row) => [row.functionId, row.functionName])).entries(),
        ].map(([id, name]) => ({ value: String(id), label: name }));
  const departmentNames = examineeDirectoryDepartmentNames(rows, functionFilter);
  return {
    facets: [
      {
        name: "function",
        label: "Function",
        allLabel: "All functions",
        options: functionFacets,
      },
      {
        name: "department",
        label: "Department",
        allLabel: "All departments",
        options: departmentNames.map((name) => ({ value: name, label: name })),
      },
    ],
    sortOptions: EXAMINEE_DIRECTORY_SORT_OPTIONS,
    defaultSort: EXAMINEE_DIRECTORY_DEFAULT_SORT,
    keywordLabel: "Keyword",
    keywordPlaceholder: "Search name, email, job title, Function or Department",
    sortLabel: "Sort by",
    controlLabel: "Examinee directory controls",
  };
}

/** The empty drawer toolbar state. */
export function defaultExamineeDirectoryControls(): ListControlsState<ExamineeDirectorySort> {
  return {
    keyword: "",
    filters: { function: "", department: "" },
    sort: EXAMINEE_DIRECTORY_DEFAULT_SORT,
  };
}

/**
 * Normalises the drawer toolbar state: an unknown Function clears to All
 * functions, and a Department not under the selected Function clears to All
 * departments.
 */
export function normalizeExamineeDirectoryControls(
  state: ListControlsState<ExamineeDirectorySort>,
  functions: readonly ExamineeDirectoryFunction[],
  rows: readonly ExamineeDirectoryRow[],
): ListControlsState<ExamineeDirectorySort> {
  const functionFilter = state.filters.function ?? "";
  const knownFunction =
    functionFilter === "" ||
    (functions.length > 0
      ? functions.some((fn) => String(fn.id) === functionFilter)
      : rows.some((row) => String(row.functionId) === functionFilter));
  const nextFunction = knownFunction ? functionFilter : "";
  const departmentFilter = state.filters.department ?? "";
  const allowed = new Set(examineeDirectoryDepartmentNames(rows, nextFunction));
  return {
    ...state,
    filters: {
      ...state.filters,
      function: nextFunction,
      department: departmentFilter !== "" && allowed.has(departmentFilter) ? departmentFilter : "",
    },
  };
}

/** The keyword haystack: Name, Email, Job title, Function and Department. */
export function examineeDirectoryKeywordParts(row: ExamineeDirectoryRow): string[] {
  return [row.name, row.email, row.jobTitle, row.functionName, row.departmentName ?? ""];
}

/** Filters the drawer rows with the shared keyword/facet matchers. */
export function filterExamineeDirectoryRows<T extends ExamineeDirectoryRow>(
  rows: readonly T[],
  state: ListControlsState<ExamineeDirectorySort>,
): T[] {
  return filterListRows(rows, state, {
    keyword: examineeDirectoryKeywordParts,
    facets: (row) => ({
      function: String(row.functionId),
      department: row.departmentName ?? "",
    }),
  });
}

/** A stable sorted copy of the drawer rows; equal values keep the loaded order. */
export function sortExamineeDirectoryRows<T extends ExamineeDirectoryRow>(
  rows: readonly T[],
  sort: ExamineeDirectorySort,
): T[] {
  switch (sort) {
    case "jobTitle":
      return sortListItems(rows, (row) => row.jobTitle);
    case "function":
      return sortListItems(rows, (row) => row.functionName);
    case "department":
      return sortListItems(rows, (row) => row.departmentName);
    case "name":
    default:
      return sortListItems(rows, (row) => row.name);
  }
}

/** Adds every matching employee id to the current selection, deduplicating and keeping the current order first. */
export function selectExamineeIds(
  selectedIds: readonly number[],
  matchingIds: readonly number[],
): number[] {
  const next = [...selectedIds];
  const seen = new Set(selectedIds);
  for (const id of matchingIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

/** Removes every matching employee id from the current selection. */
export function clearExamineeIds(
  selectedIds: readonly number[],
  matchingIds: readonly number[],
): number[] {
  const remove = new Set(matchingIds);
  return selectedIds.filter((id) => !remove.has(id));
}

/** Flips one employee's checkbox in the selection. */
export function toggleExamineeSelection(
  selectedIds: readonly number[],
  employeeId: number,
): number[] {
  return selectedIds.includes(employeeId)
    ? selectedIds.filter((id) => id !== employeeId)
    : [...selectedIds, employeeId];
}
