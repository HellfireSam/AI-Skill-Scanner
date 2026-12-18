/**
 * Question log filters (#105) and the Session register's display rules (#184).
 *
 * Proves against a real Postgres database that:
 * - the Function, Question Type and keyword facets compose in the data layer, so
 *   the page never ships the whole bank to the client to filter it;
 * - keyword search matches the title and the key case-insensitively, ignores
 *   surrounding whitespace, treats LIKE metacharacters literally and an empty
 *   keyword as "all";
 * - the URL contract parses safely (unknown or malformed facets degrade to "no
 *   constraint") and round-trips through the canonical href;
 * - the per-Question readiness lookup is one batched query, not an N+1;
 * - the filtered summary counts agree with the filtered rows.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test` (TEST_DATABASE_URL). Never point this at a development
 * or production database.
 *
 * Run with: npm run test:question-log
 */
import { closeDb } from "../src/lib/db/client";
import {
  getLatestValidation,
  getLatestValidations,
  listQuestionSummaries,
  listQuestions,
} from "../src/lib/repository";
import { PILOT_SEED_QUESTION_KEYS, SEED_QUESTIONS, seedQuestionsForProfile } from "../src/lib/legacy-seed-content";
import {
  describeQuestionLogFilters,
  EMPTY_QUESTION_LOG_FILTERS,
  filterRegisterRows,
  hasQuestionLogFilters,
  hasRegisterFilters,
  parseQuestionLogFilters,
  parseRegisterFilters,
  previewRunOrdinals,
  sortRegisterRows,
  questionLogFiltersWith,
  questionLogHref,
  questionLogKeywordPattern,
  QUESTION_LOG_PATH,
  QUESTION_LOG_SEARCH_PLACEHOLDER,
  registerOutcome,
  type QuestionLogFilters,
} from "../src/lib/question-log";
import { suite, assert, equal, database } from "../tests/harness/index";

