import fs from "node:fs";
import path from "node:path";
import { getFixturesDir } from "./env";
import type { AttemptRunResult, FieldCommentary, ValidationCaseResult } from "./types";
import type { ConversationJudgeResponse } from "./judge/protocol-v4";

export interface AttemptFixture {
  questionKey: string;
  variantId: string;
  label: string;
  prompt: string;
  testCaseId: string;
  response: AttemptRunResult;
  baseTimeSpentMs: number;
}

export interface ValidationFixture {
  questionKey: string;
  passed: boolean;
  results: ValidationCaseResult[];
}

/**
 * One recorded Tool call a replay Turn makes. The seed replays it through the
 * same bounded Tool loop a live Turn uses, so a recorded Files Out replay really
 * produces (and records) the generated Artifact instead of asserting it.
 */
export interface ConversationReplayToolCall {
  name: string;
  arguments: string;
}

/** A recorded Turn: a plain reply, or a reply preceded by recorded Tool calls. */
export type ConversationReplayTurn = string | { output: string; toolCalls?: ConversationReplayToolCall[] };

/**
 * A committed Conversation Golden Script replay fixture: the recorded-shape Agent
 * Under Test replies for one Question's Golden Script. The offline demo replays
 * these instead of calling the provider (the same convention as the Open-Ended
 * attempt fixtures); a live conversation validation uses the provider through the
 * queued validation worker.
 */
export interface ConversationReplayFixture {
  questionKey: string;
  label: string;
  model: string;
  provenance: string;
  turns: ConversationReplayTurn[];
}

export interface ConversationReplayBundle {
  generatedAt: string;
  replays: ConversationReplayFixture[];
}

export function conversationReplaysPath(): string {
  return path.join(getFixturesDir(), "conversation-replays.json");
}

export function loadConversationReplays(): ConversationReplayFixture[] | null {
  const file = conversationReplaysPath();
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ConversationReplayBundle;
  return Array.isArray(parsed.replays) ? parsed.replays : [];
}

export interface FixtureBundle {
  generatedAt: string;
  model: string;
  attempts: AttemptFixture[];
  validations: ValidationFixture[];
}

export function fixturesPath(): string {
  return path.join(getFixturesDir(), "fixtures.json");
}

export function loadFixtures(): FixtureBundle | null {
  const file = fixturesPath();
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as FixtureBundle;
  return {
    generatedAt: parsed.generatedAt,
    model: parsed.model,
    attempts: parsed.attempts ?? [],
    validations: parsed.validations ?? [],
  };
}

export function saveFixtures(bundle: FixtureBundle): void {
  const file = fixturesPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
}

/**
 * A committed Conversation-assessment fixture (ADR-0036): either a recorded
 * payload plus its protocol v4 verdicts (protocol tests) or the Reference
 * Conversation replay verdicts the offline demo's certificate replays (seed).
 * The runtime never reads these files to score a live Attempt.
 */
export interface ConversationAssessmentFixture {
  description: string;
  questionKey?: string;
  payload?: Record<string, unknown>;
  response?: ConversationJudgeResponse;
}

export function conversationAssessmentFixturesDir(): string {
  return path.join(process.cwd(), "data", "conversation-assessment-fixtures");
}

/**
 * Reads every committed JSON object in the assessment fixture directory (one file
 * per fixture family, sorted for determinism). A malformed file is ignored here:
 * the seed and the assessment suite assert the fixture they expect exists.
 */
function readAssessmentFixtureFiles(): Record<string, unknown>[] {
  const dir = conversationAssessmentFixturesDir();
  if (!fs.existsSync(dir)) return [];
  const files: Record<string, unknown>[] = [];
  for (const file of fs.readdirSync(dir).filter((entry) => entry.endsWith(".json")).sort()) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as unknown;
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        files.push(parsed as Record<string, unknown>);
      }
    } catch {
      // Ignored here; the suites assert the fixture files they know about.
    }
  }
  return files;
}

export function loadConversationAssessmentFixtures(): ConversationAssessmentFixture[] {
  return readAssessmentFixtureFiles() as unknown as ConversationAssessmentFixture[];
}

/**
 * One recorded protocol v4 verdict for a demo Conversation Attempt. A positive
 * prompt verdict carries `turn` (a 1-based Active-Path position) and a verbatim
 * `quote`; the seed maps them onto the real Turn ids and proves the quote is
 * really in that Turn before scoring, so a stale fixture fails loudly instead of
 * inventing evidence.
 */
export interface ScoredConversationAttemptVerdict extends FieldCommentary {
  value: number | boolean;
  elicited: boolean;
  elicitReason?: string;
  /** 1-based position on the Active Path; required for a positive prompt verdict. */
  turn?: number;
  quote?: string;
  /** Supporting evidence note; required for an elicited Deliverable verdict. */
  evidence?: string;
  // The v4 per-field commentary (#176) is the inherited `FieldCommentary`.
  // Recorded-shape fixtures may omit it (an older recording stays valid and the
  // report degrades gracefully); when present the seed stores it exactly as a
  // live worker reply would.
}

/**
 * One committed scored-Attempt fixture: the scripted Session plus its v4 verdict.
 *
 * There is no authored submission (#145): the seed drives the real finish path, so
 * the Attempt's Submission is composed from the recorded replay's Active Path — the
 * final Agent reply plus the generated Artifacts on that path — exactly as a live
 * Session's is. The fixture only records the examinee inputs and the judge verdicts.
 */
export interface ScoredConversationAttemptFixture {
  label: string;
  turns: string[];
  verdicts: Record<string, ScoredConversationAttemptVerdict>;
  judgeTokens: { input: number; output: number; total: number };
  judgeDurationMs: number;
}

/** The committed v4 judge fixtures for one Question's scored demo Attempts. */
export interface ScoredConversationAttemptBundle {
  description: string;
  questionKey: string;
  attempts: ScoredConversationAttemptFixture[];
}

/**
 * Loads the committed demo Attempt judge fixtures. These are seed/test material
 * only: production scoring always dispatches the queued protocol v4 worker, never
 * a committed file (ADR-0036).
 */
export function loadScoredConversationAttempts(): ScoredConversationAttemptBundle[] {
  return readAssessmentFixtureFiles().filter(
    (entry) => typeof entry.questionKey === "string" && Array.isArray(entry.attempts),
  ) as unknown as ScoredConversationAttemptBundle[];
}
