/**
 * Peer comparison data seam (#179).
 *
 * Proves, offline against real Postgres with the pilot seed (no provider key,
 * network, Python or sleeping):
 *
 * - the pure single-track presentation helper: fill and dashed-marker positions,
 *   the signed delta line and its wording, and the explicit thin-sample state;
 * - the pure aggregate: only stored scored Attempts count, the viewed employee's
 *   own Attempts are excluded, overall and dimension values come from the stored
 *   totals, and per-field averages skip historical gaps without skewing the count;
 * - the Organization- and Question-scoped loader returns the same aggregate from
 *   stored rows, and a Preview Run never changes it.
 *
 * The database is reset with `DROP SCHEMA public CASCADE`, so the target database
 * name must end in `_test`.
 *
 * Run with: npm run test:peer-comparison
 */

import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db/client";
import { runMigrations } from "../src/lib/db/migrate";
import { attempts } from "../src/lib/db/schema";
import { finishSession, getPeerComparison, startSession, submitTurn } from "../src/lib/engine";
import {
  aggregatePeerComparison,
  buildPeerTrackPresentation,
  PEER_COMPARISON_MIN_ATTEMPTS,
  type PeerAttemptFact,
  type PeerComparison,
} from "../src/lib/peer-comparison";
import { closeQueueClient } from "../src/lib/queue/client";
import { getQuestionByKey, insertAttempt, listEmployees } from "../src/lib/repository";
import { seedDemoData } from "../src/lib/seed";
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

// ---------------------------------------------------------------------------
console.log("The single-track peer presentation");
equal(
  buildPeerTrackPresentation({ you: 66.7, peerAverage: 61, peerCount: 24 }),
  {
    state: "comparison",
    fillPercent: 66.7,
    markerPercent: 61,
    delta: 5.7,
    deltaLine: "+5.7 points above peer average",
    peerCountLabel: "24 peer attempts",
  },
  "a viewed score above the peer average reads as a signed gain",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: 24 }),
  {
    state: "comparison",
    fillPercent: 28.6,
    markerPercent: 52.4,
    delta: -23.8,
    deltaLine: "-23.8 points below peer average",
    peerCountLabel: "24 peer attempts",
  },
  "a viewed score below the peer average reads as a signed loss",
);
equal(
  buildPeerTrackPresentation({ you: 50, peerAverage: 50, peerCount: 12 }),
  {
    state: "comparison",
    fillPercent: 50,
    markerPercent: 50,
    delta: 0,
    deltaLine: "Level with peer average",
    peerCountLabel: "12 peer attempts",
  },
  "a viewed score level with the peer average reads in words, not a signed zero",
);
equal(
  buildPeerTrackPresentation({ you: 33.34, peerAverage: 33.36, peerCount: 7 }),
  {
    state: "comparison",
    fillPercent: 33.3,
    markerPercent: 33.4,
    delta: -0.1,
    deltaLine: "-0.1 points below peer average",
    peerCountLabel: "7 peer attempts",
  },
  "both positions and the delta round to one decimal, and the delta reads from the rounded positions",
);
equal(
  buildPeerTrackPresentation({ you: 120, peerAverage: 61, peerCount: 7 }),
  {
    state: "comparison",
    fillPercent: 100,
    markerPercent: 61,
    delta: 39,
    deltaLine: "+39.0 points above peer average",
    peerCountLabel: "7 peer attempts",
  },
  "a score above the track clamps the fill to 100 while the delta keeps one decimal",
);
equal(
  buildPeerTrackPresentation({ you: -5, peerAverage: 61, peerCount: 7 }).fillPercent,
  0,
  "a score below the track clamps the fill to 0",
);
const markerAbove = buildPeerTrackPresentation({ you: 50, peerAverage: 120, peerCount: 7 });
equal(
  markerAbove.state === "comparison" ? markerAbove.markerPercent : null,
  100,
  "a peer average above the track clamps the marker to 100",
);
const markerBelow = buildPeerTrackPresentation({ you: 50, peerAverage: -1, peerCount: 7 });
equal(
  markerBelow.state === "comparison" ? markerBelow.markerPercent : null,
  0,
  "a peer average below the track clamps the marker to 0",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: 1 }).peerCountLabel,
  "1 peer attempt",
  "a single peer attempt reads in the singular",
);

