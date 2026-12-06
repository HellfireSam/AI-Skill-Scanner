/**
 * Seed-material contract for the expanded question bank (tickets #68, #69).
 *
 * Proves two things without Postgres, a provider key or a browser:
 *
 * - a Conversation seed manifest can declare ordered Material Items with their
 *   own Disclosure, and the migration turns them into the database configuration
 *   with the examinee-only item kept out of the Agent Under Test's context;
 * - a Conversation Question can ship its own instrument catalogue
 *   (`questions/<key>/rubric.json`) and the seed resolves it, falling back to the
 *   committed default catalogue when it has none.
 *
 * Run with: npm run test:question-bank
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function harness(systemPrompt: string) {
  return {
    version: 1,
    systemPrompt,
    templateVariables: ["materials"],
    model: { id: "deepseek-flash", temperature: 0.2, maxTokens: 800, reasoningEffort: "low" },
    skills: [],
    limits: { maxTurns: 6, maxSessionTokens: 8000, maxOutputChars: 4000 },
  };
}

function goldenScript() {
  return {
    version: 1,
    turns: [{ label: "Open", input: "What should we do first?" }],
    expectations: {
      completeWithinLimits: true,
      requiredToolCalls: [],
      requiredArtifacts: [],
      submission: "A short, verified recommendation.",
      noGuardrailBlock: true,
    },
  };
}

function manifest(key: string, extra: Record<string, unknown>): unknown {
  return {
    key,
    version: 1,
    supportedFields: [],
    tokenBudget: 8000,
    executionBudgetMs: 30000,
    agent: { name: "Test Agent", description: "Seeded bank fixture." },
    testCases: [{ id: "case-1", label: "Case", inputFile: "cases/source.md" }],
    goldenScript: "golden-script.json",
    ...extra,
  };
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-question-bank-"));
process.env.PFE_QUESTIONS_DIR = root;

function seedDir(
  key: string,
  options: { materials?: unknown; rubric?: unknown },
): void {
  const dir = path.join(root, key);
  fs.mkdirSync(path.join(dir, "cases"), { recursive: true });
  fs.writeFileSync(path.join(dir, "cases", "source.md"), `Source of truth for ${key}.\n`);
  fs.writeFileSync(path.join(dir, "cases", "brief.md"), `Working brief for ${key}.\n`);
  fs.writeFileSync(path.join(dir, "cases", "internal.md"), `CONFIDENTIAL internal note for ${key}.\n`);
  writeJson(path.join(dir, "manifest.json"), manifest(key, options.materials ? { materials: options.materials } : {}));
  writeJson(path.join(dir, "harness.json"), harness("You help. Here are the documents:\n{{materials}}"));
  writeJson(path.join(dir, "golden-script.json"), goldenScript());
  if (options.rubric) writeJson(path.join(dir, "rubric.json"), options.rubric);
}

const multiDisclosure = [
  {
    id: "material-1",
    title: "Working brief",
    file: "cases/brief.md",
    disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: true },
  },
  {
    id: "material-2",
    title: "Internal note",
    file: "cases/internal.md",
    disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: false },
  },
];

const customRubric = {
  instrumentVersion: "question-bank-test@0.1",
  dimensionWeights: { output: 40, prompt: 40, token_efficiency: 10, time_spent: 5, execution_time: 5 },
  fields: [
    {
      key: "bank_test_field",
      label: "Test field",
      description: "A test decision rule.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      elicitation: "required",
      sourceRef: "case-specific",
      sortOrder: 10,
    },
    {
      key: "bank_optional_field",
      label: "Optional field",
      description: "An opt-in decision rule.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "output",
      elicitation: "conditional",
      sourceRef: "case-specific",
      sortOrder: 20,
    },
  ],
};

seedDir("conv-multi", { materials: multiDisclosure, rubric: customRubric });
seedDir("conv-legacy", {});
seedDir("conv-bad-disclosure", {
  materials: [
    {
      id: "material-1",
      title: "Hidden",
      file: "cases/brief.md",
      disclosure: { shownToExaminee: false, downloadable: false, inAgentContext: false },
    },
  ],
});
seedDir("conv-missing-file", {
  materials: [
    { id: "material-1", title: "Missing", file: "cases/nope.md", disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: true } },
  ],
});
seedDir("conv-traversal", {
  materials: [
    { id: "material-1", title: "Escape", file: "../escape.md", disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: true } },
  ],
});
seedDir("conv-empty-list", { materials: [] });
seedDir("conv-bad-id", {
  materials: [
    { id: "material-1", title: "A", file: "cases/brief.md", disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: true } },
    { id: "material-1", title: "B", file: "cases/internal.md", disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: true } },
  ],
});

async function main(): Promise<void> {
  console.log("Multi-item Conversation Materials (#68)");
  const { loadDeveloperMaterial } = await import("../src/lib/developer-material");
  const { configurationFromDeveloperMaterial } = await import("../src/lib/configuration-service");
  const { materialItemsFromDeveloperItems } = await import("../src/lib/material-items");

  const multi = loadDeveloperMaterial("conv-multi");
  assert(multi.material !== null && multi.error === null, "a manifest with ordered materials loads");
  const items = multi.material?.manifest.materials ?? [];
  assert(items.length === 2, "the manifest exposes two ordered Material Items");
  assert(items[1]?.disclosure.inAgentContext === false, "the second item is declared examinee-only");
  assert(items[0]?.text.includes("Working brief"), "the item body is read from its case file");

  const migrated = configurationFromDeveloperMaterial(
    { type: "conversation", materials: "" },
    multi.material!,
  );
  assert(migrated.materials.length === 2, "migration creates one Material Item per authored entry");
  assert(migrated.materials[0].id === "material-1" && migrated.materials[1].id === "material-2", "authored order is preserved");
  assert(migrated.materials[0].disclosure.inAgentContext === true, "the first item is delivered to the agent");
  assert(migrated.materials[1].disclosure.inAgentContext === false, "the internal note stays out of the agent context");
  assert(migrated.materials[1].title === "Internal note", "titles are carried across");
  const mapped = materialItemsFromDeveloperItems(items);
  assert(
    mapped.length === 2 &&
      mapped[0].id === "material-1" &&
      mapped[1].id === "material-2" &&
      mapped[0].text === items[0].text &&
      mapped[1].text === items[1].text &&
      mapped[1].disclosure.inAgentContext === false,
    "the pure mapping preserves ids, bodies, order and Disclosure",
  );

  const badDisclosure = loadDeveloperMaterial("conv-bad-disclosure");
  assert(
    badDisclosure.material === null && /no Disclosure channel/.test(badDisclosure.error ?? ""),
    "an item with no Disclosure channel fails loudly",
  );
  const badIds = loadDeveloperMaterial("conv-bad-id");
  assert(
    badIds.material === null && /duplicated/.test(badIds.error ?? ""),
    "duplicate Material Item ids fail loudly",
  );
  const missingFile = loadDeveloperMaterial("conv-missing-file");
  assert(
    missingFile.material === null && /missing materials\[0\]\.file/.test(missingFile.error ?? ""),
    "a missing Material Item file fails loudly",
  );
  const traversal = loadDeveloperMaterial("conv-traversal");
  assert(
    traversal.material === null && /must stay inside the Question directory/.test(traversal.error ?? ""),
    "a Material Item file cannot escape the Question directory",
  );
  const emptyList = loadDeveloperMaterial("conv-empty-list");
  assert(
    emptyList.material === null && /non-empty array/.test(emptyList.error ?? ""),
    "an empty materials list is rejected rather than silently ignored",
  );
  let nonConversationRejected = false;
  try {
    configurationFromDeveloperMaterial({ type: "open_ended", materials: "" }, multi.material!);
  } catch (error) {
    nonConversationRejected = /declares Conversation Material Items/.test((error as Error).message);
  }
  assert(nonConversationRejected, "a materials list on an Open-Ended Question is rejected");
  const shellWins = configurationFromDeveloperMaterial(
    { type: "conversation", materials: "Admin-authored shell text" },
    multi.material!,
  );
  assert(
    shellWins.materials.length === 1 && shellWins.materials[0].text === "Admin-authored shell text",
    "an Admin-authored shell overrides the seed materials list",
  );

  const legacy = loadDeveloperMaterial("conv-legacy");
  const legacyMigrated = configurationFromDeveloperMaterial({ type: "conversation", materials: "" }, legacy.material!);
  assert(legacyMigrated.materials.length === 1, "a manifest without a materials list keeps the legacy single text item");
  assert(legacyMigrated.materials[0].title === "Materials", "the legacy item keeps its title and disclosure default");

  console.log("\nPer-Question Conversation instrument (#69)");
  const { loadQuestionRubricCatalogue, loadDefaultConversationRubricCatalogue } = await import(
    "../src/lib/developer-material"
  );
  const { conversationInstrumentDefaults } = await import("../src/lib/conversation-instrument");
  const perQuestion = loadQuestionRubricCatalogue("conv-multi");
  assert(perQuestion.instrumentVersion === "question-bank-test@0.1", "the Question's own rubric.json is selected");
  const defaults = conversationInstrumentDefaults("conv-multi");
  assert(
    defaults.fields.length === 1 && defaults.fields[0].key === "bank_test_field",
    "the enabled instrument is the Question's required field, not the default catalogue",
  );
  assert(defaults.dimensionWeights.output === 40, "the Question's dimension weights are used");
  const fallback = loadQuestionRubricCatalogue("conv-legacy");
  assert(
    fallback.instrumentVersion === loadDefaultConversationRubricCatalogue().instrumentVersion,
    "a Question with no rubric.json falls back to the committed default catalogue",
  );
  assert(
    conversationInstrumentDefaults("conv-legacy").fields.length ===
      loadDefaultConversationRubricCatalogue().fields.filter((field) => field.elicitation === "required").length,
    "the default instrument still resolves the catalogue's required fields",
  );

  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
