/**
 * The admin list surfaces' pure contract (#105, #184).
 *
 * The Question log composes three facets — Function scope, Question Type and a
 * free-text keyword over the Question title and key — and the URL query string is
 * the source of truth: every facet link and the search form rewrite it, a copied
 * URL restores the same view, and Back returns to the previous filter state. This
 * module is the one pure seam for parsing, composing and describing those filters;
 * the page resolves the data through `listQuestionSummaries(organizationId, filters)`
 * so the same semantics serve the page and any future list.
 *
 * The same list surfaces need two display rules that must not drift: the Session
 * register's Outcome cell (a score alone, or a plain status word) and its stable
 * Preview Run numbers. Both live here as pure functions so the page stays markup
 * and the rules are testable without a database.
 *
 * Invalid parameter values never throw: an unknown Function slug, an unknown Type
 * token and an empty keyword each degrade to "no constraint" for that facet, so a
 * hand-edited or truncated URL yields the unfiltered or partially filtered view.
 */

import { QUESTION_TYPE_LABELS, type QuestionType } from "./types";
import { sortListItems, type ListControlsSpec, type ListControlsState, type ListSortOption } from "./list-controls";
import type { AttemptStatus, JudgeStatus, SessionOrigin } from "./engine/types";
import { ATTEMPT_STATUS_COPY } from "./vocabulary";

export interface QuestionLogFilters {
  /** The resolved Function slug, or null for every Function. */
  functionSlug: string | null;
  /** The Question Type facet, or null for every Type. */
  type: QuestionType | null;
  /** The trimmed keyword; an empty string means "all". */
  keyword: string;
}

export const EMPTY_QUESTION_LOG_FILTERS: QuestionLogFilters = {
  functionSlug: null,
  type: null,
  keyword: "",
};

export const QUESTION_LOG_PATH = "/admin/questions";

/** The Type facet values, in the log's display order. */
export const QUESTION_LOG_TYPE_FACETS: QuestionType[] = [
  "multiple_choice",
  "open_ended",
  "conversation",
  "ordering",
];

/** The longest keyword a URL may carry; longer input is truncated, never refused. */
export const MAX_QUESTION_LOG_KEYWORD_LENGTH = 200;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isQuestionType(value: string): value is QuestionType {
  return (QUESTION_LOG_TYPE_FACETS as readonly string[]).includes(value);
}

/**
 * Parses the log's query string into filters. `functionSlugs` is the Organization's
 * Function set: when supplied, a slug outside it is ignored (there is nothing to
 * resolve) while the other facets still apply.
 */
export function parseQuestionLogFilters(
  params: Readonly<Record<string, string | string[] | undefined>>,
  options: { functionSlugs?: readonly string[] } = {},
): QuestionLogFilters {
  const rawFunction = (firstValue(params.function) ?? "").trim();
  const rawType = (firstValue(params.type) ?? "").trim().toLowerCase();
  const rawKeyword = (firstValue(params.q) ?? "").trim().slice(0, MAX_QUESTION_LOG_KEYWORD_LENGTH);

  const functionSlug =
    rawFunction !== "" && (options.functionSlugs === undefined || options.functionSlugs.includes(rawFunction))
      ? rawFunction
      : null;

  return {
    functionSlug,
    type: isQuestionType(rawType) ? rawType : null,
    keyword: rawKeyword,
  };
}

/** Whether any facet constrains the log (the clear-filters action's visibility). */
export function hasQuestionLogFilters(filters: QuestionLogFilters): boolean {
  return filters.functionSlug !== null || filters.type !== null || filters.keyword !== "";
}

/** A copy of the filters with one or more facets replaced. */
export function questionLogFiltersWith(
  filters: QuestionLogFilters,
  patch: Partial<QuestionLogFilters>,
): QuestionLogFilters {
  return { ...filters, ...patch };
}

/** The canonical href for a filter state; the bare path when nothing is filtered. */
export function questionLogHref(filters: QuestionLogFilters): string {
  const params = new URLSearchParams();
  if (filters.functionSlug !== null) params.set("function", filters.functionSlug);
  if (filters.type !== null) params.set("type", filters.type);
  const keyword = filters.keyword.trim();
  if (keyword !== "") params.set("q", keyword);
  const query = params.toString();
  return query === "" ? QUESTION_LOG_PATH : `${QUESTION_LOG_PATH}?${query}`;
}

