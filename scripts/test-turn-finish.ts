/**
 * Turn/finish seam (#354).
 *
 * Drives the new internal engine modules directly against the test Postgres —
 * Turn intake, Agent run, Turn commit, Session finish and the Session commit
 * kernel — with a scripted clock, fake Agent runners and a fake judge dispatcher.
 * No provider transport, Python, browser or HTTP is involved.
 *
 * Pins:
 * - intake idempotent replay, branching validation and pre-call (token-cap)
 *   refusal through the one refusal recorder;
 * - Agent-run completed, blocked (Tool-step limit) and interrupted (Stop) outcomes,
 *   including a Stop that lands after the reply and aborts the commit;
 * - Turn commit rows/Events/usage, refusal/interruption records and the Event
 *   hash chain;
 * - Session finish Submission/scoring/Session-record/judge dispatch, and the
 *   lifecycle rule that a multi-Turn Conversation creates no Session record or
 *   judge job before explicit finish or time-limit expiry;
 * - the kernel's locked active-Session re-check and projection-rebuild parity.
 *
 * Run with: npm run test:turn-finish
 */

import { and, eq } from "drizzle-orm";
import { AgentRunError } from "../src/lib/harness";
import { getDb } from "../src/lib/db/client";
import { usageRecords } from "../src/lib/db/schema";
import {
  finishSession,
  getSession,
  getSessionEvents,
  getSessionProjectionSnapshot,
  interruptSessionTurn,
  rebuildSessionProjections,
  startSession,
  verifyEventChain,
} from "../src/lib/engine";
import { runAgentTurn } from "../src/lib/engine/agent-run";
import { deleteSessionRow, findSession } from "../src/lib/engine/repository";
import { finalizeSession } from "../src/lib/engine/session-finish";
import { runSessionCommit } from "../src/lib/engine/session-commit";
import { commitTurn } from "../src/lib/engine/turn-commit";
import { intakeTurn } from "../src/lib/engine/turn-intake";
import type {
  EngineOptions,
  AgentRunner,
  ConversationAgentRunner,
  ConversationAgentRunnerArgs,
  JudgeDispatcher,
} from "../src/lib/engine";
import type { JudgeJobData } from "../src/lib/queue/judge";
import { SessionEngineError } from "../src/lib/engine/types";
import {
  countAttempts,
  getQuestionByKey,
  insertEmployee,
  listEmployees,
} from "../src/lib/repository";
import { scoreMultipleChoice } from "./parity/legacy-scoring";
import { suite, assert, equal, database, makeClock } from "../tests/harness/index";