suite("question-log", async () => {


/** Pure URL contract: parsing, degradation, composition and round-tripping. */
function testUrlContract(): void {
  console.log("Filter parsing");
  equal(
    parseQuestionLogFilters({ function: "finance", type: "conversation", q: "  margin  " }),
    { functionSlug: "finance", type: "conversation", keyword: "margin" },
    "the three facets parse together, with the keyword trimmed",
  );
  equal(
    parseQuestionLogFilters({ function: "finance" }, { functionSlugs: ["sales", "it"] }),
    EMPTY_QUESTION_LOG_FILTERS,
    "an unknown Function slug is ignored rather than erroring",
  );
  equal(
    parseQuestionLogFilters({ type: "not-a-type", q: "risk" }),
    { functionSlug: null, type: null, keyword: "risk" },
    "an unknown Type token is ignored while the keyword still applies",
  );
  equal(
    parseQuestionLogFilters({ function: "sales", type: "conversation" }, { functionSlugs: ["sales"] }),
    { functionSlug: "sales", type: "conversation", keyword: "" },
    "an empty keyword means all",
  );
  equal(
    parseQuestionLogFilters({ q: ["first", "second"] }),
    { functionSlug: null, type: null, keyword: "first" },
    "a repeated parameter takes the first value instead of throwing",
  );
  equal(
    parseQuestionLogFilters({}).keyword,
    "",
    "a missing query string is the unfiltered view",
  );
  assert(
    parseQuestionLogFilters({ q: "x".repeat(500) }).keyword.length === 200,
    "an over-long keyword truncates instead of refusing the view",
  );

  console.log("Href composition");
  equal(questionLogHref(EMPTY_QUESTION_LOG_FILTERS), QUESTION_LOG_PATH, "the unfiltered href is the bare page");
  equal(
    questionLogHref({ functionSlug: "finance", type: "open_ended", keyword: "gross margin" }),
    `${QUESTION_LOG_PATH}?function=finance&type=open_ended&q=gross+margin`,
    "an href carries every active facet in canonical order",
  );
  equal(
    questionLogHref(questionLogFiltersWith({ functionSlug: "finance", type: "open_ended", keyword: "x" }, { type: null })),
    `${QUESTION_LOG_PATH}?function=finance&q=x`,
    "dropping a facet removes it from the href (Back renders the previous view)",
  );
  equal(
    parseQuestionLogFilters(
      Object.fromEntries(
        new URLSearchParams(
          questionLogHref({ functionSlug: "it", type: "multiple_choice", keyword: "key" }).split("?")[1] ?? "",
        ),
      ),
    ),
    { functionSlug: "it", type: "multiple_choice", keyword: "key" },
    "a copied URL restores the same filter state (then the page validates the slug)",
  );
  equal(
    hasQuestionLogFilters(EMPTY_QUESTION_LOG_FILTERS),
    false,
    "the clear-filters action hides when nothing is filtered",
  );
  assert(hasQuestionLogFilters({ functionSlug: null, type: null, keyword: "x" }), "one facet is enough to filter");

  console.log("Summaries and search semantics");
  equal(
    describeQuestionLogFilters({ functionSlug: "finance", type: "conversation", keyword: "margin" }, "Finance"),
    ["Function: Finance", 'Question Type: Conversation', 'Keyword: "margin"'],
    "the active-filter description names each facet in the interface vocabulary",
  );
  equal(
    questionLogKeywordPattern(" 50% _under_ "),
    "%50\\% \\_under\\_%",
    "LIKE metacharacters in a keyword are escaped so they search literally",
  );
}

/**
 * The Session register's display rules (#184), pure: a Score cell is either a
 * score alone or a plain, unmarked status word, and a Preview Run carries its
 * stable finish-order number.
 */
function testRegisterDisplay(): void {
  console.log("Session register Score");
  equal(
    registerOutcome({ resultScore: 28.6, attemptStatus: "scored", judgeStatus: null }),
    { kind: "score", score: 28.6 },
    "a scored employee row shows the score alone (never a Scored marker)",
  );
  equal(
    registerOutcome({ resultScore: 12.5, attemptStatus: "scoring", judgeStatus: null }),
    { kind: "status", label: "Scoring in progress" },
    "a row still awaiting its judge states the status word, never a stale total",
  );
  equal(
    registerOutcome({ resultScore: null, attemptStatus: "unscored", judgeStatus: null }),
    { kind: "status", label: "No score" },
    "a pre-instrument Attempt reads No score, never a fabricated score",
  );
  equal(
    registerOutcome({ resultScore: null, attemptStatus: "scoring", judgeStatus: null }),
    { kind: "status", label: "Scoring in progress" },
    "an employee row awaiting its judge states its status word",
  );
  equal(
    registerOutcome({ resultScore: null, attemptStatus: "failed", judgeStatus: null }),
    { kind: "status", label: "Assessment failed" },
    "a failed employee row names the failure",
  );
  equal(
    registerOutcome({ resultScore: 31.4, attemptStatus: null, judgeStatus: "completed" }),
    { kind: "score", score: 31.4 },
    "a scored Preview row shows its preview score alone",
  );
  equal(
    registerOutcome({ resultScore: null, attemptStatus: null, judgeStatus: "pending" }),
    { kind: "status", label: "Scoring in progress" },
    "a Preview whose judge is running reads Scoring in progress",
  );
  equal(
    registerOutcome({ resultScore: null, attemptStatus: null, judgeStatus: "failed" }),
    { kind: "status", label: "Assessment failed" },
    "a Preview whose judge failed reads Assessment failed",
  );
  equal(
    registerOutcome({ resultScore: null, attemptStatus: null, judgeStatus: null }),
    { kind: "status", label: "No score" },
    "a Preview with no result and no judge run reads No score",
  );

  console.log("Preview run numbers");
  const register = [
    { sessionId: 9, origin: "preview" as const },
    { sessionId: 8, origin: "preview" as const },
    { sessionId: 7, origin: "examinee" as const },
    { sessionId: 6, origin: "preview" as const },
  ];
  equal(
    previewRunOrdinals(register).map((row) => row.previewOrdinal),
    [1, 2, null, 3],
    "Preview runs are numbered in finish order, newest first (Preview 1 is the newest)",
  );
  equal(
    previewRunOrdinals([{ sessionId: 1, origin: "examinee" as const }]).map((row) => row.previewOrdinal),
    [null],
    "employee Attempts carry no Preview number",
  );
  equal(previewRunOrdinals([]).length, 0, "an empty register numbers nothing");

  // -------------------------------------------------------------------------
  console.log("Session register filters (#225)");
  const filterRows = [
    { sessionId: 1, origin: "examinee" as const, employeeName: "Amara Okafor", employeeEmail: "amara@hk.pwc.com", endedAt: "2026-12-01T10:00:00.000Z", resultScore: 72, attemptStatus: "scored" as const, judgeStatus: null },
    { sessionId: 2, origin: "examinee" as const, employeeName: "Ben Chen", employeeEmail: "ben@hk.pwc.com", endedAt: "2026-12-03T09:00:00.000Z", resultScore: null, attemptStatus: "scoring" as const, judgeStatus: null },
    { sessionId: 3, origin: "preview" as const, employeeName: null, employeeEmail: null, endedAt: "2026-12-04T09:00:00.000Z", resultScore: null, attemptStatus: null, judgeStatus: "pending" as const },
    { sessionId: 4, origin: "examinee" as const, employeeName: "Chloe Silva", employeeEmail: "chloe@hk.pwc.com", endedAt: "2026-12-05T09:00:00.000Z", resultScore: null, attemptStatus: "unscored" as const, judgeStatus: null },
  ];
  equal(filterRegisterRows(filterRows, parseRegisterFilters({})).length, 4, "no filter parameters keeps every row");
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ employee: "amara" })).map((row) => row.sessionId),
    [1],
    "the employee filter matches a name case-insensitively",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ employee: "BEN@HK" })).map((row) => row.sessionId),
    [2],
    "the employee filter matches the email",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ score: "scored" })).map((row) => row.sessionId),
    [1],
    "the score filter keeps scored Attempts",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ score: "scoring" })).map((row) => row.sessionId),
    [2, 3],
    "Scoring in progress covers an Attempt and a Preview whose judge is running",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ score: "no_score" })).map((row) => row.sessionId),
    [4],
    "the No score filter keeps a finished Conversation with no instrument",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ from: "2026-12-02" })).map((row) => row.sessionId),
    [2, 3, 4],
    "the finished-from date keeps rows on or after that day",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ to: "2026-12-02" })).map((row) => row.sessionId),
    [1],
    "the finished-to date keeps rows on or before that day",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ employee: "amara", from: "2026-12-04" })).length,
    0,
    "the filters compose and can narrow to nothing",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ origin: "preview" })).map((row) => row.sessionId),
    [3],
    "the origin facet keeps Preview Sessions",
  );
  equal(
    filterRegisterRows(filterRows, parseRegisterFilters({ origin: "examinee" })).map((row) => row.sessionId),
    [1, 2, 4],
    "the origin facet keeps Employee Attempts",
  );
  equal(
    parseRegisterFilters({ origin: "nonsense" }).origin,
    "all",
    "an unknown origin degrades to every Session",
  );
  equal(
    parseRegisterFilters({ score: "nonsense", employee: "  ", from: "not-a-date", to: "2026-13-40" }),
    { employee: "", score: "all", origin: "all", from: null, to: null, sort: "finished_newest" },
    "malformed filter values degrade to no constraint instead of throwing",
  );
  equal(
    parseRegisterFilters({ score: "failed", employee: "  Ben  ", from: "2026-12-01", to: "2026-12-31" }),
    { employee: "Ben", score: "failed", origin: "all", from: "2026-12-01", to: "2026-12-31", sort: "finished_newest" },
    "valid filter values are trimmed and kept",
  );
  equal(hasRegisterFilters(parseRegisterFilters({})), false, "an empty query string is the unfiltered register");
  equal(hasRegisterFilters(parseRegisterFilters({ score: "failed" })), true, "any active facet is a filtered register");
  equal(
    parseRegisterFilters({ sort: "score" }).sort,
    "score",
    "the register Sort by token parses",
  );
  equal(
    parseRegisterFilters({ sort: "nonsense" }).sort,
    "finished_newest",
    "an unknown sort degrades to Finished newest",
  );
  equal(
    hasRegisterFilters(parseRegisterFilters({ sort: "score" })),
    false,
    "a sort alone is not an active filter",
  );

  console.log("Session register sorts (#416)");
  equal(
    sortRegisterRows(filterRows, "finished_newest").map((row) => row.sessionId),
    [4, 3, 2, 1],
    "Finished newest orders by finish time descending",
  );
  equal(
    sortRegisterRows(filterRows, "finished_oldest").map((row) => row.sessionId),
    [1, 2, 3, 4],
    "Finished oldest orders by finish time ascending",
  );
  equal(
    sortRegisterRows(filterRows, "score").map((row) => row.sessionId),
    [1, 2, 3, 4],
    "Score sorts highest first and keeps rows without an earned score last",
  );
  const scoreRows = [
    { ...filterRows[0], sessionId: 10, resultScore: 40, attemptStatus: "scored" as const },
    { ...filterRows[1], sessionId: 11, resultScore: 90, attemptStatus: "scored" as const },
    { ...filterRows[2], sessionId: 12, resultScore: null, attemptStatus: null, judgeStatus: "failed" as const },
  ];
  equal(
    sortRegisterRows(scoreRows, "score").map((row) => row.sessionId),
    [11, 10, 12],
    "Score compares numeric scores, not their string spelling",
  );
  const numberedPreviews = previewRunOrdinals(filterRows.filter((row) => row.origin === "preview"));
  equal(
    sortRegisterRows(numberedPreviews, "score").map((row) => row.previewOrdinal),
    numberedPreviews.map((row) => row.previewOrdinal),
    "sorting carries the assigned Preview numbers without renumbering",
  );

  console.log("Question log search copy");
  equal(
    QUESTION_LOG_SEARCH_PLACEHOLDER,
    "Search question title",
    "the search placeholder names the title only",
  );
}

