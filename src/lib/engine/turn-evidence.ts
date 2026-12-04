/**
 * Serialisation helpers for Turn evidence stored as JSON text columns.
 *
 * Both the engine facade and the Open-Ended strategy read the recorded agent
 * runs; corrupt JSON must degrade to empty evidence (and be reported by the
 * caller) rather than throw from a read model.
 */

import type { TokenUsage } from "../types";
import type { RecordedSkillInvocation } from "../skills/types";
import type { AgentRunEvidence, RecordedToolCall, TurnInputEvidence, TurnSnapshot } from "./types";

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

/** Decodes the Skill invocations a Turn recorded; malformed data yields an empty list. */
export function decodeSkillInvocations(json: string | null): RecordedSkillInvocation[] {
  if (!json) return [];
  try {
    return parseSkillInvocations(JSON.parse(json) as unknown);
  } catch {
    return [];
  }
}

/** Parses a decoded invocation list (shared with the frozen evidence decoder). */
export function parseSkillInvocations(value: unknown): RecordedSkillInvocation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const call = entry as Record<string, unknown>;
    if (typeof call.skill !== "string" || typeof call.tool !== "string") return [];
    return [
      {
        skill: call.skill,
        skillVersion: typeof call.skillVersion === "string" ? call.skillVersion : "",
        skillHash: typeof call.skillHash === "string" ? call.skillHash : "",
        tool: call.tool,
        callId: typeof call.callId === "string" ? call.callId : null,
        arguments: typeof call.arguments === "string" ? call.arguments : "",
        ok: call.ok === true,
        result: typeof call.result === "string" ? call.result : null,
        error: typeof call.error === "string" ? call.error : null,
      },
    ];
  });
}

/** Decodes the file inputs a Turn recorded; malformed data yields an empty list. */
export function decodeTurnInputs(json: string | null): TurnInputEvidence[] {
  if (!json) return [];
  try {
    return parseTurnInputs(JSON.parse(json) as unknown);
  } catch {
    return [];
  }
}

/** Parses a decoded input list (used by the frozen Conversation evidence too). */
export function parseTurnInputs(value: unknown): TurnInputEvidence[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const input = entry as Record<string, unknown>;
    if (input.source !== "upload" && input.source !== "material") return [];
    if (input.kind !== "document" && input.kind !== "image") return [];
    if (typeof input.filename !== "string" || typeof input.mimeType !== "string") return [];
    return [
      {
        source: input.source,
        artifactId: typeof input.artifactId === "number" ? input.artifactId : null,
        questionAssetId: typeof input.questionAssetId === "number" ? input.questionAssetId : null,
        materialItemId: typeof input.materialItemId === "string" ? input.materialItemId : null,
        kind: input.kind,
        filename: input.filename,
        mimeType: input.mimeType,
        sizeBytes: typeof input.sizeBytes === "number" ? input.sizeBytes : 0,
        contentHash: typeof input.contentHash === "string" ? input.contentHash : "",
        extractedCharacterCount: typeof input.extractedCharacterCount === "number" ? input.extractedCharacterCount : null,
      },
    ];
  });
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
