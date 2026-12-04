/**
 * Serialisation helpers for Turn evidence stored as JSON text columns.
 *
 * Both the engine facade and the Open-Ended strategy read the recorded agent
 * runs; corrupt JSON must degrade to empty evidence (and be reported by the
 * caller) rather than throw from a read model.
 */

import type { TokenUsage } from "../types";
import type { AgentRunEvidence, RecordedToolCall, TurnSnapshot } from "./types";

export function decodeAgentRuns(turn: TurnSnapshot): AgentRunEvidence[] {
  if (!turn.runsJson) return [];
  try {
    const parsed = JSON.parse(turn.runsJson) as AgentRunEvidence[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function decodeTokens(json: string | null): TokenUsage | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as TokenUsage;
    return parsed && typeof parsed.total === "number" ? parsed : null;
  } catch {
    return null;
  }
}

/** Decodes the recorded Tool calls of a Turn; malformed data yields an empty list. */
export function decodeToolCalls(json: string | null): RecordedToolCall[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      if (typeof entry !== "object" || entry === null) return [];
      const call = entry as Record<string, unknown>;
      if (typeof call.name !== "string") return [];
      return [
        {
          ...(typeof call.id === "string" ? { id: call.id } : {}),
          name: call.name,
          ...(typeof call.arguments === "string" ? { arguments: call.arguments } : {}),
          ...(typeof call.ok === "boolean" ? { ok: call.ok } : {}),
          ...(typeof call.result === "string" ? { result: call.result } : {}),
          ...(typeof call.error === "string" ? { error: call.error } : {}),
        },
      ];
    });
  } catch {
    return [];
  }
}

export function decodeWarnings(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}
