/**
 * Serialisation helpers for Turn evidence stored as JSON text columns.
 *
 * Both the engine facade and the Open-Ended strategy read the recorded agent
 * runs; corrupt JSON must degrade to empty evidence (and be reported by the
 * caller) rather than throw from a read model.
 */

import type { TokenUsage } from "../types";
import type { AgentRunEvidence, TurnSnapshot } from "./types";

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

export function decodeWarnings(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}
