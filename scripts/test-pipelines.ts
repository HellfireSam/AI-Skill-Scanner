/**
 * Integration test: runs every question pipeline's golden-answer validation.
 * Requires a seeded database and the model key (responses are served from the
 * response cache when fixtures were generated first, so this is cheap).
 *
 * Run with: npm run test:pipelines
 */

import { getLatestValidation, listQuestions } from "../src/lib/repository";
import { getActiveOrganizationId } from "../src/lib/tenancy";
import { closeDb } from "../src/lib/db/client";
import { checkReadiness } from "../src/lib/readiness";
import { validateQuestionPipeline } from "../src/lib/validation";

async function main(): Promise<void> {
  const organizationId = await getActiveOrganizationId();
  const questions = (await listQuestions(organizationId)).filter((question) => question.type === "open_ended");
  if (questions.length === 0) {
    throw new Error("No questions found. Run `npm run seed` first.");
  }
  let failures = 0;
  for (const question of questions) {
    console.log(`\n${question.key} (${question.functionName})`);
    const pipelineReady = checkReadiness(question, await getLatestValidation(organizationId, question.id));
    if (!pipelineReady.pipeline) {
      console.log(`  skipped — ${pipelineReady.reason}`);
      continue;
    }
    try {
      const validation = await validateQuestionPipeline(organizationId, question);
      for (const result of validation.results) {
        console.log(`  ${result.passed ? "PASS" : "FAIL"}  ${result.label}`);
        if (!result.passed) {
          for (const field of [...result.fields, ...result.promptFields]) {
            if (field.score !== 100) {
              console.log(`        ${field.label}: value=${String(field.value)} score=${String(field.score)}`);
            }
          }
          if (result.error) console.log(`        error: ${result.error}`);
        }
      }
      if (!validation.passed) failures += 1;
    } catch (error) {
      failures += 1;
      console.error(`  ERROR — ${(error as Error).message}`);
    }
  }
  console.log(failures === 0 ? "\nAll pipelines validated." : `\n${failures} pipeline validation(s) failed.`);
  if (failures > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
