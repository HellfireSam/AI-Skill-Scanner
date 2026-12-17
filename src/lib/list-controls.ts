/**
 * The shared List controls contract (#414).
 *
 * Every list surface uses one toolbar — keyword search, facet filters, `Sort by`
 * and a result count — and its state lives either in the URL (server-driven
 * lists, via `ListControls` URL mode and a GET/navigation) or in client state
 * (controlled lists). This module is the pure seam for that toolbar: parsing and
 * serialising the canonical query, resolving the sort order, and matching rows
 * against the keyword and facets. Components and pages stay markup.
 *
 * Invalid or missing parameter values degrade to "no constraint": an unknown
 * facet value or sort token falls back to the facet's All option and the default
 * sort, and an empty keyword means "all".
 */

export const LIST_KEYWORD_MAX_LENGTH = 200;

/** The URL/enum spelling of a sort direction. */
export type ListSortDirection = "asc" | "desc";

/** One facet option as the toolbar renders it. `""` is always the All option. */
export interface ListFacetOption {
  value: string;
  label: string;
}

/** One facet filter: a query/state key, its visible label and its options. */
export interface ListFacetDefinition {
  /** Query parameter name and the filter-state key. */
  name: string;
  /** Visible label above the control, e.g. "Function". */
  label: string;
  /** The label of the empty/All option. */
  allLabel: string;
  /** The selectable values; the All option (`""`) is added by the toolbar. */
  options: readonly ListFacetOption[];
}

export interface ListSortOption<TSort extends string = string> {
  value: TSort;
  label: string;
}

/**
 * One extra, list-specific field that rides inside the toolbar's GET form (#416).
 * A date bound is the shipped use: the field submits with every toolbar
 * navigation, while the list's own parser owns its semantics. In URL mode the
 * value is read from the rendered input at commit time, so a changed bound is not
 * lost when a facet or sort changes.
 */
export interface ListExtraField {
  /** Query parameter name and input name. */
  name: string;
  /** Visible label above the control. */
  label: string;
  /** Input type; defaults to `text`. */
  type?: "text" | "date";
  /** Initial value when the page renders. */
  value?: string;
  placeholder?: string;
}

/** The declarative description of a list's controls; serialisable for client props. */
export interface ListControlsSpec<TSort extends string = string> {
  facets: readonly ListFacetDefinition[];
  sortOptions: readonly ListSortOption<TSort>[];
  defaultSort: TSort;
  /** Extra list-specific fields submitted with the toolbar (for example date bounds). */
  extraFields?: readonly ListExtraField[];
  /** Query parameter for the keyword; defaults to `q`. */
  keywordParam?: string;
  /** Query parameter for the sort token; defaults to `sort`. */
  sortParam?: string;
  keywordLabel?: string;
  keywordPlaceholder?: string;
  sortLabel?: string;
  submitLabel?: string;
  /** Accessible name for the toolbar form; defaults to "List controls". */
  controlLabel?: string;
  keywordMaxLength?: number;
}

/** The toolbar state shared by URL-held and controlled modes. */
export interface ListControlsState<TSort extends string = string> {
  /** The keyword as typed; trimmed when serialised or matched. */
  keyword: string;
  /** Facet name -> selected value; `""` (or absent) means all. */
  filters: Record<string, string>;
  sort: TSort;
}

/** Server `searchParams` (Next) or a `URLSearchParams` from the browser. */
export type ListSearchParams =
  | Readonly<Record<string, string | string[] | undefined>>
  | URLSearchParams;

function readParam(source: ListSearchParams, name: string): string | undefined {
  if (typeof URLSearchParams !== "undefined" && source instanceof URLSearchParams) {
    return source.get(name) ?? undefined;
  }
  const value = (source as Readonly<Record<string, string | string[] | undefined>>)[name];
  return Array.isArray(value) ? value[0] : value;
}

function clampKeyword(value: string | undefined, maxLength: number): string {
  return (value ?? "").trim().slice(0, Math.max(0, maxLength));
}