suite("turn-finish", async () => {
  const { databaseName, summary } = await database("legacy");
  console.log(`Turn/finish seam test against database "${databaseName}"\n`);
  const organizationId = summary.organization.id;

  const conversation = await getQuestionByKey(organizationId, "sales-northwind-client-brief");
  if (!conversation) throw new Error("The seeded Conversation Question is missing.");
  const mcQuestion = await getQuestionByKey(organizationId, "it-json-incident-extraction");
  if (!mcQuestion) throw new Error("The seeded Multiple Choice Question is missing.");
  const business = (await listEmployees(organizationId)).filter((entry) => entry.functionSlug === "business");
  const it = (await listEmployees(organizationId)).filter((entry) => entry.functionSlug === "it");
  if (business.length === 0 || it.length === 0) throw new Error("The seeded functions are missing.");
  const businessFunctionId = business[0].functionId;
  const businessDepartmentId = business[0].departmentId;
  const itFunctionId = it[0].functionId;
  const itDepartmentId = it[0].departmentId;

  let employeeSequence = 0;
  const freshEmployee = async (label: string, functionId: number, departmentId: number): Promise<number> => {
    employeeSequence += 1;
    return insertEmployee(
      organizationId,
      `Turn Finish ${label} ${employeeSequence}`,
      `turn-finish-${label.toLowerCase()}-${employeeSequence}@hk.pwc.com`,
      functionId,
      departmentId,
      "Senior Consultant",
    );
  };

  function fakeConversationRunner(
    outputFor: (turnIndex: number) => string,
    tokens = { input: 100, output: 50, total: 150 },
  ): { runner: ConversationAgentRunner; calls: ConversationAgentRunnerArgs[] } {
    const calls: ConversationAgentRunnerArgs[] = [];
    const runner: ConversationAgentRunner = async (args) => {
      calls.push(args);
      return { agentOutput: outputFor(args.turnIndex), tokens, agentDurationMs: 240, model: "deepseek-flash" };
    };
    return { runner, calls };
  }

  function captureDispatcher(jobs: JudgeJobData[]): JudgeDispatcher {
    return {
      async enqueue(_tx, data) {
        jobs.push(data);
      },
    };
  }

  async function expectEngineError(
    code: SessionEngineError["code"],
    run: () => Promise<unknown>,
    message: string,
  ): Promise<SessionEngineError | null> {
    try {
      await run();
      assert(false, message);
      return null;
    } catch (error) {
      if (error instanceof SessionEngineError && error.code === code) {
        assert(true, message);
        return error;
      }
      assert(
        false,
        `${message} (threw ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)})`,
      );
      return null;
    }
  }

  console.log("Turn intake: replay, branching and pre-call refusal");
  {
    const clock = makeClock("2026-03-01T09:00:00.000Z");
    const { runner, calls } = fakeConversationRunner((turnIndex) => `Agent reply ${turnIndex + 1} to the brief.`);
    const jobs: JudgeJobData[] = [];
    const options: EngineOptions = {
      clock: clock.clock,
      conversationAgentRunner: runner,
      judgeDispatcher: captureDispatcher(jobs),
    };
    const employeeId = await freshEmployee("intake", businessFunctionId, businessDepartmentId);
    const attemptsBefore = await countAttempts(organizationId, conversation.id);
    const session = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId },
      options,
    );

    clock.advance(20_000);
    const now1 = clock.clock();
    const intake1 = await intakeTurn({
      organizationId,
      sessionId: session.id,
      rawInput: { examineeInput: "Brief the renewal risks.", timeSpentMs: 20_000, clientRequestId: "intake-1" },
      now: now1,
      options,
    });
    assert(intake1.kind === "ready", "the first Turn intake is ready");
    if (intake1.kind !== "ready") throw new Error("expected a ready intake");
    equal(intake1.plan.parentTurnId, null, "the first Turn hangs under the root");
    equal(intake1.plan.history, [], "the first Turn has no history");
    equal(intake1.plan.branch, null, "the first Turn is an append");
    equal(intake1.plan.clientRequestId, "intake-1", "the intake carries the idempotency key");
    equal(intake1.plan.timeSpentMs, 20_000, "the intake clamps the requested time spent");
    equal(intake1.plan.turns.length, 0, "the intake sees no recorded Turns yet");

    const outcome1 = await runAgentTurn({ plan: intake1.plan, options, now: now1 });
    equal(outcome1.kind, "completed", "the Agent run completes without a transport");
    const committed1 = await commitTurn({ plan: intake1.plan, outcome: outcome1, now: now1, options });
    equal(committed1.kind, "committed", "Turn commit records the completed Turn");
    let state = await getSession(organizationId, session.id, { clock: clock.clock });
    equal(state.turns.length, 1, "the Turn is recorded");
    equal(calls.length, 1, "the Agent runner was called once");
    const firstTurnId = state.turns[0].id;

    const replay = await intakeTurn({
      organizationId,
      sessionId: session.id,
      rawInput: { examineeInput: "Brief the renewal risks.", clientRequestId: "intake-1" },
      now: clock.clock(),
      options,
    });
    equal(replay, { kind: "replay", sessionId: session.id }, "a retried request id is an intake replay");
    equal(calls.length, 1, "a replay never calls the Agent runner again");

    clock.advance(5_000);
    const now2 = clock.clock();
    const intake2 = await intakeTurn({
      organizationId,
      sessionId: session.id,
      rawInput: {
        examineeInput: "Sharpen the renewal brief.",
        editTurnId: firstTurnId,
        clientRequestId: "intake-2",
      },
      now: now2,
      options,
    });
    assert(intake2.kind === "ready", "the edit intake is ready");
    if (intake2.kind !== "ready") throw new Error("expected a ready edit intake");
    equal(
      intake2.plan.branch,
      { reason: "edit", displacedTurnId: firstTurnId },
      "editing the first Turn names the displaced Turn",
    );
    equal(intake2.plan.parentTurnId, null, "an edit of the first Turn hangs under the root");
    equal(intake2.plan.history, [], "an edit of the first Turn has no prior history");
    const outcome2 = await runAgentTurn({ plan: intake2.plan, options, now: now2 });
    assert(outcome2.kind === "completed", "the edit Agent run completes");
    const committed2 = await commitTurn({ plan: intake2.plan, outcome: outcome2, now: now2, options });
    equal(committed2.kind, "committed", "Turn commit records the branched Turn");
    state = await getSession(organizationId, session.id, { clock: clock.clock });
    equal(state.turns.length, 2, "the edit creates a sibling Turn");
    equal(state.activePathTurnIds.length, 1, "the Active Path moves to the edited sibling");
    assert(state.activePathTurnIds[0] !== firstTurnId, "the displaced Turn leaves the Active Path");
    const branchEvent = (await getSessionEvents(organizationId, session.id)).find(
      (event) => event.kind === "branch_created",
    );
    assert(branchEvent !== undefined, "a branched Turn records branch_created");
    equal(branchEvent?.payload.reason, "edit", "branch_created names the edit");
    equal(branchEvent?.payload.displacedTurnId, firstTurnId, "branch_created names the displaced Turn");

    await expectEngineError(
      "INVALID_INPUT",
      () =>
        intakeTurn({
          organizationId,
          sessionId: session.id,
          rawInput: {
            examineeInput: "Branch from the displaced Turn.",
            editTurnId: firstTurnId,
            clientRequestId: "intake-3",
          },
          now: clock.clock(),
          options,
        }),
      "editing a displaced Turn is refused by intake",
    );
    equal(calls.length, 2, "a rejected branch never calls the Agent runner");

    // Turn commit writes/Events/usage for both committed Turns.
    const usageRows = await getDb()
      .select()
      .from(usageRecords)
      .where(
        and(eq(usageRecords.organizationId, organizationId), eq(usageRecords.sessionId, session.id)),
      );
    const agentRows = usageRows.filter((row) => row.activity === "agent" && row.turnId !== null);
    equal(agentRows.length, 2, "each committed Turn records one agent usage row linked to the Turn");
    assert(agentRows.some((row) => row.tokensTotal === 150), "the usage row carries the Agent run's token total");
    const sessionEvents = await getSessionEvents(organizationId, session.id);
    for (const kind of ["user_prompt", "model_request", "model_response", "usage", "branch_created"]) {
      assert(
        sessionEvents.some((event) => event.kind === kind),
        `the Turn Event log contains ${kind}`,
      );
    }
    assert(verifyEventChain(sessionEvents).ok, "the Turn Event chain verifies");
    equal(await countAttempts(organizationId, conversation.id), attemptsBefore, "Turns create no Session record");

    // Pre-call refusal: spend the Session token limit exactly, then the next
    // intake is refused before the Agent runs and the refusal is recorded once.
    const capClock = makeClock("2026-03-01T11:00:00.000Z");
    const capLimit = conversation.material?.harness.limits.maxSessionTokens ?? 12_000;
    const capRunner = fakeConversationRunner(() => "The budget reply.", {
      input: Math.max(1, capLimit - 1_000),
      output: Math.min(1_000, capLimit),
      total: capLimit,
    });
    const capOptions: EngineOptions = {
      clock: capClock.clock,
      conversationAgentRunner: capRunner.runner,
      judgeDispatcher: captureDispatcher([]),
    };
    const capEmployee = await freshEmployee("cap", businessFunctionId, businessDepartmentId);
    const capSession = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId: capEmployee },
      capOptions,
    );
    capClock.advance(1_000);
    const capNow = capClock.clock();
    const capIntake = await intakeTurn({
      organizationId,
      sessionId: capSession.id,
      rawInput: { examineeInput: "Use the whole budget.", clientRequestId: "cap-1" },
      now: capNow,
      options: capOptions,
    });
    assert(capIntake.kind === "ready", "the budget turn intake is ready");
    if (capIntake.kind !== "ready") throw new Error("expected a ready budget intake");
    const capOutcome = await runAgentTurn({ plan: capIntake.plan, options: capOptions, now: capNow });
    assert(capOutcome.kind === "completed", "the budget turn Agent run completes");
    const capCommitted = await commitTurn({ plan: capIntake.plan, outcome: capOutcome, now: capNow, options: capOptions });
    equal(capCommitted.kind, "committed", "the budget turn commits exactly at the Session limit");
    const capState = await getSession(organizationId, capSession.id, { clock: capClock.clock });
    equal(capState.tokenUsage.used, capLimit, "the Session spent its token limit exactly");

    capClock.advance(1_000);
    const refused = await expectEngineError(
      "GUARDRAIL_BLOCKED",
      () =>
        intakeTurn({
          organizationId,
          sessionId: capSession.id,
          rawInput: { examineeInput: "One Turn too many.", clientRequestId: "cap-2" },
          now: capClock.clock(),
          options: capOptions,
        }),
      "the exhausted Session token limit refuses the next Turn at intake",
    );
    assert(refused?.details.rule === "session_token_cap", "the pre-call refusal names the token cap");
    equal(capRunner.calls.length, 1, "a pre-call refusal never calls the Agent runner");
    const capEvents = await getSessionEvents(organizationId, capSession.id);
    const refusalEvent = capEvents.find((event) => event.kind === "turn_refused");
    assert(refusalEvent !== undefined, "the pre-call refusal records one turn_refused Event");
    equal(refusalEvent?.payload.clientRequestId, "cap-2", "the refusal carries the request id");
    equal(refusalEvent?.payload.input, "One Turn too many.", "the refusal carries the input verbatim");
    const verdictSeqs = Array.isArray(refusalEvent?.payload.verdictSeqs)
      ? (refusalEvent?.payload.verdictSeqs as number[])
      : [];
    assert(verdictSeqs.length > 0, "the refusal groups its guardrail verdict sequences");
    assert(
      verdictSeqs.every((seq) =>
        capEvents.some((event) => event.seq === seq && event.kind === "guardrail_verdict"),
      ),
      "every refusal verdict sequence points at a guardrail_verdict Event",
    );
    equal(
      capEvents.filter((event) => event.kind === "turn_refused").length,
      1,
      "the pre-call refusal records exactly one refusal Event",
    );
    const replayedRefusal = await expectEngineError(
      "GUARDRAIL_BLOCKED",
      () =>
        intakeTurn({
          organizationId,
          sessionId: capSession.id,
          rawInput: { examineeInput: "One Turn too many.", clientRequestId: "cap-2" },
          now: capClock.clock(),
          options: capOptions,
        }),
      "a retried refused request is replayed at intake",
    );
    assert(replayedRefusal?.details.replayed === true, "the replayed refusal says it is a replay");
    equal(
      (await getSessionEvents(organizationId, capSession.id)).filter((event) => event.kind === "turn_refused").length,
      1,
      "a replayed refusal records no duplicate turn_refused Event",
    );
    equal(
      (await getSession(organizationId, capSession.id, { clock: capClock.clock })).turns.length,
      1,
      "the refused Turn is not persisted",
    );
  }

  console.log("Agent run outcomes: blocked (Tool-step limit) and interrupted (Stop)");
  {
    const clock = makeClock("2026-03-02T09:00:00.000Z");
    const jobs: JudgeJobData[] = [];
    const blockedRunner: ConversationAgentRunner = async () => {
      throw new AgentRunError("step_limit", "The Agent Under Test exceeded the Tool step limit.");
    };
    const options: EngineOptions = {
      clock: clock.clock,
      conversationAgentRunner: blockedRunner,
      judgeDispatcher: captureDispatcher(jobs),
    };
    const employeeId = await freshEmployee("blocked", businessFunctionId, businessDepartmentId);
    const session = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId },
      options,
    );
    clock.advance(1_000);
    const now = clock.clock();
    const intake = await intakeTurn({
      organizationId,
      sessionId: session.id,
      rawInput: { examineeInput: "Use every Tool.", clientRequestId: "blocked-1" },
      now,
      options,
    });
    assert(intake.kind === "ready", "the blocked-turn intake is ready");
    if (intake.kind !== "ready") throw new Error("expected a ready intake");
    const outcome = await runAgentTurn({ plan: intake.plan, options, now });
    equal(outcome.kind, "blocked", "a strategy step-limit refusal is a blocked Agent-run outcome");
    if (outcome.kind === "blocked") {
      equal(outcome.error.code, "GUARDRAIL_BLOCKED", "the blocked outcome keeps the engine error code");
      equal(outcome.error.details.rule, "tool_step_limit", "the blocked outcome names the Tool step limit");
    }
    const committed = await commitTurn({ plan: intake.plan, outcome, now, options });
    equal(committed.kind, "blocked", "Turn commit records the blocked outcome");
    const state = await getSession(organizationId, session.id, { clock: clock.clock });
    equal(state.turns.length, 0, "a Tool-step refusal is not a Turn");
    assert(state.status === "active", "the Session stays active after a Tool-step refusal");
    const events = await getSessionEvents(organizationId, session.id);
    assert(
      events.some(
        (event) =>
          event.kind === "guardrail_verdict" &&
          event.payload.rule === "tool_step_limit" &&
          event.payload.outcome === "block",
      ),
      "the Tool-step refusal records its guardrail verdict",
    );
    const refused = events.find((event) => event.kind === "turn_refused");
    assert(refused !== undefined, "the Tool-step refusal records one turn_refused Event");
    equal(refused?.payload.clientRequestId, "blocked-1", "the refusal carries the request id");
    assert(
      Array.isArray(refused?.payload.verdictSeqs) && (refused?.payload.verdictSeqs as number[]).length > 0,
      "the refusal groups the verdict Event sequence",
    );
  }

  {
    const clock = makeClock("2026-03-03T09:00:00.000Z");
    const jobs: JudgeJobData[] = [];
    let startedResolve: (() => void) | null = null;
    const started = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });
    const stopRunner: ConversationAgentRunner = async ({ signal }) => {
      startedResolve?.();
      await new Promise<never>((_resolve, reject) => {
        if (signal?.aborted) {
          reject(new Error("cancelled"));
          return;
        }
        signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      });
      throw new Error("unreachable");
    };
    const options: EngineOptions = {
      clock: clock.clock,
      conversationAgentRunner: stopRunner,
      judgeDispatcher: captureDispatcher(jobs),
    };
    const employeeId = await freshEmployee("stop", businessFunctionId, businessDepartmentId);
    const session = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId },
      options,
    );
    clock.advance(1_000);
    const now = clock.clock();
    const intake = await intakeTurn({
      organizationId,
      sessionId: session.id,
      rawInput: { examineeInput: "Start a long reply.", clientRequestId: "stop-1" },
      now,
      options,
    });
    assert(intake.kind === "ready", "the stoppable-turn intake is ready");
    if (intake.kind !== "ready") throw new Error("expected a ready intake");
    const running = runAgentTurn({ plan: intake.plan, options, now });
    await started;
    const interruptedRun = await interruptSessionTurn(organizationId, session.id, "stop-1");
    assert(interruptedRun, "the Stop reaches the in-flight Agent run");
    const outcome = await running;
    equal(outcome.kind, "interrupted", "a Stop during the model call is an interrupted Agent-run outcome");
    const committed = await commitTurn({ plan: intake.plan, outcome, now, options });
    equal(committed.kind, "interrupted", "Turn commit records the interruption");
    if (committed.kind === "interrupted") {
      equal(committed.error.code, "TURN_INTERRUPTED", "the interruption keeps the engine error code");
    }
    const state = await getSession(organizationId, session.id, { clock: clock.clock });
    equal(state.turns.length, 0, "an interrupted attempt is not a Turn");
    assert(state.status === "active", "the Session stays active after a Stop");
    const events = await getSessionEvents(organizationId, session.id);
    const interruptedEvent = events.find((event) => event.kind === "turn_interrupted");
    assert(interruptedEvent !== undefined, "the interruption records turn_interrupted");
    equal(interruptedEvent?.payload.clientRequestId, "stop-1", "the interruption carries the request id");
    assert(!events.some((event) => event.kind === "user_prompt"), "an interrupted attempt has no user_prompt Event");
    await expectEngineError(
      "TURN_INTERRUPTED",
      () =>
        intakeTurn({
          organizationId,
          sessionId: session.id,
          rawInput: { examineeInput: "Start a long reply.", clientRequestId: "stop-1" },
          now: clock.clock(),
          options,
        }),
      "a retried interrupted request is replayed at intake",
    );
    equal(
      (await getSessionEvents(organizationId, session.id)).filter((event) => event.kind === "turn_interrupted").length,
      1,
      "a replayed interruption records no duplicate turn_interrupted Event",
    );
  }

  {
    // A Stop that lands after the Agent returned but before the Turn commits must
    // still record an interruption, not a success.
    const clock = makeClock("2026-03-03T11:00:00.000Z");
    const jobs: JudgeJobData[] = [];
    let sessionId = 0;
    const postStopRunner: ConversationAgentRunner = async () => {
      await interruptSessionTurn(organizationId, sessionId, "post-stop-1");
      return {
        agentOutput: "A reply that arrives just after the Stop.",
        tokens: { input: 100, output: 50, total: 150 },
        agentDurationMs: 240,
        model: "deepseek-flash",
      };
    };
    const options: EngineOptions = {
      clock: clock.clock,
      conversationAgentRunner: postStopRunner,
      judgeDispatcher: captureDispatcher(jobs),
    };
    const employeeId = await freshEmployee("post-stop", businessFunctionId, businessDepartmentId);
    const session = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId },
      options,
    );
    sessionId = session.id;
    clock.advance(1_000);
    const now = clock.clock();
    const intake = await intakeTurn({
      organizationId,
      sessionId: session.id,
      rawInput: { examineeInput: "Answer, but I will stop you.", clientRequestId: "post-stop-1" },
      now,
      options,
    });
    assert(intake.kind === "ready", "the post-call Stop intake is ready");
    if (intake.kind !== "ready") throw new Error("expected a ready intake");
    const outcome = await runAgentTurn({ plan: intake.plan, options, now });
    equal(outcome.kind, "completed", "the Agent run itself returned a reply");
    const committed = await commitTurn({ plan: intake.plan, outcome, now, options });
    equal(committed.kind, "interrupted", "a late Stop turns the commit into an interruption");
    const state = await getSession(organizationId, session.id, { clock: clock.clock });
    equal(state.turns.length, 0, "the late-stopped reply is not stored as a Turn");
    assert(
      (await getSessionEvents(organizationId, session.id)).some((event) => event.kind === "turn_interrupted"),
      "the late Stop records turn_interrupted",
    );
    const lateStopUsage = await getDb()
      .select()
      .from(usageRecords)
      .where(and(eq(usageRecords.organizationId, organizationId), eq(usageRecords.sessionId, session.id)));
    assert(
      lateStopUsage.some((row) => row.activity === "agent" && row.turnId === null && row.tokensTotal === 150),
      "the late Stop keeps the Agent spend as an unattached usage row",
    );
  }

  console.log("Session finish: lifecycle, Submission, scoring, Session record and judge dispatch");
  {
    const clock = makeClock("2026-03-04T09:00:00.000Z");
    const { runner } = fakeConversationRunner((turnIndex) => `Agent reply ${turnIndex + 1} to the brief.`);
    const jobs: JudgeJobData[] = [];
    const options: EngineOptions = {
      clock: clock.clock,
      conversationAgentRunner: runner,
      judgeDispatcher: captureDispatcher(jobs),
    };
    const employeeId = await freshEmployee("finish", businessFunctionId, businessDepartmentId);
    const attemptsBefore = await countAttempts(organizationId, conversation.id);
    const session = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId },
      options,
    );
    // Two Turns through the modules; neither may create a Session record or judge job.
    for (let index = 0; index < 2; index += 1) {
      clock.advance(2_000);
      const now = clock.clock();
      const intake = await intakeTurn({
        organizationId,
        sessionId: session.id,
        rawInput: { examineeInput: `Finish turn ${index + 1}`, clientRequestId: `finish-${index}` },
        now,
        options,
      });
      assert(intake.kind === "ready", `finish turn ${index + 1} intake is ready`);
      if (intake.kind !== "ready") throw new Error("expected a ready intake");
      const outcome = await runAgentTurn({ plan: intake.plan, options, now });
      assert(outcome.kind === "completed", `finish turn ${index + 1} Agent run completes`);
      const committed = await commitTurn({ plan: intake.plan, outcome, now, options });
      equal(committed.kind, "committed", `finish turn ${index + 1} commits`);
    }
    const beforeFinish = await getSession(organizationId, session.id, { clock: clock.clock });
    equal(beforeFinish.turns.length, 2, "the multi-Turn Conversation has two Turns");
    equal(beforeFinish.attempt, null, "a multi-Turn Conversation has no Session record before finish");
    equal(jobs.length, 0, "a multi-Turn Conversation enqueues no judge job before finish");
    equal(await countAttempts(organizationId, conversation.id), attemptsBefore, "no Session record exists before finish");
    const beforeFinishUsage = await getDb()
      .select()
      .from(usageRecords)
      .where(and(eq(usageRecords.organizationId, organizationId), eq(usageRecords.sessionId, session.id)));
    assert(beforeFinishUsage.length > 0, "the committed Turns recorded usage rows");
    assert(
      beforeFinishUsage.every((row) => row.attemptId === null),
      "Turn usage rows are not attached to a Session record before finish",
    );

    clock.advance(5_000);
    const finishNow = clock.clock();
    await finalizeSession(organizationId, session.id, "finished", finishNow, options);
    const finished = await getSession(organizationId, session.id, { clock: clock.clock });
    equal(finished.status, "finished", "Session finish sets the terminal status");
    assert(finished.submission !== null, "Session finish stores the composed Conversation Submission");
    assert(finished.attempt !== null, "Session finish creates the per-Question Session record for an examinee Session");
    equal(finished.attempt?.status, "scoring", "the instrumented Conversation Session record starts in scoring");
    equal(await countAttempts(organizationId, conversation.id), attemptsBefore + 1, "explicit finish creates exactly one Session record");
    equal(jobs.length, 1, "explicit finish enqueues exactly one judge job");
    const finishedUsage = await getDb()
      .select()
      .from(usageRecords)
      .where(and(eq(usageRecords.organizationId, organizationId), eq(usageRecords.sessionId, session.id)));
    assert(finishedUsage.length === beforeFinishUsage.length, "Session finish creates no additional usage rows");
    assert(
      finishedUsage.every((row) => row.attemptId === finished.attempt?.id),
      "Session finish attaches every Session usage row to the created Session record",
    );
    equal(
      finished.attempt?.tokensTotal,
      finishedUsage.reduce((sum, row) => sum + row.tokensTotal, 0),
      "the Session record token total includes the attached usage rows",
    );
    const job = jobs[0];
    equal(job.metadata.sessionId, session.id, "the judge job targets the finished Session");
    equal(job.metadata.attemptId, finished.attempt?.id, "the judge job names the created Session record");
    const finishEvents = await getSessionEvents(organizationId, session.id);
    const terminal = finishEvents.find((event) => event.kind === "session_finished");
    assert(terminal !== undefined, "finish records session_finished");
    assert(terminal?.payload.submission !== undefined, "the finishing Event carries the composed Submission");
    assert(verifyEventChain(finishEvents).ok, "the finished Session Event chain verifies");

    // A second finish (or a kernel write on the now-inactive Session) writes nothing.
    await expectEngineError(
      "SESSION_FINISHED",
      () => finalizeSession(organizationId, session.id, "finished", clock.clock(), options),
      "a second finish is refused by the locked active-Session re-check",
    );
    equal(await countAttempts(organizationId, conversation.id), attemptsBefore + 1, "a refused second finish creates no second Session record");
    equal(jobs.length, 1, "a refused second finish enqueues no second judge job");
    const skipped = await runSessionCommit({
      organizationId,
      sessionId: session.id,
      now: clock.clock(),
      inactive: "skip",
      prepare: () => {
        throw new Error("the kernel must not prepare a plan for an inactive Session");
      },
    });
    equal(skipped, { kind: "skipped" }, "the kernel skips an inactive Session without running its plan");
    await expectEngineError(
      "SESSION_FINISHED",
      () =>
        runSessionCommit({
          organizationId,
          sessionId: session.id,
          now: clock.clock(),
          inactive: "throw",
          prepare: () => {
            throw new Error("unreachable");
          },
        }),
      "the kernel throws SESSION_FINISHED when the plan requires an active Session",
    );
    await expectEngineError(
      "SESSION_NOT_FOUND",
      () =>
        runSessionCommit({
          organizationId,
          sessionId: 987_654_321,
          now: clock.clock(),
          inactive: "throw",
          prepare: () => {
            throw new Error("unreachable");
          },
        }),
      "the kernel throws SESSION_NOT_FOUND for a missing Session",
    );

    // Time-limit expiry with Turns: exactly one Session record and one judge job.
    const expiryClock = makeClock("2026-03-05T09:00:00.000Z");
    const expiryJobs: JudgeJobData[] = [];
    const expiryRunner = fakeConversationRunner((turnIndex) => `Expiry reply ${turnIndex + 1}.`);
    const expiryOptions: EngineOptions = {
      clock: expiryClock.clock,
      conversationAgentRunner: expiryRunner.runner,
      judgeDispatcher: captureDispatcher(expiryJobs),
    };
    const expiryEmployee = await freshEmployee("expiry", businessFunctionId, businessDepartmentId);
    const expirySession = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId: expiryEmployee },
      expiryOptions,
    );
    expiryClock.advance(1_000);
    const expiryTurnNow = expiryClock.clock();
    const expiryIntake = await intakeTurn({
      organizationId,
      sessionId: expirySession.id,
      rawInput: { examineeInput: "A timed Turn.", clientRequestId: "expiry-1" },
      now: expiryTurnNow,
      options: expiryOptions,
    });
    assert(expiryIntake.kind === "ready", "the expiry-turn intake is ready");
    if (expiryIntake.kind !== "ready") throw new Error("expected a ready intake");
    const expiryOutcome = await runAgentTurn({ plan: expiryIntake.plan, options: expiryOptions, now: expiryTurnNow });
    assert(expiryOutcome.kind === "completed", "the expiry-turn Agent run completes");
    const expiryCommitted = await commitTurn({
      plan: expiryIntake.plan,
      outcome: expiryOutcome,
      now: expiryTurnNow,
      options: expiryOptions,
    });
    equal(expiryCommitted.kind, "committed", "the expiry-turn commits");
    const attemptsBeforeExpiry = await countAttempts(organizationId, conversation.id);
    equal(expiryJobs.length, 0, "no judge job exists before expiry");
    expiryClock.advance(expirySession.timeLimitSeconds * 1000 + 1_000);
    await finalizeSession(organizationId, expirySession.id, "expired", expiryClock.clock(), expiryOptions);
    const expired = await getSession(organizationId, expirySession.id, { clock: expiryClock.clock });
    equal(expired.status, "expired", "time-limit expiry sets status expired");
    assert(expired.attempt !== null, "time-limit expiry with a Turn creates a Session record");
    equal(await countAttempts(organizationId, conversation.id), attemptsBeforeExpiry + 1, "time-limit expiry creates exactly one Session record");
    equal(expiryJobs.length, 1, "time-limit expiry enqueues exactly one judge job");
    const expiryTerminal = (await getSessionEvents(organizationId, expirySession.id)).find(
      (event) => event.kind === "session_expired",
    );
    equal(expiryTerminal?.payload.reason, "time_limit", "the expired Event names the time limit");

    // Zero-Turn expiry still abandons, with no Session record and no judge job.
    const idleClock = makeClock("2026-03-06T09:00:00.000Z");
    const idleJobs: JudgeJobData[] = [];
    const idleOptions: EngineOptions = {
      clock: idleClock.clock,
      judgeDispatcher: captureDispatcher(idleJobs),
    };
    const idleEmployee = await freshEmployee("idle", businessFunctionId, businessDepartmentId);
    const idleSession = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId: idleEmployee },
      idleOptions,
    );
    const attemptsBeforeIdle = await countAttempts(organizationId, conversation.id);
    idleClock.advance(idleSession.timeLimitSeconds * 1000 + 1_000);
    await finalizeSession(organizationId, idleSession.id, "expired", idleClock.clock(), idleOptions);
    const idle = await getSession(organizationId, idleSession.id, { clock: idleClock.clock });
    equal(idle.status, "abandoned", "a zero-Turn expiry abandons the Session");
    equal(idle.attempt, null, "an abandoned Session creates no Session record");
    equal(idleJobs.length, 0, "an abandoned Session enqueues no judge job");
    equal(await countAttempts(organizationId, conversation.id), attemptsBeforeIdle, "abandonment creates no Session record");

    // Multiple Choice: Session finish scores synchronously and enqueues no judge.
    const mcClock = makeClock("2026-03-07T09:00:00.000Z");
    const mcJobs: JudgeJobData[] = [];
    const mcOptions: EngineOptions = {
      clock: mcClock.clock,
      judgeDispatcher: captureDispatcher(mcJobs),
    };
    const correctIds = mcQuestion.options.filter((option) => option.isCorrect).map((option) => option.id);
    const mcEmployee = await freshEmployee("mc", itFunctionId, itDepartmentId);
    const mcSession = await startSession(
      organizationId,
      { questionKey: mcQuestion.key, origin: "examinee", employeeId: mcEmployee },
      mcOptions,
    );
    mcClock.advance(30_000);
    const mcNow = mcClock.clock();
    const mcIntake = await intakeTurn({
      organizationId,
      sessionId: mcSession.id,
      rawInput: { selectedOptionIds: correctIds, timeSpentMs: 30_000, clientRequestId: "mc-1" },
      now: mcNow,
      options: mcOptions,
    });
    assert(mcIntake.kind === "ready", "the Multiple Choice intake is ready");
    if (mcIntake.kind !== "ready") throw new Error("expected a ready Multiple Choice intake");
    const mcOutcome = await runAgentTurn({ plan: mcIntake.plan, options: mcOptions, now: mcNow });
    equal(mcOutcome.kind, "completed", "the Multiple Choice Agent run completes without a model");
    const mcCommitted = await commitTurn({ plan: mcIntake.plan, outcome: mcOutcome, now: mcNow, options: mcOptions });
    equal(mcCommitted.kind, "committed", "the Multiple Choice Turn commits");
    const mcAttemptsBefore = await countAttempts(organizationId, mcQuestion.id);
    const mcResultExpected = scoreMultipleChoice(mcQuestion, correctIds, 30_000);
    mcClock.advance(5_000);
    await finalizeSession(organizationId, mcSession.id, "finished", mcClock.clock(), mcOptions);
    const mcFinished = await getSession(organizationId, mcSession.id, { clock: mcClock.clock });
    assert(mcFinished.result !== null, "Multiple Choice finish stores a scored result");
    equal(mcFinished.attempt?.status, "scored", "Multiple Choice finish creates a scored Session record");
    equal(mcFinished.result?.weightedTotal, mcResultExpected.weightedTotal, "the finish score matches the legacy oracle");
    equal(await countAttempts(organizationId, mcQuestion.id), mcAttemptsBefore + 1, "Multiple Choice finish creates exactly one Session record");
    equal(mcJobs.length, 0, "scored Multiple Choice finish enqueues no judge job");

    // Open-Ended deferred finish: the Session record starts in scoring, the judge
    // job is enqueued with its Turn and Session-record ids, and usage is attached.
    const openEnded = await getQuestionByKey(organizationId, "sales-northwind-risk-register");
    if (!openEnded) throw new Error("The seeded Open-Ended Prompt Question is missing.");
    const oeClock = makeClock("2026-03-07T11:00:00.000Z");
    const oeJobs: JudgeJobData[] = [];
    let oeSessionId = 0;
    let oeProjectionAtEnqueue: { status: string; judgeStatus: string | null } | null = null;
    const oeDispatcher: JudgeDispatcher = {
      async enqueue(tx, data) {
        oeJobs.push(data);
        const row = await findSession(tx, organizationId, oeSessionId);
        oeProjectionAtEnqueue = row ? { status: row.status, judgeStatus: row.judgeStatus } : null;
      },
    };
    const openEndedRunner: AgentRunner = async (args) => ({
      agentOutput: `Open-ended reply ${args.run + 1} for the renewal register.`,
      tokens: { input: 80, output: 40, total: 120 },
      agentDurationMs: 180,
      model: "deepseek-flash",
    });
    const oeOptions: EngineOptions = {
      clock: oeClock.clock,
      agentRunner: openEndedRunner,
      judgeDispatcher: oeDispatcher,
    };
    const oeEmployee = await freshEmployee("open-ended", businessFunctionId, businessDepartmentId);
    const oeSession = await startSession(
      organizationId,
      { questionKey: openEnded.key, origin: "examinee", employeeId: oeEmployee },
      oeOptions,
    );
    oeSessionId = oeSession.id;
    oeClock.advance(2_000);
    const oeNow = oeClock.clock();
    const oeIntake = await intakeTurn({
      organizationId,
      sessionId: oeSession.id,
      rawInput: {
        examineeInput: "Assess the renewal risk register and recommend actions.",
        clientRequestId: "oe-1",
      },
      now: oeNow,
      options: oeOptions,
    });
    assert(oeIntake.kind === "ready", "the Open-Ended intake is ready");
    if (oeIntake.kind !== "ready") throw new Error("expected a ready Open-Ended intake");
    const oeOutcome = await runAgentTurn({ plan: oeIntake.plan, options: oeOptions, now: oeNow });
    assert(oeOutcome.kind === "completed", "the Open-Ended Agent run completes");
    const oeCommitted = await commitTurn({ plan: oeIntake.plan, outcome: oeOutcome, now: oeNow, options: oeOptions });
    equal(oeCommitted.kind, "committed", "the Open-Ended Turn commits");
    const oeAttemptsBefore = await countAttempts(organizationId, openEnded.id);
    equal(oeJobs.length, 0, "no judge job exists for the Open-Ended Session before finish");
    oeClock.advance(2_000);
    await finalizeSession(organizationId, oeSession.id, "finished", oeClock.clock(), oeOptions);
    const oeFinished = await getSession(organizationId, oeSession.id, { clock: oeClock.clock });
    equal(oeFinished.status, "finished", "Open-Ended finish sets the terminal status");
    equal(oeFinished.attempt?.status, "scoring", "the Open-Ended Session record starts in scoring");
    equal(await countAttempts(organizationId, openEnded.id), oeAttemptsBefore + 1, "Open-Ended finish creates exactly one Session record");
    equal(oeJobs.length, 1, "Open-Ended finish enqueues exactly one judge job");
    equal(oeJobs[0].metadata.sessionId, oeSession.id, "the Open-Ended judge job targets the finished Session");
    equal(oeJobs[0].metadata.turnId, oeFinished.turns[0].id, "the Open-Ended judge job names the judged Turn");
    equal(oeJobs[0].metadata.attemptId, oeFinished.attempt?.id, "the Open-Ended judge job names the created Session record");
    equal(
      oeProjectionAtEnqueue,
      { status: "finished", judgeStatus: "pending" },
      "the deferred finish writes the Session projection before enqueuing the judge job",
    );
    const oeUsage = await getDb()
      .select()
      .from(usageRecords)
      .where(and(eq(usageRecords.organizationId, organizationId), eq(usageRecords.sessionId, oeSession.id)));
    assert(
      oeUsage.length > 0 && oeUsage.every((row) => row.attemptId === oeFinished.attempt?.id),
      "Open-Ended finish attaches the Session usage rows to the created Session record",
    );
    equal(
      oeFinished.attempt?.tokensTotal,
      oeUsage.reduce((sum, row) => sum + row.tokensTotal, 0),
      "the Open-Ended Session record token total includes the attached usage rows",
    );

    // The facade finish path still works through the new Session finish module.
    const facadeClock = makeClock("2026-03-08T09:00:00.000Z");
    const facadeJobs: JudgeJobData[] = [];
    const facadeRunner = fakeConversationRunner(() => "Facade reply.");
    const facadeOptions: EngineOptions = {
      clock: facadeClock.clock,
      conversationAgentRunner: facadeRunner.runner,
      judgeDispatcher: captureDispatcher(facadeJobs),
    };
    const facadeEmployee = await freshEmployee("facade", businessFunctionId, businessDepartmentId);
    const facadeSession = await startSession(
      organizationId,
      { questionKey: conversation.key, origin: "examinee", employeeId: facadeEmployee },
      facadeOptions,
    );
    facadeClock.advance(1_000);
    const facadeTurnNow = facadeClock.clock();
    const facadeIntake = await intakeTurn({
      organizationId,
      sessionId: facadeSession.id,
      rawInput: { examineeInput: "Facade turn.", clientRequestId: "facade-1" },
      now: facadeTurnNow,
      options: facadeOptions,
    });
    assert(facadeIntake.kind === "ready", "the facade-turn intake is ready");
    if (facadeIntake.kind !== "ready") throw new Error("expected a ready facade intake");
    const facadeOutcome = await runAgentTurn({ plan: facadeIntake.plan, options: facadeOptions, now: facadeTurnNow });
    assert(facadeOutcome.kind === "completed", "the facade-turn Agent run completes");
    const facadeCommitted = await commitTurn({
      plan: facadeIntake.plan,
      outcome: facadeOutcome,
      now: facadeTurnNow,
      options: facadeOptions,
    });
    equal(facadeCommitted.kind, "committed", "the facade turn commits");
    facadeClock.advance(1_000);
    const facadeFinished = await finishSession(organizationId, facadeSession.id, facadeOptions);
    equal(facadeFinished.status, "finished", "the facade finish returns the finished Session state");
    assert(facadeFinished.attempt !== null, "the facade finish creates the Session record through Session finish");
    equal(facadeJobs.length, 1, "the facade finish enqueues the judge job through Session finish");

    // Event-chain and projection-rebuild parity on the terminal Sessions.
    const rebuildCases: Array<{ label: string; sessionId: number }> = [
      { label: "finished instrumented Conversation", sessionId: session.id },
      { label: "expired Conversation with a Session record", sessionId: expirySession.id },
      { label: "abandoned zero-Turn Session", sessionId: idleSession.id },
      { label: "scored Multiple Choice Session", sessionId: mcSession.id },
      { label: "facade-finished Conversation", sessionId: facadeSession.id },
    ];
    for (const rebuildCase of rebuildCases) {
      const events = await getSessionEvents(organizationId, rebuildCase.sessionId);
      assert(verifyEventChain(events).ok, `the ${rebuildCase.label} Event chain verifies`);
      const before = await getSessionProjectionSnapshot(organizationId, rebuildCase.sessionId);
      await deleteSessionRow(getDb(), organizationId, rebuildCase.sessionId);
      await rebuildSessionProjections(organizationId, rebuildCase.sessionId);
      const rebuilt = await getSessionProjectionSnapshot(organizationId, rebuildCase.sessionId);
      equal(rebuilt, before, `the ${rebuildCase.label} projection rebuilds byte-identically from its Event log`);
    }
  }

});
