/**
 * Shared List controls foundations (#414).
 *
 * Pure coverage for the shared toolbar contract: canonical query parsing and
 * serialisation, sort-order resolution and comparator, and keyword/facet
 * matching. The shipping ListControls component is also rendered through
 * `react-dom/server` in both URL-held and controlled modes so the toolbar carries
 * keyword search, facet filters, `Sort by` and a result count in each.
 *
 * No database, browser or network.
 *
 * Run with: npm run test:list-controls
 */

import { createElement } from "react";
import { ListControls } from "../src/components/ListControls";
import {
  compareListValues,
  filterListRows,
  hasActiveListFilters,
  listControlsHref,
  listControlsParams,
  listControlsQuery,
  listControlsWith,
  matchesListFacets,
  matchesListKeyword,
  normalizeListKeyword,
  parseListControls,
  parseSortDirection,
  serializeSortDirection,
  setListFacet,
  sortListItems,
  toggleSortDirection,
  type ListControlsSpec,
  type ListControlsState,
} from "../src/lib/list-controls";
import { assert, equal, renderToStaticMarkup, suite } from "../tests/harness/index";
import {
  employeeDirectorySpec,
  filterEmployeeDirectoryRows,
  normalizeEmployeeDirectoryControls,
  parseEmployeeDirectoryControls,
  sortEmployeeDirectoryRows,
} from "../src/lib/employee-directory";

const CLEAN_SPEC: ListControlsSpec<"name" | "newest"> = {
  facets: [
    {
      name: "status",
      label: "Status",
      allLabel: "All statuses",
      options: [
        { value: "published", label: "Published" },
        { value: "draft", label: "Draft" },
      ],
    },
    {
      name: "type",
      label: "Type",
      allLabel: "All types",
      options: [
        { value: "foundational", label: "Foundational AI Skills" },
        { value: "using", label: "Using AI Skills" },
      ],
    },
  ],
  sortOptions: [
    { value: "name", label: "Name A–Z" },
    { value: "newest", label: "Newest" },
  ],
  defaultSort: "name",
  keywordPlaceholder: "Search assessments",
};

function state(overrides: Partial<ListControlsState<"name" | "newest">> = {}): ListControlsState<"name" | "newest"> {
  return { keyword: "", filters: { status: "", type: "" }, sort: "name", ...overrides };
}