function facetValue(
  facet: ListFacetDefinition,
  raw: string | undefined,
): string {
  const value = (raw ?? "").trim();
  if (value === "") return "";
  return facet.options.some((option) => option.value === value) ? value : "";
}

function sortValue<TSort extends string>(
  raw: string | undefined,
  spec: ListControlsSpec<TSort>,
): TSort {
  const value = (raw ?? "").trim();
  return spec.sortOptions.some((option) => option.value === value) ? (value as TSort) : spec.defaultSort;
}

/** Parses a URL query into the canonical toolbar state; malformed values degrade. */
export function parseListControls<TSort extends string>(
  source: ListSearchParams,
  spec: ListControlsSpec<TSort>,
): ListControlsState<TSort> {
  const keywordParam = spec.keywordParam ?? "q";
  const sortParam = spec.sortParam ?? "sort";
  const maxLength = spec.keywordMaxLength ?? LIST_KEYWORD_MAX_LENGTH;
  const filters: Record<string, string> = {};
  for (const facet of spec.facets) {
    filters[facet.name] = facetValue(facet, readParam(source, facet.name));
  }
  return {
    keyword: clampKeyword(readParam(source, keywordParam), maxLength),
    filters,
    sort: sortValue(readParam(source, sortParam), spec),
  };
}

function serializeListControlsInto<TSort extends string>(
  state: ListControlsState<TSort>,
  spec: ListControlsSpec<TSort>,
  target: URLSearchParams,
): void {
  const keywordParam = spec.keywordParam ?? "q";
  const sortParam = spec.sortParam ?? "sort";
  const maxLength = spec.keywordMaxLength ?? LIST_KEYWORD_MAX_LENGTH;
  const keyword = clampKeyword(state.keyword, maxLength);
  if (keyword !== "") target.set(keywordParam, keyword);
  for (const facet of spec.facets) {
    const value = state.filters[facet.name] ?? "";
    if (value !== "" && facet.options.some((option) => option.value === value)) {
      target.set(facet.name, value);
    }
  }
  const sort = sortValue(state.sort, spec);
  if (sort !== spec.defaultSort) target.set(sortParam, sort);
}

/** The canonical query parameters for a state; defaults and empty facets are omitted. */
export function listControlsParams<TSort extends string>(
  state: ListControlsState<TSort>,
  spec: ListControlsSpec<TSort>,
): URLSearchParams {
  const params = new URLSearchParams();
  serializeListControlsInto(state, spec, params);
  return params;
}

/** The canonical query string (without a leading `?`). */
export function listControlsQuery<TSort extends string>(
  state: ListControlsState<TSort>,
  spec: ListControlsSpec<TSort>,
): string {
  return listControlsParams(state, spec).toString();
}

/**
 * The canonical href for a list path and state; the bare path when nothing is
 * set. Extra parameters (for example a separate tab) are preserved unless the
 * toolbar state already owns that parameter.
 */
export function listControlsHref<TSort extends string>(
  pathname: string,
  state: ListControlsState<TSort>,
  spec: ListControlsSpec<TSort>,
  extra: readonly { name: string; value: string }[] = [],
): string {
  const params = listControlsParams(state, spec);
  for (const input of extra) {
    if (input.value !== "" && !params.has(input.name)) params.set(input.name, input.value);
  }
  const query = params.toString();
  return query === "" ? pathname : `${pathname}?${query}`;
}

/** Whether any keyword or facet narrows the list (sort alone is not a filter). */
export function hasActiveListFilters<TSort extends string>(
  state: ListControlsState<TSort>,
): boolean {
  return state.keyword.trim() !== "" || Object.values(state.filters).some((value) => value !== "");
}

/** A copy of the state with one or more fields replaced. */
export function listControlsWith<TSort extends string>(
  state: ListControlsState<TSort>,
  patch: Partial<ListControlsState<TSort>>,
): ListControlsState<TSort> {
  return {
    ...state,
    ...patch,
    filters: patch.filters === undefined ? state.filters : { ...patch.filters },
  };
}

