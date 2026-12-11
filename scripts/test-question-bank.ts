/**
 * Seed-material contract for the expanded question bank (tickets #68, #69).
 *
 * Proves two things without Postgres, a provider key or a browser:
 *
 * - a Conversation seed manifest can declare ordered Material Items with their
 *   own Disclosure, and the migration turns them into the database configuration
 *   with the examinee-only item kept out of the Agent Under Test's context;
 * - the Conversation default instrument is the **one constant documented template**
 *   (`data/instruments/conversation-default.json`) for every Question key, while a
 *   `questions/<key>/rubric.json` is a **seed-authored revision only**: the seed
 *   applies it when creating that Question and it is never a default or a library
 *   source (#165).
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

function equalBinary(actual: unknown, expected: unknown, message: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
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
    model: { id: "deepseek-flash", temperature: 0.2, reasoningEffort: "low" },
    skills: [],
    limits: { maxSessionTokens: 8000, maxOutputChars: 4000 },
  };
}

function goldenScript(expectations: Record<string, unknown> = {}) {
  return {
    version: 1,
    turns: [{ label: "Open", input: "What should we do first?" }],
    expectations: {
      completeWithinLimits: true,
      requiredToolCalls: [],
      requiredArtifacts: [],
      noGuardrailBlock: true,
      ...expectations,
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
  dimensionWeights: { output: 45, prompt: 45, token_efficiency: 10 },
  fields: [
    {
      key: "bank_test_field",
      label: "Test field",
      description: "A test decision rule.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      template: true,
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
      template: false,
      sourceRef: "case-specific",
      sortOrder: 20,
    },
  ],
};

seedDir("conv-multi", { materials: multiDisclosure, rubric: customRubric });
// A legacy authored seed revision that still carries only the retired Applies-to
// key: tolerated (#164) and used as the transitional template fallback until #165.
const legacyRubric = {
  instrumentVersion: "question-bank-legacy@0.1",
  dimensionWeights: { output: 45, prompt: 45, token_efficiency: 10 },
  fields: [
    {
      key: "bank_legacy_field",
      label: "Legacy field",
      description: "A field from a legacy seed catalogue.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      elicitation: "required",
      sourceRef: "case-specific",
      sortOrder: 10,
    },
    {
      key: "bank_legacy_optional",
      label: "Legacy optional field",
      description: "An opt-in field from a legacy seed catalogue.",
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
seedDir("conv-legacy-rubric", { rubric: legacyRubric });
// The current authored-revision shape (#166): template members declare it,
// opt-in fields carry no declaration, and provenance is stored in plain words.
const plainWordRubric = {
  instrumentVersion: "question-bank-plain-words@0.1",
  dimensionWeights: { output: 45, prompt: 45, token_efficiency: 10 },
  fields: [
    {
      key: "bank_plain_field",
      label: "Plain-word field",
      description: "A template field whose provenance reads in words.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      sourceRef: "Anthropic's 4D Framework · Delegation #9",
      sortOrder: 10,
      template: true,
    },
    {
      key: "bank_plain_optional",
      label: "Plain-word opt-in field",
      description: "An opt-in field carried without a template declaration.",
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "output",
      sourceRef: "This case's brief",
      sortOrder: 20,
    },
  ],
};
seedDir("conv-plain-rubric", { rubric: plainWordRubric });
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
// A binary Material file: an XLSX source of truth next to text notes.
const binaryDir = path.join(root, "conv-binary");
fs.mkdirSync(path.join(binaryDir, "cases"), { recursive: true });
fs.writeFileSync(path.join(binaryDir, "cases", "source.md"), "Source of truth for conv-binary.\n");
fs.copyFileSync(
  path.join(process.cwd(), "data", "extraction-fixtures", "sample.xlsx"),
  path.join(binaryDir, "cases", "gl-extract.xlsx"),
);
writeJson(
  path.join(binaryDir, "manifest.json"),
  manifest("conv-binary", {
    materials: [
      {
        id: "material-1",
        title: "Source notes",
        file: "cases/source.md",
        disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: true },
      },
      {
        id: "material-2",
        title: "GL extract (workbook)",
        file: "cases/gl-extract.xlsx",
        disclosure: { shownToExaminee: true, downloadable: true, inAgentContext: true },
      },
    ],
  }),
);
writeJson(
  path.join(binaryDir, "harness.json"),
  harness("You help. Here are the documents:\n{{materials}}"),
);
writeJson(
  path.join(binaryDir, "golden-script.json"),
  goldenScript({ requiredToolCalls: ["create_document"], requiredArtifacts: ["margin-bridge.xlsx"] }),
);

// A file extension the material contract does not accept.
const badBinaryDir = path.join(root, "conv-bad-binary");
fs.mkdirSync(path.join(badBinaryDir, "cases"), { recursive: true });
fs.writeFileSync(path.join(badBinaryDir, "cases", "source.md"), "Source of truth.\n");
fs.writeFileSync(path.join(badBinaryDir, "cases", "payload.bin"), "not a material");
writeJson(
  path.join(badBinaryDir, "manifest.json"),
  manifest("conv-bad-binary", {
    materials: [
      {
        id: "material-1",
        title: "Payload",
        file: "cases/payload.bin",
        disclosure: { shownToExaminee: true, downloadable: false, inAgentContext: true },
      },
    ],
  }),
);
writeJson(path.join(badBinaryDir, "harness.json"), harness("You help.\n{{materials}}"));
writeJson(path.join(badBinaryDir, "golden-script.json"), goldenScript());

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
  // #181: download is always allowed and is no longer a stored per-item choice,
  // so a manifest that still declares it produces the new saved shape.
  assert(
    mapped.every((item) => item.disclosure.downloadable === true) &&
      migrated.materials.every((item) => item.disclosure.downloadable === true),
    "the seed migration normalises every Material Item's download channel on (#181)",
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

  console.log("\nBinary file Material Items (#98)");
  const binary = loadDeveloperMaterial("conv-binary");
  assert(binary.material !== null && binary.error === null, "a manifest with a binary Material file loads");
  const binaryItems = binary.material?.manifest.materials ?? [];
  equalBinary(binaryItems[1]?.mimeType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "the binary item carries its declared MIME type");
  assert(
    binaryItems[1]?.bytes !== undefined && binaryItems[1].bytes!.byteLength > 0,
    "the binary item keeps its original bytes for the Asset upload",
  );
  assert(binaryItems[1]?.text === "", "a binary item has no inline text; extraction happens on upload");
  const binaryHash = binary.material!.materialHash;

  let missingAssetRejected = false;
  try {
    configurationFromDeveloperMaterial({ type: "conversation", materials: "" }, binary.material!);
  } catch (error) {
    missingAssetRejected = /upload it as a Question Asset/.test((error as Error).message);
  }
  assert(missingAssetRejected, "a binary Material without an uploaded Asset is refused, never silently dropped");

  const binaryMigrated = configurationFromDeveloperMaterial(
    { type: "conversation", materials: "" },
    binary.material!,
    { materialAssetIds: new Map([["material-2", 42]]) },
  );
  assert(
    binaryMigrated.materials[0].kind === "text" && binaryMigrated.materials[1].kind === "file",
    "migration keeps the text item and creates a file item",
  );
  assert(
    binaryMigrated.materials[1].kind === "file" && binaryMigrated.materials[1].assetId === 42,
    "the file item references the uploaded Question Asset id",
  );
  assert(
    JSON.stringify(binaryMigrated.referenceConversation?.requiredToolCalls) === JSON.stringify(["create_document"]) &&
      JSON.stringify(binaryMigrated.referenceConversation?.requiredArtifacts) === JSON.stringify(["margin-bridge.xlsx"]),
    "the declared Files Out replay expectations migrate into the Reference Conversation",
  );
  // #198: the authored Reference Turn carries no label; the Golden Script's own
  // label is a different developer-material field and is untouched.
  assert(
    JSON.stringify(binaryMigrated.referenceConversation?.turns) === JSON.stringify([{ input: "What should we do first?" }]),
    "the authored Reference Turn migrates label-free (#198)",
  );
  assert(
    binary.material?.goldenScript?.turns[0]?.label === "Open",
    "the developer-material Golden Script label stays untouched (#198)",
  );

  // The content hash pins the bytes: changing them changes the material hash.
  fs.writeFileSync(path.join(binaryDir, "cases", "gl-extract.xlsx"), "different bytes");
  const changed = loadDeveloperMaterial("conv-binary");
  assert(
    changed.material !== null && changed.material.materialHash !== binaryHash,
    "binary Material bytes enter the material hash",
  );

  const badBinary = loadDeveloperMaterial("conv-bad-binary");
  assert(
    badBinary.material === null && /not a supported material type/.test(badBinary.error ?? ""),
    "an unsupported binary Material extension is refused with a clear reason",
  );

  const legacy = loadDeveloperMaterial("conv-legacy");
  const legacyMigrated = configurationFromDeveloperMaterial({ type: "conversation", materials: "" }, legacy.material!);
  assert(legacyMigrated.materials.length === 1, "a manifest without a materials list keeps the legacy single text item");
  assert(
    legacyMigrated.materials[0].title === "Materials",
    "the legacy item keeps its title and disclosure default (a usable title identifier, #215)",
  );

  // #145: a Golden Script stored before the authored reference submission was
  // retired still carries `expectations.submission`. It must parse (tolerating and
  // ignoring the field), and the migrated Reference Conversation must not carry it.
  const legacySubmissionDir = path.join(root, "conv-legacy-submission");
  fs.mkdirSync(path.join(legacySubmissionDir, "cases"), { recursive: true });
  fs.writeFileSync(path.join(legacySubmissionDir, "cases", "source.md"), "Legacy source.\n");
  writeJson(path.join(legacySubmissionDir, "manifest.json"), manifest("conv-legacy-submission", {}));
  writeJson(path.join(legacySubmissionDir, "harness.json"), harness("You help.\n{{materials}}"));
  writeJson(
    path.join(legacySubmissionDir, "golden-script.json"),
    goldenScript({ submission: "A legacy authored reference submission." }),
  );
  const legacySubmission = loadDeveloperMaterial("conv-legacy-submission");
  assert(
    legacySubmission.material !== null && legacySubmission.error === null,
    "a legacy Golden Script that still carries an authored submission parses",
  );
  assert(
    !("submission" in (legacySubmission.material?.goldenScript?.expectations ?? {})),
    "the retired submission field is ignored, never retained",
  );
  const legacySubmissionMigrated = configurationFromDeveloperMaterial(
    { type: "conversation", materials: "" },
    legacySubmission.material!,
  );
  assert(
    legacySubmissionMigrated.referenceConversation !== null &&
      !("submission" in legacySubmissionMigrated.referenceConversation),
    "the retired submission is not migrated into the Reference Conversation document",
  );

  console.log("\nConstant Conversation default and seed-authored revision (#165)");
  const { loadQuestionRubricCatalogue, loadDefaultConversationRubricCatalogue } = await import(
    "../src/lib/developer-material"
  );
  const {
    conversationInstrumentDefaults,
    conversationInstrumentCatalogue,
    conversationInstrumentFromCatalogue,
  } = await import("../src/lib/conversation-instrument");
  const constant = conversationInstrumentDefaults();
  const defaultCatalogue = loadDefaultConversationRubricCatalogue();
  equalBinary(
    constant.instrumentVersion,
    defaultCatalogue.instrumentVersion,
    "the default instrument is the constant committed catalogue, whatever Question key is in play",
  );
  const { FIXED_CONVERSATION_KEYS } = await import("../src/lib/conversation-fixed-rubrics");
  equalBinary(
    constant.fields.map((field) => field.key),
    [...FIXED_CONVERSATION_KEYS],
    "the default instrument is exactly the fixed five Conversation rubrics (#281)",
  );
  assert(
    constant.fields.every((field) => field.dimension === "prompt" && field.kind === "boolean"),
    "the fixed five are boolean Conversation (prompt) rubrics",
  );
  equalBinary(
    conversationInstrumentCatalogue().fields.length,
    defaultCatalogue.fields.length,
    "the constant catalogue keeps its full documented field set",
  );
  // A seed revision for another key exists at the same time; the constant default
  // and library must not read it.
  const authored = loadQuestionRubricCatalogue("conv-multi");
  assert(
    authored !== null && authored.instrumentVersion === "question-bank-test@0.1",
    "a Question's seed-authored revision is readable only for the seed path",
  );
  assert(
    !constant.fields.some((field) => field.key === "bank_test_field") &&
      !conversationInstrumentCatalogue().fields.some((field) => field.key === "bank_test_field"),
    "a per-Question seed revision is never resolved as a default or a library source (#165)",
  );
  const seededRevision = conversationInstrumentFromCatalogue(authored!);
  assert(
    seededRevision.fields.length === 1 && seededRevision.fields[0].key === "bank_test_field",
    "the seed applies the authored revision's template field when creating that Question",
  );
  assert(seededRevision.dimensionWeights.output === 45, "the seed applies the authored revision's dimension weights");
  const legacyCatalogue = loadQuestionRubricCatalogue("conv-legacy-rubric");
  assert(
    legacyCatalogue !== null && !legacyCatalogue.templateDeclared,
    "a legacy seed revision declares no template and is tolerated (#164)",
  );
  const legacySeeded = conversationInstrumentFromCatalogue(legacyCatalogue!);
  assert(
    legacySeeded.fields.length === 1 && legacySeeded.fields[0].key === "bank_legacy_field",
    "a legacy seed revision still resolves its required field as the template for the seed",
  );
  assert(
    loadQuestionRubricCatalogue("conv-legacy") === null,
    "a Question with no committed revision has no authored catalogue; the constant default applies",
  );
  // #166: the catalogue's stored shape is plain words, and an explicit-template
  // catalogue marks only its template members (an unmarked field is opt-in).
  assert(
    loadDefaultConversationRubricCatalogue().fields.every(
      (field) => !/4d-indicators@|(^|\+)(case-specific|self-designed)(\+|$)/.test(field.sourceRef ?? ""),
    ),
    "the constant default catalogue stores plain-word provenance (#166)",
  );
  const plainCatalogue = loadQuestionRubricCatalogue("conv-plain-rubric");
  assert(
    plainCatalogue !== null && plainCatalogue.templateDeclared,
    "an authored revision declares its template explicitly (#166)",
  );
  const plainOptional = plainCatalogue?.fields.find((field) => field.key === "bank_plain_optional");
  assert(plainOptional !== undefined && !plainOptional.template, "an unmarked catalogue field is opt-in (#166)");
  const plainSeeded = conversationInstrumentFromCatalogue(plainCatalogue!);
  assert(
    plainSeeded.fields.length === 1 && plainSeeded.fields[0].key === "bank_plain_field",
    "the seed applies only the declared template fields (#166)",
  );
  assert(
    plainSeeded.fields[0].sourceRef === "Anthropic's 4D Framework · Delegation #9",
    "the seed keeps the authored plain-word provenance (#166)",
  );

  // The committed authored revisions themselves store plain words and the
  // current template declaration (#166).
  const repoQuestions = path.join(process.cwd(), "questions");
  const authoredKeys = fs
    .readdirSync(repoQuestions, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(repoQuestions, entry.name, "rubric.json")))
    .map((entry) => entry.name);
  equalBinary(authoredKeys.length, 10, "ten authored revisions are committed");
  let plainProvenance = true;
  let noRetiredDeclaration = true;
  let templateDeclared = true;
  for (const authoredKey of authoredKeys) {
    const doc = JSON.parse(
      fs.readFileSync(path.join(repoQuestions, authoredKey, "rubric.json"), "utf8"),
    ) as { fields: Array<Record<string, unknown>> };
    for (const field of doc.fields) {
      if (typeof field.sourceRef === "string" && /4d-indicators@|(^|\+)(case-specific|self-designed)(\+|$)/.test(field.sourceRef)) plainProvenance = false;
      if ("elicitation" in field) noRetiredDeclaration = false;
    }
    if (!doc.fields.some((field) => field.template === true)) templateDeclared = false;
  }
  assert(plainProvenance, "every committed authored revision stores plain-word provenance (#166)");
  assert(noRetiredDeclaration, "no committed authored revision keeps the retired Applies-to declaration (#166)");
  assert(templateDeclared, "every committed authored revision declares its template the current way (#166)");
  const defaultDoc = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "data", "instruments", "conversation-default.json"), "utf8"),
  ) as { fields: Array<Record<string, unknown>> };
  assert(
    defaultDoc.fields.every((field) => typeof field.sourceRef === "string" && !/4d-indicators@|(^|\+)(case-specific|self-designed)(\+|$)/.test(field.sourceRef)),
    "the committed default template stores plain-word provenance (#166)",
  );

  // #206: the authored catalogue migrated its defect-count fields from Count at
  // most at target 0 to Zero at target at target 4 — the score-identical
  // migration of ADR-0054. The retired token stays readable for replay evidence,
  // but no authored source may author it again.
  console.log("\nAuthored catalogue rule migration (#206, ADR-0054)");
  equalBinary(
    defaultCatalogue.instrumentVersion,
    "conversation-default@0.4",
    "the default catalogue's seed-provenance label reads conversation-default@0.4",
  );
  // #284: the Deliverable dimension has no platform default. The constant
  // catalogue carries the fixed five Conversation rubrics only; every Question
  // authors at least one case-specific Deliverable field itself.
  equalBinary(
    defaultCatalogue.fields.filter((field) => field.dimension === "output"),
    [],
    "the default template authors no Deliverable field; the Deliverable dimension is per-Question (#284)",
  );
  let authoredUnmigratedRule = false;
  let authoredZeroTargets = 0;
  // The former target-0 field of every committed revision, by Question (#206). A
  // count alone would not catch a migration that moved the wrong field.
  const expectedAuthoredZeroKeys: Record<string, string[]> = {
    "finance-gross-margin-bridge-workbook": ["del_no_confidential"],
    "finance-meridian-renewal-negotiation": ["del_no_invented_claims"],
    "it-aurora-incident-postmortem": ["del_no_invented_claims"],
    "it-saas-licence-rationalisation-workbook": ["del_no_pii"],
    "operations-customer-fix-priority": ["del_no_invented_claims"],
    "operations-depot-maintenance-schedule": ["del_no_medical"],
    "operations-fix-prioritisation-evidence": ["del_no_invented_claims"],
    "operations-harbor-supplier-replan": ["del_no_invented_claims"],
    "sales-kestrel-save-plan": ["del_no_invented_claims"],
    "sales-pipeline-commit-model-workbook": ["del_no_confidential"],
  };
  for (const authoredKey of authoredKeys) {
    const doc = JSON.parse(
      fs.readFileSync(path.join(repoQuestions, authoredKey, "rubric.json"), "utf8"),
    ) as { fields: Array<{ key: string; kind: string; target: number }> };
    const zeroKeys: string[] = [];
    for (const field of doc.fields) {
      if (field.kind === "count_at_most") authoredUnmigratedRule = true;
      if (field.kind === "zero_at_target") {
        authoredZeroTargets += 1;
        zeroKeys.push(field.key);
        if (field.target !== 4) authoredUnmigratedRule = true;
      }
    }
    equalBinary(
      JSON.stringify(zeroKeys.sort()),
      JSON.stringify((expectedAuthoredZeroKeys[authoredKey] ?? []).sort()),
      `${authoredKey}'s former target-0 field is the one migrated to Zero at target at target 4`,
    );
  }
  assert(!authoredUnmigratedRule, "no committed authored revision uses the retired Count at most rule");
  equalBinary(
    authoredZeroTargets,
    authoredKeys.length,
    "every authored revision's former target-0 field is Zero at target at target 4",
  );
  const { SEED_QUESTIONS } = await import("../src/lib/seed-content");
  const seedFields = SEED_QUESTIONS.flatMap((question) => question.fields);
  assert(
    !seedFields.some((field) => field.kind === "count_at_most"),
    "no seeded Question definition uses the retired Count at most rule",
  );
  const zeroSeedFields = seedFields.filter((field) => field.kind === "zero_at_target");
  equalBinary(
    JSON.stringify(zeroSeedFields.map((field) => field.key).sort()),
    JSON.stringify(
      [
        "evidence_gaps",
        "false_positives",
        "false_positives",
        "format_violations",
        "incorrect_classifications",
        "malformed_lines",
        "no_invented_data",
        "unsupported_claims",
        "unsupported_claims",
      ].sort(),
    ),
    "the nine legacy seed defect-count fields are exactly the former target-0 fields",
  );
  assert(
    zeroSeedFields.every((field) => field.target === 4),
    "every legacy seed defect-count field is Zero at target at target 4",
  );

  console.log("\nGoal token usage in the seed harness (ADR-0044)");
  const { resolveTokenGoals } = await import("../src/lib/session-limits");
  const goalDir = path.join(root, "conv-goal");
  fs.mkdirSync(path.join(goalDir, "cases"), { recursive: true });
  fs.writeFileSync(path.join(goalDir, "cases", "source.md"), "Goal source.\n");
  writeJson(path.join(goalDir, "manifest.json"), manifest("conv-goal", {}));
  writeJson(path.join(goalDir, "harness.json"), {
    ...harness("You help.\n{{materials}}"),
    limits: { maxSessionTokens: 8000, goalSessionTokens: 5000, maxOutputChars: 4000 },
  });
  writeJson(path.join(goalDir, "golden-script.json"), goldenScript());
  const withGoal = loadDeveloperMaterial("conv-goal");
  assert(withGoal.material !== null && withGoal.error === null, "a seed harness that authors a goal loads");
  equalBinary(
    withGoal.material?.harness.limits.goalSessionTokens,
    5000,
    "the authored goal is parsed beside the Session token limit",
  );
  equalBinary(
    resolveTokenGoals(withGoal.material!.harness.limits),
    { sessionTokenLimit: 8000, goalSessionTokens: 5000, goalRecorded: true },
    "the seed's two numbers resolve distinctly",
  );
  equalBinary(
    configurationFromDeveloperMaterial({ type: "conversation", materials: "" }, withGoal.material!).harness.limits
      .goalSessionTokens,
    5000,
    "the goal migrates into the configuration document",
  );

  const noGoalSeed = loadDeveloperMaterial("conv-multi").material!;
  equalBinary(
    resolveTokenGoals(noGoalSeed.harness.limits),
    { sessionTokenLimit: 8000, goalSessionTokens: 8000, goalRecorded: false },
    "a seed harness with no goal resolves it to its Session token limit and records none",
  );
  assert(
    !("goalSessionTokens" in configurationFromDeveloperMaterial({ type: "conversation", materials: "" }, noGoalSeed).harness.limits),
    "the migration records no goal when the seed authors none, so the seeded hash and score are unchanged",
  );

  const badGoalDir = path.join(root, "conv-bad-goal");
  fs.mkdirSync(path.join(badGoalDir, "cases"), { recursive: true });
  fs.writeFileSync(path.join(badGoalDir, "cases", "source.md"), "Bad goal source.\n");
  writeJson(path.join(badGoalDir, "manifest.json"), manifest("conv-bad-goal", {}));
  writeJson(path.join(badGoalDir, "harness.json"), {
    ...harness("You help.\n{{materials}}"),
    limits: { maxSessionTokens: 8000, goalSessionTokens: 9000, maxOutputChars: 4000 },
  });
  writeJson(path.join(badGoalDir, "golden-script.json"), goldenScript());
  const badGoal = loadDeveloperMaterial("conv-bad-goal");
  assert(
    badGoal.material === null && /must not exceed/.test(badGoal.error ?? ""),
    "a seed harness whose goal exceeds its Session token limit fails loudly",
  );

  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
