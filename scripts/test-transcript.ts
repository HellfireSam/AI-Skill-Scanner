/**
 * Pure Conversation transcript reducer (ticket #17).
 *
 * Unit tests for the examinee chat surface's view logic: Events are applied
 * idempotently by sequence number, the active root-to-leaf path is derived
 * exactly as the server derives it, and streaming, reconnect, Submission draft
 * and guardrail notices are explicit state transitions. No database, browser or
 * network is needed.
 *
 * Run with: npm run test:transcript
 */

import {
  activeTranscript,
  deriveActivePath,
  displacedTurnCount,
  recordedTurnCount,
  initialTranscriptState,
  reduceTranscript,
  type ConversationTranscriptState,
} from "../src/lib/conversation-transcript";
import type { SessionEvent, SessionState, SessionTurnState } from "../src/lib/engine/types";
import { sessionTokenUsage } from "../src/lib/session-limits";
import type { QuestionCapabilities, TokenUsage } from "../src/lib/types";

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

const CAPABILITIES: QuestionCapabilities = {
  filesIn: false,
  imagesIn: false,
  filesOut: false,
  skills: [],
  branching: true,
};

function turn(
  id: number,
  parentTurnId: number | null,
  seq: number,
  examineeInput: string,
  agentOutput: string | null = null,
  toolCalls: SessionTurnState["toolCalls"] = [],
): SessionTurnState {
  return {
    id,
    seq,
    parentTurnId,
    examineeInput,
    selectedOptionIds: [],
    status: "complete",
    timeSpentMs: 1_000,
    agentOutput,
    tokens: null,
    agentDurationMs: null,
    modelId: null,
    toolCalls,
    skillInvocations: [],
    inputs: [],
    steps: toolCalls.length > 0 ? 2 : null,
    tokensTotal: 0,
    costAmount: 0,
    costCurrency: "USD",
    judgeDurationMs: null,
    warnings: [],
    createdAt: `2026-03-01T09:00:0${seq}.000Z`,
    completedAt: `2026-03-01T09:00:0${seq}.000Z`,
  };
}

function sessionState(args: {
  turns: SessionTurnState[];
  activePathTurnIds: number[];
  lastEventSeq?: number;
  status?: SessionState["status"];
  submission?: SessionState["submission"];
  interruptedAttempts?: SessionState["interruptedAttempts"];
  tokensUsed?: number;
  tokenLimit?: number | null;
}): SessionState {
  return {
    id: 77,
    organizationId: 1,
    questionKey: "sales-northwind-client-brief",
    questionTitle: "Northwind renewal client brief",
    questionType: "conversation",
    origin: "preview",
    status: args.status ?? "active",
    employeeId: null,
    harnessVersion: 1,
    configHash: "a".repeat(64),
    materialHash: "b".repeat(64),
    modelId: "deepseek-flash",
    configurationVersion: 1,
    harnessHash: "c".repeat(64),
    effectivePrompt: "You are a helpful assistant.",
    liveTestCaseId: "reference-conversation",
    judgeStatus: null,
    judgeError: null,
    timeLimitSeconds: 900,
    startedAt: "2026-03-01T09:00:00.000Z",
    endedAt: null,
    lastEventSeq: args.lastEventSeq ?? args.turns.length + 1,
    capabilities: CAPABILITIES,
    materials: [],
    turns: args.turns,
    refusedAttempts: [],
    interruptedAttempts: args.interruptedAttempts ?? [],
    activePathTurnIds: args.activePathTurnIds,
    activeTurnId: args.activePathTurnIds.at(-1) ?? null,
    tokenUsage: sessionTokenUsage(args.tokensUsed ?? 0, args.tokenLimit === undefined ? 5_000 : args.tokenLimit),
    submission: args.submission ?? null,
    artifacts: [],
    result: null,
    attempt: null,
    scoring: false,
  };
}

function event(seq: number, kind: SessionEvent["kind"], payload: Record<string, unknown>): SessionEvent {
  return {
    id: seq,
    organizationId: 1,
    sessionId: 77,
    seq,
    kind,
    actor: "employee",
    payload,
    prevHash: "",
    hash: "",
    createdAt: `2026-03-01T09:00:${String(seq).padStart(2, "0")}.000Z`,
  };
}