// ---------------------------------------------------------------------------
console.log("The explicit thin-sample state");
equal(PEER_COMPARISON_MIN_ATTEMPTS, 3, "the threshold lives at one small documented value");
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: PEER_COMPARISON_MIN_ATTEMPTS }),
  {
    state: "comparison",
    fillPercent: 28.6,
    markerPercent: 52.4,
    delta: -23.8,
    deltaLine: "-23.8 points below peer average",
    peerCountLabel: "3 peer attempts",
  },
  "a sample exactly at the threshold still presents the comparison",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: PEER_COMPARISON_MIN_ATTEMPTS - 1 }),
  {
    state: "below-threshold",
    fillPercent: 28.6,
    peerCountLabel: "2 peer attempts",
    message: "Not enough peer attempts yet",
  },
  "a sample below the threshold reports the explicit thin-sample state instead of a comparison",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: 0 }).peerCountLabel,
  "0 peer attempts",
  "no peer attempts still reads as a count, never a fabricated average",
);


// ---------------------------------------------------------------------------
/** A stored Attempt fact, as the Organization/Question-scoped loader reads it. */
function fact(
  employeeId: number,
  weightedTotal: number | null,
  outputScore: number | null,
  promptScore: number | null,
  resultJson: string | null = null,
  status: PeerAttemptFact["status"] = "scored",
): PeerAttemptFact {
  return { employeeId, status, weightedTotal, outputScore, promptScore, resultJson };
}

/** A stored EvaluationResult's per-field results, split by judged dimension. */
function fields(
  outputFields: Array<{ key: string; score: number | null }>,
  promptFields: Array<{ key: string; score: number | null }> = [],
): string {
  return JSON.stringify({ fieldResults: outputFields, promptFieldResults: promptFields });
}

console.log("The aggregate reads stored Attempt totals, not recomputed fields");
equal(
  aggregatePeerComparison(
    [
      fact(1, 10, 10, 20, fields([{ key: "a", score: 100 }], [{ key: "c", score: 100 }])),
      fact(2, 80, 90, 70, fields([{ key: "a", score: 0 }], [{ key: "c", score: 0 }])),
      fact(3, 60, 30, 50, fields([{ key: "a", score: 0 }], [{ key: "c", score: 0 }])),
    ],
    1,
  ),
  {
    overall: { average: 70, count: 2 },
    dimensions: {
      output: { average: 60, count: 2 },
      prompt: { average: 60, count: 2 },
    },
    fields: {
      a: { average: 0, count: 2 },
      c: { average: 0, count: 2 },
    },
  },
  "overall and dimension samples come from the stored totals and exclude the viewed employee",
);
equal(
  aggregatePeerComparison([fact(1, 10, 10, 20), fact(2, 60, 60, 60), fact(3, 65, 65, 60)], 1).overall,
  { average: 62.5, count: 2 },
  "the overall average rounds to the stored one-decimal score precision",
);
equal(
  aggregatePeerComparison([fact(1, 10, 10, 20), fact(2, 60, 60, null), fact(3, 65, 64, 50)], 1).dimensions,
  {
    output: { average: 62, count: 2 },
    prompt: { average: 50, count: 1 },
  },
  "a dimension with no stored value is skipped and its count reflects only Attempts that stored one",
);

