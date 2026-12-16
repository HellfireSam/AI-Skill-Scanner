/**
 * Pure Conversation transcript reducer (ticket #17).
 *
 * The examinee chat surface is a projection of the Session Event log. This module
 * is deliberately framework-free so the client view logic can be unit tested:
 * events are applied idempotently by sequence number, the active root-to-leaf path
 * is derived from the Turn tree exactly as the server derives it, and streaming,
 * reconnect, Submission draft and guardrail notices are state transitions.
 *
 * It never talks to the network or the database.
 */

import type { QuestionCapabilities, TokenUsage } from "./types";
import type {
  InterruptedAttemptState,
  RefusedAttemptState,
  SessionArtifactState,
  SessionEvent,
  SessionState,
  SessionStatus,
  SessionTurnState,
  TurnInputEvidence,
} from "./engine/types";
import { parseSkillInvocations, parseTurnInputs } from "./engine/turn-evidence";
import { decodeRefusedAttemptEvent } from "./engine/refused-attempts";
import { decodeInterruptedAttemptEvent } from "./engine/interrupted-attempts";
import type { RecordedSkillInvocation } from "./skills/types";

/** The slice of a Session Event the reducer needs (SSE frames are exactly this). */
export type TranscriptEvent = Pick<SessionEvent, "seq" | "kind" | "payload">;

/**
 * Every Event kind the chat surface subscribes to. The SSE frame's `event` name is
 * the Event kind, so this list and the frozen kind union are the same contract —
 * adding a kind in one place without the other would silently hide Events.
 */
export const CONVERSATION_STREAM_EVENT_KINDS: readonly SessionEvent["kind"][] = [
  "session_started",
  "user_prompt",
  "artifact_added",
  "skill_invoked",
  "model_request",
  "model_response",
  "tool_call",
  "tool_result",
  "artifact_created",
  "egress_call",
  "usage",
  "guardrail_verdict",
  "turn_refused",
  "turn_interrupted",
  "branch_created",
  "submission_updated",
  "judging_started",
  "judging_completed",
  "session_finished",
  "session_expired",
  "scoring_requested",
  "session_scored",
];

export type ConnectionState = "idle" | "connecting" | "live" | "reconnecting" | "closed";

export interface ConversationTurnView {
  id: number;
  parentTurnId: number | null;
  /**
   * The Turn's ordinal inside the Session (the projection's `turns.seq`). It is the
   * active-path tiebreaker, **not** an Event sequence: #111 moved message placement
   * onto the real Event anchors below.
   */
  seq: number;
  /**
   * The Event sequence of the `user_prompt` (or `branch_created`) frame that first
   * delivered this Turn. Chat placement orders the examinee message against inline
   * system notices by this anchor. A Session loaded from storage has no Event
   * history on the client, so its Turns fall back to their ordinal — every loaded
   * item necessarily precedes any new Event.
   */
  promptSeq: number;
  examineeInput: string | null;
  agentOutput: string | null;
  tokens: TokenUsage | null;
  agentDurationMs: number | null;
  modelId: string | null;
  createdAt: string;
  /**
   * The Event sequence of the `model_response` frame that delivered this Turn's
   * reply, or null when the Turn has no recorded reply (or the transcript was
   * loaded from a Session snapshot). The chat projection orders inline system
   * notices against this anchor so a budget warning that landed after the reply
   * renders after it.
   */
  agentSeq: number | null;
  /** Tool calls recorded for this Turn (Files Out / Skills). */
  toolCalls: { id?: string; name: string; ok?: boolean; error?: string }[];
  /** Skill invocations recorded for this Turn (ADR-0035). */
  skillInvocations: RecordedSkillInvocation[];
  /** File inputs the Agent received for this Turn (ADR-0031). */
  inputs: TurnInputEvidence[];
}

export type PendingTurnMode = "append" | "edit" | "regenerate";

export interface PendingTurn {
  clientRequestId: string;
  input: string;
  mode: PendingTurnMode;
  /** The Turn being edited or regenerated; null for an append. */
  targetTurnId: number | null;
}

export interface GuardrailNotice {
  seq: number;
  outcome: "warn" | "block";
  rule: string;
  reason: string;
}

export interface ConversationError {
  code: string | null;
  message: string;
  /**
   * The Event watermark when the Turn attempt failed. The inline notice is placed
   * here rather than unconditionally at the end, so a failure raised by one prompt
   * stays under that prompt instead of moving below the next one (#111).
   */
  seq: number;
}

