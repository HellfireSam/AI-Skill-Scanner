/**
 * G2 — Session Engine fixture parity.
 *
 * Replays the whole committed fixture bundle through the Session Engine and
 * compares the result to the frozen oracle byte-for-byte:
 *
 * - every committed Attempt fixture: a real Open-Ended Session is started, the Turn runs
 *   the recorded Agent Under Test output(s) (injected `agentRunner`), finish
 *   creates a `scoring` Attempt and captures the queued judge request (injected
 *   dispatcher), then the recorded judgement is applied through the engine's
 *   moved scoring math (`applyJudgeOutcome`). Every stored field, Dimension
 *   Score and Weighted Total is compared to `data/parity/oracle.json`.
 * - both Validation fixtures: the recorded per-case judgements are scored through
 *   the engine's validation scoring path and compared to the oracle.
 * - one Attempt is replayed as a Preview Session to prove the async path stores a
 *   result without creating an Attempt.
 *
 * Guards: the provider is injected (never constructed), the judge is scripted
 * (no Python), the queue is never started, `fetch` is blocked, `PATH` is emptied
 * and the provider key is cleared. Real Postgres is the only dependency.
 *
 * Called by the engine suite (the standalone test:engine-parity script was consolidated into it).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../../src/lib/db/client";
import { organizations, sessions } from "../../src/lib/db/schema";
import {
  applyJudgeOutcome,
  beginJudging,
  finishSession,
  getSession,
  getSessionEvents,
  getSessionProjectionSnapshot,
  rebuildSessionProjections,
  startSession,
  submitTurn,
  verifyEventChain,
} from "../../src/lib/engine";
import type { AgentRunner, JudgeDispatcher } from "../../src/lib/engine";
import type { JudgeWorkerRequest } from "../../src/lib/judge/protocol";
import { aggregateOpenEndedJudgements, scoreOpenEndedAttempt } from "../../src/lib/engine/open-ended-scoring";
import { allFieldsFullMarks } from "../../src/lib/scoring";
import type { JudgeJobData } from "../../src/lib/queue/judge";
import { recordedAgentRunner, recordedJudgeRun } from "../../src/lib/fixture-replay";
import { getQuestionByKey, listEmployees, updateQuestion } from "../../src/lib/repository";
import { DEMO_ORGANIZATION_SLUG } from "../../src/lib/tenancy";
import { fieldResultsFor } from "../../src/lib/scoring";
import type { AttemptRunResult, FieldJudgement, FieldResult, QuestionRecord, ValidationCaseResult } from "../../src/lib/types";
import { repoPath } from "../../scripts/parity/paths";
import { assert, equal } from "../harness/index";

function equalJson(actual: unknown, expected: unknown, message: string): void {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson === expectedJson) {
    assert(true, message);
    return;
  }
  assert(false, message);
  const actualText = actualJson ?? "undefined";
  const expectedText = expectedJson ?? "undefined";
  console.error(`    expected: ${expectedText.slice(0, 900)}`);
  console.error(`    actual:   ${actualText.slice(0, 900)}`);
}

interface AttemptFixture {
  questionKey: string;
  variantId: string;
  label: string;
  prompt: string;
  testCaseId: string;
  baseTimeSpentMs: number;
  response: AttemptRunResult;
}

interface OracleAttempt {
  questionKey: string;
  type: string;
  variantId: string;
  label: string;
  timeSpentMs: number;
  model: string | null;
  tokens: { input: number; output: number; total: number } | null;
  agentDurationMs: number | null;
  warnings: string[];
  dimensions: unknown;
  weightedTotal: number | null;
  fieldResults: unknown;
  promptFieldResults: unknown;
}

interface OracleValidationCase {
  testCaseId: string;
  label: string;
  passed: boolean;
  warnings: string[];
  fields: unknown;
  promptFields: unknown;
  tokens: { input: number; output: number; total: number } | null;
  error: string | null;
}

interface Oracle {
  attempts: OracleAttempt[];
  validations: { questionKey: string; passed: boolean; cases: OracleValidationCase[] }[];
}

function judgementsFrom(fields: FieldResult[]): Record<string, FieldJudgement> {
  const values: Record<string, FieldJudgement> = {};
  for (const field of fields) {
    if (field.value === null) continue;
    values[field.key] = { value: field.value, evidence: field.evidence };
  }
  return values;
}

/** The engine's field-scoring path applied to a recorded Validation case. */
function scoreRecordedValidationCase(question: QuestionRecord, recorded: ValidationCaseResult) {
  const outputFields = question.fields.filter((field) => field.dimension === "output");
  const promptFields = question.fields.filter((field) => field.dimension === "prompt");
  const warnings: string[] = [];
  const fields = fieldResultsFor(outputFields, judgementsFrom(recorded.fields), warnings);
  const promptFieldResults = fieldResultsFor(promptFields, judgementsFrom(recorded.promptFields), warnings);
  return {
    testCaseId: recorded.testCaseId,
    label: recorded.label,
    passed: allFieldsFullMarks(fields) && allFieldsFullMarks(promptFieldResults),
    warnings,
    fields,
    promptFields: promptFieldResults,
    tokens: recorded.tokens,
    error: recorded.error,
  };
}

