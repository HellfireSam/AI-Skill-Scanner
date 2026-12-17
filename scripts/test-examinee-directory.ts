/**
 * Assessment builder Examinees drawer pure helpers (#425).
 *
 * Coverage for the client-side Examinees directory seam over the shared List
 * controls helpers: keyword search (Name, Email, Job title, Function and
 * Department), Function/Department facets with Function narrowing Department,
 * stable sorting, and selection transitions (Select all matching, Clear
 * matching, individual toggle).
 *
 * No database, browser, network or React.
 *
 * Run with: npm run test:examinee-directory
 */

import {
  clearExamineeIds,
  defaultExamineeDirectoryControls,
  EXAMINEE_DIRECTORY_SORT_OPTIONS,
  examineeDirectoryDepartmentNames,
  examineeDirectorySpec,
  filterExamineeDirectoryRows,
  normalizeExamineeDirectoryControls,
  selectExamineeIds,
  sortExamineeDirectoryRows,
  toggleExamineeSelection,
  type ExamineeDirectoryRow,
} from "../src/lib/examinee-directory";
import { assert, equal, suite } from "../tests/harness/index";

const FUNCTIONS = [
  { id: 1, name: "Business" },
  { id: 2, name: "IT" },
];

const ROWS: ExamineeDirectoryRow[] = [
  {
    id: 4,
    name: "Maya Chen",
    email: "maya.chen@hk.pwc.com",
    jobTitle: "Senior Consultant",
    functionId: 1,
    functionName: "Business",
    departmentName: "Finance",
  },
  {
    id: 2,
    name: "Amara Okafor",
    email: "amara.okafor@hk.pwc.com",
    jobTitle: "Analyst",
    functionId: 2,
    functionName: "IT",
    departmentName: "IT Service Desk",
  },
  {
    id: 3,
    name: "Ben Anders",
    email: "ben.anders@hk.pwc.com",
    jobTitle: "Partner",
    functionId: 1,
    functionName: "Business",
    departmentName: "Operations",
  },
];

function state(overrides: Partial<ReturnType<typeof defaultExamineeDirectoryControls>> = {}) {
  return { ...defaultExamineeDirectoryControls(), ...overrides };
}

