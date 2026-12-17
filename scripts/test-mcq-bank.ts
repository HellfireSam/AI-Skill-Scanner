/**
 * Seed · the supplied 134-question MCQ bank (#429).
 *
 * Pure (no database, provider key or browser) proof of the workbook mapping,
 * the category-to-Assessment-type grouping, the choose-two multi-select pairs,
 * the full-only profile boundary and the canonical seed counts. The Postgres
 * persistence suite proves the seeded rows, readiness, published Assessments,
 * absence of Attempt history and preservation of the existing six Assessments.
 *
 * Run with: npm run test:mcq-bank
 */

import {
  MCQ_BANK_CATEGORY_GROUPS,
  MCQ_BANK_QUESTIONS,
} from "../src/lib/mcq-bank-content";
import {
  MCQ_BANK_SEED_QUESTIONS,
  SEED_QUESTIONS,
  seedAssessmentPlans,
  seedQuestionsForProfile,
} from "../src/lib/seed-content";
import { SEED_COUNTS } from "../src/lib/seed-counts";
import { suite, assert, equal } from "../tests/harness/index";

suite("mcq-bank", async () => {
  console.log("The supplied workbook mapping (#429)");
  equal(MCQ_BANK_QUESTIONS.length, 134, "the Question Bank sheet maps all 134 rows");
  equal(MCQ_BANK_SEED_QUESTIONS.length, 134, "the seed maps all 134 rows into Questions");
  const categoryCounts = {
    "Foundational AI": MCQ_BANK_QUESTIONS.filter((question) => question.category === "Foundational AI").length,
    "Using AI": MCQ_BANK_QUESTIONS.filter((question) => question.category === "Using AI").length,
    "Building AI": MCQ_BANK_QUESTIONS.filter((question) => question.category === "Building AI").length,
  };
  equal(
    categoryCounts,
    { "Foundational AI": 70, "Using AI": 32, "Building AI": 32 },
    "the 134 rows split 70 / 32 / 32 across the three Learning categories",
  );

  const bankKeys = MCQ_BANK_QUESTIONS.map((question) => question.key);
  equal(new Set(bankKeys).size, 134, "every lowercased Question ID is unique");
  assert(
    bankKeys.every((key) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(key)),
    "each Question key is the lowercased Question ID",
  );
  equal(bankKeys[0], "fnd-aif-001", "the first row key is fnd-aif-001");
  assert(
    bankKeys.includes("app-tec-012") && bankKeys.includes("fnd-frt-013"),
    "the workbook row order is preserved through the final rows of all categories",
  );
  assert(
    MCQ_BANK_QUESTIONS.every(
      (question) =>
        question.title.trim() !== "" &&
        question.statement.trim() !== "" &&
        question.rationale.trim() !== "" &&
        Number.isInteger(question.timeLimitSeconds) &&
        [45, 60, 75, 90].includes(question.timeLimitSeconds),
    ),
    "every bank row carries a title, statement, rationale and workbook Est. time",
  );

  console.log("Statement and option mapping");
  const first = MCQ_BANK_QUESTIONS.find((question) => question.key === "fnd-aif-001");
  const scenarioRow = MCQ_BANK_QUESTIONS.find((question) => question.key === "fnd-aif-003");
  if (!first || !scenarioRow) throw new Error("The mapped bank rows are missing.");
  equal(first.title, "AI and ML", "the title is the Sub-topic tag");
  equal(
    first.statement,
    "Which statement best describes machine learning?",
    "a row with no Scenario / context uses the Question stem alone",
  );
  equal(
    scenarioRow.statement,
    "A team has past service tickets labeled urgent or routine. It wants to predict the label for new tickets.\n\nWhich learning approach best fits this task?",
    "a row with a Scenario / context puts it before the stem with a blank line",
  );
  assert(
    MCQ_BANK_QUESTIONS.every(
      (question) =>
        question.options.length === 4 &&
        question.options.every((option, index) => option.label === ["A", "B", "C", "D"][index]) &&
        question.options.every((option) => option.text.trim() !== ""),
    ),
    "every row maps options A-D and ignores the empty Option E column",
  );
  assert(
    MCQ_BANK_QUESTIONS.every((question) => question.options.filter((option) => option.isCorrect).length >= 1),
    "every row marks at least one correct option",
  );

  console.log("Choose-two multi-select rows");
  const multiSelectRows = MCQ_BANK_QUESTIONS.filter(
    (question) => question.options.filter((option) => option.isCorrect).length === 2,
  );
  const expectedPairs: Record<string, string> = {
    "fnd-aif-010": "A,B",
    "fnd-rsk-010": "A,C",
    "fnd-rus-010": "A,D",
    "fnd-dat-010": "B,C",
    "fnd-reg-010": "B,D",
    "fnd-frt-010": "C,D",
    "app-prm-010": "A,B",
    "app-evl-010": "A,C",
    "app-skl-010": "A,D",
    "app-tec-010": "B,C",
    "app-str-010": "B,D",
    "app-imp-010": "C,D",
  };
  equal(multiSelectRows.length, 12, "exactly the 12 MCQ (multi-select) rows carry two correct options");
  equal(
    Object.fromEntries(
      multiSelectRows.map((question) => [
        question.key,
        question.options
          .filter((option) => option.isCorrect)
          .map((option) => option.label)
          .join(","),
      ]),
    ),
    expectedPairs,
    "each choose-two row keeps the exact workbook correct pair",
  );
  equal(
    MCQ_BANK_QUESTIONS.filter(
      (question) => question.options.filter((option) => option.isCorrect).length === 1,
    ).length,
    122,
    "the other 122 rows are single-select",
  );

  console.log("Seed content and profile boundary");
  const bankSeedByKey = new Map(MCQ_BANK_SEED_QUESTIONS.map((question) => [question.key, question]));
  assert(
    bankSeedByKey.size === 134 &&
      MCQ_BANK_SEED_QUESTIONS.every(
        (question) =>
          question.type === "multiple_choice" &&
          question.options?.length === 4 &&
          question.options?.some((option) => option.isCorrect) === true &&
          question.options?.some((option) => !option.isCorrect) === true &&
          question.fields.length === 0 &&
          question.desiredAnswer === "" &&
          (question.rationale ?? "").trim() !== "" &&
          question.dimensionWeights?.output === 100 &&
          question.dimensionWeights?.prompt === 0 &&
          question.dimensionWeights?.token_efficiency === 0,
      ),
    "every bank seed is a Ready-shaped answer-key Multiple choice with no fields and its rationale",
  );
  assert(
    MCQ_BANK_SEED_QUESTIONS.every((question) => {
      const mapped = MCQ_BANK_QUESTIONS.find((entry) => entry.key === question.key);
      return mapped !== undefined && mapped.statement === question.statement && mapped.title === question.title;
    }),
    "the seed carries the mapped statement and title verbatim",
  );
  const fullKeys = new Set(SEED_QUESTIONS.map((question) => question.key));
  assert(
    bankKeys.every((key) => fullKeys.has(key)),
    "the full seed catalogue contains all 134 bank Questions",
  );
  const fullSeeds = seedQuestionsForProfile("full");
  const pilotSeeds = seedQuestionsForProfile("pilot");
  assert(
    bankKeys.every((key) => fullSeeds.some((question) => question.key === key)),
    "the full profile selects all 134 bank Questions",
  );
  assert(
    pilotSeeds.every((question) => !bankKeys.includes(question.key)),
    "the pilot profile selects no bank Question",
  );
  equal(pilotSeeds.length, 5, "the pilot profile stays the curated five Questions");

  console.log("Category-to-Assessment-type grouping");
  equal(MCQ_BANK_CATEGORY_GROUPS.length, 3, "the bank forms three category groups");
  equal(
    MCQ_BANK_CATEGORY_GROUPS.map((group) => `${group.category}->${group.assessmentName}:${group.questionKeys.length}`),
    [
      "Foundational AI->Foundational AI Skills:70",
      "Using AI->Using AI Skills:32",
      "Building AI->Building AI Skills:32",
    ],
    "each category maps to its Learning-category Assessment name and item count",
  );
  assert(
    MCQ_BANK_CATEGORY_GROUPS.every((group) =>
      group.questionKeys.every((key) => bankKeys.includes(key)),
    ),
    "the category group keys are the bank Question keys",
  );

  const allKeys = new Set(SEED_QUESTIONS.map((question) => question.key));
  const fullPlans = seedAssessmentPlans("full", allKeys);
  const pilotPlans = seedAssessmentPlans("pilot", allKeys);
  const existingNames = [
    "Prompt foundations",
    "Vendor spend audit",
    "Incident response essentials",
    "Ordering essentials",
    "Meeting notes to action list",
    "Q3 customer insight",
  ];
  equal(
    pilotPlans.map((plan) => plan.name),
    existingNames,
    "the pilot profile keeps exactly the six existing Assessments, unchanged",
  );
  equal(fullPlans.length, 9, "the full profile authors the six existing Assessments plus three bank Assessments");
  equal(
    fullPlans.slice(0, 6).map((plan) => plan.name),
    existingNames,
    "the six existing Assessments keep their order and names in the full profile",
  );
  equal(
    fullPlans.map((plan) => plan.name).slice(6),
    ["Foundational AI Skills", "Using AI Skills", "Building AI Skills"],
    "the three bank Assessments are named for the Learning categories",
  );
  for (const [index, group] of MCQ_BANK_CATEGORY_GROUPS.entries()) {
    const plan = fullPlans[6 + index];
    if (!plan) throw new Error(`Missing bank Assessment plan for ${group.assessmentName}.`);
    equal(plan.name, group.assessmentName, "the Assessment is named for its Learning category");
    equal(plan.type, group.assessmentName, "the Assessment type is its Learning category");
    equal(plan.audience, "all", "the bank Assessment is delivered to every seeded Employee");
    equal(plan.publish, true, "the bank Assessment publishes");
    equal(plan.maxAttempts, 1, "the bank Assessment allows one Attempt");
    equal(plan.aggregation, "highest", "the bank Assessment uses the shared aggregation");
    equal(plan.timeLimitSeconds, group.timeLimitSeconds, "the Assessment limit sums its Questions' Est. time");
    equal(
      plan.questionKeys.slice().sort(),
      group.questionKeys.slice().sort(),
      "the Assessment owns exactly its category's bank Questions",
    );
  }
  assert(
    pilotPlans.every(
      (plan) =>
        plan.name === "Q3 customer insight" || plan.questionKeys.every((key) => !bankKeys.includes(key)),
    ),
    "no pilot Assessment carries bank data",
  );
  const ownedBankKeys = fullPlans
    .filter((plan) => !existingNames.includes(plan.name))
    .flatMap((plan) => plan.questionKeys)
    .filter((key) => bankKeys.includes(key));
  equal(ownedBankKeys.length, 134, "the three bank Assessments own all 134 bank Questions exactly once");
  equal(new Set(ownedBankKeys).size, 134, "no bank Question is shared between Assessments");
  assert(
    fullPlans
      .filter((plan) => existingNames.includes(plan.name))
      .every((plan) => plan.questionKeys.every((key) => !bankKeys.includes(key))),
    "the existing six Assessments own no bank Question",
  );

  console.log("Canonical seed counts");
  equal(SEED_COUNTS.pilot.questions, 5, "pilot stays at 5 Questions");
  equal(SEED_COUNTS.pilot.readyQuestions, 5, "pilot stays at 5 Ready Questions");
  equal(SEED_COUNTS.pilot.assessments, 6, "pilot stays at 6 Assessments");
  equal(SEED_COUNTS.full.questions, 155, "full carries the 21 earlier Questions plus the 134 bank Questions");
  equal(SEED_COUNTS.full.readyQuestions, 154, "full Ready is 154 (one earlier Single prompt stays Not Ready)");
  equal(SEED_COUNTS.full.assessments, 9, "full carries the six earlier Assessments plus the three bank Assessments");
  equal(SEED_COUNTS.full.questions, SEED_QUESTIONS.length, "the canonical full count matches the seed catalogue");
  equal(
    SEED_COUNTS.full.readyQuestions - SEED_COUNTS.pilot.readyQuestions,
    149,
    "full adds the 134 bank Questions, the 15 other full-bank Questions and keeps the one Not Ready item",
  );
});