export interface SubmissionDraft {
  text: string;
  artifactIds: number[];
}

export interface ConversationTranscriptState {
  sessionId: number | null;
  questionKey: string | null;
  status: SessionStatus;
  capabilities: QuestionCapabilities;
  harnessVersion: number | null;
  modelId: string | null;
  /** Pinned configuration provenance, stated once in the Session details disclosure. */
  configHash: string | null;
  startedAt: string | null;
  /**
   * The Session token limit pinned at start and the recorded usage against it,
   * derived by the one seam (ADR-0043). There is no Turn cap to display.
   */
  tokenLimit: number | null;
  tokensUsed: number;
  turns: Record<number, ConversationTurnView>;
  /** Guardrail-refused Turn inputs, retained evidence that never became Turns (#113). */
  refusedAttempts: RefusedAttemptState[];
  /** Turn attempts the examinee stopped mid-reply, retained evidence (#108). */
  interruptedAttempts: InterruptedAttemptState[];
  activePathTurnIds: number[];
  lastEventSeq: number;
  pending: PendingTurn | null;
  streaming: boolean;
  connection: ConnectionState;
  notices: GuardrailNotice[];
  error: ConversationError | null;
  submission: SubmissionDraft;
  artifacts: SessionArtifactState[];
  hasBranched: boolean;
  /** The Event sequence of the branch that moved the active path, if any. */
  branchSeq: number | null;
  /**
   * The Turn currently being generated, as established by its `user_prompt`
   * Event. Null while the request is still in flight before that Event lands (the
   * surface shows an optimistic user message) and for edit/regenerate (the Turn
   * already on screen stays, and the working row sits at the end).
   */
  streamingTurnId: number | null;
  /**
   * Tool-call Events already reconciled per Turn. The Turn snapshot carried by a
   * `user_prompt`/`branch_created` frame (or the POST response) already lists the
   * recorded calls, so applying the following `tool_call` Events must map onto
   * those rows positionally instead of appending duplicates (issue #53).
   */
  appliedToolCallEvents: Record<number, number>;
}

export const initialTranscriptState: ConversationTranscriptState = {
  sessionId: null,
  questionKey: null,
  status: "active",
  capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: false },
  harnessVersion: null,
  modelId: null,
  configHash: null,
  startedAt: null,
  tokenLimit: null,
  tokensUsed: 0,
  turns: {},
  refusedAttempts: [],
  interruptedAttempts: [],
  activePathTurnIds: [],
  lastEventSeq: 0,
  pending: null,
  streaming: false,
  connection: "idle",
  notices: [],
  error: null,
  submission: { text: "", artifactIds: [] },
  artifacts: [],
  hasBranched: false,
  branchSeq: null,
  streamingTurnId: null,
  appliedToolCallEvents: {},
};

export type TranscriptAction =
  | { type: "session_loaded"; session: SessionState }
  | { type: "event"; event: TranscriptEvent }
  | { type: "turn_started"; clientRequestId: string; input: string; mode: PendingTurnMode; targetTurnId: number | null }
  | { type: "turn_succeeded"; session: SessionState }
  | { type: "turn_failed"; message: string; code?: string | null }
  | { type: "connection"; connection: ConnectionState }
  | { type: "draft_text"; text: string }
  | { type: "draft_artifacts"; artifactIds: number[] }
  | { type: "clear_error" };

function fromSessionTurn(turn: SessionTurnState, promptSeq: number, agentSeq: number | null): ConversationTurnView {
  return {
    id: turn.id,
    parentTurnId: turn.parentTurnId,
    seq: turn.seq,
    promptSeq,
    examineeInput: turn.examineeInput,
    agentOutput: turn.agentOutput,
    tokens: turn.tokens,
    agentDurationMs: turn.agentDurationMs,
    modelId: turn.modelId,
    createdAt: turn.createdAt,
    agentSeq,
    toolCalls: turn.toolCalls.map((call) => ({ ...call })),
    skillInvocations: turn.skillInvocations.map((invocation) => ({ ...invocation })),
    inputs: turn.inputs.map((input) => ({ ...input })),
  };
}