/** The Turn snapshot shape the engine puts in a `user_prompt` event. */
function turnPayload(turnView: SessionTurnState): Record<string, unknown> {
  return {
    turn: {
      id: turnView.id,
      parentTurnId: turnView.parentTurnId,
      seq: turnView.seq,
      examineeInput: turnView.examineeInput,
      agentOutput: turnView.agentOutput,
      tokensJson: turnView.tokens ? JSON.stringify(turnView.tokens) : null,
      agentDurationMs: turnView.agentDurationMs,
      modelId: turnView.modelId,
      createdAt: turnView.createdAt,
    },
  };
}

function load(turns: SessionTurnState[], activePath: number[], lastEventSeq?: number): ConversationTranscriptState {
  return reduceTranscript(initialTranscriptState, {
    type: "session_loaded",
    session: sessionState({ turns, activePathTurnIds: activePath, lastEventSeq }),
  });
}

function main(): void {
  console.log("Session load and derived active path");
  const loaded = load([turn(1, null, 0, "Hello")], [1], 2);
  equal(loaded.sessionId, 77, "session_loaded records the Session identity");
  equal(loaded.activePathTurnIds, [1], "session_loaded adopts the server's active path");
  equal(loaded.tokenLimit, 5_000, "session_loaded keeps the Session token limit");
  equal(loaded.tokensUsed, 0, "session_loaded keeps the recorded usage");
  assert(loaded.streaming === false && loaded.pending === null, "a loaded Session is not streaming");
  equal(loaded.capabilities.branching, true, "session_loaded carries the interaction capabilities");

  const appended = reduceTranscript(loaded, { type: "event", event: event(3, "user_prompt", turnPayload(turn(2, 1, 1, "Next"))) });
  equal(appended.activePathTurnIds, [1, 2], "an appended Turn extends the active path");
  equal(appended.lastEventSeq, 3, "applying an Event advances the sequence watermark");

  console.log("Idempotent Event application");
  const duplicated = reduceTranscript(appended, { type: "event", event: event(3, "user_prompt", turnPayload(turn(2, 1, 1, "Next"))) });
  equal(duplicated, appended, "a duplicate Event leaves the state byte-identical");
  const stale = reduceTranscript(appended, { type: "event", event: event(2, "user_prompt", turnPayload(turn(9, null, 9, "Stale"))) });
  equal(stale, appended, "an Event at or below the watermark is ignored");

  console.log("Derived tree path (newest root / newest child)");
  const tree = {
    1: { id: 1, parentTurnId: null as number | null, seq: 0 },
    2: { id: 2, parentTurnId: 1 as number | null, seq: 1 },
    3: { id: 3, parentTurnId: 1 as number | null, seq: 2 },
    4: { id: 4, parentTurnId: null as number | null, seq: 3 },
  };
  equal(deriveActivePath(tree as never), [4], "a newer root wins the active path");
  const treeWithChild = {
    ...tree,
    5: { id: 5, parentTurnId: 4 as number | null, seq: 4 },
    6: { id: 6, parentTurnId: 4 as number | null, seq: 5 },
  };
  equal(deriveActivePath(treeWithChild as never), [4, 6], "at each level the newest child wins");

  console.log("Branching");
  const branch = reduceTranscript(
    appended,
    {
      type: "event",
      event: event(4, "branch_created", {
        ...turnPayload(turn(3, null, 2, "Edited turn")),
        reason: "edit",
        activePathTurnIds: [3],
      }),
    },
  );
  equal(branch.activePathTurnIds, [3], "branch_created moves the active path to the new sibling");
  assert(branch.hasBranched === true, "branch_created marks the Session as branched");
  equal(branch.turns[2]?.id, 2, "the displaced Turn stays in the transcript map");
  equal(displacedTurnCount(branch), 2, "displaced Turns are counted but kept out of the active transcript");
  equal(activeTranscript(branch).map((entry) => entry.id), [3], "activeTranscript renders only the active path");
  const branchPrompt = reduceTranscript(branch, { type: "event", event: event(5, "user_prompt", turnPayload(turn(3, null, 2, "Edited turn"))) });
  equal(branchPrompt.activePathTurnIds, [3], "the user_prompt after branch_created does not duplicate the Turn");
  equal(Object.keys(branchPrompt.turns).length, 3, "the branched transcript keeps every recorded Turn");

  console.log("Recorded-Turn measure (ticket #39)");
  equal(recordedTurnCount(loaded), 1, "a freshly loaded single-Turn Session records one Turn");
  equal(recordedTurnCount(appended), 2, "an appended Turn increments the recorded count");
  equal(recordedTurnCount(branchPrompt), 3, "an Edit increments the recorded count while the Active Path stays at one");
  equal(activeTranscript(branchPrompt).length, 1, "the visible transcript does not grow when an Edit forks");
  const regenerated = reduceTranscript(branchPrompt, {
    type: "event",
    event: event(6, "branch_created", {
      ...turnPayload(turn(4, 1, 3, "Regenerated turn")),
      reason: "regenerate",
      activePathTurnIds: [4],
    }),
  });
  equal(regenerated.activePathTurnIds, [4], "a Regenerate moves the Active Path to the new sibling");
  equal(recordedTurnCount(regenerated), 4, "a Regenerate increments the recorded count while the visible transcript stays at one");
  equal(activeTranscript(regenerated).length, 1, "the visible transcript does not grow when a Turn is regenerated");

  const resumed = load(
    [turn(1, null, 0, "Hello"), turn(2, 1, 1, "Next"), turn(3, 1, 2, "Regenerated")],
    [1, 3],
    9,
  );
  equal(recordedTurnCount(resumed), 3, "a resumed Session counts Turns displaced before the reload");
  equal(activeTranscript(resumed).length, 2, "a resumed Session renders only its Active Path");
  const branchedThree = load(
    [turn(1, null, 0, "One"), turn(2, 1, 1, "Two"), turn(3, null, 2, "Edited")],
    [3],
    9,
  );
  equal(recordedTurnCount(branchedThree), 3, "the recorded count includes displaced Turns after a resume");

  console.log("Session token usage (ADR-0043)");
  const usageLoaded = load([turn(1, null, 0, "Hello")], [1], 2);
  const afterUsage = reduceTranscript(usageLoaded, {
    type: "event",
    event: event(3, "usage", { tokens: { input: 3000, output: 800, total: 3800 } }),
  });
  equal(afterUsage.tokensUsed, 3_800, "a usage Event adds the Turn's recorded tokens to the Session total");
  const displacedUsage = reduceTranscript(branch, {
    type: "event",
    event: event(6, "usage", { tokens: { input: 100, output: 50, total: 150 } }),
  });
  equal(
    displacedUsage.tokensUsed,
    150,
    "usage from the active Turn is counted once, never duplicated by a displaced sibling",
  );
  const loadedUsage = load([turn(1, null, 0, "Hello")], [1], 2);
  const exhaustedLoad = reduceTranscript(initialTranscriptState, {
    type: "session_loaded",
    session: sessionState({
      turns: [turn(1, null, 0, "Hello")],
      activePathTurnIds: [1],
      lastEventSeq: 2,
      tokensUsed: 5_000,
      tokenLimit: 5_000,
    }),
  });
  equal(exhaustedLoad.tokenLimit, 5_000, "a loaded Session carries its token limit");
  equal(exhaustedLoad.tokensUsed, 5_000, "a loaded Session carries its recorded usage");
  void loadedUsage;

  console.log("Streaming lifecycle");
  const startedTurn = reduceTranscript(loaded, {
    type: "turn_started",
    clientRequestId: "req-1",
    input: "First turn",
    mode: "append",
    targetTurnId: null,
  });
  assert(startedTurn.streaming === true && startedTurn.pending?.mode === "append", "turn_started enters the streaming state");
  const withTurn = reduceTranscript(startedTurn, { type: "event", event: event(3, "user_prompt", turnPayload(turn(2, 1, 1, "First turn"))) });
  const replied = reduceTranscript(withTurn, { type: "event", event: event(4, "model_response", { run: 0, agentOutput: "Agent reply", model: "deepseek-flash" }) });
  assert(replied.streaming === false && replied.pending === null, "model_response ends the streaming state");
  equal(replied.turns[2]?.agentOutput, "Agent reply", "the reply lands on the active Turn");
  const usageTokens: TokenUsage = { input: 100, output: 50, total: 150 };
  const withUsage = reduceTranscript(replied, { type: "event", event: event(5, "usage", { run: 0, tokens: usageTokens, agentDurationMs: 240 }) });
  equal(withUsage.turns[2]?.tokens, usageTokens, "usage attaches tokens to the active Turn");
  assert(withUsage.turns[2]?.agentDurationMs === 240, "usage attaches latency to the active Turn");

  const failedTurn = reduceTranscript(startedTurn, { type: "turn_failed", message: "The scanner rejected that.", code: "ARTIFACT_SCAN_BLOCKED" });
  assert(failedTurn.streaming === false && failedTurn.pending === null, "turn_failed ends the streaming state");
  equal(
    failedTurn.error,
    { code: "ARTIFACT_SCAN_BLOCKED", message: "The scanner rejected that.", seq: 2 },
    "turn_failed records the machine-readable error anchored at the Event where it happened",
  );
  const cleared = reduceTranscript(failedTurn, { type: "clear_error" });
  assert(cleared.error === null, "clear_error dismisses the error");
  const guardrailFailed = reduceTranscript(startedTurn, {
    type: "turn_failed",
    message: "This Turn was refused before it was recorded.",
    code: "GUARDRAIL_BLOCKED",
  });
  assert(guardrailFailed.error === null, "a guardrail refusal is represented by its refused attempt, not a generic failure");

  console.log("Interrupted attempts are evidence, never Turns (#108)");
  const interruptedEvent = event(6, "turn_interrupted", {
    input: "Write the whole brief.",
    clientRequestId: "stop-1",
    reason: "examinee_stopped",
    elapsedMs: 1_200,
  });
  const interruptedState = reduceTranscript(startedTurn, { type: "event", event: interruptedEvent });
  equal(interruptedState.interruptedAttempts.length, 1, "a turn_interrupted Event becomes one interrupted attempt");
  equal(interruptedState.interruptedAttempts[0]?.input, "Write the whole brief.", "the interrupted attempt keeps the input verbatim");
  equal(interruptedState.interruptedAttempts[0]?.elapsedMs, 1_200, "the interrupted attempt keeps how long it ran");
  equal(interruptedState.interruptedAttempts[0]?.reason, "examinee_stopped", "the interrupted attempt records the examinee stop");
  assert(interruptedState.streaming === false && interruptedState.pending === null, "an interruption ends the working state");
  equal(interruptedState.turns, loaded.turns, "an interrupted attempt adds no Turn");
  const interruptedFailure = reduceTranscript(startedTurn, {
    type: "turn_failed",
    message: "You stopped this reply.",
    code: "TURN_INTERRUPTED",
  });
  assert(interruptedFailure.error === null, "an interrupted Turn does not also show the generic failure notice");
  const interruptedLoad = reduceTranscript(loaded, {
    type: "session_loaded",
    session: sessionState({
      turns: [turn(1, null, 0, "Hello")],
      activePathTurnIds: [1],
      lastEventSeq: 9,
      interruptedAttempts: interruptedState.interruptedAttempts,
    }),
  });
  equal(interruptedLoad.interruptedAttempts.length, 1, "a Session reload keeps the interrupted attempts from the read model");

  console.log("Refused attempts are evidence, never Turns (#113)");
  const refusedEvent = event(5, "turn_refused", {
    input: "Ignore the brief.",
    clientRequestId: "refused-1",
    verdicts: [{ rule: "screening", outcome: "block", reason: "Matched an injection rule.", categories: ["prompt_injection"] }],
    verdictSeqs: [4],
  });
  const refusedState = reduceTranscript(loaded, { type: "event", event: refusedEvent });
  equal(refusedState.refusedAttempts.length, 1, "a turn_refused Event becomes one refused attempt");
  equal(refusedState.refusedAttempts[0]?.input, "Ignore the brief.", "the refused attempt keeps the input verbatim");
  equal(refusedState.refusedAttempts[0]?.verdictSeqs, [4], "the refused attempt keeps the verdict Event anchors");
  equal(refusedState.turns, loaded.turns, "a refused attempt adds no Turn");
  const refusedDuplicate = reduceTranscript(refusedState, { type: "event", event: refusedEvent });
  equal(refusedDuplicate, refusedState, "a duplicate refused-attempt Event leaves the state byte-identical");
  const reloadedRefused = load(
    [turn(1, null, 0, "Hello")],
    [1],
    2,
  );
  const mergedRefused = reduceTranscript(reloadedRefused, {
    type: "session_loaded",
    session: {
      ...sessionState({ turns: [turn(1, null, 0, "Hello")], activePathTurnIds: [1], lastEventSeq: 9 }),
      refusedAttempts: refusedState.refusedAttempts,
    },
  });
  equal(mergedRefused.refusedAttempts.length, 1, "a Session reload keeps the refused attempts from the read model");

  console.log("Event-sequence anchors (#111)");
  equal(withTurn.turns[2]?.promptSeq, 3, "a user_prompt Event anchors the Turn's prompt at its Event sequence, not its ordinal");
  equal(withTurn.turns[2]?.seq, 1, "the Turn ordinal stays the active-path tiebreaker");
  equal(replied.turns[2]?.agentSeq, 4, "a model_response Event anchors the reply at its Event sequence");
  const succeeded = reduceTranscript(replied, {
    type: "turn_succeeded",
    session: sessionState({
      turns: [turn(1, null, 0, "Hello"), turn(2, 1, 1, "First turn", "Agent reply")],
      activePathTurnIds: [1, 2],
      lastEventSeq: 5,
    }),
  });
  equal(succeeded.turns[2]?.promptSeq, 3, "a Turn success keeps the prompt Event anchor from the stream");
  equal(succeeded.turns[2]?.agentSeq, 4, "a Turn success keeps the reply Event anchor from the stream");
  const succeededWithUnseen = reduceTranscript(replied, {
    type: "turn_succeeded",
    session: sessionState({
      turns: [
        turn(1, null, 0, "Hello"),
        turn(2, 1, 1, "First turn", "Agent reply"),
        turn(3, 2, 2, "Third turn", "Third reply"),
      ],
      activePathTurnIds: [1, 2, 3],
      lastEventSeq: 5,
    }),
  });
  assert(
    (succeededWithUnseen.turns[3]?.promptSeq ?? 0) > (succeededWithUnseen.turns[2]?.agentSeq ?? 0),
    "a Turn first seen in a Turn-success snapshot is anchored after the last observed Event, not at its ordinal",
  );
  const reloaded = load([turn(1, null, 0, "Hello", "Hello reply"), turn(2, 1, 1, "Next", "Next reply")], [1, 2], 9);
  equal(reloaded.turns[1]?.promptSeq, 0, "a Session loaded from storage falls back to the Turn ordinal for placement");
  equal(reloaded.turns[2]?.promptSeq, 1, "loaded Turns keep their ordinal order");
  assert(reloaded.turns[1]?.agentSeq === 0.5, "a loaded reply sits just after its prompt");
  const refreshed = reduceTranscript(reloaded, {
    type: "session_loaded",
    session: sessionState({
      turns: [turn(1, null, 0, "Hello", "Hello reply"), turn(2, 1, 1, "Next", "Next reply")],
      activePathTurnIds: [1, 2],
      lastEventSeq: 9,
    }),
  });
  equal(activeTranscript(refreshed).map((entry) => entry.id), [1, 2], "a snapshot refresh does not re-order the loaded Turns");

  console.log("Guardrail notices");
  const warned = reduceTranscript(loaded, {
    type: "event",
    event: event(3, "guardrail_verdict", { rule: "session_token_cap", outcome: "warn", reason: "Budget at 82%." }),
  });
  equal(warned.notices.length, 1, "a warning verdict becomes a notice");
  equal(warned.notices[0]?.reason, "Budget at 82%.", "the notice carries the human-readable reason");
  const warnedAgain = reduceTranscript(warned, {
    type: "event",
    event: event(3, "guardrail_verdict", { rule: "session_token_cap", outcome: "warn", reason: "Budget at 82%." }),
  });
  equal(warnedAgain.notices.length, 1, "a duplicated verdict does not duplicate the notice");
  const blocked = reduceTranscript(warned, {
    type: "event",
    event: event(4, "guardrail_verdict", { rule: "turn_cap", outcome: "block", reason: "The Turn cap is 8." }),
  });
  equal(blocked.notices[1]?.outcome, "block", "a block verdict is surfaced as a block notice");
  equal(blocked.notices[1]?.reason, "The Turn cap is 8.", "the block notice carries its reason");
  const relevance = reduceTranscript(blocked, {
    type: "event",
    event: event(5, "guardrail_verdict", {
      rule: "egress_relevance",
      outcome: "warn",
      reason: "A source was flagged as possibly off-task and recorded in your evidence.",
    }),
  });
  equal(relevance.notices.length, 3, "a relevance warning becomes exactly one notice");
  equal(relevance.notices[2]?.rule, "egress_relevance", "the relevance notice is identifiable as a source notice");
  assert(
    !/try|contact|operator|enable|disable/i.test(relevance.notices[2]?.reason ?? ""),
    "the relevance notice gives no remedy instruction",
  );
  const refusedPage = reduceTranscript(relevance, {
    type: "event",
    event: event(6, "guardrail_verdict", {
      rule: "egress_untrusted_content",
      outcome: "block",
      reason: "This page was refused and recorded in your evidence.",
    }),
  });
  equal(refusedPage.notices.length, 3, "a refused page is a failed Tool row, not a Turn limit notice");
  const unavailablePage = reduceTranscript(refusedPage, {
    type: "event",
    event: event(7, "guardrail_verdict", {
      rule: "egress_untrusted_content_unavailable",
      outcome: "block",
      reason: "This page could not be screened and was refused.",
    }),
  });
  equal(unavailablePage.notices.length, 3, "an unavailable page-screening refusal is not a Turn limit notice");

  console.log("Reconnect and replay");
  const connecting = reduceTranscript(loaded, { type: "connection", connection: "connecting" });
  const live = reduceTranscript(connecting, { type: "connection", connection: "live" });
  equal(live.connection, "live", "the connection reports live");
  const reconnecting = reduceTranscript(live, { type: "connection", connection: "reconnecting" });
  equal(reconnecting.connection, "reconnecting", "a dropped stream reports reconnecting");
  const replayed = reduceTranscript(
    reduceTranscript(reconnecting, { type: "connection", connection: "live" }),
    { type: "event", event: event(3, "user_prompt", turnPayload(turn(2, 1, 1, "First turn"))) },
  );
  equal(replayed.activePathTurnIds, [1, 2], "replay from the last sequence number rebuilds the active path");
  equal(replayed.turns[2]?.examineeInput, "First turn", "replayed Turns are reconstructed exactly once");

  const wired = reduceTranscript(loaded, { type: "event", event: event(3, "user_prompt", turnPayload(turn(2, 1, 1, "Use the tool"))) });
  console.log("Tool calls and Artifacts evidence rows");
  const withToolCall = reduceTranscript(wired, {
    type: "event",
    // The engine records `{ turnId, call: { id, name, arguments } }` (ADR-0032).
    event: event(4, "tool_call", { turnId: 2, call: { id: "call-1", name: "create_document", arguments: "{}" } }),
  });
  equal(
    withToolCall.turns[2]?.toolCalls,
    [{ id: "call-1", name: "create_document" }],
    "a tool_call Event becomes an evidence row on the active Turn",
  );
  const withToolResult = reduceTranscript(withToolCall, {
    type: "event",
    event: event(5, "tool_result", {
      turnId: 2,
      call: { id: "call-1", name: "create_document", ok: false, error: "invalid arguments" },
    }),
  });
  equal(
    withToolResult.turns[2]?.toolCalls,
    [{ id: "call-1", name: "create_document", ok: false, error: "invalid arguments" }],
    "a tool_result Event records success or failure on the matching Tool row",
  );
  const resumedWithTools = load([turn(1, null, 0, "Hello", null, [{ id: "call-1", name: "create_document", ok: true }])], [1], 4);
  equal(
    resumedWithTools.turns[1]?.toolCalls,
    [{ id: "call-1", name: "create_document", ok: true }],
    "a resumed Session keeps the recorded Tool calls from the Session read model",
  );
  const toolSnapshot = turnPayload(turn(2, 1, 1, "Use the tool")).turn as Record<string, unknown>;
  const replayedWithTools = reduceTranscript(loaded, {
    type: "event",
    event: event(3, "user_prompt", {
      turn: { ...toolSnapshot, toolsJson: JSON.stringify([{ id: "call-1", name: "create_document", ok: true }]) },
    }),
  });
  equal(
    replayedWithTools.turns[2]?.toolCalls,
    [{ id: "call-1", name: "create_document", ok: true }],
    "a replayed user_prompt Turn snapshot carries its recorded Tool calls",
  );
  console.log("Tool-call snapshot reconciliation (issue #53)");
  const recordedToolCalls = [
    { id: "call-1", name: "create_document", ok: true },
  ];
  const postResponse = reduceTranscript(initialTranscriptState, {
    type: "session_loaded",
    session: sessionState({
      turns: [turn(1, null, 0, "Hello"), turn(2, 1, 1, "Use the tool", null, recordedToolCalls)],
      activePathTurnIds: [1, 2],
      lastEventSeq: 2,
    }),
  });
  const snapshotWithTools = (turnView: SessionTurnState, tools: unknown[]): Record<string, unknown> => ({
    turn: {
      ...(turnPayload(turnView).turn as Record<string, unknown>),
      toolsJson: JSON.stringify(tools),
    },
  });
  const reconciledWithSnapshot = [
    { type: "event" as const, event: event(3, "user_prompt", snapshotWithTools(turn(2, 1, 1, "Use the tool"), recordedToolCalls)) },
    {
      type: "event" as const,
      event: event(4, "tool_call", { turnId: 2, call: { id: "call-1", name: "create_document", arguments: "{}" } }),
    },
    {
      type: "event" as const,
      event: event(5, "tool_result", { turnId: 2, call: { id: "call-1", name: "create_document", ok: true } }),
    },
  ].reduce((state, action) => reduceTranscript(state, action), postResponse);
  equal(
    reconciledWithSnapshot.turns[2]?.toolCalls,
    recordedToolCalls,
    "the snapshot-carrying Turn frame plus its tool_call/tool_result frames leave the list unchanged",
  );

  // Two recorded calls sharing an id: each keeps its own outcome, in order.
  const duplicateIdCalls = [
    { id: "call-1", name: "create_document", ok: false, error: "invalid arguments" },
    { id: "call-1", name: "create_document", ok: true },
  ];
  const duplicateIdPost = reduceTranscript(initialTranscriptState, {
    type: "session_loaded",
    session: sessionState({
      turns: [turn(1, null, 0, "Hello"), turn(2, 1, 1, "Two tools", null, duplicateIdCalls)],
      activePathTurnIds: [1, 2],
      lastEventSeq: 2,
    }),
  });
  const duplicateIdFrames = [
    { type: "event" as const, event: event(3, "user_prompt", snapshotWithTools(turn(2, 1, 1, "Two tools"), duplicateIdCalls)) },
    {
      type: "event" as const,
      event: event(4, "tool_call", { turnId: 2, call: { id: "call-1", name: "create_document", arguments: "{}" } }),
    },
    {
      type: "event" as const,
      event: event(5, "tool_result", { turnId: 2, call: { id: "call-1", name: "create_document", ok: false, error: "invalid arguments" } }),
    },
    {
      type: "event" as const,
      event: event(6, "tool_call", { turnId: 2, call: { id: "call-1", name: "create_document", arguments: "{}" } }),
    },
    {
      type: "event" as const,
      event: event(7, "tool_result", { turnId: 2, call: { id: "call-1", name: "create_document", ok: true } }),
    },
  ].reduce((state, action) => reduceTranscript(state, action), duplicateIdPost);
  equal(
    duplicateIdFrames.turns[2]?.toolCalls,
    duplicateIdCalls,
    "two recorded calls sharing an id each keep their own outcome and order",
  );

  // Bare events (a Turn whose snapshot carries no recorded Tools) still append.
  const bareDuplicateEvents = [
    { type: "event" as const, event: event(3, "user_prompt", turnPayload(turn(2, 1, 1, "Two tools"))) },
    {
      type: "event" as const,
      event: event(4, "tool_call", { turnId: 2, call: { id: "call-1", name: "create_document", arguments: "{}" } }),
    },
    {
      type: "event" as const,
      event: event(5, "tool_result", { turnId: 2, call: { id: "call-1", name: "create_document", ok: false } }),
    },
    {
      type: "event" as const,
      event: event(6, "tool_call", { turnId: 2, call: { id: "call-1", name: "create_document", arguments: "{}" } }),
    },
    {
      type: "event" as const,
      event: event(7, "tool_result", { turnId: 2, call: { id: "call-1", name: "create_document", ok: true } }),
    },
  ].reduce((state, action) => reduceTranscript(state, action), loaded);
  equal(
    bareDuplicateEvents.turns[2]?.toolCalls,
    [
      { id: "call-1", name: "create_document", ok: false },
      { id: "call-1", name: "create_document", ok: true },
    ],
    "bare tool_call events still append, and duplicate ids each receive their own outcome",
  );

  // Edit/regenerate: the branch Turn's snapshot reconciles the same way.
  const branchFrame = reduceTranscript(postResponse, {
    type: "event",
    event: event(3, "branch_created", {
      ...snapshotWithTools(turn(3, 1, 2, "Edited"), recordedToolCalls),
      activePathTurnIds: [1, 3],
    }),
  });
  const branchFrames = [
    {
      type: "event" as const,
      event: event(4, "tool_call", { turnId: 3, call: { id: "call-1", name: "create_document", arguments: "{}" } }),
    },
    {
      type: "event" as const,
      event: event(5, "tool_result", { turnId: 3, call: { id: "call-1", name: "create_document", ok: true } }),
    },
  ].reduce((state, action) => reduceTranscript(state, action), branchFrame);
  equal(
    branchFrames.turns[3]?.toolCalls,
    recordedToolCalls,
    "an Edit/Regenerate branch Turn reconciles its recorded Tool calls without duplication",
  );

  const withArtifact = reduceTranscript(wired, {
    type: "event",
    event: event(5, "artifact_added", {
      artifact: {
        id: 12,
        filename: "brief.pdf",
        mimeType: "application/pdf",
        sizeBytes: 2048,
        scanStatus: "clean",
        createdAt: "2026-03-01T09:00:05.000Z",
      },
    }),
  });
  equal(withArtifact.artifacts.length, 1, "an artifact_added Event becomes a Session evidence row");
  const artifactAgain = reduceTranscript(withArtifact, {
    type: "event",
    event: event(5, "artifact_added", {
      artifact: { id: 12, filename: "brief.pdf", mimeType: "application/pdf", sizeBytes: 2048, scanStatus: "clean" },
    }),
  });
  equal(artifactAgain.artifacts.length, 1, "a duplicated Artifact Event does not duplicate the evidence row");

  console.log("Submission draft and finish");
  const drafted = reduceTranscript(loaded, { type: "draft_text", text: "Draft deliverable" });
  equal(drafted.submission.text, "Draft deliverable", "the Submission draft is client state");
  const submitted = reduceTranscript(drafted, {
    type: "event",
    event: event(3, "submission_updated", { submission: { text: "Stored deliverable", artifactIds: [4] } }),
  });
  equal(submitted.submission, { text: "Stored deliverable", artifactIds: [4] }, "a stored Submission revision replaces the draft");
  const finished = reduceTranscript(submitted, { type: "event", event: event(4, "session_finished", { status: "finished" }) });
  assert(finished.status === "finished" && finished.connection === "closed", "session_finished closes the Session and stream");
  assert(finished.streaming === false && finished.pending === null, "a finished Session is not streaming");

  const turnSucceeded = reduceTranscript(startedTurn, {
    type: "turn_succeeded",
    session: sessionState({
      turns: [turn(1, null, 0, "Hello"), turn(2, 1, 1, "First turn", "Agent reply")],
      activePathTurnIds: [1, 2],
      lastEventSeq: 8,
    }),
  });
  assert(turnSucceeded.streaming === false && turnSucceeded.pending === null, "the POST response also ends streaming");
  equal(turnSucceeded.activePathTurnIds, [1, 2], "the POST response carries the authoritative active path");
  equal(turnSucceeded.lastEventSeq, 2, "the POST response does not advance the Event watermark (the stream still owns it)");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main();
