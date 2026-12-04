/**
 * Advisory duplicate and padding detection (Phase 5, ADR-0033, ticket #37).
 *
 * At finish, a Conversation Submission gets two **advisory** signals recorded in
 * evidence and never blocks:
 * - duplicate: the Submission's normalised text hash and a within-Question
 *   similarity comparison against earlier Submissions on the same Question (a
 *   collusion / copy signal an operator can review);
 * - padding: repetition and low-vocabulary-diversity heuristics (a Submission
 *   that repeats itself to look longer).
 *
 * Advisory is deliberate: a similarity score is not proof, and blocking a
 * legitimate answer on a heuristic would be a failed assessment. The verdict is
 * recorded so a human can judge it.
 */

import { sha256 } from "../hash";
import type { ScreeningVerdict } from "./types";

const DUPLICATE_THRESHOLD = 0.85;
const PADDING_THRESHOLD = 0.7;
const SHINGLE_SIZE = 5;
const DUPLICATE_MIN_CHARS = 200;
const PADDING_MIN_CHARS = 400;

/** Lowercase and collapse whitespace so formatting differences do not hide a copy. */
export function normaliseSubmissionText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** A stable hash of the normalised Submission text (recorded in the advisory payload). */
export function submissionTextHash(text: string): string {
  return sha256(normaliseSubmissionText(text));
}

function words(text: string): string[] {
  const normalised = normaliseSubmissionText(text);
  return normalised === "" ? [] : normalised.split(" ");
}

function shingles(text: string): Set<string> {
  const tokens = words(text);
  if (tokens.length === 0) return new Set();
  if (tokens.length <= SHINGLE_SIZE) return new Set([tokens.join(" ")]);
  const set = new Set<string>();
  for (let index = 0; index + SHINGLE_SIZE <= tokens.length; index += 1) {
    set.add(tokens.slice(index, index + SHINGLE_SIZE).join(" "));
  }
  return set;
}

/**
 * Jaccard similarity (0–1) over word shingles: 1 means the same text, 0 no shared
 * phrasing. Short texts compare as one shingle so an exact copy still scores 1.
 */
export function similarityScore(left: string, right: string): number {
  const a = shingles(left);
  const b = shingles(right);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const shingle of a) if (b.has(shingle)) shared += 1;
  return shared / (a.size + b.size - shared);
}

export interface PaddingSignal {
  /** 0–1 confidence the Submission is padded. */
  confidence: number;
  /** Distinct words divided by total words, 0–1. */
  uniqueWordRatio: number;
  /** The most times any one substantial line is repeated (0 when not measured). */
  maxLineRepeat: number;
}

/** Repetition heuristics for one Submission text. Pure: usable by tests and evidence. */
export function paddingSignal(text: string): PaddingSignal {
  const tokens = words(text);
  if (tokens.length === 0) return { confidence: 0, uniqueWordRatio: 0, maxLineRepeat: 0 };
  const uniqueWordRatio = new Set(tokens).size / tokens.length;
  const lines = text
    .split(/\r?\n/)
    .map((line) => normaliseSubmissionText(line))
    .filter((line) => line.length >= 20);
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  const maxLineRepeat = counts.size === 0 ? 0 : Math.max(...counts.values());
  const ratioConfidence = uniqueWordRatio < 0.35 ? Math.min(1, (0.35 - uniqueWordRatio) / 0.3) : 0;
  const repeatConfidence = maxLineRepeat >= 3 ? Math.min(1, 0.55 + (maxLineRepeat - 3) * 0.15) : 0;
  return {
    confidence: Math.max(ratioConfidence, repeatConfidence),
    uniqueWordRatio,
    maxLineRepeat,
  };
}

export interface AdvisoryDetection {
  verdicts: ScreeningVerdict[];
  textHash: string;
  /** Highest similarity to an earlier Submission on the same Question, 0–1. */
  similarity: number;
  padding: PaddingSignal;
}

/**
 * Computes the advisory verdicts for one Submission. Only verdicts that met a
 * heuristic are returned; an ordinary Submission produces an empty list and no
 * warning. Never blocks.
 */
export function advisorySubmissionVerdicts(args: {
  text: string;
  /** Earlier examinee Submissions on the same Question (other Sessions). */
  priorSubmissions: readonly string[];
}): AdvisoryDetection {
  const { text, priorSubmissions } = args;
  const textHash = submissionTextHash(text);
  const verdicts: ScreeningVerdict[] = [];
  const padding = paddingSignal(text);
  if (normaliseSubmissionText(text).length < DUPLICATE_MIN_CHARS) {
    return { verdicts, textHash, similarity: 0, padding };
  }

  let similarity = 0;
  for (const prior of priorSubmissions) {
    similarity = Math.max(similarity, similarityScore(text, prior));
  }
  if (similarity >= DUPLICATE_THRESHOLD) {
    verdicts.push({
      rule: "duplicate_submission",
      outcome: "warn",
      reason: `Advisory: this Submission is ${Math.round(similarity * 100)}% similar to an earlier Submission on the same Question (text hash ${textHash.slice(0, 12)}…). A reviewer decides what that means.`,
      layer: "advisory",
      categories: [{ category: "duplicate_submission", confidence: similarity }],
      confidence: similarity,
      modelId: null,
      tokens: null,
      durationMs: null,
      sourceId: "submission",
      sourceLabel: "Submission",
    });
  }
  if (text.length >= PADDING_MIN_CHARS && padding.confidence >= PADDING_THRESHOLD) {
    verdicts.push({
      rule: "padding",
      outcome: "warn",
      reason: `Advisory: the Submission repeats itself (${Math.round(padding.uniqueWordRatio * 100)}% distinct words${padding.maxLineRepeat > 1 ? `, a line repeated ${padding.maxLineRepeat} times` : ""}). A reviewer decides whether that is padding.`,
      layer: "advisory",
      categories: [{ category: "padding", confidence: padding.confidence }],
      confidence: padding.confidence,
      modelId: null,
      tokens: null,
      durationMs: null,
      sourceId: "submission",
      sourceLabel: "Submission",
    });
  }
  return { verdicts, textHash, similarity, padding };
}
