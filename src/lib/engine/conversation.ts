/**
 * Conversation read-model helpers: the Turn tree's active path, token usage and
 * the frozen evidence contract stored on an unscored Attempt.
 *
 * The authoritative source is the Event log; these helpers derive the active
 * chain from the `turns` projection (each new branch gets a higher `seq`, so the
 * newest child at each parent is the active one) and never mutate anything.
 */

import type { ScreeningCategory, ScreeningCategoryConfidence, TokenUsage } from "../types";
import { SCREENING_CATEGORIES } from "../types";
import { decodeAgentRuns, decodeSkillInvocations, decodeToolCalls, decodeTokens, decodeTurnInputs } from "./turn-evidence";
import { composeConversationSubmission } from "./submission";
import { isGuardrailOutcome } from "./types";
import type {
  AgentRunEvidence,
  ArtifactSnapshot,
  ConversationEvidence,
  ConversationTurnEvidence,
  RecordedGuardrailVerdict,
  SessionEvent,
  SessionSnapshot,
  TurnSnapshot,
} from "./types";

function parentKey(parentTurnId: number | null): string {
  return parentTurnId === null ? "root" : String(parentTurnId);
}

/**
 * The active root-to-leaf chain. The newest root wins (editing the first Turn
 * creates a new root) and at every level the newest child wins, which is exactly
 * the "moves the active child chain" rule in the architecture doc.
 */
export function activePathTurns(turns: TurnSnapshot[]): TurnSnapshot[] {
  if (turns.length === 0) return [];
  const children = new Map<string, TurnSnapshot[]>();
  for (const turn of turns) {
    const key = parentKey(turn.parentTurnId);
    const list = children.get(key) ?? [];
    list.push(turn);
    children.set(key, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.seq - b.seq);
  const path: TurnSnapshot[] = [];
  let current = children.get("root")?.at(-1) ?? null;
  const seen = new Set<number>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.push(current);
    current = children.get(String(current.id))?.at(-1) ?? null;
  }
  return path;
}

/**
 * The chain from the root to a given Turn (inclusive), following parent links.
 * Used so editing a displaced branch replays the history that Turn actually had.
 */
export function pathToTurn(turns: TurnSnapshot[], turnId: number | null): TurnSnapshot[] {
  if (turnId === null) return [];
  const byId = new Map<number, TurnSnapshot>();
  for (const turn of turns) byId.set(turn.id, turn);
  const chain: TurnSnapshot[] = [];
  let current = byId.get(turnId) ?? null;
  const seen = new Set<number>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = current.parentTurnId === null ? null : byId.get(current.parentTurnId) ?? null;
  }
  return chain.reverse();
}

/** Tokens consumed by one Turn (summed over its recorded agent runs). */
export function turnTokens(turn: TurnSnapshot): TokenUsage {
  const runs = decodeAgentRuns(turn);
  if (runs.length === 0) return decodeTokens(turn.tokensJson) ?? { input: 0, output: 0, total: 0 };
  return runs.reduce<TokenUsage>(
    (sum, run) => ({
      input: sum.input + (run.tokens?.input ?? 0),
      output: sum.output + (run.tokens?.output ?? 0),
      total: sum.total + (run.tokens?.total ?? 0),
    }),
    { input: 0, output: 0, total: 0 },
  );
}

/** Total tokens consumed by every Turn in the Session (displaced branches included). */
export function totalSessionTokens(turns: TurnSnapshot[]): TokenUsage {
  return turns.reduce<TokenUsage>(
    (sum, turn) => {
      const tokens = turnTokens(turn);
      return { input: sum.input + tokens.input, output: sum.output + tokens.output, total: sum.total + tokens.total };
    },
    { input: 0, output: 0, total: 0 },
  );
}

/** Active-path Turn ids plus the ids retained off the active transcript. */
export function conversationTurnSplit(turns: TurnSnapshot[]): {
  activePathTurnIds: number[];
  displacedTurnIds: number[];
} {
  const activePathTurnIds = activePathTurns(turns).map((turn) => turn.id);
  const active = new Set(activePathTurnIds);
  return {
    activePathTurnIds,
    displacedTurnIds: turns.filter((turn) => !active.has(turn.id)).map((turn) => turn.id),
  };
}

function turnEvidence(turn: TurnSnapshot, artifacts: ArtifactSnapshot[]): ConversationTurnEvidence {
  const runs = decodeAgentRuns(turn);
  const latencyCandidates = runs
    .map((run) => run.agentDurationMs)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return {
    turnId: turn.id,
    parentTurnId: turn.parentTurnId,
    seq: turn.seq,
    examineeInput: turn.examineeInput,
    agentOutput: turn.agentOutput ?? runs[0]?.agentOutput ?? null,
    tokens: turnTokens(turn),
    latencyMs: latencyCandidates.length > 0 ? latencyCandidates.reduce((sum, value) => sum + value, 0) : null,
    modelId: turn.modelId ?? runs[0]?.model ?? null,
    // Files Out (ADR-0032): the Turn's Tool calls and the generated Artifacts it
    // produced, both recorded in the Event log and projected onto the Turn.
    toolCalls: decodeToolCalls(turn.toolsJson),
    skillInvocations: decodeSkillInvocations(turn.skillsJson),
    artifactIds: artifacts.filter((artifact) => artifact.turnId === turn.id).map((artifact) => artifact.id),
    inputs: decodeTurnInputs(turn.inputsJson),
  };
}