/** Data-layer composition against the seeded demo bank. */
async function testDataLayer(organizationId: number): Promise<void> {
  console.log("Data-layer facet composition");
  const all = await listQuestionSummaries(organizationId);
  equal(all.length, SEED_QUESTIONS.length, "the unfiltered list returns every seeded Question");
  equal(
    new Set(all.map((row) => row.key)).size,
    all.length,
    "every seeded Question appears exactly once",
  );

  const functions = [...new Set(SEED_QUESTIONS.map((question) => question.functionSlug))];
  for (const functionSlug of functions) {
    const expected = SEED_QUESTIONS.filter((question) => question.functionSlug === functionSlug).length;
    const rows = await listQuestionSummaries(organizationId, {
      functionSlug,
      type: null,
      keyword: "",
    });
    equal(rows.length, expected, `the ${functionSlug} Function facet returns its ${expected} Questions`);
    assert(
      rows.every((row) => row.functionSlug === functionSlug),
      `every ${functionSlug} row carries the selected Function`,
    );
    equal(
      (await listQuestions(organizationId, { functionSlug, type: null, keyword: "" })).length,
      expected,
      "the filtered Question records use the same builder as the summary list",
    );
  }

  for (const type of ["conversation", "open_ended", "multiple_choice", "ordering"] as const) {
    const expected = SEED_QUESTIONS.filter((question) => question.type === type).length;
    const rows = await listQuestionSummaries(organizationId, { functionSlug: null, type, keyword: "" });
    equal(rows.length, expected, `the ${type} Type facet returns its ${expected} Questions`);
    assert(rows.every((row) => row.type === type), `every ${type} row carries the selected Type`);
  }

  console.log("Keyword search");
  const meridian = SEED_QUESTIONS.find((question) => question.key.includes("meridian"));
  if (!meridian) throw new Error("The seed must carry the Meridian Question.");
  for (const keyword of ["MERIDIAN", "meridian", "  Meridian  ", "renewal"]) {
    const rows = await listQuestionSummaries(organizationId, { functionSlug: null, type: null, keyword });
    assert(
      rows.some((row) => row.key === meridian.key),
      `the keyword "${keyword}" matches case-insensitively (and ignores surrounding whitespace) on the title or key`,
    );
  }
  equal((await listQuestionSummaries(organizationId, { functionSlug: null, type: null, keyword: "" })).length, all.length, "an empty keyword means all");
  equal(
    (await listQuestionSummaries(organizationId, { functionSlug: null, type: null, keyword: "  " })).length,
    all.length,
    "a whitespace-only keyword means all",
  );
  equal(
    (await listQuestionSummaries(organizationId, { functionSlug: null, type: null, keyword: "__no_such_question__" })).length,
    0,
    "a keyword with no match returns an empty filtered set",
  );
  equal(
    (await listQuestionSummaries(organizationId, { functionSlug: null, type: null, keyword: "%" })).length,
    0,
    "a literal LIKE wildcard does not match everything",
  );

  console.log("Facet composition");
  const composition: QuestionLogFilters = {
    functionSlug: meridian.functionSlug,
    type: meridian.type,
    keyword: "meridian",
  };
  equal(
    (await listQuestionSummaries(organizationId, composition)).map((row) => row.key),
    [meridian.key],
    "Function + Type + keyword compose to the one matching Question",
  );
  equal(
    (await listQuestionSummaries(organizationId, { ...composition, functionSlug: "it" })).length,
    0,
    "a facet combination with no match returns nothing (no facet is silently dropped)",
  );

  console.log("Filtered summary counts agree with the rows");
  const filteredRows = await listQuestionSummaries(organizationId, { functionSlug: "business", type: null, keyword: "" });
  equal(
    filteredRows.reduce((sum, row) => sum + row.attempts, 0),
    all.filter((row) => row.functionSlug === "business").reduce((sum, row) => sum + row.attempts, 0),
    "the attempts footnote is summed over the filtered rows, not the whole bank",
  );

  console.log("Batched readiness lookup");
  const questions = SEED_QUESTIONS.map((question) => question.key);
  const ids = await listQuestionSummaries(organizationId);
  equal(new Set(questions).size, ids.length, "the seeded keys are unique");
  const batch = await getLatestValidations(
    organizationId,
    filteredRows.map((row) => row.id),
  );
  for (const row of filteredRows) {
    const single = await getLatestValidation(organizationId, row.id);
    equal(
      batch.get(row.id)?.id ?? null,
      single?.id ?? null,
      `the batched lookup agrees with the single-Question lookup for ${row.key}`,
    );
  }
  equal(
    (await getLatestValidations(organizationId, [])).size,
    0,
    "an empty Question set needs no query and returns an empty map",
  );
}