/**
 * Rebuild the Turn views from a Session snapshot without losing the Event anchors
 * already observed (#111). A Turn keeps the `promptSeq`/`agentSeq` its Events
 * established; only a Turn the client has never seen — a Session loaded from
 * storage — falls back to its ordinal, which necessarily precedes any new Event.
 * Re-running this on a Turn success or reconnect therefore cannot re-order the
 * transcript or move a notice.
 */
function turnsFromSession(
  session: SessionState,
  existing: Record<number, ConversationTurnView> = {},
): Record<number, ConversationTurnView> {
  const turns: Record<number, ConversationTurnView> = {};
  const ordered = [...session.turns].sort((a, b) => a.seq - b.seq);
  const knownAnchors = Object.values(existing).flatMap((turn) => [
    turn.promptSeq,
    ...(turn.agentSeq !== null ? [turn.agentSeq] : []),
  ]);
  const knownBase = knownAnchors.length > 0 ? Math.max(...knownAnchors) : null;
  let unseen = 0;
  for (const turn of ordered) {
    const previous = existing[turn.id];
    let promptSeq: number;
    let agentSeq: number | null;
    if (previous) {
      // Anchors already observed from the Event stream are never recomputed.
      promptSeq = previous.promptSeq;
      agentSeq = previous.agentSeq;
    } else if (knownBase !== null) {
      // A snapshot that arrives mid-stream (a Turn success or a reconnect) can
      // carry a Turn whose `user_prompt` frame has not reached the client yet. Its
      // ordinal would interleave with older Event-anchored Turns, so place it just
      // after the last Event already observed — before any future Event.
      promptSeq = knownBase + 0.001 + unseen * 0.0002;
      agentSeq = turn.agentOutput !== null ? promptSeq + 0.0001 : null;
      unseen += 1;
    } else {
      // First load from storage: the ordinal fallback is exact here, because every
      // loaded item necessarily precedes any new Event.
      promptSeq = turn.seq;
      agentSeq = turn.agentOutput !== null ? promptSeq + 0.5 : null;
    }
    turns[turn.id] = fromSessionTurn(turn, promptSeq, agentSeq);
  }
  return turns;
}

