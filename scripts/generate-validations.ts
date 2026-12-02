/**
 * Re-runs validation and refreshes the stored validation results inside
 * data/fixtures/fixtures.json. Useful after editing rubric weights or budgets,
 * where the golden answers are unchanged but the stored Validation record must
 * reflect the new configuration hash. Validation runs the Agent Under Test and
 * the judge worker, so it needs a provider key (or a warm response cache).
 */

import { loadFixtures, saveFixtures } from "../src/lib/fixtures";
import { listQuestions } from "../src/lib/repository";
import { getDemoOrganizationId } from "../src/lib/tenancy";
import { closeDb } from "../src/lib/db/client";
import { validateQuestionPipeline } from "../src/lib/validation";
import type { ValidationFixture } from "../src/lib/fixtures";

async function main(): Promise<void> {
  const bundle = loadFixtures();
  if (!bundle) throw new Error("No fixture bundle found. Run `npm run fixtures:generate` first.");
  const organizationId = await getDemoOrganizationId();
  const validations: ValidationFixture[] = [];
  for (const question of (await listQuestions(organizationId)).filter((entry) => entry.type === "open_ended")) {
    try {
      const validation = await validateQuestionPipeline(organizationId, question);
      validations.push({ questionKey: question.key, passed: validation.passed, results: validation.results });
      console.log(`${validation.passed ? "PASS" : "FAIL"} ${question.key}`);
      for (const result of validation.results) {
        console.log(`  ${result.passed ? "PASS" : "FAIL"} ${result.label}`);
      }
    } catch (error) {
      console.warn(`skipped ${question.key} — ${(error as Error).message}`);
    }
  }
  saveFixtures({ ...bundle, generatedAt: bundle.generatedAt, validations });
  console.log(`Refreshed ${validations.length} validation fixture(s).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