console.log("Only stored scored Attempts enter a sample, and the viewed employee never does");
const scoredOnly = aggregatePeerComparison(
  [
    fact(2, 80, 90, 70),
    fact(3, 60, 30, 50),
    fact(4, null, null, null, null, "scoring"),
    fact(5, 100, 100, 100, null, "unscored"),
    fact(6, 0, 0, 0, null, "failed"),
  ],
  1,
);
equal(scoredOnly.overall, { average: 70, count: 2 }, "scoring, unscored and failed Attempts never enter the overall average");
equal(
  scoredOnly.dimensions,
  {
    output: { average: 60, count: 2 },
    prompt: { average: 60, count: 2 },
  },
  "non-scored Attempts never enter a dimension average",
);
equal(
  aggregatePeerComparison([fact(1, 10, 10, 20), fact(2, null, null, null)], 1).overall,
  { average: null, count: 0 },
  "a scored Attempt with no stored total cannot fabricate an average",
);

console.log("Field averages skip stored gaps without skewing the mean");
const gapped = aggregatePeerComparison(
  [
    fact(2, 80, 90, 70, fields([{ key: "a", score: 100 }, { key: "b", score: 50 }], [{ key: "c", score: 80 }])),
    fact(3, 60, 30, 50, fields([{ key: "b", score: null }], [{ key: "c", score: null }])),
    fact(4, 40, 40, 40, fields([], [])),
    fact(5, 100, 100, 100, null),
  ],
  1,
);
equal(
  gapped.fields,
  {
    a: { average: 100, count: 1 },
    b: { average: 50, count: 1 },
    c: { average: 80, count: 1 },
  },
  "a null or absent stored field value is skipped and only Attempts that stored a value are counted",
);
equal(
  Object.keys(
    aggregatePeerComparison(
      [
        fact(2, 80, 80, 80, fields([{ key: "z", score: 10 }, { key: "a", score: 20 }], [{ key: "m", score: 30 }])),
      ],
      1,
    ).fields,
  ),
  ["a", "m", "z"],
  "the field keys are ordered deterministically",
);
equal(
  aggregatePeerComparison(
    [
      fact(2, 80, 80, 80, fields([{ key: "a", score: 100 }])),
      fact(3, 60, 60, 60, fields([{ key: "a", score: 50 }])),
      fact(4, 40, 40, 40, fields([{ key: "a", score: 51 }])),
    ],
    1,
  ).fields.a,
  { average: 67, count: 3 },
  "a field average rounds to one decimal",
);
const viewedEmployeeFields = aggregatePeerComparison(
  [
    fact(1, 10, 10, 10, fields([{ key: "a", score: 0 }], [{ key: "c", score: 0 }])),
    fact(2, 80, 80, 80, fields([{ key: "a", score: 100 }], [{ key: "c", score: 100 }])),
  ],
  1,
);
equal(viewedEmployeeFields.fields, { a: { average: 100, count: 1 }, c: { average: 100, count: 1 } }, "the viewed employee's own fields never enter a peer average");
equal(
  aggregatePeerComparison(
    [
      fact(2, 80, 80, 80, fields([{ key: "a", score: 100 }])),
      fact(3, 60, 60, 60, null),
      fact(4, 40, 40, 40, "{not json"),
    ],
    1,
  ).fields,
  { a: { average: 100, count: 1 } },
  "an Attempt with no or corrupt stored result contributes to no field average and never throws",
);
equal(
  aggregatePeerComparison([fact(2, 80, 80, 80, fields([{ key: "a", score: NaN }, { key: "b", score: Infinity }]))], 1).fields,
  {},
  "a non-finite stored field score is treated as a gap, not averaged",
);
equal(
  aggregatePeerComparison([], 1),
  { overall: { average: null, count: 0 }, dimensions: { output: { average: null, count: 0 }, prompt: { average: null, count: 0 } }, fields: {} },
  "no peer Attempts yields no averages, never a fabricated one",
);


// ---------------------------------------------------------------------------
// The Organization- and Question-scoped loader
// ---------------------------------------------------------------------------

