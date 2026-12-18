/**
 * Generates the committed fixture bundle used by `npm run seed`.
 *
 * This is the only script that calls the real model for bulk data: it runs the
 * Agent Under Test from each Harness Profile against scripted prompts of varying
 * quality, judges the recorded outputs, and stores everything in
 * data/fixtures/fixtures.json.
 * Seeding then replays those fixtures offline, so `npm run seed` costs nothing.
 *
 * `--refresh-rubric-metadata` is the offline counterpart used when an authored
 * Scoring rule migrates without moving the score curve (#206): it rebuilds each
 * recorded Validation case's field `kind`/`target` from the current seed question
 * definitions, leaving the recorded agent output, judged values, evidence, scores
 * and timestamps untouched. It needs no provider key and proves every recorded
 * score is unchanged before writing the bundle.
 */

import fs from "node:fs";
import { resolveDefaultModelConnection } from "../src/lib/provider/catalog";
import {
  fixturesPath,
  saveFixtures,
  type AttemptFixture,
  type FixtureBundle,
  type ValidationFixture,
} from "../src/lib/fixtures";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { runOpenEndedTurn } from "../src/lib/open-ended-runner";
import { fieldResultsFor, fieldScore } from "../src/lib/scoring";
import { allFieldsFullMarks } from "../src/lib/scoring";
import { listQuestions } from "../src/lib/repository";
import { getDemoOrganizationId } from "../src/lib/tenancy";
import { closeDb } from "../src/lib/db/client";
import { PROMPT_VARIANTS, SEED_QUESTIONS } from "../src/lib/legacy-seed-content";
import type { FieldResult, RubricField, ValidationCaseResult } from "../src/lib/types";

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** The configured rubric fields of a seed question the recorded validations cover. */
function seedFieldsFor(questionKey: string): { output: RubricField[]; prompt: RubricField[] } {
  const seed = SEED_QUESTIONS.find((question) => question.key === questionKey);
  if (!seed) throw new Error(`No seed question definition for validation fixture "${questionKey}".`);
  if (seed.fields.length === 0) {
    throw new Error(
      `Seed question "${questionKey}" takes its rubric from an authored revision; ` +
        "extend --refresh-rubric-metadata to read that revision.",
    );
  }
  const fields: RubricField[] = seed.fields.map((field, index) => ({ ...field, sortOrder: index }));
  return {
    output: fields.filter((field) => field.dimension === "output"),
    prompt: fields.filter((field) => field.dimension === "prompt"),
  };
}

/**
 * Replaces one recorded case's field `kind`/`target` with the seed question's
 * current values, keeping every recorded value, evidence and score. Throws when
 * the current curve would score the recorded value differently, so the refresh
 * can never silently move a number (#206).
 */
function refreshFieldMetadata(
  recorded: FieldResult[],
  configured: RubricField[],
  context: string,
): { fields: FieldResult[]; changed: number } {
  let changed = 0;
  const fields = recorded.map((field) => {
    const current = configured.find((candidate) => candidate.key === field.key);
    if (!current) throw new Error(`${context}: recorded field "${field.key}" is not configured on the seed question.`);
    const score = fieldScore(current, field.value);
    if (score !== field.score && field.value !== null) {
      throw new Error(
        `${context}: field "${field.key}" scores ${score} under the current rule but the fixture recorded ${field.score}. ` +
          "The refresh is only valid for a score-identical rule migration; re-record the fixture instead.",
      );
    }
    if (current.kind !== field.kind || current.target !== field.target) changed += 1;
    return { ...field, kind: current.kind, target: current.target };
  });
  return { fields, changed };
}

/** The offline `--refresh-rubric-metadata` mode: no provider, key, database or network. */
function refreshRubricMetadata(): void {
  const file = fixturesPath();
  if (!fs.existsSync(file)) throw new Error("No fixture bundle found. Run `npm run fixtures:generate` first.");
  const raw = fs.readFileSync(file, "utf8");
  const bundle = JSON.parse(raw) as FixtureBundle;
  let changedFields = 0;
  const validations: ValidationFixture[] = bundle.validations.map((validation) => {
    const configured = seedFieldsFor(validation.questionKey);
    const results: ValidationCaseResult[] = validation.results.map((result) => {
      if (result.error !== null) return result;
      const output = refreshFieldMetadata(
        result.fields,
        configured.output,
        `${validation.questionKey}/${result.testCaseId} output fields`,
      );
      const prompt = refreshFieldMetadata(
        result.promptFields,
        configured.prompt,
        `${validation.questionKey}/${result.testCaseId} prompt fields`,
      );
      changedFields += output.changed + prompt.changed;
      return { ...result, fields: output.fields, promptFields: prompt.fields };
    });
    return { ...validation, results };
  });
  if (changedFields === 0) {
    console.log("The recorded Validation rubric metadata already matches the seed definitions; nothing to refresh.");
    return;
  }
  // Rewrite only the migrated `kind`/`target` pairs in place, so the committed
  // bundle keeps its recorded serialization and every other byte is untouched.
  const pattern = /("kind":\s*")count_at_most("\s*,\s*\n\s*"target":\s*)0(,)/g;
  let replacements = 0;
  const patched = raw.replace(pattern, (_match, before: string, between: string, after: string) => {
    replacements += 1;
    return `${before}zero_at_target${between}4${after}`;
  });
  if (replacements !== changedFields) {
    throw new Error(
      `The bundle needs ${changedFields} field metadata change(s) but ${replacements} count_at_most target-0 ` +
        "pair(s) were found. This offline refresh only supports the score-identical " +
        "count_at_most target 0 -> zero_at_target target 4 migration.",
    );
  }
  const reparsed = JSON.parse(patched) as FixtureBundle;
  if (JSON.stringify(reparsed) !== JSON.stringify({ ...bundle, validations })) {
    throw new Error("The in-place fixture refresh did not reproduce the intended metadata change; refusing to write.");
  }
  fs.writeFileSync(file, patched);
  console.log(
    `Refreshed ${changedFields} recorded rubric field(s) across ${validations.length} validation fixture(s); ` +
      "every recorded value, evidence, score and timestamp is unchanged.",
  );
}

