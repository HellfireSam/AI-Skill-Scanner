/**
 * Frozen legacy Repeat Count mirror for the G2 parity oracle.
 *
 * The policy itself now lives in `src/lib/repeat-count.ts` (engine-owned). This
 * module keeps the old names so the parity check and oracle builder stay stable,
 * and `scripts/parity/legacy-runs-policy.py` remains the frozen Python reference
 * that `npm run parity:generate` cross-checks against.
 */

export {
  aggregateRuns,
  pythonRound,
  RepeatCountAggregationError,
  type Judgement as LegacyJudgement,
  type JudgementMap as LegacyJudgementMap,
  type RunAggregate as LegacyRun,
  type Tokens as LegacyTokens,
} from "../../src/lib/repeat-count";