/** A comparison object with no peer Attempts for the Question. */
function emptyComparison(): PeerComparison {
  return {
    overall: { average: null, count: 0 },
    dimensions: { output: { average: null, count: 0 }, prompt: { average: null, count: 0 } },
    fields: {},
  };
}

async function integrationTests(): Promise<void> {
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
  const operationsEmployees = employees.filter((employee) => employee.functionSlug === "operations");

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
    Object.keys(conversation.fields),
    conversationFieldKeys,
    "every stored rubric field key has a peer sample",
  );
  assert(
    Object.values(conversation.fields).every((sample) => sample.average === 100 && sample.count === 4),
    "every seeded Conversation field averages the four peers and counts them",
  );
  assert(
    !Object.hasOwn(conversation.fields, "del_historical_note"),
    "no field key is invented when no stored result carries it",
  );

  console.log("Historical gaps are skipped, not scored as zero");
  const [gapEmployee] = operationsEmployees.filter(
    (employee) => !seededRows.some((row) => row.employeeId === employee.id),
  );
  if (!gapEmployee) throw new Error("A free operations employee is required for the gap fixture.");
  const outputFields = conversationQuestion.fields
    .filter((field) => field.dimension === "output")
    .map((field) => ({ key: field.key, score: 0 }));
  const promptFields = conversationQuestion.fields
    .filter((field) => field.dimension === "prompt")
    .map((field) => ({ key: field.key, score: 0 }));
  const omittedOutput = outputFields.find((field) => field.key === "del_fact_vs_inference");
  const nulledPrompt = promptFields.find((field) => field.key === "conv_verification");
  if (!omittedOutput || !nulledPrompt) throw new Error("The expected pilot rubric field keys are missing.");
  const gappedResult = {
    fieldResults: outputFields.filter((field) => field.key !== omittedOutput.key),
    promptFieldResults: promptFields.map((field) =>
      field.key === nulledPrompt.key ? { ...field, score: null } : field,
    ),
  };
  // The stored per-field results also carry one historical key the live instrument
  // no longer has; the seam keeps it as a real sample rather than dropping history.
  gappedResult.fieldResults = [...gappedResult.fieldResults, { key: "del_historical_note", score: 100 }];
  await insertAttempt(organizationId, {
    questionId: conversationQuestion.id,
    employeeId: gapEmployee.id,
    promptText: null,
    selectedOptions: null,
    agentOutput: null,
    result: gappedResult,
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
    gapped.fields.conv_verification,
    { average: 100, count: 4 },
    "a null stored field score is a gap, not a zero, and the count reflects only the attempted values",
  );
  equal(
    gapped.fields.del_historical_note,
    { average: 100, count: 1 },
    "a historical field key keeps its real sample rather than being dropped",
  );

  console.log("Only scored Attempts at the same Question enter the aggregate");
  const nonScoredValues = [
    { employeeId: gapEmployee.id, status: "scoring" as const, weightedTotal: null, rubricSnapshot: "{}" },
    { employeeId: gapEmployee.id, status: "unscored" as const, weightedTotal: null, rubricSnapshot: "{}" },
    { employeeId: gapEmployee.id, status: "failed" as const, weightedTotal: null, rubricSnapshot: "{}" },
  ];
  await getDb()
    .insert(attempts)
    .values(
      nonScoredValues.map((value) => ({
        organizationId,
        questionId: conversationQuestion.id,
        ...value,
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
  equal(
    (await getPeerComparison(organizationId, oeQuestion.id, viewedEmployeeId)).overall.count,
    18,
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

  equal(
    await getPeerComparison(organizationId + 999, conversationQuestion.id, viewedEmployeeId),
    emptyComparison(),
    "an Organization outside the tenant reads no Attempts",
  );

  await closeQueueClient();
  await closeDb();
}

async function main(): Promise<void> {
  await integrationTests();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