async function main(): Promise<void> {
  if (process.argv.includes("--refresh-rubric-metadata")) {
    refreshRubricMetadata();
    return;
  }
  const connection = resolveDefaultModelConnection();
  if (!connection.apiKey) {
    throw new Error(
      `${connection.provider.apiKeyEnv} is required to generate fixtures. Add it to .env.local.`,
    );
  }
  const organizationId = await getDemoOrganizationId();
  const questions = (await listQuestions(organizationId)).filter(
    (question) => question.type === "open_ended" && !question.archived,
  );
  const attempts: AttemptFixture[] = [];
  const validations: ValidationFixture[] = [];

  for (const question of questions) {
    const variants = PROMPT_VARIANTS[question.key] ?? [];
    if (variants.length === 0) {
      console.warn(`No prompt variants for ${question.key}; skipping attempts.`);
      continue;
    }
    const { material, error } = loadDeveloperMaterial(question.key);
    if (!material) {
      console.warn(`Developer material unavailable for ${question.key} (${error ?? "missing"}); skipping.`);
      continue;
    }
    const testCase = material.manifest.testCases[0];
    const outputFields = question.fields.filter((field) => field.dimension === "output");
    const promptFields = question.fields.filter((field) => field.dimension === "prompt");

    console.log(`\n${question.key}: generating ${variants.length} attempt fixtures (concurrency 3)…`);
    const generated = await mapLimit(variants, 3, async (variant) => {
      const started = Date.now();
      const { response } = await runOpenEndedTurn({
        question,
        material,
        prompt: variant.prompt,
        testCase,
        outputFields,
        promptFields,
      });
      console.log(
        `  ✓ ${variant.id} (${((Date.now() - started) / 1000).toFixed(1)}s, ${response.tokens?.total ?? "?"} agent tokens)`,
      );
      return {
        questionKey: question.key,
        variantId: variant.id,
        label: variant.label,
        prompt: variant.prompt,
        testCaseId: testCase.id,
        response,
        baseTimeSpentMs: variant.baseTimeSpentMs,
      } satisfies AttemptFixture;
    });
    attempts.push(...generated);

    const results: ValidationCaseResult[] = [];
    for (const caseItem of material.manifest.testCases) {
      const started = Date.now();
      try {
        const { response } = await runOpenEndedTurn({
          question,
          material,
          prompt: caseItem.goldenAnswer,
          testCase: caseItem,
          outputFields,
          promptFields,
        });
        const warnings: string[] = [];
        const fields = fieldResultsFor(outputFields, response.outputValues, warnings);
        const promptFieldResults = fieldResultsFor(promptFields, response.promptValues, warnings);
        const passed = allFieldsFullMarks(fields) && allFieldsFullMarks(promptFieldResults);
        results.push({
          testCaseId: caseItem.id,
          label: caseItem.label,
          passed,
          agentOutput: response.agentOutput ?? null,
          fields,
          promptFields: promptFieldResults,
          tokens: response.tokens ?? null,
          model: response.model ?? null,
          error: null,
        });
        console.log(
          `  validation ${caseItem.id}: ${passed ? "PASS" : "FAIL"} (${((Date.now() - started) / 1000).toFixed(1)}s)`,
        );
      } catch (error) {
        results.push({
          testCaseId: caseItem.id,
          label: caseItem.label,
          passed: false,
          agentOutput: null,
          fields: [],
          promptFields: [],
          tokens: null,
          model: null,
          error: (error as Error).message,
        });
        console.log(`  validation ${caseItem.id}: ERROR — ${(error as Error).message}`);
      }
    }
    validations.push({ questionKey: question.key, passed: results.every((result) => result.passed), results });
  }

  saveFixtures({
    generatedAt: new Date().toISOString(),
    model: connection.providerModelId,
    attempts,
    validations,
  });
  console.log(`\nWrote ${attempts.length} attempt fixtures and ${validations.length} validation fixtures.`);
  console.log("Run `npm run seed` to rebuild the demo database from these fixtures.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
