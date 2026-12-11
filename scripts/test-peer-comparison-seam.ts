/**
 * The Organization- and Question-scoped peer comparison loader (#179).
 *
 * Proves, against real Postgres with the pilot seed (no provider key, network,
 * Python or sleeping), that the Session-report seam reads stored rows only:
 *
 * - the aggregate is scoped to one Organization and one Question, and excludes the
 *   viewed employee's own Attempts so "peers" means other employees;
 * - only stored scored Attempts count — scoring, unscored and failed records never
 *   enter a sample, and a Preview Run never changes one;
 * - overall and dimension samples come from the stored attempt totals, while field
 *   samples skip historical gaps without skewing the count;
 * - every current Rubric Field key is an explicit sample, even with no peers.
 *
 * The arithmetic and the presentation helper are the DB-free suite
 * `test-peer-comparison.ts`.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:peer-comparison-seam
 */

import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { attempts } from "../src/lib/db/schema";
import { finishSession, getPeerComparison, startSession, submitTurn } from "../src/lib/engine";
import { closeQueueClient } from "../src/lib/queue/client";
import { getQuestionByKey, insertAttempt, listEmployees } from "../src/lib/repository";
import { seedDemoData } from "../src/lib/seed";
import type { PeerComparison, PeerSample } from "../src/lib/peer-comparison";
import { resetTestDatabase } from "./test-helpers";

let passed = 0;
let failed = 0;

function equal(actual: unknown, expected: unknown, message: string): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
}

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function emptySample(): PeerSample {
  return { average: null, count: 0 };
}

/** A comparison object with no peer Attempts and no configured fields. */
function emptyComparison(): PeerComparison {
  return {
    overall: emptySample(),
    dimensions: { output: emptySample(), prompt: emptySample() },
    fields: {},
  };
}

