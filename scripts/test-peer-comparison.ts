/**
 * Unit tests for the peer-comparison data seam (#179): the pure single-track
 * presentation helper and the pure aggregate over stored Attempt facts.
 *
 * No browser, database, network or key is involved: this is the DB-free half of
 * the seam. The Organization- and Question-scoped loader is proved against real
 * Postgres in `test-peer-comparison-seam.ts`.
 *
 * Run with: npm run test:peer-comparison
 */

import {
  aggregatePeerComparison,
  peerTrackFor,
  type PeerComparison,
} from "../src/lib/peer-comparison";
import {
  buildPeerTrackPresentation,
  PEER_COMPARISON_MIN_ATTEMPTS,
} from "../src/lib/peer-comparison-track";
import type { PeerAttemptFact } from "../src/lib/types";

let passed = 0;
let failed = 0;

function equal(actual: unknown, expected: unknown, message: string): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
}

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

// ---------------------------------------------------------------------------
console.log("The single-track peer presentation");
equal(
  buildPeerTrackPresentation({ you: 66.7, peerAverage: 61, peerCount: 24 }),
  {
    state: "comparison",
    fillPercent: 66.7,
    markerPercent: 61,
    delta: 5.7,
    deltaLine: "+5.7 points above peer average",
    peerCountLabel: "24 peer attempts",
  },
  "a viewed score above the peer average reads as a signed gain",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: 24 }),
  {
    state: "comparison",
    fillPercent: 28.6,
    markerPercent: 52.4,
    delta: -23.8,
    deltaLine: "-23.8 points below peer average",
    peerCountLabel: "24 peer attempts",
  },
  "a viewed score below the peer average reads as a signed loss",
);
equal(
  buildPeerTrackPresentation({ you: 50, peerAverage: 50, peerCount: 12 }),
  {
    state: "comparison",
    fillPercent: 50,
    markerPercent: 50,
    delta: 0,
    deltaLine: "Level with peer average",
    peerCountLabel: "12 peer attempts",
  },
  "a viewed score level with the peer average reads in words, not a signed zero",
);
equal(
  buildPeerTrackPresentation({ you: 33.34, peerAverage: 33.36, peerCount: 7 }),
  {
    state: "comparison",
    fillPercent: 33.3,
    markerPercent: 33.4,
    delta: -0.1,
    deltaLine: "-0.1 points below peer average",
    peerCountLabel: "7 peer attempts",
  },
  "both positions and the delta round to one decimal, and the delta line agrees with the rendered positions",
);
equal(
  buildPeerTrackPresentation({ you: 120, peerAverage: 61, peerCount: 7 }),
  {
    state: "comparison",
    fillPercent: 100,
    markerPercent: 61,
    delta: 59,
    deltaLine: "+59.0 points above peer average",
    peerCountLabel: "7 peer attempts",
  },
  "a score above the track clamps the fill, but the delta never truncates the real difference",
);
equal(
  buildPeerTrackPresentation({ you: -5, peerAverage: 61, peerCount: 7 }).fillPercent,
  0,
  "a score below the track clamps the fill to 0",
);
const markerAbove = buildPeerTrackPresentation({ you: 50, peerAverage: 120, peerCount: 7 });
equal(
  markerAbove.state === "comparison" ? markerAbove.markerPercent : null,
  100,
  "a peer average above the track clamps the marker to 100",
);
const markerBelow = buildPeerTrackPresentation({ you: 50, peerAverage: -1, peerCount: 7 });
equal(
  markerBelow.state === "comparison" ? markerBelow.markerPercent : null,
  0,
  "a peer average below the track clamps the marker to 0",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: 1 }).peerCountLabel,
  "1 peer attempt",
  "a single peer attempt reads in the singular",
);

// ---------------------------------------------------------------------------
console.log("The explicit thin-sample state");
equal(PEER_COMPARISON_MIN_ATTEMPTS, 3, "the threshold lives at one small documented value");
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: PEER_COMPARISON_MIN_ATTEMPTS }),
  {
    state: "comparison",
    fillPercent: 28.6,
    markerPercent: 52.4,
    delta: -23.8,
    deltaLine: "-23.8 points below peer average",
    peerCountLabel: "3 peer attempts",
  },
  "a sample exactly at the threshold still presents the comparison",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: 52.4, peerCount: PEER_COMPARISON_MIN_ATTEMPTS - 1 }),
  {
    state: "below-threshold",
    fillPercent: 28.6,
    peerCountLabel: "2 peer attempts",
    message: "Not enough peer attempts yet",
  },
  "a sample below the threshold reports the explicit thin-sample state instead of a comparison",
);
equal(
  buildPeerTrackPresentation({ you: 28.6, peerAverage: null, peerCount: 0 }),
  {
    state: "below-threshold",
    fillPercent: 28.6,
    peerCountLabel: "0 peer attempts",
    message: "Not enough peer attempts yet",
  },
  "no peer attempts still reads as a count and a state, never a fabricated average",
);

