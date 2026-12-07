/**
 * The Conversation Submission seam (#143).
 *
 * The examinee no longer declares a Submission: the engine composes it from the
 * Active Path at finish, and the same composition feeds the confirm dialog and
 * evidence derivation. This pure suite pins the one composition (final reply text,
 * Agent-generated Active-Path Artifacts only, in Event order, displaced branches
 * excluded), the stored Submission shape, and the new one-Turn finish rule with
 * the retired content rule gone. No database, browser or network is needed.
 *
 * Run with: npm run test:submission
 */

import {
  composeConversationSubmission,
  submissionColumns,
  submissionFromColumns,
} from "../src/lib/engine/submission";
import { buildConversationEvidence } from "../src/lib/engine/conversation";
import { reduceSessionEvents } from "../src/lib/engine/projections";
import { finishBlocker, SUBMISSION_TURNS_MESSAGE } from "../src/lib/submission-draft";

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

function equal(actual: unknown, expected: unknown, message: string): void {
  assert(JSON.stringify(actual) === JSON.stringify(expected), message);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

const AT = "2026-02-02T09:30:00.000Z";

console.log("Finish rule: at least one Turn, nothing else");
equal(finishBlocker(true), null, "a Session with a Turn can finish");
equal(finishBlocker(false), SUBMISSION_TURNS_MESSAGE, "a zero-Turn Session is still refused");
assert(SUBMISSION_TURNS_MESSAGE.includes("at least one Turn"), "the refusal names the one Turn rule");
assert(
  !["isEmpty", "text", "file", "attach"].some((word) => SUBMISSION_TURNS_MESSAGE.includes(word)),
  "the retired content rule is never restated",
);

console.log("\nComposition from the Active Path");
const turns = [
  { id: 11, agentOutput: "First reply." },
  { id: 12, agentOutput: "Draft final reply." },
  { id: 13, agentOutput: "The final reply on the active path." },
];
const artifacts = [
  { id: 101, kind: "generated" as const, turnId: 11 },
  { id: 102, kind: "turn_input" as const, turnId: 12 },
  { id: 103, kind: "generated" as const, turnId: 13 },
  { id: 104, kind: "submission" as const, turnId: null },
  { id: 105, kind: "generated" as const, turnId: 99 },
];
const composed = composeConversationSubmission({ activePath: turns, artifacts, updatedAt: AT });
assert(composed !== null, "a non-empty Active Path composes a Submission");
equal(composed?.text, "The final reply on the active path.", "the text is the final Turn's Agent reply on the Active Path");
equal(
  composed?.artifactIds,
  [101, 103],
  "only Agent-generated Artifacts whose producing Turn is on the Active Path are attached, in Event order",
);
equal(composed?.updatedAt, AT, "the finish timestamp is stored as the Submission revision time");
assert(
  !(composed?.artifactIds ?? []).includes(102),
  "a Turn-input Artifact is Turn evidence, never the deliverable",
);
assert(
  !(composed?.artifactIds ?? []).includes(104),
  "a legacy manual Submission attachment is not part of the composed deliverable",
);

console.log("\nDisplaced branches are excluded");
const displaced = [
  { id: 21, agentOutput: "Displaced root reply." },
  { id: 22, agentOutput: "Displaced child reply." },
  { id: 23, agentOutput: "Edited root reply." },
  { id: 24, agentOutput: "Edited child final reply." },
];
const displacedArtifacts = [
  { id: 201, kind: "generated" as const, turnId: 21 },
  { id: 202, kind: "generated" as const, turnId: 22 },
  { id: 203, kind: "generated" as const, turnId: 23 },
  { id: 204, kind: "generated" as const, turnId: 24 },
];
const activeAfterBranch = [displaced[2], displaced[3]];
equal(
  composeConversationSubmission({ activePath: activeAfterBranch, artifacts: displacedArtifacts, updatedAt: AT })?.artifactIds,
  [203, 204],
  "only Artifacts produced on the Active Path are attached",
);
equal(
  composeConversationSubmission({ activePath: activeAfterBranch, artifacts: displacedArtifacts, updatedAt: AT })?.text,
  "Edited child final reply.",
  "the final reply is the Active Path leaf, not the displaced branch",
);
equal(
  composeConversationSubmission({ activePath: [], artifacts: displacedArtifacts, updatedAt: AT }),
  null,
  "an empty Active Path composes no Submission at all",
);

console.log("\nStored Submission shape is unchanged");
const stored = composed!;
const columns = submissionColumns(stored);
equal(columns.submissionText, stored.text, "the text column keeps its name and value");
equal(columns.submissionArtifactIds, JSON.stringify([101, 103]), "Artifact ids are stored as JSON");
equal(columns.submissionUpdatedAt, AT, "the revision time column keeps its name");
equal(
  submissionFromColumns({ submissionText: columns.submissionText, submissionArtifactIds: columns.submissionArtifactIds, submissionUpdatedAt: columns.submissionUpdatedAt }),
  stored,
  "the stored row round-trips through the existing Submission shape",
);
equal(
  submissionFromColumns({ submissionText: null, submissionArtifactIds: "[]", submissionUpdatedAt: null }),
  null,
  "a Session with no Submission row still decodes to null",
);

console.log("\nLegacy stored Submissions are never recomposed in evidence");
{
  const turn = {
    id: 501,
    organizationId: 1,
    sessionId: 7,
    parentTurnId: null,
    seq: 1,
    examineeInput: "Draft the brief.",
    selectedOptions: null,
    status: "complete" as const,
    timeSpentMs: 1_000,
    runsJson: null,
    aggregatedJson: null,
    agentOutput: "The final reply the legacy Session stored.",
    tokensJson: JSON.stringify({ input: 10, output: 5, total: 15 }),
    agentDurationMs: 100,
    modelId: "deepseek-flash",
    judgeDurationMs: null,
    warningsJson: null,
    toolsJson: null,
    skillsJson: null,
    inputsJson: null,
    steps: null,
    tokensTotal: 15,
    costAmount: 0,
    costCurrency: "USD",
    clientRequestId: "legacy-turn",
    createdAt: AT,
    completedAt: AT,
  };
  const session = {
    id: 7,
    organizationId: 1,
    questionId: 3,
    employeeId: 5,
    origin: "examinee" as const,
    status: "finished" as const,
    harnessVersion: 1,
    configHash: "a".repeat(64),
    materialHash: null,
    modelId: "deepseek-flash",
    configurationVersion: 1,
    harnessHash: null,
    effectivePrompt: null,
    liveTestCaseId: null,
    tokenBudget: 12_000,
    executionBudgetMs: null,
    rubricSnapshot: "{}",
    judgeStatus: null,
    judgeError: null,
    submission: { text: "The declared brief the legacy Attempt stored.", artifactIds: [77], updatedAt: AT },
    timeLimitSeconds: 600,
    startedAt: AT,
    endedAt: AT,
    lastEventSeq: 3,
    createdAt: AT,
  };
  const legacyEvidence = buildConversationEvidence({
    session,
    turns: [turn],
    activePath: [turn],
    artifacts: [],
    events: [],
    endedAt: AT,
  });
  equal(
    legacyEvidence.submission,
    { text: "The declared brief the legacy Attempt stored.", artifactIds: [77], updatedAt: AT },
    "a legacy Attempt keeps its stored Submission with no backfill",
  );
  const derivedEvidence = buildConversationEvidence({
    session: { ...session, submission: null },
    turns: [turn],
    activePath: [turn],
    artifacts: [],
    events: [],
    endedAt: AT,
  });
  equal(
    derivedEvidence.submission?.text,
    "The final reply the legacy Session stored.",
    "only a Session with no stored Submission derives it from the Active Path",
  );
}

console.log("\nHistorical and new finishing Events both replay");
// The event replay is pure: no database connection is opened by this test. A
// Session created before #143 recorded declared Submissions as submission_updated
// Events; a new one carries the composed Submission on its finishing Event.
function event(seq: number, kind: string, payload: Record<string, unknown>) {
  return {
    id: seq,
    organizationId: 1,
    sessionId: 7,
    seq,
    kind,
    actor: "engine" as const,
    payload,
    prevHash: "",
    hash: "",
    createdAt: AT,
  };
}
function sessionSnapshot(): Record<string, unknown> {
  return {
    id: 7,
    organizationId: 1,
    questionId: 3,
    employeeId: 5,
    origin: "examinee",
    status: "active",
    harnessVersion: 1,
    configHash: "a".repeat(64),
    materialHash: null,
    modelId: "deepseek-flash",
    configurationVersion: 1,
    harnessHash: null,
    effectivePrompt: null,
    liveTestCaseId: null,
    tokenBudget: 12_000,
    executionBudgetMs: null,
    rubricSnapshot: "{}",
    judgeStatus: null,
    judgeError: null,
    submission: null,
    timeLimitSeconds: 600,
    startedAt: AT,
    endedAt: null,
    lastEventSeq: 0,
    createdAt: AT,
  };
}
const historical = reduceSessionEvents([
  event(1, "session_started", { session: sessionSnapshot() }),
  event(2, "submission_updated", {
    submission: { text: "Legacy declared brief.", artifactIds: [9], updatedAt: AT },
  }),
  event(3, "session_finished", { status: "finished", endedAt: AT, resultJson: null, attempt: null }),
] as never);
equal(
  historical.session.submission,
  { text: "Legacy declared brief.", artifactIds: [9], updatedAt: AT },
  "a historical Session keeps the declared Submission it replayed from submission_updated",
);
const fresh = reduceSessionEvents([
  event(1, "session_started", { session: sessionSnapshot() }),
  event(2, "session_finished", {
    status: "finished",
    endedAt: AT,
    resultJson: null,
    attempt: null,
    submission: { text: "Composed final reply.", artifactIds: [11], updatedAt: AT },
  }),
] as never);
equal(
  fresh.session.submission,
  { text: "Composed final reply.", artifactIds: [11], updatedAt: AT },
  "a new Session recreates its composed Submission from the finishing Event",
);
equal(
  reduceSessionEvents([event(1, "session_started", { session: sessionSnapshot() })] as never).session.submission,
  null,
  "a Session that has not finished has no Submission",
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