suite("examinee-directory", async () => {
  console.log("Toolbar spec");
  const spec = examineeDirectorySpec(FUNCTIONS, ROWS);
  equal(spec.facets.map((facet) => facet.name), ["function", "department"], "the toolbar has Function and Department facets");
  equal(spec.facets[0]!.label, "Function", "the first facet is labelled Function");
  equal(spec.facets[0]!.allLabel, "All functions", "the Function facet has an All functions option");
  equal(
    spec.facets[0]!.options.map((option) => option.label),
    ["Business", "IT"],
    "the Function facet lists the Organization's Functions",
  );
  equal(
    spec.facets[1]!.options.map((option) => option.label),
    ["Finance", "IT Service Desk", "Operations"],
    "the Department facet lists every Department alphabetically",
  );
  equal(
    spec.sortOptions.map((option) => option.label),
    ["Name A–Z", "Job title", "Function", "Department"],
    "Sort by offers Name A–Z, Job title, Function and Department",
  );
  equal(spec.defaultSort, "name", "Name A–Z is the default sort");
  equal(spec.keywordLabel, "Keyword", "the keyword field is labelled Keyword");
  equal(spec.sortLabel, "Sort by", "the sort field is labelled Sort by");
  equal(
    EXAMINEE_DIRECTORY_SORT_OPTIONS.length,
    spec.sortOptions.length,
    "the declared sort options are the rendered ones",
  );

  console.log("Function narrows Department");
  equal(
    examineeDirectoryDepartmentNames(ROWS, "2"),
    ["IT Service Desk"],
    "a Function shows only its own Departments",
  );
  const narrowed = examineeDirectorySpec(FUNCTIONS, ROWS, "2");
  equal(
    narrowed.facets[1]!.options.map((option) => option.label),
    ["IT Service Desk"],
    "the Department facet narrows with the selected Function",
  );
  equal(
    normalizeExamineeDirectoryControls(
      state({ filters: { function: "2", department: "Finance" } }),
      FUNCTIONS,
      ROWS,
    ).filters,
    { function: "2", department: "" },
    "a Department outside the selected Function clears to All departments",
  );
  equal(
    normalizeExamineeDirectoryControls(
      state({ filters: { function: "404", department: "Finance" } }),
      FUNCTIONS,
      ROWS,
    ).filters,
    { function: "", department: "Finance" },
    "an unknown Function clears to All functions while a valid Department stays",
  );

  console.log("Keyword and facet filtering");
  equal(
    filterExamineeDirectoryRows(ROWS, state({ keyword: "maya" })).map((row) => row.id),
    [4],
    "keyword matches Name case-insensitively",
  );
  equal(
    filterExamineeDirectoryRows(ROWS, state({ keyword: "ben.anders@" })).map((row) => row.id),
    [3],
    "keyword matches Email",
  );
  equal(
    filterExamineeDirectoryRows(ROWS, state({ keyword: "partner" })).map((row) => row.id),
    [3],
    "keyword matches Job title",
  );
  equal(
    filterExamineeDirectoryRows(ROWS, state({ keyword: "service desk" })).map((row) => row.id),
    [2],
    "keyword matches Department",
  );
  equal(
    filterExamineeDirectoryRows(ROWS, state({ keyword: "business" })).map((row) => row.id),
    [4, 3],
    "keyword matches Function",
  );
  equal(
    filterExamineeDirectoryRows(ROWS, state({ keyword: "nomatch" })),
    [],
    "a keyword that matches no row returns an empty list",
  );
  equal(
    filterExamineeDirectoryRows(
      ROWS,
      state({ filters: { function: "1", department: "Operations" } }),
    ).map((row) => row.id),
    [3],
    "Function and Department facets combine",
  );
  equal(
    filterExamineeDirectoryRows(ROWS, state({ filters: { function: "", department: "Finance" } })).map(
      (row) => row.id,
    ),
    [4],
    "a Department facet alone filters the directory",
  );

  console.log("Sorting");
  equal(
    sortExamineeDirectoryRows(ROWS, "name").map((row) => row.name),
    ["Amara Okafor", "Ben Anders", "Maya Chen"],
    "Name A–Z sorts by Name",
  );
  equal(
    sortExamineeDirectoryRows(ROWS, "jobTitle").map((row) => row.jobTitle),
    ["Analyst", "Partner", "Senior Consultant"],
    "Job title sorts by Job title",
  );
  equal(
    sortExamineeDirectoryRows(ROWS, "department").map((row) => row.departmentName),
    ["Finance", "IT Service Desk", "Operations"],
    "Department sorts by Department",
  );
  equal(
    sortExamineeDirectoryRows(ROWS, "function").map((row) => row.name),
    ["Maya Chen", "Ben Anders", "Amara Okafor"],
    "Function sorts by Function and keeps loaded order inside a Function",
  );

  console.log("Selection over the filtered set");
  equal(
    selectExamineeIds([1], [3, 4, 3]),
    [1, 3, 4],
    "Select all matching adds the filtered ids once and keeps existing selection first",
  );
  equal(
    selectExamineeIds([1, 3], [3, 4]),
    [1, 3, 4],
    "Select all matching does not duplicate an already selected id",
  );
  equal(
    clearExamineeIds([1, 3, 4], [3, 4]),
    [1],
    "Clear matching removes only the filtered ids",
  );
  equal(
    toggleExamineeSelection([3], 4),
    [3, 4],
    "an unchecked checkbox adds the employee",
  );
  equal(
    toggleExamineeSelection([3, 4], 3),
    [4],
    "a checked checkbox removes the employee",
  );
  assert(
    state().filters.function === "" && state().filters.department === "" && state().keyword === "",
    "the default drawer controls are unfiltered",
  );
});
