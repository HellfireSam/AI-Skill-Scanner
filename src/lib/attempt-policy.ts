/**
 * Attempt Policy and the derived Final Score (ADR-0017, ticket #21).
 *
 * The policy is admin-editable per Question and snapshotted on every Attempt;
 * Final Score is a derived view over an employee's Attempts for that Question.
 * Stored Attempt scores are never rewritten. Conversation Attempts are unscored,
 * so they contribute no score fact and an employee's Conversation Final Score is
 * null until the assessment framework exists.
 */

import type { AttemptAggregation, AttemptPolicy, AttemptScoreFact } from "./types";
import { DEFAULT_ATTEMPT_POLICY, isUnlimitedAttempts } from "./types";

export interface FinalScore {
  aggregation: AttemptAggregation;
  /** Null when no Attempt has a stored score (including Conversations). */
  finalScore: number | null;
  /** The Attempt the Final Score came from, or null for no scored Attempt. */
  basedOnAttemptId: number | null;
  /** Finished Attempts considered (scored and unscored). */
  attemptCount: number;
  /** Attempts with a stored Weighted Total. */
  scoredAttemptCount: number;
}

/** Whether another Attempt may be started under the policy (abandoned Sessions never count). */
export function canStartAttempt(policy: AttemptPolicy, finishedAttempts: number): boolean {
  // Unlimited is its own explicit policy value, not a very large number (#128).
  return isUnlimitedAttempts(policy) || finishedAttempts < policy.maxAttempts;
}

/**
 * Resolves the Final Score from stored Attempt facts.
 *
 * `first`/`latest` order by creation time then id; `highest` takes the maximum
 * Weighted Total; `average` is the mean of scored Attempts, rounded to one decimal
 * to match the stored score precision. Unscored Attempts are counted but never
 * enter the score computation.
 */
export function resolveFinalScore(
  facts: AttemptScoreFact[],
  aggregation: AttemptAggregation = DEFAULT_ATTEMPT_POLICY.attemptAggregation,
): FinalScore {
  const ordered = [...facts].sort((a, b) =>
    a.createdAt === b.createdAt ? a.id - b.id : a.createdAt < b.createdAt ? -1 : 1,
  );
  const scored = ordered.filter((fact) => fact.weightedTotal !== null);
  const attemptCount = ordered.length;
  if (scored.length === 0) {
    return {
      aggregation,
      finalScore: null,
      basedOnAttemptId: null,
      attemptCount,
      scoredAttemptCount: 0,
    };
  }
  let chosen: AttemptScoreFact;
  switch (aggregation) {
    case "first":
      chosen = scored[0];
      break;
    case "latest":
      chosen = scored[scored.length - 1];
      break;
    case "highest":
      chosen = scored.reduce((best, fact) => ((fact.weightedTotal ?? 0) > (best.weightedTotal ?? 0) ? fact : best));
      break;
    case "average": {
      const mean = scored.reduce((sum, fact) => sum + (fact.weightedTotal ?? 0), 0) / scored.length;
      return {
        aggregation,
        finalScore: Math.round(mean * 10) / 10,
        basedOnAttemptId: null,
        attemptCount,
        scoredAttemptCount: scored.length,
      };
    }
    default:
      chosen = scored[scored.length - 1];
  }
  return {
    aggregation,
    finalScore: chosen.weightedTotal,
    basedOnAttemptId: chosen.id,
    attemptCount,
    scoredAttemptCount: scored.length,
  };
}