suite("list-controls", async () => {
  console.log("Query parsing and serialisation");
  equal(parseListControls({}, CLEAN_SPEC), state(), "an empty query is the unfiltered default state");
  equal(
    parseListControls(
      { q: "  foundations  ", status: "published", type: "using", sort: "newest" },
      CLEAN_SPEC,
    ),
    state({ keyword: "foundations", filters: { status: "published", type: "using" }, sort: "newest" }),
    "the keyword trims and every facet and sort token parses",
  );
  equal(
    parseListControls(
      { status: "not-a-status", type: "using", sort: "bogus" },
      CLEAN_SPEC,
    ),
    state({ filters: { status: "", type: "using" }, sort: "name" }),
    "unknown facet and sort values degrade to All / the default sort",
  );
  equal(
    parseListControls({ q: ["first", "second"] }, CLEAN_SPEC).keyword,
    "first",
    "a repeated parameter takes its first value",
  );
  assert(
    parseListControls({ q: "x".repeat(500) }, CLEAN_SPEC).keyword.length === 200,
    "an over-long keyword truncates to 200 characters",
  );
  const parsedFromUrl = parseListControls(
    new URLSearchParams("q=risk&status=draft&sort=newest"),
    CLEAN_SPEC,
  );
  equal(
    parsedFromUrl,
    state({ keyword: "risk", filters: { status: "draft", type: "" }, sort: "newest" }),
    "browser URLSearchParams parse through the same helper",
  );

  equal(
    listControlsQuery(
      state({ keyword: "  margin ", filters: { status: "published", type: "using" }, sort: "newest" }),
      CLEAN_SPEC,
    ),
    "q=margin&status=published&type=using&sort=newest",
    "the canonical query carries keyword, facets in spec order and a non-default sort",
  );
  equal(
    listControlsQuery(state(), CLEAN_SPEC),
    "",
    "the default state serialises to no query",
  );
  equal(
    listControlsHref("/admin/assessments", state(), CLEAN_SPEC),
    "/admin/assessments",
    "the default href is the bare path",
  );
  equal(
    listControlsHref("/admin/assessments", state({ keyword: "risk", filters: { status: "draft", type: "" } }), CLEAN_SPEC),
    "/admin/assessments?q=risk&status=draft",
    "the href carries only active values",
  );
  equal(
    listControlsParams(state({ filters: { status: "invalid", type: "" } }), CLEAN_SPEC).toString(),
    "",
    "an invalid stored facet is not serialised",
  );
  equal(
    listControlsHref(
      "/admin/assessments",
      state({ keyword: "risk" }),
      CLEAN_SPEC,
      [{ name: "tab", value: "mine" }],
    ),
    "/admin/assessments?q=risk&tab=mine",
    "the href preserves extra query parameters alongside the toolbar state",
  );
  equal(
    listControlsHref("/admin/assessments", state(), CLEAN_SPEC, [{ name: "tab", value: "" }]),
    "/admin/assessments",
    "an empty extra parameter is omitted",
  );
  const roundTripped = parseListControls(
    listControlsParams(
      state({ keyword: "margin", filters: { status: "published", type: "using" }, sort: "newest" }),
      CLEAN_SPEC,
    ),
    CLEAN_SPEC,
  );
  equal(
    roundTripped,
    state({ keyword: "margin", filters: { status: "published", type: "using" }, sort: "newest" }),
    "serialising then parsing restores the same state",
  );

  equal(
    hasActiveListFilters(state({ keyword: "  ", filters: { status: "", type: "" }, sort: "newest" })),
    false,
    "a sort alone is not an active filter",
  );
  assert(hasActiveListFilters(state({ keyword: "x" })), "a keyword is an active filter");
  assert(
    hasActiveListFilters(state({ filters: { status: "published", type: "" } })),
    "a facet is an active filter",
  );

  const original = state({ keyword: "a", filters: { status: "published", type: "" } });
  const patched = listControlsWith(original, { sort: "newest" });
  equal(patched.sort, "newest", "listControlsWith replaces a field");
  equal(original.sort, "name", "listControlsWith does not mutate the original");
  const faceted = setListFacet(original, "status", "draft");
  equal(faceted.filters.status, "draft", "setListFacet replaces one facet");
  equal(original.filters.status, "published", "setListFacet leaves the original filters intact");

  console.log("Sort order");
  equal(parseSortDirection(undefined), "asc", "a missing direction is ascending");
  equal(parseSortDirection(" DESC "), "desc", "descending parses case-insensitively");
  equal(parseSortDirection("sideways"), "asc", "an unknown direction degrades to ascending");
  equal(serializeSortDirection("desc"), "desc", "descending serialises as desc");
  equal(toggleSortDirection("asc"), "desc", "toggle flips ascending to descending");
  equal(toggleSortDirection("desc"), "asc", "toggle flips descending to ascending");
  assert(compareListValues("Alpha", "beta", "asc") < 0, "ascending compares strings case-insensitively");
  assert(compareListValues("Alpha", "beta", "desc") > 0, "descending reverses the comparison");
  assert(compareListValues(null, "alpha", "desc") > 0, "empty values stay last even when descending");
  assert(compareListValues("alpha", undefined, "asc") < 0, "a present value sorts before an absent one");
  equal(compareListValues(null, null), 0, "two empty values compare equal");
  equal(
    sortListItems(
      [
        { name: "Beta", rank: 2 },
        { name: "Alpha", rank: 1 },
        { name: "", rank: 3 },
      ],
      (row) => row.name,
    ).map((row) => row.name),
    ["Alpha", "Beta", ""],
    "sortListItems orders values and keeps empty values last",
  );
  equal(
    sortListItems(
      [
        { name: "same", rank: 1 },
        { name: "same", rank: 2 },
      ],
      (row) => row.name,
    ).map((row) => row.rank),
    [1, 2],
    "sortListItems is stable for equal values",
  );

  console.log("Keyword and facet matching");
  equal(normalizeListKeyword("  Foundations  "), "foundations", "keywords normalise to trimmed lowercase");
  assert(matchesListKeyword("Prompt foundations", "  FOUND "), "keyword matching is case-insensitive");
  assert(matchesListKeyword("", ""), "an empty keyword matches everything");
  assert(matchesListKeyword(["Prompt", null, "Foundations"], "foundations"), "an array haystack joins its parts");
  assert(!matchesListKeyword("Prompt foundations", "vendor"), "a missing keyword does not match");
  assert(
    matchesListFacets({ status: "published", type: "using" }, { status: "published", type: "" }),
    "an empty facet imposes no constraint",
  );
  assert(!matchesListFacets({ status: "draft" }, { status: "published" }), "a mismatched facet rejects the row");
  assert(matchesListFacets({}, {}), "no filters match every row");

  const rows = [
    { name: "Prompt foundations", status: "published", type: "foundational" },
    { name: "Vendor spend", status: "draft", type: "using" },
    { name: "Prompt review", status: "draft", type: "foundational" },
  ];
  const filtered = filterListRows(
    rows,
    state({ keyword: "prompt", filters: { status: "draft", type: "" } }),
    {
      keyword: (row) => row.name,
      facets: (row) => ({ status: row.status, type: row.type }),
    },
  );
  equal(
    filtered.map((row) => row.name),
    ["Prompt review"],
    "keyword and facets compose over rows",
  );

  console.log("Toolbar component: URL-held and controlled modes");
  const urlHtml = renderToStaticMarkup(
    createElement(ListControls, {
      mode: "url",
      action: "/admin/assessments",
      spec: CLEAN_SPEC,
      value: state({ keyword: "risk", filters: { status: "published", type: "" }, sort: "newest" }),
      hiddenInputs: [{ name: "tab", value: "mine" }],
      resultCount: 2,
      totalCount: 5,
      resultNoun: "assessment",
      resultNounPlural: "assessments",
    }),
  );
  assert(urlHtml.includes('role="search"'), "URL mode renders a search landmark");
  assert(urlHtml.includes('method="get"') && urlHtml.includes('action="/admin/assessments"'), "URL mode is a GET form to the list route");
  assert(urlHtml.includes('name="q"') && urlHtml.includes('value="risk"'), "URL mode carries the keyword");
  assert(urlHtml.includes('type="search"'), "the keyword control is a search input");
  assert(urlHtml.includes('name="status"') && urlHtml.includes("All statuses"), "a facet renders its All option");
  assert(urlHtml.includes("Published") && urlHtml.includes("Draft"), "a facet renders its options");
  assert(urlHtml.includes("Sort by") && urlHtml.includes("Name A–Z") && urlHtml.includes("Newest"), "Sort by renders its label and options");
  assert(urlHtml.includes('name="tab" value="mine"'), "URL mode preserves extra query parameters as hidden inputs");
  assert(
    urlHtml.includes("Showing 2 of 5 assessments"),
    "URL mode renders the result count",
  );

  const controlledHtml = renderToStaticMarkup(
    createElement(ListControls, {
      mode: "controlled",
      spec: CLEAN_SPEC,
      value: state({ keyword: "risk", filters: { status: "draft", type: "" }, sort: "name" }),
      onChange: () => undefined,
      resultCount: 1,
      resultNoun: "assessment",
      resultNounPlural: "assessments",
    }),
  );
  assert(controlledHtml.includes('data-list-controls-mode="controlled"'), "controlled mode marks its state boundary");
  assert(controlledHtml.includes('value="risk"') && controlledHtml.includes("All types"), "controlled mode renders the current state");
  assert(controlledHtml.includes("1 assessment"), "controlled mode renders the result count");
  assert(!controlledHtml.includes("Showing"), "a controlled count without a total is a plain count");

  console.log("Toolbar extension: extra fields and Clear (#416)");
  const sessionSpec: ListControlsSpec<"name" | "newest"> = {
    ...CLEAN_SPEC,
    defaultSort: "newest",
    keywordParam: "employee",
    keywordLabel: "Employee",
    controlLabel: "Session register controls",
    extraFields: [
      { name: "from", label: "Finished from", type: "date", value: "2026-12-01" },
      { name: "to", label: "Finished to", type: "date", value: "" },
    ],
  };
  const sessionHtml = renderToStaticMarkup(
    createElement(ListControls, {
      mode: "url",
      action: "/admin/questions/key/sessions",
      spec: sessionSpec,
      value: { keyword: "amara", filters: { status: "published", type: "" }, sort: "newest" },
      resultCount: 1,
      totalCount: 4,
      resultNoun: "Session",
      resultNounPlural: "Sessions",
      clearHref: "/admin/questions/key/sessions",
    }),
  );
  assert(sessionHtml.includes('name="from"') && sessionHtml.includes('type="date"'), "an extra date field renders as a date input");
  assert(sessionHtml.includes("Finished from") && sessionHtml.includes('value="2026-12-01"'), "an extra field renders its label and value");
  assert(sessionHtml.includes("Finished to"), "each extra field renders independently");
  assert(sessionHtml.includes("Clear") && sessionHtml.includes('href="/admin/questions/key/sessions"'), "the Clear link renders when filters are active");
  assert(sessionHtml.includes("Showing 1 of 4 Sessions"), "the extra field list keeps the shared result count");
  const clearedHtml = renderToStaticMarkup(
    createElement(ListControls, {
      mode: "url",
      action: "/admin/questions/key/sessions",
      spec: sessionSpec,
      value: { keyword: "", filters: { status: "", type: "" }, sort: "newest" },
      resultCount: 4,
      resultNoun: "Session",
      resultNounPlural: "Sessions",
    }),
  );
  assert(!clearedHtml.includes(">Clear<"), "no Clear link renders when the page omits it");

  console.log("Manage Accounts Directory helpers (#416)");
  const directoryFunctions = [
    { id: 1, name: "IT" },
    { id: 2, name: "Business" },
  ];
  const directoryDepartments = [
    { id: 10, name: "IT Service Desk", functionId: 1 },
    { id: 11, name: "IT Infrastructure", functionId: 1 },
    { id: 12, name: "Finance", functionId: 2 },
  ];
  const allDirectorySpec = employeeDirectorySpec(directoryFunctions, directoryDepartments);
  equal(
    allDirectorySpec.facets[1].options.map((option) => option.value),
    ["IT Service Desk", "IT Infrastructure", "Finance"],
    "with no Function chosen the Department facet lists every Department",
  );
  equal(
    employeeDirectorySpec(directoryFunctions, directoryDepartments, "IT").facets[1].options.map(
      (option) => option.value,
    ),
    ["IT Service Desk", "IT Infrastructure"],
    "choosing a Function narrows the Department facet to that Function's Departments",
  );
  equal(
    allDirectorySpec.sortOptions.map((option) => option.label),
    ["Name A–Z", "Function", "Department", "Account state"],
    "the Directory Sort by offers the four agreed orders",
  );
  equal(
    parseEmployeeDirectoryControls(
      { q: "amara", function: "IT", department: "IT Service Desk", sort: "state" },
      directoryFunctions,
      directoryDepartments,
    ),
    { keyword: "amara", filters: { function: "IT", department: "IT Service Desk" }, sort: "state" },
    "the Directory URL parses keyword, facets and sort",
  );
  equal(
    parseEmployeeDirectoryControls(
      { function: "IT", department: "Finance" },
      directoryFunctions,
      directoryDepartments,
    ).filters.department,
    "",
    "a Department outside the selected Function clears to All departments",
  );
  equal(
    normalizeEmployeeDirectoryControls(
      { keyword: "", filters: { function: "IT", department: "Finance" }, sort: "name" },
      directoryFunctions,
      directoryDepartments,
    ).filters.department,
    "",
    "normalising an incompatible state clears the Department",
  );
  const directoryRows = [
    { id: 1, name: "Zara Quinn", email: "zara@hk.pwc.com", jobTitle: "Manager", functionName: "IT", departmentName: "IT Service Desk", accountState: "invited" as const },
    { id: 2, name: "Amara Okafor", email: "amara@hk.pwc.com", jobTitle: "Analyst", functionName: "Business", departmentName: "Finance", accountState: "active" as const },
    { id: 3, name: "Ben Chen", email: "ben@hk.pwc.com", jobTitle: "Senior Consultant", functionName: "IT", departmentName: "IT Infrastructure", accountState: "none" as const },
  ];
  equal(
    filterEmployeeDirectoryRows(directoryRows, {
      keyword: "senior consultant",
      filters: { function: "", department: "" },
      sort: "name",
    }).map((row) => row.id),
    [3],
    "the keyword searches the job title",
  );
  equal(
    filterEmployeeDirectoryRows(directoryRows, {
      keyword: "finance",
      filters: { function: "", department: "" },
      sort: "name",
    }).map((row) => row.id),
    [2],
    "the keyword searches the Department",
  );
  equal(
    filterEmployeeDirectoryRows(directoryRows, {
      keyword: "hk.pwc.com",
      filters: { function: "IT", department: "" },
      sort: "name",
    }).map((row) => row.id),
    [1, 3],
    "keyword and Function compose",
  );
  equal(
    filterEmployeeDirectoryRows(directoryRows, {
      keyword: "",
      filters: { function: "IT", department: "IT Infrastructure" },
      sort: "name",
    }).map((row) => row.id),
    [3],
    "Function and Department facets narrow to one row",
  );
  equal(
    sortEmployeeDirectoryRows(directoryRows, "name").map((row) => row.name),
    ["Amara Okafor", "Ben Chen", "Zara Quinn"],
    "Name A–Z sorts the Directory",
  );
  equal(
    sortEmployeeDirectoryRows(directoryRows, "function").map((row) => row.functionName),
    ["Business", "IT", "IT"],
    "Function sorts by Function name",
  );
  equal(
    sortEmployeeDirectoryRows(directoryRows, "department").map((row) => row.departmentName),
    ["Finance", "IT Infrastructure", "IT Service Desk"],
    "Department sorts by Department name",
  );
  equal(
    sortEmployeeDirectoryRows(directoryRows, "state").map((row) => row.accountState),
    ["active", "invited", "none"],
    "Account state sorts by its visible label (Active, Invite pending, Not invited)",
  );
});