/** Decodes one recorded guardrail_verdict payload, including screening detail (ADR-0033). */
export function decodeGuardrailVerdict(
  seq: number,
  payload: Record<string, unknown>,
): RecordedGuardrailVerdict | null {
  const outcome = payload.outcome;
  if (!isGuardrailOutcome(outcome)) return null;
  const verdict: RecordedGuardrailVerdict = {
    seq,
    rule: String(payload.rule ?? "unknown"),
    outcome,
    reason: String(payload.reason ?? ""),
  };
  // Screening detail is optional so cap verdicts keep their frozen shape.
  if (Array.isArray(payload.categories)) {
    const categories = payload.categories.filter(
      (category): category is ScreeningCategory =>
        typeof category === "string" && SCREENING_CATEGORIES.includes(category as ScreeningCategory),
    );
    if (categories.length > 0) verdict.categories = categories;
  }
  if (Array.isArray(payload.categoryConfidence)) {
    const scores = payload.categoryConfidence.flatMap((entry): ScreeningCategoryConfidence[] => {
      if (typeof entry !== "object" || entry === null) return [];
      const record = entry as { category?: unknown; confidence?: unknown };
      if (typeof record.category !== "string" || !SCREENING_CATEGORIES.includes(record.category as ScreeningCategory)) {
        return [];
      }
      const confidence = typeof record.confidence === "number" && Number.isFinite(record.confidence) ? record.confidence : 0;
      return [{ category: record.category as ScreeningCategory, confidence }];
    });
    if (scores.length > 0) verdict.categoryConfidence = scores;
  }
  if (typeof payload.confidence === "number" && Number.isFinite(payload.confidence)) {
    verdict.confidence = payload.confidence;
  }
  if (
    payload.layer === "rule" ||
    payload.layer === "classifier" ||
    payload.layer === "classifier_error" ||
    payload.layer === "advisory"
  ) {
    verdict.layer = payload.layer;
  }
  if (payload.modelId === null || typeof payload.modelId === "string") {
    verdict.modelId = payload.modelId;
  }
  if (payload.unavailable === true) verdict.unavailable = true;
  if (typeof payload.source === "object" && payload.source !== null) {
    const source = payload.source as { id?: unknown; label?: unknown };
    if (typeof source.id === "string" && typeof source.label === "string") {
      verdict.source = { id: source.id, label: source.label };
    }
  }
  if (typeof payload.tokens === "object" && payload.tokens !== null) {
    const tokens = payload.tokens as { input?: unknown; output?: unknown; total?: unknown };
    verdict.tokens = {
      input: typeof tokens.input === "number" ? tokens.input : 0,
      output: typeof tokens.output === "number" ? tokens.output : 0,
      total: typeof tokens.total === "number" ? tokens.total : 0,
    };
  }
  if (typeof payload.durationMs === "number" && Number.isFinite(payload.durationMs)) {
    verdict.durationMs = payload.durationMs;
  }
  return verdict;
}

/** Guardrail verdicts that fired during the Session, in Event order. */
export function guardrailVerdictsFromEvents(events: SessionEvent[]): RecordedGuardrailVerdict[] {
  return events
    .filter((event) => event.kind === "guardrail_verdict")
    .flatMap((event) => {
      const verdict = decodeGuardrailVerdict(event.seq, event.payload);
      return verdict === null ? [] : [verdict];
    });
}

/**
 * Freezes the Conversation evidence contract on the Attempt at finish. Every
 * value here is also present in the Event log; this snapshot is a convenience for
 * the evidence views and the deferred assessment framework.
 *
 * The Submission falls back to the one composition from the Active Path (#143)
 * when the Session projection has none: a historical Session without a stored
 * Submission still derives the deliverable the current product would submit,
 * and a new Session stores the composed value at finish so the stored record wins.
 */
export function buildConversationEvidence(args: {
  session: SessionSnapshot;
  turns: TurnSnapshot[];
  activePath: TurnSnapshot[];
  artifacts: ArtifactSnapshot[];
  events: SessionEvent[];
  endedAt: string;
}): ConversationEvidence {
  const { session, turns, activePath, artifacts, events, endedAt } = args;
  const split = conversationTurnSplit(turns);
  const submission =
    session.submission ??
    composeConversationSubmission({ activePath, artifacts, updatedAt: endedAt });
  return {
    variant: "conversation",
    activePathTurnIds: split.activePathTurnIds,
    displacedTurnIds: split.displacedTurnIds,
    turns: activePath.map((turn) => turnEvidence(turn, artifacts)),
    artifactIds: artifacts.map((artifact) => artifact.id),
    submission,
    guardrailVerdicts: guardrailVerdictsFromEvents(events),
    tokens: totalSessionTokens(turns),
    harnessVersion: session.harnessVersion,
    configHash: session.configHash,
    materialHash: session.materialHash,
    modelId: session.modelId,
    startedAt: session.startedAt,
    endedAt,
  };
}