async function main(): Promise<void> {
  console.log("The Organization- and Question-scoped peer seam");
  const { databaseName } = await resetTestDatabase();
  console.log(`Test database "${databaseName}"`);
  await runMigrations();
  const summary = await seedDemoData({ profile: "pilot" });
  const organizationId = summary.organization.id;
  const conversationQuestion = await getQuestionByKey(organizationId, "operations-fix-prioritisation-evidence");
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  const oeQuestion = await getQuestionByKey(organizationId, "finance-vendor-invoice-audit");
  if (!conversationQuestion || !mcQuestion || !oeQuestion) throw new Error("The pilot Questions are missing.");
  const employees = await listEmployees(organizationId);
  const operationsEmployees = employees.filter((employee) => employee.functionSlug === "business");

  const seededRows = await getDb()
    .select({ employeeId: attempts.employeeId, weightedTotal: attempts.weightedTotal })
    .from(attempts)
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.questionId, conversationQuestion.id),
        eq(attempts.status, "scored"),
      ),
    );
  equal(seededRows.length, 5, "the pilot Conversation has the five scored demo Attempts");
  const viewedEmployeeId = seededRows[0].employeeId;
  const conversationPeers = seededRows.filter((row) => row.employeeId !== viewedEmployeeId).length;
  equal(conversationPeers, 4, "excluding the viewed employee leaves the four other stored Attempts");

  const conversation = await getPeerComparison(organizationId, conversationQuestion.id, viewedEmployeeId);
  equal(conversation.overall, { average: 100, count: 4 }, "the overall sample averages the stored Weighted Totals of the four peers");
  equal(
    conversation.dimensions,
    {
      output: { average: 100, count: 4 },
      prompt: { average: 100, count: 4 },
    },
    "the Deliverable and Conversation samples average the stored dimension totals",
  );
  const conversationFieldKeys = conversationQuestion.fields.map((field) => field.key).sort();
  equal(
    conversation.fields,
    Object.fromEntries(conversationFieldKeys.map((key) => [key, { average: 100, count: 4 }])),
    "every current Rubric Field key has a peer sample and every configured field is present",
  );

  console.log("Historical gaps are skipped, not scored as zero");
  const [gapEmployee] = operationsEmployees.filter(
    (employee) => !seededRows.some((row) => row.employeeId === employee.id),
  );
  if (!gapEmployee) throw new Error("A free Business employee is required for the gap fixture.");
  const outputFields = conversationQuestion.fields
    .filter((field) => field.dimension === "output")
    .map((field) => ({ key: field.key, score: 0 }));
  const promptFields = conversationQuestion.fields
    .filter((field) => field.dimension === "prompt")
    .map((field) => ({ key: field.key, score: 0 }));
  // The authored Deliverable rows are unchanged by the fixed-instrument wave; the
  // prompt rows are the fixed five, so pick the current first prompt field rather
  // than a retired key (#287).
  const omittedOutput = outputFields.find((field) => field.key === "del_fact_vs_inference");
  const nulledPrompt = promptFields[0];
  if (!omittedOutput || !nulledPrompt) throw new Error("The pilot Conversation's configured rubric fields are missing.");
  await insertAttempt(organizationId, {
    questionId: conversationQuestion.id,
    employeeId: gapEmployee.id,
    promptText: null,
    selectedOptions: null,
    agentOutput: null,
    result: {
      fieldResults: outputFields.filter((field) => field.key !== omittedOutput.key),
      promptFieldResults: promptFields.map((field) =>
        field.key === nulledPrompt.key ? { ...field, score: null } : field,
      ),
    },
    rubricSnapshot: {},
    weightedTotal: 40,
    outputScore: 40,
    promptScore: 40,
    tokenScore: null,
  });
  const gapped = await getPeerComparison(organizationId, conversationQuestion.id, viewedEmployeeId);
  equal(gapped.overall, { average: 88, count: 5 }, "the gapped Attempt still enters the overall and dimension samples from its stored totals");
  equal(
    gapped.dimensions,
    {
      output: { average: 88, count: 5 },
      prompt: { average: 88, count: 5 },
    },
    "the dimension averages use the stored totals, not the zero-valued stored fields",
  );
  equal(gapped.fields.del_required_facts, { average: 80, count: 5 }, "a stored zero is a value and stays in the average");
  equal(
    gapped.fields.del_fact_vs_inference,
    { average: 100, count: 4 },
    "a field the gapped Attempt did not store is skipped and not counted",
  );
  equal(
    gapped.fields[nulledPrompt.key],
    { average: 100, count: 4 },
    "a null stored field score is a gap, not a zero, and the count reflects only the attempted values",
  );
  equal(
    Object.keys(gapped.fields),
    conversationFieldKeys,
    "the field samples remain exactly the current instrument's keys",
  );

  console.log("Only scored Attempts at the same Question enter the aggregate");
  await getDb()
    .insert(attempts)
    .values(
      (["scoring", "unscored", "failed"] as const).map((status) => ({
        organizationId,
        questionId: conversationQuestion.id,
        employeeId: gapEmployee.id,
        status,
        weightedTotal: null,
        rubricSnapshot: "{}",
        createdAt: new Date().toISOString(),
      })),
    );
  equal(
    await getPeerComparison(organizationId, conversationQuestion.id, viewedEmployeeId),
    gapped,
    "scoring, unscored and failed Attempts never change a peer sample",
  );

  const mcRows = await getDb()
    .select({ employeeId: attempts.employeeId, weightedTotal: attempts.weightedTotal })
    .from(attempts)
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.questionId, mcQuestion.id),
        eq(attempts.status, "scored"),
      ),
    );
  equal(mcRows.length, 20, "the pilot Multiple Choice Question has twenty scored Attempts");
  const mcViewed = mcRows.find((row) => row.weightedTotal === 100);
  if (!mcViewed) throw new Error("A correct Multiple Choice Attempt is required.");
  const mcComparison = await getPeerComparison(organizationId, mcQuestion.id, mcViewed.employeeId);
  const mcPeerValues = mcRows
    .filter((row) => row.employeeId !== mcViewed.employeeId)
    .map((row) => row.weightedTotal as number);
  const mcExpectedAverage =
    Math.round((mcPeerValues.reduce((sum, value) => sum + value, 0) / mcPeerValues.length) * 10) / 10;
  equal(
    mcComparison.overall,
    { average: mcExpectedAverage, count: 19 },
    "the Multiple Choice Question's sample is scoped to that Question and excludes the viewed Attempt",
  );
  equal(mcComparison.fields, {}, "a Question with no rubric fields returns no field samples");
  equal(
    mcComparison.dimensions,
    { output: { average: mcExpectedAverage, count: 19 }, prompt: { average: null, count: 0 } },
    "a dimension the stored Attempts never carried reports no average instead of a zero",
  );
  // #175 folded the demo Functions, so the Open-Ended Question's demo Attempts now
  // cover the whole Business pool; derive the peer count from the stored rows rather
  // than pinning the pre-collapse 18.
  const oeScoredRows = await getDb()
    .select({ employeeId: attempts.employeeId })
    .from(attempts)
    .where(
      and(
        eq(attempts.organizationId, organizationId),
        eq(attempts.questionId, oeQuestion.id),
        eq(attempts.status, "scored"),
      ),
    );
  equal(
    (await getPeerComparison(organizationId, oeQuestion.id, viewedEmployeeId)).overall.count,
    oeScoredRows.filter((row) => row.employeeId !== viewedEmployeeId).length,
    "another Question at the same Organization has its own peer sample",
  );

  console.log("A Preview Run never enters a peer sample");
  const beforePreview = await getPeerComparison(organizationId, mcQuestion.id, mcViewed.employeeId);
  const preview = await startSession(organizationId, { questionKey: mcQuestion.key, origin: "preview" });
  const firstOption = mcQuestion.options[0];
  if (!firstOption) throw new Error("The Multiple Choice Question has no options.");
  await submitTurn(organizationId, preview.id, { selectedOptionIds: [firstOption.id], timeSpentMs: 5_000 });
  const finishedPreview = await finishSession(organizationId, preview.id);
  assert(finishedPreview.attempt === null, "the Preview Session never becomes an Attempt");
  equal(
    await getPeerComparison(organizationId, mcQuestion.id, mcViewed.employeeId),
    beforePreview,
    "finishing a scored Preview Run leaves the peer sample unchanged",
  );

  console.log("Every configured field is an explicit sample even with no peers");
  const oeFieldKeys = oeQuestion.fields.map((field) => field.key).sort();
  await getDb()
    .delete(attempts)
    .where(and(eq(attempts.organizationId, organizationId), eq(attempts.questionId, oeQuestion.id)));
  const noPeers = await getPeerComparison(organizationId, oeQuestion.id, viewedEmployeeId);
  equal(noPeers.overall, emptySample(), "a Question with no Attempts averages nothing");
  equal(
    noPeers.fields,
    Object.fromEntries(oeFieldKeys.map((key) => [key, emptySample()])),
    "the Question's configured Rubric Fields stay explicit empty samples rather than disappearing",
  );

  equal(
    await getPeerComparison(organizationId + 999, conversationQuestion.id, viewedEmployeeId),
    emptyComparison(),
    "an Organization outside the tenant reads no Attempts and no fields",
  );

  await closeQueueClient();
  await closeDb();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