// ---------------------------------------------------------------------------
/** A stored Attempt fact, as the Organization/Question-scoped loader reads it. */
function fact(
  employeeId: number,
  weightedTotal: number | null,
  outputScore: number | null,
  promptScore: number | null,
  resultJson: string | null = null,
  status: PeerAttemptFact["status"] = "scored",
): PeerAttemptFact {
  return { employeeId, status, weightedTotal, outputScore, promptScore, resultJson };
}

/** A stored EvaluationResult's per-field results, split by judged dimension. */
function fields(
  outputFields: Array<{ key: string; score: number | null }>,
  promptFields: Array<{ key: string; score: number | null }> = [],
): string {
  return JSON.stringify({ fieldResults: outputFields, promptFieldResults: promptFields });
}

function fieldKeys(...keys: string[]): string[] {
  return keys;
}

console.log("The aggregate reads stored Attempt totals, not recomputed fields");
equal(
  aggregatePeerComparison(
    [
      fact(1, 10, 10, 20, fields([{ key: "a", score: 100 }], [{ key: "c", score: 100 }])),
      fact(2, 80, 90, 70, fields([{ key: "a", score: 0 }], [{ key: "c", score: 0 }])),
      fact(3, 60, 30, 50, fields([{ key: "a", score: 0 }], [{ key: "c", score: 0 }])),
    ],
    1,
    fieldKeys("a", "c"),
  ),
  {
    overall: { average: 70, count: 2 },
    dimensions: {
      output: { average: 60, count: 2 },
      prompt: { average: 60, count: 2 },
    },
    fields: {
      a: { average: 0, count: 2 },
      c: { average: 0, count: 2 },
    },
  },
  "overall and dimension samples come from the stored totals and exclude the viewed employee",
);
equal(
  aggregatePeerComparison([fact(1, 10, 10, 20), fact(2, 60, 60, 60), fact(3, 65, 65, 60)], 1, []).overall,
  { average: 62.5, count: 2 },
  "the overall average rounds to the stored one-decimal score precision",
);
equal(
  aggregatePeerComparison([fact(1, 10, 10, 20), fact(2, 60, 60, null), fact(3, 65, 64, 50)], 1, []).dimensions,
  {
    output: { average: 62, count: 2 },
    prompt: { average: 50, count: 1 },
  },
  "a dimension with no stored value is skipped and its count reflects only Attempts that stored one",
);

console.log("Only stored scored Attempts enter a sample, and the viewed employee never does");
const scoredOnly = aggregatePeerComparison(
  [
    fact(2, 80, 90, 70),
    fact(3, 60, 30, 50),
    fact(4, null, null, null, null, "scoring"),
    fact(5, 100, 100, 100, null, "unscored"),
    fact(6, 0, 0, 0, null, "failed"),
  ],
  1,
  [],
);
equal(scoredOnly.overall, { average: 70, count: 2 }, "scoring, unscored and failed Attempts never enter the overall average");
equal(
  scoredOnly.dimensions,
  {
    output: { average: 60, count: 2 },
    prompt: { average: 60, count: 2 },
  },
  "non-scored Attempts never enter a dimension average",
);
equal(
  aggregatePeerComparison([fact(1, 10, 10, 20), fact(2, null, null, null)], 1, []).overall,
  { average: null, count: 0 },
  "a scored Attempt with no stored total cannot fabricate an average",
);

