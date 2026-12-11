/**
 * The grandfather/reseed policy for existing Conversation Questions (#289).
 *
 * Offline, real Postgres, no provider or Python: it creates a small bank with a
 * pre-fix 13-field Question (and a legacy inline text Material), a Question on the
 * fixed five with no Deliverable row, and an already-migrated Question, then runs
 * the reseed/convert path and asserts:
 *
 * - stored configuration versions are grandfathered and still resolve with the
 *   rows they were saved with;
 * - the reseed writes the fixed five Conversation rubrics (with their guidance)
 *   plus at least one authored Deliverable row per Question;
 * - a legacy inline text Material converts into an immutable text-authored Asset;
 * - the path is idempotent — a second run changes nothing.
 *
 * Run with: npm run test:reseed-conversation-rubrics
 */

import { closeDb, getDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { organizations } from "../src/lib/db/schema";
import {
  FIXED_CONVERSATION_KEYS,
  fixedConversationFields,
} from "../src/lib/conversation-fixed-rubrics";
import { defaultConfigurationFor } from "../src/lib/question-configuration";
import {
  createQuestion,
  getQuestionAtConfigurationVersion,
  getQuestionByKey,
  insertFunction,
  listQuestionConfigurations,
} from "../src/lib/repository";
import {
  formatReseedSummary,
  reseedConversationRubrics,
} from "../src/lib/reseed-conversation-rubrics";
import { resetObjectStorageForTests } from "../src/lib/storage";
import {
  DEFAULT_GUARDRAIL_POLICY,
  type QuestionConfigurationDocument,
  type RubricField,
} from "../src/lib/types";
import { resetTestDatabase } from "./test-helpers";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function equal(actual: unknown, expected: unknown, message: string): void {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(same, message);
  if (!same) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

const LEGACY_KEY = "reseed-legacy-conversation";
const NO_DELIVERABLE_KEY = "reseed-no-deliverable";
const MIGRATED_KEY = "reseed-already-migrated";

/** The pre-fix template: eight prompt rubrics plus the five template Deliverable rows. */
function legacyInstrumentFields(): RubricField[] {
  const prompt = [
    ["conv_goal_before_work", "Clarifies the goal before asking for work", "boolean"],
    ["conv_audience", "Defines the audience for the deliverable", "boolean"],
    ["conv_format", "Specifies the format and structure", "boolean"],
    ["conv_iterates", "Iterates and refines on a previous reply", "count_at_least"],
    ["conv_questions_reasoning", "Questions a reasoning step that does not hold", "boolean"],
    ["conv_missing_context", "Identifies missing context", "boolean"],
    ["conv_verification", "Requests verification of a load-bearing claim", "count_at_least"],
    ["conv_corrects_error", "Corrects a planted error using the Materials", "boolean"],
    ["conv_final_check", "States a final check before submission", "boolean"],
  ] as const;
  const output = [
    ["del_required_facts", "States the required facts and figures", "count_at_least", 3],
    ["del_no_invented_claims", "Contains no invented or unsupported claims", "zero_at_target", 4],
    ["del_requested_sections", "Delivers the requested structure", "count_at_least", 3],
  ] as const;
  let sortOrder = 0;
  return [
    ...prompt.map(([key, label, kind]) => ({
      key,
      label,
      description: `${label} (pre-fix recording).`,
      kind: kind as RubricField["kind"],
      target: 1,
      weight: 1,
      dimension: "prompt" as const,
      sourceRef: null,
      sortOrder: sortOrder++,
    })),
    ...output.map(([key, label, kind, target]) => ({
      key,
      label,
      description: `${label} (pre-fix recording).`,
      kind: kind as RubricField["kind"],
      target,
      weight: 1,
      dimension: "output" as const,
      sourceRef: "This case's brief",
      sortOrder: sortOrder++,
    })),
  ];
}

function conversationConfiguration(materials: QuestionConfigurationDocument["materials"]): QuestionConfigurationDocument {
  const document = defaultConfigurationFor("conversation");
  if (!document) throw new Error("A Conversation needs a default configuration.");
  return { ...document, guardrails: { ...DEFAULT_GUARDRAIL_POLICY }, materials };
}

async function createConversation(
  organizationId: number,
  functionId: number,
  key: string,
  title: string,
  fields: RubricField[],
  configuration: QuestionConfigurationDocument,
): Promise<void> {
  await createQuestion(organizationId, {
    key,
    functionId,
    title,
    type: "conversation",
    statement: `The ${title} probe statement, long enough to save.`,
    desiredAnswer: "",
    timeLimitSeconds: 900,
    nRuns: 1,
    dimensionWeights: { output: 45, prompt: 45, token_efficiency: 10 },
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: true },
    fields,
    configuration,
  });
}

async function main(): Promise<void> {
  console.log("Grandfather/reseed policy for Conversation Questions (#289)\n");
  process.env.OPERATOR_CONSOLE_ENABLED = "true";
  process.env.OBJECT_STORAGE = "memory";
  delete process.env.FILE_CAPABILITIES_ENABLED;
  resetObjectStorageForTests();

  const { databaseName } = await resetTestDatabase();
  console.log(`Reseed test against database "${databaseName}"\n`);
  await runMigrations();

  const [organization] = await getDb()
    .insert(organizations)
    .values({
      slug: "reseed-conversation-test",
      name: "Reseed Conversation Test",
      createdAt: new Date().toISOString(),
    })
    .returning();
  const organizationId = organization.id;
  const functionId = await insertFunction(organizationId, "business", "Business", 1);

  const legacyText = "Legacy inline case notes kept byte-for-byte.";
  await createConversation(
    organizationId,
    functionId,
    LEGACY_KEY,
    "Legacy instrument probe",
    legacyInstrumentFields(),
    conversationConfiguration([
      {
        id: "material-1",
        kind: "text",
        title: "Case notes",
        text: legacyText,
        disclosure: { shownToExaminee: true, downloadable: true, inAgentContext: true },
      },
    ]),
  );
  await createConversation(
    organizationId,
    functionId,
    NO_DELIVERABLE_KEY,
    "Fixed five without a Deliverable probe",
    fixedConversationFields(),
    conversationConfiguration([]),
  );
  const migratedFields = fixedConversationFields().map((field, index) =>
    index === 0 ? { ...field, guidance: "Point at the audience when the brief is read." } : field,
  );
  migratedFields.push({
    key: "del_delivers_brief",
    label: "Delivers the brief",
    description: "The submission delivers the requested brief.",
    kind: "boolean",
    target: 1,
    weight: 1,
    dimension: "output",
    sourceRef: "This case's brief",
    guidance: null,
    sortOrder: migratedFields.length,
  });
  await createConversation(
    organizationId,
    functionId,
    MIGRATED_KEY,
    "Already migrated probe",
    migratedFields,
    conversationConfiguration([]),
  );

  console.log("The grandfather policy keeps stored versions readable");
  const legacyAtV1 = await getQuestionAtConfigurationVersion(organizationId, LEGACY_KEY, 1);
  assert(legacyAtV1 !== null, "the legacy Question's pinned version 1 still resolves");
  equal(
    legacyAtV1?.fields.map((field) => field.key).slice(0, 3),
    ["conv_goal_before_work", "conv_audience", "conv_format"],
    "a stored version keeps the pre-fix prompt rows it was saved with",
  );
  equal(legacyAtV1?.fields.length, 12, "the legacy instrument's 12 rows are grandfathered on version 1");
  equal(legacyAtV1?.materials[0]?.kind, "text", "the pinned version keeps its inline text Material");
  equal(legacyAtV1?.materials[0]?.text, legacyText, "the pinned version keeps the legacy body byte-for-byte");

  console.log("\nA dry run reports the work without writing a version");
  const dryRun = await reseedConversationRubrics(organizationId, { dryRun: true });
  equal(dryRun.changed, 2, "the dry run sees the two Questions that need the fixed model");
  assert(
    dryRun.entries.find((entry) => entry.key === LEGACY_KEY)?.addedDeliverable === false,
    "the legacy Question keeps its authored Deliverable rows instead of gaining a demo one",
  );
  equal(
    (await getQuestionByKey(organizationId, LEGACY_KEY))?.configurationVersion,
    1,
    "the dry run writes no configuration version",
  );

  console.log("\nThe reseed applies the fixed model and the Material conversion");
  const summary = await reseedConversationRubrics(organizationId);
  equal(summary.changed, 2, "the reseed converts the two Questions that need it");
  for (const line of formatReseedSummary(summary)) console.log(`    ${line}`);

  const legacy = await getQuestionByKey(organizationId, LEGACY_KEY);
  if (!legacy) throw new Error("The legacy Question disappeared.");
  equal(
    legacy.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the reseeded Question carries exactly the five fixed Conversation rubrics",
  );
  assert(
    legacy.fields.filter((field) => field.dimension === "output").length >= 1,
    "the reseeded Question still has at least one Deliverable field",
  );
  equal(legacy.configurationVersion, 2, "the reseed wrote one new configuration version");
  equal(legacy.materials[0]?.kind, "file", "the legacy inline text Material converted into a file Material");
  const convertedAsset = legacy.materialAssets.find((asset) => asset.id === legacy.materials[0]?.assetId);
  equal(convertedAsset?.extractedText, legacyText, "the converted Asset stores the same content as the legacy body");
  equal(
    legacy.materials[0]?.title,
    "Case notes",
    "the converted Material keeps its title, so its identifier is unchanged",
  );
  const legacyAtV2 = await getQuestionAtConfigurationVersion(organizationId, LEGACY_KEY, 2);
  equal(
    legacyAtV2?.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the new version is the one a Session would pin after the reseed",
  );
  const legacyVersions = await listQuestionConfigurations(organizationId, legacy.id);
  equal(legacyVersions.length, 2, "the historical version and the reseeded version both exist");
  assert(
    legacyVersions.find((version) => version.version === 1)?.snapshot.shell.fields.some(
      (field) => field.key === "conv_audience",
    ) === true,
    "the historical version snapshot still holds the pre-fix rows",
  );

  const noDeliverable = await getQuestionByKey(organizationId, NO_DELIVERABLE_KEY);
  if (!noDeliverable) throw new Error("The no-Deliverable Question disappeared.");
  equal(
    noDeliverable.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "a fixed-five Question with no Deliverable stays on the fixed five",
  );
  equal(
    noDeliverable.fields.filter((field) => field.dimension === "output").map((field) => field.key),
    ["del_delivers_response"],
    "the reseed authors one demo Deliverable row so the Question can become Ready (#284)",
  );
  assert(
    summary.entries.find((entry) => entry.key === NO_DELIVERABLE_KEY)?.addedDeliverable === true,
    "the summary reports the added Deliverable row",
  );

  const migrated = await getQuestionByKey(organizationId, MIGRATED_KEY);
  if (!migrated) throw new Error("The already-migrated Question disappeared.");
  equal(migrated.configurationVersion, 1, "an already-migrated Question is left untouched");
  equal(
    migrated.fields.find((field) => field.key === fixedConversationFields()[0].key)?.guidance,
    "Point at the audience when the brief is read.",
    "the reseed preserves a Question's authored per-rubric guidance",
  );

  console.log("\nThe reseeded bank is uniform and the reseed is idempotent");
  for (const question of [legacy, noDeliverable, migrated]) {
    const current = await getQuestionByKey(organizationId, question.key);
    equal(
      current?.fields.filter((field) => field.dimension === "prompt").map((field) => field.key),
      [...FIXED_CONVERSATION_KEYS],
      `${question.key} carries exactly five Conversation rubrics`,
    );
    assert(
      (current?.fields.filter((field) => field.dimension === "output").length ?? 0) >= 1,
      `${question.key} has at least one authored Deliverable field`,
    );
  }
  const versionsBefore = (await listQuestionConfigurations(organizationId, legacy.id)).length;
  const secondRun = await reseedConversationRubrics(organizationId);
  equal(secondRun.changed, 0, "a second reseed reports zero changes");
  equal(
    (await listQuestionConfigurations(organizationId, legacy.id)).length,
    versionsBefore,
    "a second reseed writes no additional configuration version",
  );

  await closeDb();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(`\n✗ ${error instanceof Error ? (error.stack ?? error.message) : error}`);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