/**
 * Human phrases naming exactly the active facets, e.g. `["Function: Finance",
 * `Question Type: Conversation", `Keyword: "margin"`]`. The empty-result state uses them so
 * it can state which filters are active instead of blaming an empty bank.
 */
export function describeQuestionLogFilters(
  filters: QuestionLogFilters,
  functionName?: string | null,
): string[] {
  const parts: string[] = [];
  if (filters.functionSlug !== null) parts.push(`Function: ${functionName ?? filters.functionSlug}`);
  if (filters.type !== null) parts.push(`Question Type: ${questionTypeFilterLabel(filters.type)}`);
  if (filters.keyword !== "") parts.push(`Keyword: "${filters.keyword}"`);
  return parts;
}

/** The Type facet's link label: the canonical Question Type copy, never a variant. */
export function questionTypeFilterLabel(type: QuestionType): string {
  return QUESTION_TYPE_LABELS[type];
}

/**
 * The case-insensitive "contains" pattern the data layer applies to the title and
 * key. LIKE metacharacters in the author's keyword are escaped so `%` and `_`
 * search literally; Postgres treats backslash as the default escape character.
 */
export function questionLogKeywordPattern(keyword: string): string {
  const escaped = keyword.trim().replace(/[\\%_]/g, (character) => `\\${character}`);
  return `%${escaped}%`;
}

/**
 * The search box's placeholder (#184). The Question key leaves the row, so the copy
 * names the title; the data layer still matches the key internally — a deliberate
 * choice recorded by `scripts/test-question-log.ts`.
 */
export const QUESTION_LOG_SEARCH_PLACEHOLDER = "Search question title";

/**
 * The Session register's Outcome cell (#184): a scored row shows the score alone,
 * and an unscored row states a plain, unmarked status word. A Preview Session has
 * no Attempt, so its status comes from the Session's judging state instead.
 */
export type RegisterOutcome = { kind: "score"; score: number } | { kind: "status"; label: string };

export interface RegisterOutcomeRow {
  /** The Attempt's Weighted Total, or a scored Preview's result total. */
  resultScore: number | null;
  /** The Attempt's status; null on a Preview Session, which never has an Attempt. */
  attemptStatus: AttemptStatus | null;
  /** The Session's judging state; the only status a Preview Session carries. */
  judgeStatus: JudgeStatus | null;
}

/**
 * A row shows its number only when that number is the row's outcome: a scored
 * Attempt, or a settled Preview judging. A still-awaiting or failed row states its
 * status word even if a stale total somehow sits beside it, so the register never
 * presents a score the outcome has not earned.
 */
function isScoredRow(row: RegisterOutcomeRow): boolean {
  if (row.attemptStatus !== null) return row.attemptStatus === "scored";
  return row.judgeStatus !== "pending" && row.judgeStatus !== "failed";
}

export function registerOutcome(row: RegisterOutcomeRow): RegisterOutcome {
  if (row.resultScore !== null && isScoredRow(row)) {
    return { kind: "score", score: row.resultScore };
  }
  if (row.attemptStatus !== null) {
    return { kind: "status", label: ATTEMPT_STATUS_COPY[row.attemptStatus].label };
  }
  if (row.judgeStatus === "pending") {
    return { kind: "status", label: ATTEMPT_STATUS_COPY.scoring.label };
  }
  if (row.judgeStatus === "failed") {
    return { kind: "status", label: ATTEMPT_STATUS_COPY.failed.label };
  }
  return { kind: "status", label: ATTEMPT_STATUS_COPY.unscored.label };
}

// ---------------------------------------------------------------------------
// Session register filters (#225)
// ---------------------------------------------------------------------------

/** The Outcome facet of the Session register: every row, or one outcome family. */
export type RegisterScoreFilter = "all" | "scored" | "no_score" | "scoring" | "failed";

export const REGISTER_SCORE_FILTERS: readonly RegisterScoreFilter[] = [
  "all",
  "scored",
  "no_score",
  "scoring",
  "failed",
];

/** The Session-origin facet: every terminal Session, or one origin. */
export type RegisterOriginFilter = "all" | "examinee" | "preview";

export const REGISTER_ORIGIN_FILTERS: readonly RegisterOriginFilter[] = ["all", "examinee", "preview"];