/** A copy of the state with one facet replaced. */
export function setListFacet<TSort extends string>(
  state: ListControlsState<TSort>,
  name: string,
  value: string,
): ListControlsState<TSort> {
  return { ...state, filters: { ...state.filters, [name]: value } };
}

// ---------------------------------------------------------------------------
// Sort order
// ---------------------------------------------------------------------------

/** Parses a direction token; anything except `desc` (case-insensitive) is `asc`. */
export function parseSortDirection(value: string | null | undefined): ListSortDirection {
  return (value ?? "").trim().toLowerCase() === "desc" ? "desc" : "asc";
}

/** The canonical direction spelling. */
export function serializeSortDirection(direction: ListSortDirection): ListSortDirection {
  return direction === "desc" ? "desc" : "asc";
}

/** The other direction. */
export function toggleSortDirection(direction: ListSortDirection): ListSortDirection {
  return direction === "asc" ? "desc" : "asc";
}

function comparable(value: string | number | null | undefined): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isNaN(value) ? null : value;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Compares two sortable values. Empty/absent values always sort last, whatever
 * the direction; strings compare case-insensitively with numeric ordering.
 */
export function compareListValues(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
  direction: ListSortDirection = "asc",
): number {
  const left = comparable(a);
  const right = comparable(b);
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  let result: number;
  if (typeof left === "number" && typeof right === "number") {
    result = left - right;
  } else {
    result = String(left).localeCompare(String(right), "en", {
      numeric: true,
      sensitivity: "base",
    });
  }
  return direction === "desc" ? -result : result;
}

/** A stable copy of `items` sorted by a derived value; empty values last. */
export function sortListItems<T>(
  items: readonly T[],
  valueOf: (item: T) => string | number | null | undefined,
  direction: ListSortDirection = "asc",
): T[] {
  return items
    .map((item, index) => ({ item, index, value: valueOf(item) }))
    .sort((left, right) => {
      const compared = compareListValues(left.value, right.value, direction);
      return compared !== 0 ? compared : left.index - right.index;
    })
    .map((entry) => entry.item);
}

// ---------------------------------------------------------------------------
// Filter matching
// ---------------------------------------------------------------------------

/** Normalises a keyword for case-insensitive matching. */
export function normalizeListKeyword(keyword: string): string {
  return keyword.trim().toLowerCase();
}

/**
 * Whether any keyword field contains the keyword, case-insensitively. An empty
 * keyword matches everything; an array of fields is joined with spaces.
 */
export function matchesListKeyword(
  haystack: string | readonly (string | null | undefined)[],
  keyword: string,
): boolean {
  const needle = normalizeListKeyword(keyword);
  if (needle === "") return true;
  const text = typeof haystack === "string" ? haystack : haystack.filter((part) => part != null).join(" ");
  return text.toLowerCase().includes(needle);
}

/**
 * Whether a row's facet values satisfy every active facet. A facet whose
 * selected value is `""` (or absent) imposes no constraint.
 */
export function matchesListFacets(
  values: Readonly<Record<string, string | null | undefined>>,
  filters: Readonly<Record<string, string | undefined>>,
): boolean {
  return Object.entries(filters).every(([name, selected]) => {
    if (selected === undefined || selected === "") return true;
    return (values[name] ?? "").trim() === selected;
  });
}

/** Whether a row matches the toolbar's keyword and active facets. */
export function matchesListControls<T>(
  row: T,
  state: ListControlsState,
  selectors: {
    keyword: (row: T) => string | readonly (string | null | undefined)[];
    facets: (row: T) => Readonly<Record<string, string | null | undefined>>;
  },
): boolean {
  return (
    matchesListKeyword(selectors.keyword(row), state.keyword) &&
    matchesListFacets(selectors.facets(row), state.filters)
  );
}

/** Filters rows with the shared keyword/facet matchers. */
export function filterListRows<T>(
  rows: readonly T[],
  state: ListControlsState,
  selectors: {
    keyword: (row: T) => string | readonly (string | null | undefined)[];
    facets: (row: T) => Readonly<Record<string, string | null | undefined>>;
  },
): T[] {
  return rows.filter((row) => matchesListControls(row, state, selectors));
}