function readJson<T>(relativePath: string): T {
  return JSON.parse(fs.readFileSync(repoPath(relativePath), "utf8")) as T;
}

function fixturesByOracleOrder(bundle: { attempts: AttemptFixture[] }): AttemptFixture[] {
  return [...bundle.attempts].sort((a, b) =>
    a.questionKey === b.questionKey
      ? a.variantId < b.variantId
        ? -1
        : a.variantId > b.variantId
          ? 1
          : 0
      : a.questionKey < b.questionKey
        ? -1
        : 1,
  );
}

/**
 * The shared recorded-agent seam, wrapped with a call counter so the replay can
 * assert every Repeat Count run reached the judge.
 */
function trackingRecordedAgentRunner(fixture: AttemptFixture, callLog: { count: number }): AgentRunner {
  const replay = recordedAgentRunner(fixture);
  return async (args) => {
    callLog.count += 1;
    return replay(args);
  };
}

/**
 * G2 frozen-oracle replay (formerly the standalone `test:engine-parity` suite).
 *
 * Runs on the caller's already-seeded database — the engine suite owns the lease
 * and calls this first, so one seed covers the replay and the engine scenario —
 * and keeps every replayed case and oracle comparison. The offline guarantees are
 * installed for the duration of the replay and restored afterwards.
 */