/** Union interrupted attempts by Event position, keeping Event order (#108). */
function mergeInterruptedAttempts(
  current: readonly InterruptedAttemptState[],
  incoming: readonly InterruptedAttemptState[],
): InterruptedAttemptState[] {
  const bySeq = new Map<number, InterruptedAttemptState>();
  for (const attempt of [...current, ...incoming]) bySeq.set(attempt.seq, attempt);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/** Union refused attempts by Event position, keeping Event order (#113). */
function mergeRefusedAttempts(
  current: readonly RefusedAttemptState[],
  incoming: readonly RefusedAttemptState[],
): RefusedAttemptState[] {
  const bySeq = new Map<number, RefusedAttemptState>();
  for (const attempt of [...current, ...incoming]) bySeq.set(attempt.seq, attempt);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

function turnFromEventPayload(payload: Record<string, unknown>, anchor: number): ConversationTurnView | null {
  const raw = payload.turn as
    | {
        id?: unknown;
        parentTurnId?: unknown;
        seq?: unknown;
        examineeInput?: unknown;
        agentOutput?: unknown;
        tokensJson?: unknown;
        agentDurationMs?: unknown;
        modelId?: unknown;
        toolsJson?: unknown;
        skillsJson?: unknown;
        inputsJson?: unknown;
        createdAt?: unknown;
      }
    | undefined;
  if (!raw || typeof raw.id !== "number") return null;
  let toolCalls: { id?: string; name: string; ok?: boolean; error?: string }[] = [];
  if (typeof raw.toolsJson === "string") {
    try {
      const parsed: unknown = JSON.parse(raw.toolsJson);
      toolCalls = Array.isArray(parsed)
        ? parsed.flatMap((entry) => {
            if (typeof entry !== "object" || entry === null) return [];
            const call = entry as Record<string, unknown>;
            if (typeof call.name !== "string") return [];
            return [
              {
                ...(typeof call.id === "string" ? { id: call.id } : {}),
                name: call.name,
                ...(typeof call.ok === "boolean" ? { ok: call.ok } : {}),
                ...(typeof call.error === "string" ? { error: call.error } : {}),
              },
            ];
          })
        : [];
    } catch {
      toolCalls = [];
    }
  }
  let tokens: TokenUsage | null = null;
  if (typeof raw.tokensJson === "string") {
    try {
      const parsed = JSON.parse(raw.tokensJson) as TokenUsage;
      if (parsed && typeof parsed.total === "number") tokens = parsed;
    } catch {
      tokens = null;
    }
  }
  return {
    id: raw.id,
    parentTurnId: typeof raw.parentTurnId === "number" ? raw.parentTurnId : null,
    seq: typeof raw.seq === "number" ? raw.seq : 0,
    promptSeq: anchor,
    examineeInput: typeof raw.examineeInput === "string" ? raw.examineeInput : null,
    agentOutput: typeof raw.agentOutput === "string" ? raw.agentOutput : null,
    tokens,
    agentDurationMs: typeof raw.agentDurationMs === "number" ? raw.agentDurationMs : null,
    modelId: typeof raw.modelId === "string" ? raw.modelId : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    agentSeq: null,
    toolCalls,
    skillInvocations: parseSkills(raw.skillsJson),
    inputs: parseInputs(raw.inputsJson),
  };
}

/** Frozen Skill invocations; malformed JSON is ignored rather than breaking the transcript. */
function parseSkills(json: unknown): RecordedSkillInvocation[] {
  if (typeof json !== "string") return [];
  try {
    return parseSkillInvocations(JSON.parse(json) as unknown);
  } catch {
    return [];
  }
}

/** Frozen Turn inputs; malformed JSON is ignored rather than breaking the transcript. */
function parseInputs(json: unknown): TurnInputEvidence[] {
  if (typeof json !== "string") return [];
  try {
    return parseTurnInputs(JSON.parse(json) as unknown);
  } catch {
    return [];
  }
}

/**
 * The active root-to-leaf chain: newest root wins and, at each level, the newest
 * child wins. Mirrors `src/lib/engine/conversation.ts` so the client and server
 * always agree on what will be assessed.
 */
export function deriveActivePath(turns: Record<number, ConversationTurnView>): number[] {
  const children = new Map<number | null, ConversationTurnView[]>();
  for (const turn of Object.values(turns)) {
    const list = children.get(turn.parentTurnId) ?? [];
    list.push(turn);
    children.set(turn.parentTurnId, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.seq - b.seq);
  const path: number[] = [];
  const seen = new Set<number>();
  let current = children.get(null)?.at(-1) ?? null;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.push(current.id);
    current = children.get(current.id)?.at(-1) ?? null;
  }
  return path;
}

/** Recorded token usage across every Turn seen, displaced branches included. */
function totalTurnTokens(turns: Record<number, ConversationTurnView>): number {
  return Object.values(turns).reduce((sum, turn) => sum + (turn.tokens?.total ?? 0), 0);
}

function activeTurnId(state: ConversationTranscriptState): number | null {
  return state.activePathTurnIds.at(-1) ?? null;
}

function updateActiveTurnOutput(
  state: ConversationTranscriptState,
  patch: Partial<ConversationTurnView>,
): Record<number, ConversationTurnView> {
  const turnId = activeTurnId(state);
  if (turnId === null || !state.turns[turnId]) return state.turns;
  return { ...state.turns, [turnId]: { ...state.turns[turnId], ...patch } };
}

/** Applies one Event. Duplicate and stale sequences are ignored (idempotent). */
function applyEvent(state: ConversationTranscriptState, event: TranscriptEvent): ConversationTranscriptState {
  if (event.seq <= state.lastEventSeq) return state;
  const next: ConversationTranscriptState = { ...state, lastEventSeq: event.seq };
  switch (event.kind) {
    case "user_prompt": {
      const turn = turnFromEventPayload(event.payload, event.seq);
      if (!turn) return next;
      const turns = { ...state.turns, [turn.id]: { ...state.turns[turn.id], ...turn } };
      return {
        ...next,
        turns,
        tokensUsed: totalTurnTokens(turns),
        activePathTurnIds: deriveActivePath(turns),
        // The appended Turn's snapshot reached the client: the working row now
        // represents this Turn instead of an optimistic placeholder.
        streamingTurnId: state.streaming && state.pending?.mode === "append" ? turn.id : state.streamingTurnId,
      };
    }
    case "branch_created": {
      const turn = turnFromEventPayload(event.payload, event.seq);
      const turns = turn ? { ...state.turns, [turn.id]: { ...state.turns[turn.id], ...turn } } : state.turns;
      const active = event.payload.activePathTurnIds;
      return {
        ...next,
        turns,
        tokensUsed: totalTurnTokens(turns),
        activePathTurnIds: Array.isArray(active)
          ? active.filter((value): value is number => typeof value === "number")
          : state.activePathTurnIds,
        hasBranched: true,
        branchSeq: event.seq,
      };
    }
    case "model_response": {
      const output = typeof event.payload.agentOutput === "string" ? event.payload.agentOutput : null;
      return {
        ...next,
        turns: updateActiveTurnOutput(state, {
          agentSeq: event.seq,
          ...(output === null ? {} : { agentOutput: output }),
        }),
        // The Turn's reply landed: a reconnect that missed the POST response can
        // still leave the composer usable.
        streaming: false,
        pending: null,
        streamingTurnId: null,
      };
    }
    case "usage": {
      const tokens = event.payload.tokens as TokenUsage | undefined;
      const agentDurationMs =
        typeof event.payload.agentDurationMs === "number" ? event.payload.agentDurationMs : undefined;
      if (!tokens && agentDurationMs === undefined) return next;
      const turns = updateActiveTurnOutput(state, {
        ...(tokens ? { tokens } : {}),
        ...(agentDurationMs !== undefined ? { agentDurationMs } : {}),
      });
      return { ...next, turns, tokensUsed: totalTurnTokens(turns) };
    }
    case "turn_interrupted": {
      // The live interruption is retained evidence: it ends the working state,
      // never becomes a Turn, and the Session stays active (#108).
      const interrupted = decodeInterruptedAttemptEvent(event);
      if (!interrupted) return next;
      return {
        ...next,
        interruptedAttempts: mergeInterruptedAttempts(state.interruptedAttempts, [interrupted]),
        streaming: false,
        pending: null,
        streamingTurnId: null,
      };
    }
    case "turn_refused": {
      // The live refusal is retained evidence: it never becomes a Turn, and the
      // blocked verdicts that produced it are grouped onto this one item.
      const refused = decodeRefusedAttemptEvent(event);
      if (!refused) return next;
      return { ...next, refusedAttempts: mergeRefusedAttempts(state.refusedAttempts, [refused]) };
    }
    case "guardrail_verdict": {
      const outcome = event.payload.outcome;
      if (outcome !== "warn" && outcome !== "block") return next;
      const rule = typeof event.payload.rule === "string" ? event.payload.rule : "guardrail";
      // A refused web source is surfaced as a failed Tool row, not as a Turn
      // limit message (ADR-0037 decision 5, #54): the Turn continues, so a
      // "Limit reached" banner would be wrong. The verdict stays in evidence.
      if (rule === "egress_untrusted_content" || rule === "egress_untrusted_content_unavailable") {
        return next;
      }
      const notice: GuardrailNotice = {
        seq: event.seq,
        outcome,
        rule,
        reason: typeof event.payload.reason === "string" ? event.payload.reason : "A guardrail blocked the Turn.",
      };
      return { ...next, notices: [...state.notices, notice] };
    }
    case "tool_call": {
      const turnId = activeTurnId(state);
      if (turnId === null || !state.turns[turnId]) return next;
      // The engine records `{ turnId, call: { id, name, arguments } }`; a flat
      // payload is tolerated for old events.
      const raw = typeof event.payload.call === "object" && event.payload.call !== null
        ? (event.payload.call as Record<string, unknown>)
        : event.payload;
      const name = typeof raw.name === "string" ? raw.name : "tool";
      const call = {
        ...(typeof raw.id === "string" ? { id: raw.id } : {}),
        name,
      };
      const recorded = state.turns[turnId].toolCalls;
      const applied = state.appliedToolCallEvents[turnId] ?? 0;
      const appliedToolCallEvents = { ...state.appliedToolCallEvents, [turnId]: applied + 1 };
      // A snapshot-carrying frame already recorded this call (and possibly the
      // whole Turn): reconcile positionally so two calls sharing an id still map
      // to their own rows, and never append the duplicate.
      if (applied < recorded.length) {
        const toolCalls = recorded.map((existing, index) =>
          index === applied && existing.id === undefined && call.id !== undefined
            ? { ...existing, id: call.id }
            : existing,
        );
        return {
          ...next,
          appliedToolCallEvents,
          turns: { ...state.turns, [turnId]: { ...state.turns[turnId], toolCalls } },
        };
      }
      return {
        ...next,
        appliedToolCallEvents,
        turns: {
          ...state.turns,
          [turnId]: { ...state.turns[turnId], toolCalls: [...recorded, call] },
        },
      };
    }
    case "tool_result": {
      const turnId = activeTurnId(state);
      if (turnId === null || !state.turns[turnId]) return next;
      const raw = typeof event.payload.call === "object" && event.payload.call !== null
        ? (event.payload.call as Record<string, unknown>)
        : event.payload;
      const ok = typeof raw.ok === "boolean" ? raw.ok : true;
      const error = typeof raw.error === "string" ? raw.error : undefined;
      const id = typeof raw.id === "string" ? raw.id : null;
      const calls = state.turns[turnId].toolCalls;
      const index =
        id === null
          ? calls.findIndex((call) => call.ok === undefined)
          : calls.findIndex((call) => call.id === id && call.ok === undefined);
      const updated = calls.map((call, callIndex) =>
        callIndex === index ? { ...call, ok, ...(error ? { error } : {}) } : call,
      );
      return {
        ...next,
        turns: {
          ...state.turns,
          [turnId]: { ...state.turns[turnId], toolCalls: index >= 0 ? updated : calls },
        },
      };
    }
    case "artifact_added":
    case "artifact_created": {
      const artifact = event.payload.artifact as
        | {
            id?: unknown;
            kind?: unknown;
            turnId?: unknown;
            filename?: unknown;
            mimeType?: unknown;
            sizeBytes?: unknown;
            scanStatus?: unknown;
            extractedText?: unknown;
            createdAt?: unknown;
          }
        | undefined;
      if (!artifact || typeof artifact.id !== "number") return next;
      if (state.artifacts.some((existing) => existing.id === artifact.id)) return next;
      return {
        ...next,
        artifacts: [
          ...state.artifacts,
          {
            id: artifact.id,
            kind:
              artifact.kind === "generated"
                ? "generated"
                : artifact.kind === "turn_input"
                  ? "turn_input"
                  : "submission",
            turnId: typeof artifact.turnId === "number" ? artifact.turnId : null,
            filename: typeof artifact.filename === "string" ? artifact.filename : "artifact",
            mimeType: typeof artifact.mimeType === "string" ? artifact.mimeType : "application/octet-stream",
            sizeBytes: typeof artifact.sizeBytes === "number" ? artifact.sizeBytes : 0,
            scanStatus: artifact.scanStatus === "infected" || artifact.scanStatus === "error" ? artifact.scanStatus : "clean",
            extractedCharacterCount:
              typeof artifact.extractedText === "string" ? artifact.extractedText.length : null,
            // Signed URLs are minted on the next Session read; the Event payload
            // never contains a capability.
            downloadUrl: null,
            createdAt: typeof artifact.createdAt === "string" ? artifact.createdAt : "",
          },
        ],
      };
    }
    case "submission_updated": {
      const submission = event.payload.submission as { text?: unknown; artifactIds?: unknown } | undefined;
      if (!submission) return next;
      return {
        ...next,
        submission: {
          text: typeof submission.text === "string" ? submission.text : state.submission.text,
          artifactIds: Array.isArray(submission.artifactIds)
            ? submission.artifactIds.filter((value): value is number => typeof value === "number")
            : state.submission.artifactIds,
        },
      };
    }
    case "session_finished":
    case "session_expired": {
      const status = event.payload.status;
      return {
        ...next,
        status:
          status === "finished" || status === "expired" || status === "abandoned" ? status : state.status,
        streaming: false,
        pending: null,
        streamingTurnId: null,
        connection: "closed",
      };
    }
    default:
      return next;
  }
}

/** True when the Session's Turn map holds Turns outside the active path. */
export function isBranched(turns: Record<number, ConversationTurnView>, activePathTurnIds: number[]): boolean {
  const active = new Set(activePathTurnIds);
  return Object.values(turns).some((turn) => !active.has(turn.id));
}

export function reduceTranscript(
  state: ConversationTranscriptState,
  action: TranscriptAction,
): ConversationTranscriptState {
  switch (action.type) {
    case "session_loaded": {
      const { session } = action;
      const turns = turnsFromSession(session, state.turns);
      return {
        ...state,
        sessionId: session.id,
        questionKey: session.questionKey,
        status: session.status,
        capabilities: session.capabilities,
        harnessVersion: session.harnessVersion,
        modelId: session.modelId,
        configHash: session.configHash,
        startedAt: session.startedAt,
        tokenLimit: session.tokenUsage.limit,
        tokensUsed: session.tokenUsage.used,
        turns,
        refusedAttempts: mergeRefusedAttempts(state.refusedAttempts, session.refusedAttempts),
        interruptedAttempts: mergeInterruptedAttempts(
          state.interruptedAttempts,
          session.interruptedAttempts,
        ),
        activePathTurnIds: session.activePathTurnIds,
        lastEventSeq: Math.max(state.lastEventSeq, session.lastEventSeq),
        submission: {
          text: session.submission?.text ?? "",
          artifactIds: session.submission?.artifactIds ?? [],
        },
        artifacts: session.artifacts,
        streaming: false,
        streamingTurnId: null,
        hasBranched: state.hasBranched || isBranched(turns, session.activePathTurnIds),
      };
    }
    case "event":
      return applyEvent(state, action.event);
    case "turn_started":
      return {
        ...state,
        pending: {
          clientRequestId: action.clientRequestId,
          input: action.input,
          mode: action.mode,
          targetTurnId: action.targetTurnId,
        },
        streaming: true,
        streamingTurnId: null,
        error: null,
      };
    case "turn_succeeded": {
      const { session } = action;
      const turns = turnsFromSession(session, state.turns);
      return {
        ...state,
        status: session.status,
        capabilities: session.capabilities,
        harnessVersion: session.harnessVersion,
        modelId: session.modelId,
        configHash: session.configHash,
        startedAt: session.startedAt,
        tokenLimit: session.tokenUsage.limit,
        tokensUsed: session.tokenUsage.used,
        turns,
        refusedAttempts: mergeRefusedAttempts(state.refusedAttempts, session.refusedAttempts),
        interruptedAttempts: mergeInterruptedAttempts(
          state.interruptedAttempts,
          session.interruptedAttempts,
        ),
        activePathTurnIds: session.activePathTurnIds,
        submission: {
          text: session.submission?.text ?? state.submission.text,
          artifactIds: session.submission?.artifactIds ?? state.submission.artifactIds,
        },
        pending: null,
        streaming: false,
        streamingTurnId: null,
        connection: session.status === "active" ? state.connection : "closed",
        artifacts: session.artifacts,
        hasBranched: state.hasBranched || isBranched(turns, session.activePathTurnIds),
      };
    }
    case "turn_failed":
      return {
        ...state,
        pending: null,
        streaming: false,
        streamingTurnId: null,
        // A guardrail refusal or an examinee Stop is represented by its recorded
        // attempt and its own notice; a generic "That Turn was not recorded"
        // notice would duplicate it (#108/#113). Other failures keep that notice,
        // anchored at the point they happened rather than at the end (#111).
        error:
          action.code === "GUARDRAIL_BLOCKED" || action.code === "TURN_INTERRUPTED"
            ? null
            : { code: action.code ?? null, message: action.message, seq: state.lastEventSeq },
      };
    case "connection":
      return { ...state, connection: action.connection };
    case "draft_text":
      return { ...state, submission: { ...state.submission, text: action.text } };
    case "draft_artifacts":
      return { ...state, submission: { ...state.submission, artifactIds: action.artifactIds } };
    case "clear_error":
      return { ...state, error: null };
    default:
      return state;
  }
}

/** A stable, render-ready transcript: the active turns in path order. */
export function activeTranscript(state: ConversationTranscriptState): ConversationTurnView[] {
  return state.activePathTurnIds
    .map((turnId) => state.turns[turnId])
    .filter((turn): turn is ConversationTurnView => turn !== undefined);
}

/** Turns retained in the Event log but outside the active transcript. */
export function displacedTurnCount(state: ConversationTranscriptState): number {
  const active = new Set(state.activePathTurnIds);
  return Object.values(state.turns).filter((turn) => !active.has(turn.id)).length;
}

/**
 * Every Turn the engine has recorded for this Session: the Active Path plus the
 * Turns a branch displaced. This is the number the Turn-cap guardrail enforces
 * (`turns.length` in `src/lib/engine/guardrails.ts`), so the header must show it
 * rather than the visible transcript length; an Edit or Regenerate adds a
 * recorded Turn without growing the Active Path.
 */
export function recordedTurnCount(state: ConversationTranscriptState): number {
  return state.activePathTurnIds.length + displacedTurnCount(state);
}
