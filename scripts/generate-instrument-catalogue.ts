/**
 * Generates the Conversation instrument catalogue and guards the seed source.
 *
 * The catalogue is derived from the two sources of truth: the fixed five-rubric
 * constant (the only permitted prompt rows) and each seeded Question's authored
 * `rubric.json` (its guidance and case-specific Deliverable rows). The retired
 * eight-template/opt-in model is no longer documented by hand anywhere.
 *
 * Usage:
 *
 *   npm run catalogue:generate   # rewrite docs/question-bank/instrument-catalogue.md
 *   npm run catalogue:check      # fail when the page is stale or a rubric file keeps a retired prompt row
 */

import fs from "node:fs";
import path from "node:path";
import {
  DEMO_FALLBACK_DELIVERABLE,
  FIXED_CONVERSATION_KEYS,
  FIXED_CONVERSATION_RUBRICS,
} from "../src/lib/conversation-fixed-rubrics";
import { SEED_QUESTIONS } from "../src/lib/seed-content";
import { DEFAULT_WEIGHTS } from "../src/lib/types";
import { INSTRUMENT_CATALOGUE_PATH } from "./docs/generated-pages";

const OUTPUT_PATH = INSTRUMENT_CATALOGUE_PATH;
const QUESTIONS_DIR = path.join("questions");

interface RubricRow {
  key: string;
  label: string;
  description: string;
  kind: string;
  target: number;
  weight: number;
  dimension: string;
  sourceRef?: string;
  sortOrder?: number;
  guidance?: string | null;
}

interface AuthoredRubric {
  instrumentVersion?: string;
  dimensionWeights?: Record<string, number>;
  fields?: RubricRow[];
}

interface CatalogueQuestion {
  key: string;
  title: string;
  rubric: AuthoredRubric | null;
  retiredPromptKeys: string[];
}