export interface RegisterFilters {
  /** Trimmed employee name or email fragment; empty means every employee. */
  employee: string;
  score: RegisterScoreFilter;
  origin: RegisterOriginFilter;
  /** Inclusive finished-day bounds as YYYY-MM-DD, or null for no bound. */
  from: string | null;
  to: string | null;
  /** The register's sort order (#416); defaults to Finished newest. */
  sort: RegisterSort;
}

const REGISTER_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function registerDate(value: string | undefined): string | null {
  if (value === undefined || !REGISTER_DATE_PATTERN.test(value)) return null;
  // The shape is not the date: a calendar-invalid value such as 2026-13-40 must
  // degrade to "no bound" too, so it is round-tripped through Date.
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

/**
 * Parses the register's query string. Like the Question log's parser, malformed
 * values degrade to "no constraint" rather than throwing, so a hand-edited URL
 * still renders a usable register.
 */
export function parseRegisterFilters(
  params: Record<string, string | string[] | undefined>,
): RegisterFilters {
  const rawScore = firstValue(params.score);
  const score: RegisterScoreFilter =
    rawScore !== undefined && (REGISTER_SCORE_FILTERS as readonly string[]).includes(rawScore)
      ? (rawScore as RegisterScoreFilter)
      : "all";
  const rawOrigin = firstValue(params.origin);
  const origin: RegisterOriginFilter =
    rawOrigin !== undefined && (REGISTER_ORIGIN_FILTERS as readonly string[]).includes(rawOrigin)
      ? (rawOrigin as RegisterOriginFilter)
      : "all";
  const rawSort = firstValue(params.sort);
  const sort: RegisterSort =
    rawSort !== undefined && (REGISTER_SORT_OPTIONS as readonly { value: string }[]).some((option) => option.value === rawSort)
      ? (rawSort as RegisterSort)
      : "finished_newest";
  return {
    employee: (firstValue(params.employee) ?? "").trim(),
    score,
    origin,
    from: registerDate(firstValue(params.from)),
    to: registerDate(firstValue(params.to)),
    sort,
  };
}

/** Whether any facet narrows the register. */
export function hasRegisterFilters(filters: RegisterFilters): boolean {
  return (
    filters.employee !== "" ||
    filters.score !== "all" ||
    filters.origin !== "all" ||
    filters.from !== null ||
    filters.to !== null
  );
}

export interface RegisterFilterRow extends RegisterOutcomeRow {
  employeeName: string | null;
  employeeEmail: string | null;
  endedAt: string | null;
  origin: "examinee" | "preview";
}

/**
 * Applies the register facets to already-loaded terminal Sessions. The date
 * facets compare the finished day (a row with no finish time cannot satisfy
 * either bound), the employee facet matches the name or email case-insensitively,
 * and the outcome facet uses the same `registerOutcome` rule the Score cell uses,
 * so the filter and the cell can never disagree.
 */
export function filterRegisterRows<T extends RegisterFilterRow>(
  rows: readonly T[],
  filters: RegisterFilters,
): T[] {
  if (!hasRegisterFilters(filters)) return [...rows];
  const employee = filters.employee.toLowerCase();
  return rows.filter((row) => {
    if (employee !== "") {
      const haystack = `${row.employeeName ?? ""} ${row.employeeEmail ?? ""}`.toLowerCase();
      if (!haystack.includes(employee)) return false;
    }
    if (filters.origin !== "all" && row.origin !== filters.origin) return false;
    if (filters.score !== "all" && registerOutcomeCategory(row) !== filters.score) return false;
    if (filters.from !== null || filters.to !== null) {
      const day = row.endedAt === null ? null : row.endedAt.slice(0, 10);
      if (day === null) return false;
      if (filters.from !== null && day < filters.from) return false;
      if (filters.to !== null && day > filters.to) return false;
    }
    return true;
  });
}

/**
 * The stored-token outcome family of a register row (#225). The filter facet is
 * derived from the Attempt/Session status, never from the rendered word, so a
 * copy change can never silently change which rows a filter keeps.
 */
export type RegisterOutcomeCategory = Exclude<RegisterScoreFilter, "all">;

export function registerOutcomeCategory(row: RegisterOutcomeRow): RegisterOutcomeCategory {
  if (row.resultScore !== null && isScoredRow(row)) return "scored";
  if (row.attemptStatus !== null) {
    if (row.attemptStatus === "unscored") return "no_score";
    // A `pending` Session record is awaiting Submit assessment scoring (#366);
    // the register groups it with the scoring family rather than "No score".
    if (row.attemptStatus === "pending") return "scoring";
    return row.attemptStatus;
  }
  if (row.judgeStatus === "pending") return "scoring";
  if (row.judgeStatus === "failed") return "failed";
  return "no_score";
}

/**
 * A register row with a Preview Run's finish-order number (null on an Attempt).
 */
export type WithPreviewOrdinal<T> = T & { previewOrdinal: number | null };

/**
 * Numbers the register's Preview Runs by their position in finish order, newest
 * first: Preview 1 is the newest finished Preview Session. The number is stable for
 * a given input list, so the register passes the Question's full terminal-Session
 * list (the repository lists it newest first) and filters afterwards; passing a
 * subset would renumber it from that subset, which is why the caller owns the full
 * list.
 */
export function previewRunOrdinals<T extends { origin: SessionOrigin }>(
  rows: readonly T[],
): Array<WithPreviewOrdinal<T>> {
  let previews = 0;
  return rows.map((row) => ({
    ...row,
    previewOrdinal: row.origin === "preview" ? ++previews : null,
  }));
}

// ---------------------------------------------------------------------------
// Session register toolbar and sorts (#416)
// ---------------------------------------------------------------------------

/** The Session register's `Sort by` values, in toolbar order. */
export type RegisterSort = "finished_newest" | "finished_oldest" | "score";

export const REGISTER_SORT_OPTIONS: readonly ListSortOption<RegisterSort>[] = [
  { value: "finished_newest", label: "Finished newest" },
  { value: "finished_oldest", label: "Finished oldest" },
  { value: "score", label: "Score" },
];

export const REGISTER_DEFAULT_SORT: RegisterSort = "finished_newest";

/**
 * The Session register's shared List controls spec: Employee keyword, Score and
 * Sessions facets, the two Finished date bounds as extra fields, and Sort by.
 * The date values live on the spec so the URL-mode form renders the current
 * bounds; `parseRegisterFilters` still owns their semantics.
 */
export function registerListSpec(filters: Pick<RegisterFilters, "from" | "to">): ListControlsSpec<RegisterSort> {
  return {
    facets: [
      {
        name: "score",
        label: "Score",
        allLabel: "All scores",
        options: [
          { value: "scored", label: ATTEMPT_STATUS_COPY.scored.label },
          { value: "no_score", label: ATTEMPT_STATUS_COPY.unscored.label },
          { value: "scoring", label: ATTEMPT_STATUS_COPY.scoring.label },
          { value: "failed", label: ATTEMPT_STATUS_COPY.failed.label },
        ],
      },
      {
        name: "origin",
        label: "Sessions",
        allLabel: "All Sessions",
        options: [
          { value: "examinee", label: "Employee Sessions" },
          { value: "preview", label: "Preview Runs" },
        ],
      },
    ],
    sortOptions: REGISTER_SORT_OPTIONS,
    defaultSort: REGISTER_DEFAULT_SORT,
    keywordParam: "employee",
    keywordLabel: "Employee",
    keywordPlaceholder: "Name or email",
    sortLabel: "Sort by",
    controlLabel: "Session register controls",
    extraFields: [
      { name: "from", label: "Finished from", type: "date", value: filters.from ?? "" },
      { name: "to", label: "Finished to", type: "date", value: filters.to ?? "" },
    ],
  };
}

/** The register's toolbar state derived from the parsed URL filters. */
export function registerControlsState(filters: RegisterFilters): ListControlsState<RegisterSort> {
  return {
    keyword: filters.employee,
    filters: {
      score: filters.score === "all" ? "" : filters.score,
      origin: filters.origin === "all" ? "" : filters.origin,
    },
    sort: filters.sort,
  };
}

/**
 * Sorts register rows after filtering. Preview numbering is assigned before this
 * step and carried on the row, so sorting never renumbers a Preview Run.
 * `score` sorts highest first; rows without an earned score sort last.
 */
export function sortRegisterRows<T extends RegisterFilterRow>(
  rows: readonly T[],
  sort: RegisterSort,
): T[] {
  switch (sort) {
    case "finished_oldest":
      return sortListItems(rows, (row) => row.endedAt, "asc");
    case "score":
      return sortListItems(
        rows,
        (row) => {
          const outcome = registerOutcome(row);
          return outcome.kind === "score" ? outcome.score : null;
        },
        "desc",
      );
    case "finished_newest":
    default:
      return sortListItems(rows, (row) => row.endedAt, "desc");
  }
}