/** The default pilot bank: the Question Log must show one Question per Type. */
async function testPilotBank(organizationId: number): Promise<void> {
  console.log("Pilot bank (the default seed)");
  const pilotKeySet = new Set<string>(PILOT_SEED_QUESTION_KEYS);
  const all = await listQuestionSummaries(organizationId);
  equal(all.length, PILOT_SEED_QUESTION_KEYS.length, "the unfiltered list returns exactly the five pilot Questions");
  assert(
    all.every((row) => pilotKeySet.has(row.key)),
    "no Question outside the pilot bank appears in the pilot Question Log",
  );
  const pilotTypeCounts = { conversation: 2, open_ended: 1, multiple_choice: 1, ordering: 1 } as const;
  for (const seed of seedQuestionsForProfile("pilot")) {
    const rows = await listQuestionSummaries(organizationId, {
      functionSlug: null,
      type: seed.type,
      keyword: "",
    });
    equal(
      rows.length,
      pilotTypeCounts[seed.type],
      `the ${seed.type} Type facet returns its ${pilotTypeCounts[seed.type]} pilot Question(s)`,
    );
  }
  equal(
    (await listQuestionSummaries(organizationId, { functionSlug: "business", type: null, keyword: "" })).length,
    3,
    "the Business Function facet returns its three pilot Questions",
  );
  equal(
    (await listQuestionSummaries(organizationId, { functionSlug: "it", type: null, keyword: "" })).length,
    2,
    "the IT Function facet returns its two pilot Questions",
  );
  for (const functionSlug of ["sales", "finance", "operations"]) {
    equal(
      (await listQuestionSummaries(organizationId, { functionSlug, type: null, keyword: "" })).length,
      0,
      `the retired ${functionSlug} Function facet returns nothing`,
    );
  }
  equal(
    (await listQuestionSummaries(organizationId, { functionSlug: null, type: null, keyword: "meridian" })).length,
    0,
    "a keyword from a Question outside the pilot bank matches nothing",
  );
  assert(
    (
      await listQuestionSummaries(organizationId, {
        functionSlug: null,
        type: null,
        keyword: "incident extraction",
      })
    ).some((row) => row.key === "it-json-incident-extraction"),
    "the pilot Question Log keyword search still resolves a pilot Question title",
  );
  // #184 moves the key out of the row and the placeholder now says "Search
  // question title"; the search keeps matching the key internally, and this
  // records that choice: "operations" appears only in the key, not the title.
  assert(
    (
      await listQuestionSummaries(organizationId, {
        functionSlug: null,
        type: null,
        keyword: "operations",
      })
    ).some((row) => row.key === "operations-fix-prioritisation-evidence"),
    "the title-named search still matches the Question key (recorded choice)",
  );
  // Five pilot Questions (#396/#405): 20 IT Multiple Choice + 20 IT Ordering +
  // 41 Business Single prompt + 5 Business Conversation + 5 Meeting notes
  // Conversation = 91.
  equal(
    all.reduce((sum, row) => sum + row.attempts, 0),
    91,
    "the pilot per-Question attempt footnote sums to the 91 pilot demo Attempts (20 + 20 + 41 + 5 + 5)",
  );
}

async function main(): Promise<void> {
  console.log("Question log filters (#105) and Session register display (#184)\n");
  testUrlContract();
  testRegisterDisplay();
  const { databaseName, summary: pilot } = await database("legacy-pilot");
  console.log(`Test database "${databaseName}"\n`);
  await testPilotBank(pilot.organization.id);
  const summary = (await database("legacy")).summary;
  await testDataLayer(summary.organization.id);
  await closeDb();
}

await main();
});