function readAuthoredRubric(questionKey: string): AuthoredRubric | null {
  const file = path.join(process.cwd(), QUESTIONS_DIR, questionKey, "rubric.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as AuthoredRubric;
}

function catalogueQuestions(): CatalogueQuestion[] {
  const conversationQuestions = SEED_QUESTIONS.filter((question) => question.type === "conversation");
  return conversationQuestions
    .map((question) => {
      const rubric = readAuthoredRubric(question.key);
      const retiredPromptKeys = (rubric?.fields ?? [])
        .filter((field) => field.dimension === "prompt" && !FIXED_CONVERSATION_KEYS.includes(field.key))
        .map((field) => field.key);
      return { key: question.key, title: question.title, rubric, retiredPromptKeys };
    })
    .sort((left, right) => left.key.localeCompare(right.key));
}

function inline(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function cell(text: string): string {
  return inline(text).replace(/\|/g, "\\|");
}

function fixedRubricTable(): string[] {
  return [
    "| Key | Label | Locked description (judge decision rule) | Provenance |",
    "|---|---|---|---|",
    ...FIXED_CONVERSATION_RUBRICS.map(
      (rubric) =>
        `| \`${rubric.key}\` | ${cell(rubric.label)} | ${cell(rubric.description)} | ${cell(rubric.sourceRef)} |`,
    ),
  ];
}

function weightsLabel(rubric: AuthoredRubric | null): string {
  const weights = rubric?.dimensionWeights ?? DEFAULT_WEIGHTS.conversation;
  return `output ${weights.output} / prompt ${weights.prompt} / token efficiency ${weights.token_efficiency}`;
}

function promptRows(rubric: AuthoredRubric | null): string[] {
  const guidance = (rubric?.fields ?? []).filter(
    (field) => field.dimension === "prompt" && FIXED_CONVERSATION_KEYS.includes(field.key),
  );
  if (guidance.length === 0) return ["- Prompt rows: the fixed five with their locked descriptions; no per-Question guidance."];
  return [
    "- Prompt rows: the fixed five with their locked descriptions, plus per-Question guidance:",
    "",
    "| Fixed rubric | Guidance applied to this Question |",
    "|---|---|",
    ...guidance.map((field) => `| \`${field.key}\` | ${cell(field.guidance ?? "")} |`),
  ];
}

function deliverableRows(rubric: AuthoredRubric | null): string[] {
  const fields = (rubric?.fields ?? []).filter((field) => field.dimension === "output");
  if (fields.length === 0) {
    return [
      "- Deliverable rows: the seed adds its one demo-authoring fallback row (not a platform default) so this demo Question is Ready:",
      "",
      "| Key | Label | Kind / target | Description (verbatim judge decision rule) | Provenance |",
      "|---|---|---|---|---|",
      `| \`${DEMO_FALLBACK_DELIVERABLE.key}\` | ${cell(DEMO_FALLBACK_DELIVERABLE.label)} | \`${DEMO_FALLBACK_DELIVERABLE.kind}\` / ${DEMO_FALLBACK_DELIVERABLE.target} | ${cell(DEMO_FALLBACK_DELIVERABLE.description)} | ${cell(DEMO_FALLBACK_DELIVERABLE.sourceRef ?? "This case's brief")} |`,
    ];
  }
  return [
    "- Deliverable rows (case-specific, authored for this Question):",
    "",
    "| Key | Label | Kind / target | Description (verbatim judge decision rule) | Provenance |",
    "|---|---|---|---|---|",
    ...fields.map(
      (field) =>
        `| \`${field.key}\` | ${cell(field.label)} | \`${field.kind}\` / ${field.target} | ${cell(field.description)} | ${cell(field.sourceRef ?? "This case's brief")} |`,
    ),
  ];
}

function questionSection(question: CatalogueQuestion): string[] {
  const version = question.rubric?.instrumentVersion ?? "fixed instrument only (no authored revision file)";
  return [
    `## \`${question.key}\``,
    "",
    question.title,
    "",
    `- Authored revision: \`${version}\` · dimension weights: ${weightsLabel(question.rubric)}`,
    ...promptRows(question.rubric),
    "",
    ...deliverableRows(question.rubric),
    "",
  ];
}

function renderCatalogue(questions: CatalogueQuestion[]): string {
  const authored = questions.filter((question) => question.rubric !== null).length;
  return [
    "# Conversation instrument catalogue",
    "",
    "<!-- Generated by `npm run catalogue:generate` from `src/lib/conversation-fixed-rubrics.ts` and each seeded Question's `rubric.json`. Do not edit by hand; change the source and regenerate. -->",
    "",
    "The current scored Conversation instrument, for the admin authoring the Scoring tab. The judge decision rules below are admin-side: none of this text is shown to examinees.",
    "",
    `The instrument applies to ${questions.length} seeded Conversation Questions; ${authored} carry an authored revision file and the rest use the fixed five with no authored Deliverable fields.`,
    "",
    "## The fixed five prompt rubrics",
    "",
    "Exactly these five prompt rows are permitted, in this order, each Yes/No, weight 1. The save path and the reseed normalisation both reduce any stored Conversation instrument to this set, so a Question can never carry another prompt row; it can only add its own guidance to these.",
    "",
    ...fixedRubricTable(),
    "",
    "## Authored revisions",
    "",
    ...questions.flatMap(questionSection),
    "## Refresh",
    "",
    "```bash",
    "npm run catalogue:generate   # rewrite this page from the constant and the rubric files",
    "npm run catalogue:check      # fail when the page is stale or a rubric file carries a retired prompt row",
    "```",
    "",
  ].join("\n");
}

function main(): number {
  const check = process.argv.includes("--check");
  const questions = catalogueQuestions();
  const retired = questions.flatMap((question) =>
    question.retiredPromptKeys.map((key) => ({ question: question.key, key })),
  );
  if (retired.length > 0) {
    console.error("Seeded rubric files still carry prompt rows outside the fixed five:");
    for (const entry of retired) console.error(`  - questions/${entry.question}/rubric.json: ${entry.key}`);
    console.error("Strip the retired row (the seed normalises it away, so behaviour is unchanged).");
    return 1;
  }
  const content = renderCatalogue(questions);
  if (check) {
    const file = path.join(process.cwd(), OUTPUT_PATH);
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== content) {
      console.error(`The generated instrument catalogue is stale: ${OUTPUT_PATH}`);
      console.error("Regenerate it with: npm run catalogue:generate");
      return 1;
    }
    console.log("Instrument catalogue is current.");
    return 0;
  }
  const file = path.join(process.cwd(), OUTPUT_PATH);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
  console.log(`wrote ${OUTPUT_PATH}`);
  return 0;
}

process.exitCode = main();
