/**
 * Generates the committed fixture bundle used by `npm run seed`.
 *
 * This is the only script that calls the real model for bulk data: it runs the
 * Agent Under Test from each Harness Profile against scripted prompts of varying
 * quality, judges the recorded outputs, and stores everything in
 * data/fixtures/fixtures.json.
 * Seeding then replays those fixtures offline, so `npm run seed` costs nothing.
 */

import { resolveDefaultModelConnection } from "../src/lib/provider/catalog";
import { saveFixtures, type AttemptFixture, type ValidationFixture } from "../src/lib/fixtures";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { runOpenEndedTurn } from "../src/lib/open-ended-runner";
import { fieldResultsFor } from "../src/lib/scoring";
import { allFieldsFullMarks } from "../src/lib/scoring";
import { listQuestions } from "../src/lib/repository";
import { getDemoOrganizationId } from "../src/lib/tenancy";
import { closeDb } from "../src/lib/db/client";
import { PROMPT_VARIANTS } from "../src/lib/seed-content";
import type { ValidationCaseResult } from "../src/lib/types";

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

async function main(): Promise<void> {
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
