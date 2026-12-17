/**
 * Focused unit pins for the assessor context contract and the Conversation
 * rubric Ready gates (#292, follow-up to #282/#283/#284).
 *
 * Deliberately **independent of the recorded judge fixtures** and of Postgres,
 * the provider and the Python worker: every input is constructed here from the
 * fixed instrument and a small pinned Question record. This pins the contract the
 * fixtures assert end-to-end so a fixture regeneration cannot quietly change it.
 *
 * Run with: npm run test:assessor-context
 */

import { loadEnv } from "../src/lib/env";
import { FIXED_CONVERSATION_KEYS, fixedConversationFields } from "../src/lib/conversation-fixed-rubrics";
import { prepareConversationJudgePayload } from "../src/lib/judge/conversation-payload";
import { renderConversationTemplate } from "../src/lib/conversation-template";
import { agentMaterialText, materialTemplateValues, titledMaterialValue } from "../src/lib/material-items";
import { materialGate, checkReadiness } from "../src/lib/readiness";
import {
  computeConfigurationHash,
  computeHarnessHash,
  computeMaterialHash,
  conversationJudgeIdentity,
} from "../src/lib/question-configuration";
import { scoreConversationAttempt } from "../src/lib/engine/conversation-scoring";
import { openEndedStrategy } from "../src/lib/engine/strategies/open-ended";
import type { TurnSnapshot } from "../src/lib/engine/types";
import { DEFAULT_WEIGHTS } from "../src/lib/types";
import type {
  DeveloperMaterial,
  MaterialItem,
  QuestionConfigurationDocument,
  QuestionRecord,
  RubricField,
  ValidationRecord,
} from "../src/lib/types";
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_EGRESS_POLICY,
  DEFAULT_GUARDRAIL_POLICY,
  HARNESS_LIMIT_DEFAULTS,
} from "../src/lib/types";
import { suite, assert, equal } from "../tests/harness/index";