console.log("Field averages skip stored gaps without skewing the mean");
const gapped = aggregatePeerComparison(
  [
    fact(2, 80, 90, 70, fields([{ key: "a", score: 100 }, { key: "b", score: 50 }], [{ key: "c", score: 80 }])),
    fact(3, 60, 30, 50, fields([{ key: "b", score: null }], [{ key: "c", score: null }])),
    fact(4, 40, 40, 40, fields([], [])),
    fact(5, 100, 100, 100, null),
  ],
  1,
  fieldKeys("a", "b", "c"),
);
equal(
  gapped.fields,
  {
    a: { average: 100, count: 1 },
    b: { average: 50, count: 1 },
    c: { average: 80, count: 1 },
  },
  "a null or absent stored field value is skipped and only Attempts that stored a value are counted",
);
equal(
  aggregatePeerComparison(
    [
      fact(2, 80, 80, 80, fields([{ key: "z", score: 10 }, { key: "a", score: 20 }], [{ key: "m", score: 30 }])),
    ],
    1,
    fieldKeys("z", "a", "m"),
  ).fields,
  {
    a: { average: 20, count: 1 },
    m: { average: 30, count: 1 },
    z: { average: 10, count: 1 },
  },
  "the field keys keep a deterministic order",
);
equal(
  aggregatePeerComparison(
    [
      fact(2, 80, 80, 80, fields([{ key: "a", score: 100 }])),
      fact(3, 60, 60, 60, fields([{ key: "a", score: 50 }])),
      fact(4, 40, 40, 40, fields([{ key: "a", score: 51 }])),
    ],
    1,
    fieldKeys("a"),
  ).fields.a,
  { average: 67, count: 3 },
  "a field average rounds to one decimal",
);
const viewedEmployeeFields = aggregatePeerComparison(
  [
    fact(1, 10, 10, 10, fields([{ key: "a", score: 0 }], [{ key: "c", score: 0 }])),
    fact(2, 80, 80, 80, fields([{ key: "a", score: 100 }], [{ key: "c", score: 100 }])),
  ],
  1,
  fieldKeys("a", "c"),
);
equal(
  viewedEmployeeFields.fields,
  { a: { average: 100, count: 1 }, c: { average: 100, count: 1 } },
  "the viewed employee's own fields never enter a peer average",
);
equal(
  aggregatePeerComparison(
    [
      fact(2, 80, 80, 80, fields([{ key: "a", score: 100 }])),
      fact(3, 60, 60, 60, null),
      fact(4, 40, 40, 40, "{not json"),
    ],
    1,
    fieldKeys("a"),
  ).fields,
  { a: { average: 100, count: 1 } },
  "an Attempt with no or corrupt stored result contributes to no field average and never throws",
);
equal(
  aggregatePeerComparison(
    [fact(2, 80, 80, 80, fields([{ key: "a", score: NaN }, { key: "b", score: Infinity }]))],
    1,
    fieldKeys("a", "b"),
  ).fields,
  { a: { average: null, count: 0 }, b: { average: null, count: 0 } },
  "a non-finite stored field score is treated as a gap, not averaged",
);
equal(
  aggregatePeerComparison([], 1, fieldKeys("a", "b")),
  {
    overall: { average: null, count: 0 },
    dimensions: { output: { average: null, count: 0 }, prompt: { average: null, count: 0 } },
    fields: { a: { average: null, count: 0 }, b: { average: null, count: 0 } },
  },
  "no peer Attempts yields no averages, and every configured field is an explicit empty sample",
);
equal(
  aggregatePeerComparison(
    [fact(2, 80, 80, 80, fields([{ key: "a", score: 100 }, { key: "retired", score: 100 }]))],
    1,
    fieldKeys("a"),
  ).fields,
  { a: { average: 100, count: 1 } },
  "a stored key the current instrument no longer has is not resurrected as a peer field",
);

// ---------------------------------------------------------------------------
console.log("A sample with a thin count is raw data the presentation helper decides");
const thinComparison: PeerComparison = aggregatePeerComparison([fact(2, 80, 80, 80)], 1, fieldKeys("a"));
assert(thinComparison.overall.average === 80, "the aggregate still reports the stored average for a thin sample");
equal(
  buildPeerTrackPresentation({
    you: 50,
    peerAverage: thinComparison.overall.average,
    peerCount: thinComparison.overall.count,
  }).state,
  "below-threshold",
  "one peer Attempt is the explicit thin-sample state, never a comparison",
);

// ---------------------------------------------------------------------------
console.log("The report's per-measure peer track (#180)");
equal(
  peerTrackFor(66.7, { average: 61, count: 24 }),
  {
    you: 66.7,
    youLabel: "66.7%",
    track: {
      state: "comparison",
      fillPercent: 66.7,
      markerPercent: 61,
      delta: 5.7,
      deltaLine: "+5.7 points above peer average",
      peerCountLabel: "24 peer attempts",
    },
  },
  "a stored score and a supported peer sample become one report-ready track",
);
equal(
  peerTrackFor(28.6, { average: 52.4, count: 2 }),
  {
    you: 28.6,
    youLabel: "28.6%",
    track: {
      state: "below-threshold",
      fillPercent: 28.6,
      peerCountLabel: "2 peer attempts",
      message: "Not enough peer attempts yet",
    },
  },
  "a thin peer sample keeps the viewed score but presents the explicit below-threshold state",
);
equal(
  peerTrackFor(0, { average: null, count: 0 }),
  {
    you: 0,
    youLabel: "0%",
    track: {
      state: "below-threshold",
      fillPercent: 0,
      peerCountLabel: "0 peer attempts",
      message: "Not enough peer attempts yet",
    },
  },
  "a zero score with no peers still draws the viewed fill and no invented average",
);
equal(
  peerTrackFor(100, { average: 100, count: 3 }),
  {
    you: 100,
    youLabel: "100%",
    track: {
      state: "comparison",
      fillPercent: 100,
      markerPercent: 100,
      delta: 0,
      deltaLine: "Level with peer average",
      peerCountLabel: "3 peer attempts",
    },
  },
  "a full-marks score at the sample threshold is a real comparison",
);
equal(
  peerTrackFor(null, { average: 61, count: 24 }),
  null,
  "a field or dimension with no stored score has no 'you' value, so no track is fabricated",
);
equal(
  peerTrackFor(undefined, { average: 61, count: 24 }),
  null,
  "an absent viewed score is likewise omitted rather than compared against peers",
);
equal(
  peerTrackFor(50, undefined),
  null,
  "a measure the peer seam does not carry has no track",
);
equal(
  peerTrackFor(50, { average: null, count: 0 }),
  {
    you: 50,
    youLabel: "50%",
    track: {
      state: "below-threshold",
      fillPercent: 50,
      peerCountLabel: "0 peer attempts",
      message: "Not enough peer attempts yet",
    },
  },
  "an explicit empty sample is the below-threshold state, not an omission",
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