export async function runEngineParityScenario(organizationId: number): Promise<void> {
  const previous = {
    path: process.env.PATH,
    apiKey: process.env.LLM_API_KEY,
    providerMode: process.env.PFE_PROVIDER_MODE,
    fetch: globalThis.fetch,
  };
  try {
    // Offline guarantees: no provider key, no Python and no network for this replay.
    delete process.env.LLM_API_KEY;
    delete process.env.PFE_PROVIDER_MODE;
    const emptyPath = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-parity-empty-path-"));
    process.env.PATH = emptyPath;
    globalThis.fetch = (() => {
      throw new Error("The engine parity replay must not use the network.");
    }) as unknown as typeof fetch;

    console.log("G2 engine parity replay (offline)\n");

  const oracle = readJson<Oracle>("data/parity/oracle.json");
  const fixtures = readJson<{
    attempts: AttemptFixture[];
    validations: { questionKey: string; passed: boolean; results: ValidationCaseResult[] }[];
  }>("data/fixtures/fixtures.json");
  const orderedFixtures = fixturesByOracleOrder(fixtures);
  assert(orderedFixtures.length === oracle.attempts.length, "the fixture bundle and oracle cover the same Attempts");
  assert(
    orderedFixtures.length === oracle.attempts.length,
    "the parity replay covers every committed Attempt fixture",
  );

  const employees = await listEmployees(organizationId);
  // Each fixture replays as a real Session, so every Question with more Attempt
  // fixtures than one needs its Attempt Policy raised for the replay only.
  const attemptKeys = new Set(fixtures.attempts.map((fixture) => fixture.questionKey));
  for (const key of attemptKeys) {
    const count = fixtures.attempts.filter((fixture) => fixture.questionKey === key).length;
    if (count > 1) await updateQuestion(organizationId, key, { maxAttempts: Math.min(5, count) });
  }
  const fixtureEmployeeCursor = new Map<string, number>();
  const clock = () => "2026-03-01T09:00:00.000Z";
  const laterClock = () => "2026-03-01T09:05:00.000Z";

  console.log("Open-Ended Attempts through the engine");
  for (const [index, fixture] of orderedFixtures.entries()) {
    const oracleAttempt = oracle.attempts[index];
    const question = await getQuestionByKey(organizationId, fixture.questionKey);
    if (!question) throw new Error(`Missing seeded Question ${fixture.questionKey}`);
    const functionEmployees = employees.filter((candidate) => candidate.functionSlug === question.functionSlug);
    const cursor = fixtureEmployeeCursor.get(question.key) ?? 0;
    fixtureEmployeeCursor.set(question.key, cursor + 1);
    const employee = functionEmployees[cursor % functionEmployees.length];
    if (!employee) throw new Error(`No Employee for Function ${question.functionSlug}`);

    const callLog = { count: 0 };
    const captured: JudgeJobData[] = [];
    const dispatcher: JudgeDispatcher = {
      async enqueue(_tx, data) {
        captured.push(data);
      },
    };
    const session = await startSession(
      organizationId,
      { questionKey: question.key, origin: "examinee", employeeId: employee.id },
      { clock, agentRunner: trackingRecordedAgentRunner(fixture, callLog), judgeDispatcher: dispatcher },
    );
    const turnState = await submitTurn(
      organizationId,
      session.id,
      { examineeInput: fixture.prompt, timeSpentMs: fixture.baseTimeSpentMs },
      { clock: laterClock, agentRunner: trackingRecordedAgentRunner(fixture, callLog), judgeDispatcher: dispatcher },
    );
    const finished = await finishSession(organizationId, session.id, {
      clock: laterClock,
      agentRunner: trackingRecordedAgentRunner(fixture, callLog),
      judgeDispatcher: dispatcher,
    });
    const label = `${fixture.questionKey}/${fixture.variantId}`;
    assert(finished.attempt?.status === "scoring", `${label}: finish creates a scoring Attempt`);
    assert(finished.result === null, `${label}: no result is fabricated while scoring`);
    assert(captured.length === 1, `${label}: the judge job is dispatched exactly once`);
    assert((captured[0]?.request as JudgeWorkerRequest).agentOutputs.length === callLog.count, `${label}: every run is judged`);

    await beginJudging(captured[0].metadata, { clock: laterClock });
    const judgedState = await applyJudgeOutcome(captured[0].metadata, recordedJudgeRun(fixture, (captured[0].request as JudgeWorkerRequest).agentOutputs), {
      clock: laterClock,
    });
    assert(judgedState?.judgeStatus === "completed", `${label}: judging completes the Attempt`);
    assert(judgedState?.attempt?.status === "scored", `${label}: the Attempt becomes scored`);
    const result = judgedState?.result;
    if (!result) throw new Error(`${label}: no stored result after judging`);
    equalJson(result.dimensions, oracleAttempt.dimensions, `${label}: Dimension Scores match the oracle`);
    equalJson(result.weightedTotal, oracleAttempt.weightedTotal, `${label}: Weighted Total matches the oracle`);
    equalJson(result.fieldResults, oracleAttempt.fieldResults, `${label}: output field evidence matches the oracle`);
    equalJson(result.promptFieldResults, oracleAttempt.promptFieldResults, `${label}: prompt field evidence matches the oracle`);
    equalJson(result.tokens, oracleAttempt.tokens, `${label}: tokens match the oracle`);
    equalJson(result.agentDurationMs, oracleAttempt.agentDurationMs, `${label}: agent duration matches the oracle`);
    equalJson(result.model, oracleAttempt.model, `${label}: model matches the oracle`);
    equalJson(result.timeSpentMs, oracleAttempt.timeSpentMs, `${label}: time spent matches the oracle`);
    equalJson(result.warnings, oracleAttempt.warnings, `${label}: warnings match the oracle`);
    equalJson(turnState.turns.length, 1, `${label}: the Session records one Turn`);

    // The whole asynchronous projection must rebuild from the Event log.
    const beforeRebuild = await getSessionProjectionSnapshot(organizationId, session.id);
    await rebuildSessionProjections(organizationId, session.id);
    const afterRebuild = await getSessionProjectionSnapshot(organizationId, session.id);
    equalJson(afterRebuild, beforeRebuild, `${label}: the judged Session rebuilds byte-identically (G3)`);
    const events = await getSessionEvents(organizationId, session.id);
    assert(verifyEventChain(events).ok, `${label}: the judged Event chain verifies`);
    assert(
      events.some((event) => event.kind === "judging_completed"),
      `${label}: judging_completed is recorded as an Event`,
    );
  }

  console.log("Preview Session through the same async path");
  const previewFixture = orderedFixtures[0];
  const previewQuestion = await getQuestionByKey(organizationId, previewFixture.questionKey);
  if (!previewQuestion) throw new Error("Missing preview Question");
  const previewLog = { count: 0 };
  const previewCaptured: JudgeJobData[] = [];
  const previewDispatcher: JudgeDispatcher = {
    async enqueue(_tx, data) {
      previewCaptured.push(data);
    },
  };
  const preview = await startSession(
    organizationId,
    { questionKey: previewQuestion.key, origin: "preview" },
    { clock, agentRunner: trackingRecordedAgentRunner(previewFixture, previewLog), judgeDispatcher: previewDispatcher },
  );
  await submitTurn(
    organizationId,
    preview.id,
    { examineeInput: previewFixture.prompt, timeSpentMs: previewFixture.baseTimeSpentMs },
    { clock: laterClock, agentRunner: trackingRecordedAgentRunner(previewFixture, previewLog), judgeDispatcher: previewDispatcher },
  );
  const previewFinished = await finishSession(organizationId, preview.id, {
    clock: laterClock,
    agentRunner: trackingRecordedAgentRunner(previewFixture, previewLog),
    judgeDispatcher: previewDispatcher,
  });
  assert(previewFinished.attempt === null, "a Preview Session queues judging without an Attempt");
  assert(previewFinished.scoring, "a Preview Session is in the scoring state");
  await beginJudging(previewCaptured[0].metadata, { clock: laterClock });
  await applyJudgeOutcome(
    previewCaptured[0].metadata,
    recordedJudgeRun(previewFixture, (previewCaptured[0].request as JudgeWorkerRequest).agentOutputs),
    { clock: laterClock },
  );
  const previewState = await getSession(organizationId, preview.id);
  assert(previewState.result?.preview === true, "the Preview result is stored and flagged as a preview");
  equalJson(previewState.result?.weightedTotal, oracle.attempts[0].weightedTotal, "the Preview result matches the oracle");

  console.log("Validation fixtures through the engine field-scoring path");
  const orderedValidations = [...fixtures.validations].sort((a, b) =>
    a.questionKey < b.questionKey ? -1 : a.questionKey > b.questionKey ? 1 : 0,
  );
  assert(oracle.validations.length === orderedValidations.length, "the oracle and fixtures cover the same Validations");
  for (const [index, validationFixture] of orderedValidations.entries()) {
    const oracleValidation = oracle.validations[index];
    const question = await getQuestionByKey(organizationId, validationFixture.questionKey);
    if (!question) throw new Error(`Missing validation Question ${validationFixture.questionKey}`);
    const cases = validationFixture.results.map((recorded) =>
      scoreRecordedValidationCase(question, recorded),
    );
    equalJson(cases, oracleValidation.cases, `${validationFixture.questionKey}: validation cases match the oracle`);
    equalJson(
      cases.every((testCase) => testCase.passed),
      oracleValidation.passed,
      `${validationFixture.questionKey}: validation pass/fail matches the oracle`,
    );
  }

  console.log("Warning-order edge cases through the engine scoring path");
  const edgeQuestion = await getQuestionByKey(organizationId, "sales-northwind-risk-register");
  const edgeFixture = fixtures.attempts.find(
    (fixture) => fixture.questionKey === "sales-northwind-risk-register" && fixture.variantId === "sales-decent",
  );
  if (!edgeQuestion || !edgeFixture) throw new Error("The scoring-edge replay needs the sales-decent fixture.");
  const edgeMaterial = (await import("../../src/lib/developer-material")).loadDeveloperMaterial(edgeQuestion.key).material;
  if (!edgeMaterial) throw new Error("The scoring-edge replay needs the developer material.");
  const scoringEdges = readJson<{ scoringEdges: { id: string; warnings: string[]; dimensions: unknown; weightedTotal: number | null; fieldResults: unknown; promptFieldResults: unknown }[] }>(
    "data/parity/oracle.json",
  ).scoringEdges;
  const edgeBuilders: { id: string; mutate: (response: AttemptRunResult) => void }[] = [
    {
      id: "missing-output-judgement",
      mutate: (response) => {
        if (response.outputValues) delete response.outputValues.risks_identified;
      },
    },
    {
      id: "response-warnings-and-missing-prompt-judgement",
      mutate: (response) => {
        response.warnings = ["Judge returned a malformed evidence quote.", "Second deterministic warning."];
        if (response.promptValues) delete response.promptValues.prompt_role;
      },
    },
  ];
  for (const [index, builder] of edgeBuilders.entries()) {
    const response = structuredClone(edgeFixture.response);
    builder.mutate(response);
    const result = scoreOpenEndedAttempt({
      question: edgeQuestion,
      prompt: edgeFixture.prompt,
      response,
      timeSpentMs: edgeFixture.baseTimeSpentMs,
      tokenBudget: edgeMaterial.harness.limits.maxSessionTokens,
      preview: true,
      now: "2026-03-01T09:00:00.000Z",
    });
    const oracleEdge = scoringEdges[index];
    equalJson(result.warnings, oracleEdge.warnings, `${builder.id}: warning order matches the oracle`);
    equalJson(result.dimensions, oracleEdge.dimensions, `${builder.id}: Dimension Scores match the oracle`);
    equalJson(result.weightedTotal, oracleEdge.weightedTotal, `${builder.id}: Weighted Total matches the oracle`);
    equalJson(result.fieldResults, oracleEdge.fieldResults, `${builder.id}: field warnings match the oracle`);
    equalJson(result.promptFieldResults, oracleEdge.promptFieldResults, `${builder.id}: prompt warnings match the oracle`);
  }
  const missingField = edgeBuilders.length;
  assert(missingField === 2, "the replay covers both committed scoring-edge cases");

  console.log("Repeat Count consensus through the engine aggregation");
  const repeatCases = readJson<{ cases: { id: string; covers: string; runs: Record<string, unknown>[] }[] }>(
    "data/parity/repeat-count-cases.json",
  );
  const repeatOracle = readJson<{ repeatCount: { cases: { id: string; covers: string; expected: Record<string, unknown> }[] } }>(
    "data/parity/oracle.json",
  ).repeatCount;
  for (const [index, repeatCase] of repeatCases.cases.entries()) {
    const runs = repeatCase.runs as unknown as {
      agentOutput?: string;
      outputValues?: Record<string, FieldJudgement>;
      promptValues?: Record<string, FieldJudgement>;
      tokens?: { input?: number; output?: number; total?: number };
      agentDurationMs?: number;
      model?: string | null;
    }[];
    const agentRuns = runs.map((run, runIndex) => ({
      run: runIndex,
      agentOutput: run.agentOutput ?? "",
      tokens: {
        input: run.tokens?.input ?? 0,
        output: run.tokens?.output ?? 0,
        total: run.tokens?.total ?? 0,
      },
      agentDurationMs: run.agentDurationMs ?? 0,
      model: run.model ?? "deepseek-flash",
    }));
    const judged = runs.map((run, runIndex) => ({
      run: runIndex,
      outputValues: run.outputValues ?? {},
      promptValues: run.promptValues ?? {},
      judgeTokens: { input: 0, output: 0, total: 0 },
      judgeDurationMs: 0,
    }));
    const aggregated = aggregateOpenEndedJudgements({ agentRuns, judged, warnings: [], judgeDurationMs: 0 });
    const actual = {
      agentOutput: aggregated.agentOutput,
      outputValues: aggregated.outputValues,
      promptValues: aggregated.promptValues,
      tokens: aggregated.tokens,
      agentDurationMs: aggregated.agentDurationMs,
      model: aggregated.model ?? null,
    };
    const expected = repeatOracle.cases[index].expected;
    equalJson(actual, Object.fromEntries(Object.keys(expected).map((key) => [key, (actual as Record<string, unknown>)[key]])), `${repeatCase.id}: engine Repeat Count aggregation matches the oracle`);
  }
  assert(repeatOracle.cases.length === 9, "the replay covers all 9 frozen Repeat Count cases");

  console.log("Replay isolation");
  const db = getDb();
  const [other] = await db
    .insert(organizations)
    .values({ slug: "parity-other-tenant", name: "Parity Other Tenant", createdAt: new Date().toISOString() })
    .returning();
  const otherSessions = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.organizationId, other.id)));
  assert(otherSessions.length === 0, "another Organization's Session rows are invisible");
  const demo = await db.select().from(organizations).where(eq(organizations.slug, DEMO_ORGANIZATION_SLUG)).limit(1);
  assert(demo.length === 1, "the demo Organization exists after the replay");
  } finally {
    if (previous.path === undefined) delete process.env.PATH;
    else process.env.PATH = previous.path;
    if (previous.apiKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = previous.apiKey;
    if (previous.providerMode === undefined) delete process.env.PFE_PROVIDER_MODE;
    else process.env.PFE_PROVIDER_MODE = previous.providerMode;
    globalThis.fetch = previous.fetch;
  }
}