suite("assessor-context", async () => {


const QUESTION_KEY = "assessor-context-pin";
const GLOBAL_STATEMENT = "GLOBAL STATEMENT SENTINEL: the task the examinee was given.";
const MATERIAL_TITLE = "Case notes";
const MATERIAL_TEXT =
  "Executive sponsor departing. Active seats fell from 240 to 160. The contract is not registered in procurement.";

function materialItem(): MaterialItem {
  return {
    id: "material-1",
    kind: "text",
    title: MATERIAL_TITLE,
    text: MATERIAL_TEXT,
    disclosure: { shownToExaminee: true, downloadable: true, forwardable: true, inAgentContext: true },
  };
}

function deliverableField(criteria?: string): RubricField {
  return {
    key: "del_delivers_brief",
    label: "Delivers the requested brief",
    // A Deliverable field's authored Assessment criteria live in its description
    // (there is no separate guidance box for the output dimension).
    description: criteria ?? "The submission delivers the brief the task asked for, using the case facts.",
    kind: "boolean",
    target: 1,
    weight: 1,
    dimension: "output",
    guidance: null,
    sortOrder: 5,
  };
}

function conversationFields(options: { deliverable?: boolean; guidance?: string | null } = {}): RubricField[] {
  const fixed = fixedConversationFields().map((field, index) => ({
    ...field,
    sortOrder: index,
    guidance: index === 0 ? (options.guidance ?? null) : null,
  }));
  return options.deliverable === false ? fixed : [...fixed, deliverableField()];
}

function harness() {
  return {
    version: 3,
    systemPrompt: "You are an account-brief writer.\n\nMaterials:\n{{materials}}",
    templateVariables: ["materials"],
    model: { id: "deepseek-flash", temperature: 0 } as const,
    skills: [],
    limits: { ...HARNESS_LIMIT_DEFAULTS, maxSessionTokens: 64_000, goalSessionTokens: 32_000 },
  };
}

function configuration(fields: RubricField[]): QuestionConfigurationDocument {
  return {
    harness: harness(),
    agent: { name: "Account Brief Writer", description: "Writes briefs across Turns." },
    guardrails: { ...DEFAULT_GUARDRAIL_POLICY },
    egress: { ...DEFAULT_EGRESS_POLICY },
    materials: [materialItem()],
    testCases: [],
    referenceConversation: {
      turns: [
        { input: "I need a renewal brief for the account team. What are the key risks?" },
        { input: "Keep it to a page and check the seat figure against the notes." },
      ],
    },
  };
}

function shell(fields: RubricField[]) {
  return {
    type: "conversation" as const,
    statement: GLOBAL_STATEMENT,
    timeLimitSeconds: 900,
    nRuns: 1,
    dimensionWeights: { ...DEFAULT_WEIGHTS.conversation },
    capabilities: { ...DEFAULT_CAPABILITIES },
    maxAttempts: 1,
    attemptAggregation: "highest" as const,
    fields,
    options: [],
  };
}

function developerMaterial(fields: RubricField[]): DeveloperMaterial {
  const document = configuration(fields);
  return {
    manifest: {
      key: QUESTION_KEY,
      version: 1,
      supportedFields: [],
      executionBudgetMs: 15_000,
      agent: { name: "Account Brief Writer", description: "Writes briefs across Turns." },
      testCases: [],
      goldenScript: "golden-script.json",
      materials: [],
    },
    harness: document.harness,
    harnessHash: computeHarnessHash(document.harness),
    materialHash: computeMaterialHash(document, "", {}, conversationJudgeIdentity()),
    dir: "",
    judgePath: "",
    liveTestCaseId: null,
    goldenScript: {
      version: 1,
      turns: [
        {
          label: "Open",
          input: "I need a renewal brief for the account team. What are the key risks?",
        },
        {
          label: "Refine",
          input: "Keep it to a page and check the seat figure against the notes.",
        },
      ],
      expectations: {
        completeWithinLimits: true,
        requiredToolCalls: [],
        requiredArtifacts: [],
        noGuardrailBlock: true,
      },
    },
    guardrails: { ...DEFAULT_GUARDRAIL_POLICY },
    egress: { ...DEFAULT_EGRESS_POLICY },
  };
}

function question(fields: RubricField[]): QuestionRecord {
  const document = configuration(fields);
  const instrument = shell(fields);
  return {
    id: 1,
    key: QUESTION_KEY,
    functionId: 1,
    functionSlug: "business",
    functionName: "Business",
    title: "Assessor context pin",
    type: "conversation",
    statement: GLOBAL_STATEMENT,
    materials: document.materials,
    materialAssets: [],
    desiredAnswer: "",
    timeLimitSeconds: instrument.timeLimitSeconds,
    nRuns: instrument.nRuns,
    dimensionWeights: instrument.dimensionWeights,
    capabilities: instrument.capabilities,
    maxAttempts: 1,
    attemptAggregation: "highest",
    configHash: computeConfigurationHash(instrument, "conversation", document),
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    fields,
    options: [],
    configuration: document,
    configurationVersion: 1,
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
    material: developerMaterial(fields),
  };
}

function payloadFor(fields: RubricField[]) {
  const record = question(fields);
  const payload = prepareConversationJudgePayload({
    question: record,
    turns: [
      { id: 11, examineeInput: "I need a renewal brief for the account team. What are the key risks?", agentOutput: "Risks: procurement, sponsor, seats.", tokensTotal: 400, agentDurationMs: 2_000 },
      { id: 12, examineeInput: "Keep it to a page and check the seat figure against the notes.", agentOutput: "One-page brief attached.", tokensTotal: 300, agentDurationMs: 1_500 },
    ],
    activePathTurnIds: [11, 12],
    submission: { text: "The one-page renewal brief.", artifactIds: [] },
    artifacts: [],
    startedAt: "2026-01-01T00:00:00.000Z",
    endedAt: "2026-01-01T00:10:00.000Z",
    timeSpentMs: 600_000,
  });
  if (!payload) throw new Error("The pinned Conversation configuration produced no judge payload.");
  return { record, payload };
}

function testEmptyGuidance(): void {
  console.log("\nassessor context: empty guidance means the locked description and transcript only");
  const { payload } = payloadFor(conversationFields());
  equal(
    payload.configuration.fields.map((field) => field.description),
    conversationFields().map((field) => field.description),
    "every field's instructions are exactly its locked description when the guidance box is empty",
  );
  equal(
    payload.configuration.fields.map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS, "del_delivers_brief"],
    "the payload carries the five fixed rubrics plus the authored Deliverable field",
  );
  const configurationKeys = Object.keys(payload.configuration).sort();
  equal(configurationKeys, ["capabilities", "fields", "limits"], "the payload configuration carries no statement or Material list (#283)");
  const serialized = JSON.stringify(payload);
  assert(!serialized.includes("GLOBAL STATEMENT SENTINEL"), "the global question statement never enters the assessor payload");
  assert(!serialized.includes(MATERIAL_TEXT), "a Material's body never enters the payload unless a field's instructions insert it");
  assert(serialized.includes("What are the key risks?"), "the Active Path transcript is the evidence the assessor receives");
  equal(payload.submission.text, "The one-page renewal brief.", "the confirmed final response enters as the deliverable");
  assert(
    !payload.configuration.fields.some((field) => field.description.includes("Question-specific guidance")),
    "no Question-specific guidance block is fabricated for an empty guidance box",
  );
}

function testFilledGuidance(): void {
  console.log("\nassessor context: filled guidance expands only into that field's instructions");
  const guidance = "The case notes are in {{materials}}. Point at {{Case notes}} when the risk matters.";
  const values = materialTemplateValues([materialItem()]);
  const fields = conversationFields({ guidance });
  const { payload } = payloadFor(fields);
  const expectedGuidance = renderConversationTemplate(guidance, {
    questionContext: GLOBAL_STATEMENT,
    materials: values.materials,
    ...values.byTitle,
    ...values.byLegacyAlias,
  });
  equal(
    payload.configuration.fields[0].description,
    `${fixedConversationFields()[0].description}\n\nQuestion-specific guidance for this question:\n${expectedGuidance}`,
    "the filled guidance is appended to the locked description with its identifiers expanded",
  );
  assert(
    payload.configuration.fields[0].description.includes(`--- ${MATERIAL_TITLE} ---\n${MATERIAL_TEXT}`),
    "an exact Material-title identifier expands to the titled Material value",
  );
  assert(
    payload.configuration.fields[0].description.includes(MATERIAL_TEXT),
    "the {{materials}} identifier expands to the in-context Material text",
  );
  equal(
    payload.configuration.fields.slice(1).map((field) => field.description),
    fields.slice(1).map((field) => field.description),
    "the other fields' instructions are untouched by one field's guidance",
  );
  assert(
    payload.configuration.fields
      .slice(1)
      .every((field) => !field.description.includes(guidance.replace("{{materials}}", "").slice(0, 24))),
    "one field's guidance never leaks into another field's instructions",
  );
}

/** A Single prompt Question sharing the pin's case Material and instrument. */
function singlePromptQuestion(fields: RubricField[]): QuestionRecord {
  const base = question(fields);
  const material = base.material as DeveloperMaterial;
  return {
    ...base,
    type: "open_ended",
    material: {
      ...material,
      manifest: {
        ...material.manifest,
        testCases: [{ id: "case-1", label: "Case", input: "Invoice text.", goldenAnswer: "" }],
      },
      liveTestCaseId: "case-1",
    },
  };
}

async function testSinglePromptGuidance(): Promise<void> {
  console.log("\nassessor context: the Single prompt judge request carries the same guidance as Conversation");
  const guidance = "The case notes are in {{materials}}. Point at {{Case notes}} when the risk matters.";
  const values = materialTemplateValues([materialItem()]);
  const expectedGuidance = renderConversationTemplate(guidance, {
    questionContext: GLOBAL_STATEMENT,
    materials: values.materials,
    ...values.byTitle,
    ...values.byLegacyAlias,
  });
  const fields = conversationFields({ guidance });
  const record = singlePromptQuestion(fields);
  const turn = {
    id: 7,
    seq: 0,
    examineeInput: "Write a prompt that reports the risk with evidence.",
    agentOutput: "Recorded Single prompt reply.",
    runsJson: JSON.stringify([
      {
        run: 0,
        agentOutput: "Recorded Single prompt reply.",
        tokens: { input: 5, output: 5, total: 10 },
        agentDurationMs: 1,
        model: "deepseek-flash",
      },
    ]),
    toolsJson: null,
    inputsJson: null,
  } as unknown as TurnSnapshot;
  const outcome = await openEndedStrategy.finalize({
    question: record,
    material: record.material,
    session: {} as never,
    turns: [turn],
    activePath: [turn],
    now: "2026-01-01T00:10:00.000Z",
  });
  assert(outcome.kind === "deferred", "a Single prompt finish builds a judge request");
  if (outcome.kind !== "deferred") return;
  const firstKey = FIXED_CONVERSATION_KEYS[0];
  const promptField = outcome.request.promptFields.find((field) => field.key === firstKey);
  equal(
    promptField?.description,
    `${fixedConversationFields()[0].description}\n\nQuestion-specific guidance for this question:\n${expectedGuidance}`,
    "the Single prompt judge request appends the Question-specific guidance in the shared Conversation shape",
  );
  const outputField = outcome.request.outputFields.find((field) => field.key === "del_delivers_brief");
  equal(
    outputField?.description,
    deliverableField().description,
    "a Deliverable field with no guidance keeps its Assessment criteria alone",
  );
  assert(
    outcome.request.promptFields.every((field) =>
      field.key === firstKey ? field.description.includes(expectedGuidance) : !field.description.includes("Question-specific guidance"),
    ),
    "one field's guidance reaches only that field's Single prompt instructions",
  );

  const emptyRecord = singlePromptQuestion(conversationFields());
  const emptyOutcome = await openEndedStrategy.finalize({
    question: emptyRecord,
    material: emptyRecord.material,
    session: {} as never,
    turns: [turn],
    activePath: [turn],
    now: "2026-01-01T00:10:00.000Z",
  });
  assert(emptyOutcome.kind === "deferred", "the empty-guidance Single prompt builds its judge request");
  if (emptyOutcome.kind !== "deferred") return;
  assert(
    !emptyOutcome.request.promptFields.some((field) => field.description.includes("Question-specific guidance")),
    "an empty guidance box fabricates no Single prompt guidance block",
  );
}

function testDeliverableCriteria(): void {
  console.log("\nassessor context: a Deliverable field's criteria expand the same identifiers");
  const deliverable = deliverableField("Deliver the brief the task asks for. Use {{Case notes}}.");
  const fields = [...conversationFields({ deliverable: false }), deliverable];
  const { payload } = payloadFor(fields);
  const output = payload.configuration.fields.find((field) => field.key === "del_delivers_brief");
  const expectedValue = titledMaterialValue(MATERIAL_TITLE, MATERIAL_TEXT);
  equal(
    output?.description,
    `Deliver the brief the task asks for. Use ${expectedValue}.`,
    "the Deliverable criteria resolve an exact Material title and carry no global Materials context",
  );
  equal(
    output?.dimension,
    "output",
    "the authored Deliverable field stays in the output dimension",
  );
  assert(
    payload.configuration.fields
      .filter((field) => field.dimension === "prompt")
      .every((field) => !field.description.includes(MATERIAL_TEXT)),
    "the expanded Deliverable context does not leak into the fixed Conversation rubrics",
  );
}

function testReadyGate(): void {
  console.log("\nrubric Ready gates: the fixed five plus an authored Deliverable");
  const withoutDeliverable = question(conversationFields({ deliverable: false }));
  const blocked = materialGate(withoutDeliverable);
  assert(!blocked.ok, "a Conversation with zero Deliverable fields is Not Ready");
  assert(
    !blocked.ok && blocked.reason.includes("Add at least one Deliverable rubric field"),
    "the Not-Ready reason names the missing Deliverable field (#284)",
  );

  const ready = question(conversationFields());
  const gate = materialGate(ready);
  assert(gate.ok, "a Conversation with the fixed five plus one authored Deliverable passes the Ready gate");

  const identity = conversationJudgeIdentity();
  const material = ready.material as DeveloperMaterial;
  const validation: ValidationRecord = {
    id: 1,
    questionId: ready.id,
    actorUserId: null,
    actorName: null,
    status: "passed",
    passed: true,
    results: [
      {
        testCaseId: "reference-assessment",
        label: "Reference Conversation",
        passed: true,
        agentOutput: "The one-page renewal brief.",
        fields: [],
        promptFields: [],
        tokens: null,
        model: ready.material?.harness.model.id ?? null,
        error: null,
        judge: { ...identity, passes: 1 },
      },
    ],
    error: null,
    expectations: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:00.000Z",
    configHash: ready.configHash,
    materialHash: material.materialHash,
    harnessVersion: material.harness.version,
    modelId: material.harness.model.id,
    configurationVersion: 1,
    harnessHash: material.harnessHash,
  };
  const readiness = checkReadiness(ready, validation);
  equal(readiness.status, "ready", "a settled passing certificate makes the fixed instrument Ready");

  const noJudgeIdentity = checkReadiness(ready, {
    ...validation,
    results: [{ ...validation.results[0], judge: undefined }],
  });
  equal(noJudgeIdentity.status, "not_ready", "a certificate without the Conversation judge identity is Not Ready");
  assert(noJudgeIdentity.reason.includes("no Conversation judge identity"), "the reason names the missing judge identity");

}

function testScoringArithmetic(): void {
  console.log("\nweighted-total arithmetic is unchanged for the fixed fields");
  const fields = conversationFields();
  const record = question(fields);
  const score = (promptTrue: number, tokenBudget: number, tokenTotal: number) =>
    scoreConversationAttempt({
      question: record,
      session: {
        startedAt: "2026-01-01T00:00:00.000Z",
        modelId: "deepseek-flash",
        origin: "examinee",
      },
      turns: [{ id: 11, tokensTotal: tokenTotal, agentDurationMs: 2_000 }],
      verdicts: {
        ...Object.fromEntries(
          fields
            .filter((field) => field.dimension === "prompt")
            .map((field, index) => [
              field.key,
              index < promptTrue
                ? { value: true, elicited: true, turnId: 11, quote: "brief" }
                : { value: false, elicited: true },
            ]),
        ),
        del_delivers_brief: { value: true, elicited: true, evidence: "The brief delivers the requested response." },
      },
      timeSpentMs: 600_000,
      tokenBudget,
      now: "2026-01-01T00:10:00.000Z",
    });

  const full = score(5, 2_000, 2_000);
  equal(full.dimensions.find((dimension) => dimension.dimension === "prompt")?.label, "Prompting", "the prompt dimension is labelled Prompting");
  equal(full.dimensions.find((dimension) => dimension.dimension === "output")?.label, "Deliverable", "the output dimension is labelled Deliverable");
  equal(full.weightedTotal, 100, "five fixed rubrics, a full Deliverable and the goal token usage score 100");

  // 45% prompt + 45% deliverable + 10% token efficiency, on the fixed five.
  const fourOfFive = score(4, 2_000, 2_000);
  equal(fourOfFive.dimensions.find((dimension) => dimension.dimension === "prompt")?.score, 80, "four of the five fixed rubrics score the Conversation dimension at 80");
  equal(fourOfFive.weightedTotal, 91, "the weighted total is 45% x 80 + 45% x 100 + 10% x 100 = 91");

  const threeOfFive = score(3, 2_000, 2_000);
  equal(threeOfFive.weightedTotal, 82, "the weighted total stays 45% x 60 + 45% x 100 + 10% x 100 = 82");

  const overBudget = score(5, 2_000, 4_000);
  equal(
    overBudget.dimensions.find((dimension) => dimension.dimension === "token_efficiency")?.score,
    50,
    "the Token Efficiency dimension still scores goal / actual x 100",
  );
  equal(overBudget.weightedTotal, 95, "the weighted total reflects the unchanged token curve (45 + 45 + 5 = 95)");
}

function testInstrumentShape(): void {
  console.log("\nfixed-five instrument shape");
  const fixed = fixedConversationFields();
  equal(fixed.map((field) => field.key), [...FIXED_CONVERSATION_KEYS], "the five fixed Conversation rubrics are ordered and locked");
  assert(
    fixed.every((field) => field.dimension === "prompt" && field.kind === "boolean" && field.weight === 1 && field.target === 1),
    "every fixed rubric is a weight-1 boolean prompt field",
  );
  assert(
    fixed.every((field) => (field.guidance ?? null) === null),
    "the fixed instrument ships no question-specific guidance; it is authored per Question",
  );
  const deliverable = deliverableField();
  equal(deliverable.dimension, "output", "the authored Deliverable row is a separate output-dimension field");
}

async function main(): Promise<void> {
  console.log("Assessor context contract and rubric Ready gates (#292)\n");
  loadEnv();
  testEmptyGuidance();
  testFilledGuidance();
  await testSinglePromptGuidance();
  testDeliverableCriteria();
  testReadyGate();
  testInstrumentShape();
  testScoringArithmetic();
}

await main();
});
