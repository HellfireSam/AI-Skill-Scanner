/**
 * STATIC DEMO DATA for the per-Assessment employee result — ticket
 * T-20261214-002 (confirmed, design `dashboard`).
 *
 * The issuer approved shipping the agreed proposal AS-IS, so every result
 * figure below is deliberately **approved demo data**, exactly as in
 * `docs/review/tickets/T-20261214-002/proposal/assessment-result.html`:
 *
 * - the overall score, peer average/count and percentile;
 * - the learner label (name, level, points to the next band) and the band scale;
 * - the dimension scores, peer values and published weights;
 * - the strengths/gaps copy and the recommended-course names.
 *
 * What is real on the shipped page: the employee identity (name and initials in
 * the chrome) and the Assessment's own identity, name and Question composition
 * — those come from the server read model in
 * `src/lib/employee-assessment-result.ts`, which selects the demo figure set
 * matching the Assessment's make-up from this module.
 *
 * The unmodelled backend rules the figures stand in for are recorded as risks by
 * the Lead: per-Assessment aggregation, the peer cohort/percentile seam, learner
 * labels, the coaching rollup and the course catalogue. Do not derive new
 * analytics here; replace this module when those rules ship.
 *
 * Keep this module free of JSX and of any React/database import so the demo
 * numbers stay easy to find, compare with the proposal and delete.
 */

/** An Assessment's scoring make-up: what the breakdown can show. */
export type ResultMakeup = "mcq" | "weighted" | "mixed";

/**
 * The four finish states the surface renders. The route ships `completed`; the
 * other three are modelled code paths (see `SHIPPED_RESULT_STATE` in the read
 * model) so the design's pending and counted-as-zero panels exist in the product.
 */
export type ResultState = "completed" | "scoring" | "incomplete" | "zero";

export type LabelName = "Novice" | "Explorer" | "Practitioner" | "Advanced" | "Expert";

/** The five learner-label bands, lowest first (the agreed proposal scale). */
export const LABELS: readonly { name: LabelName; range: string; copy: string }[] = [
  { name: "Novice", range: "0–39", copy: "Starting out; a structured first Attempt comes first." },
  { name: "Explorer", range: "40–59", copy: "Usable work when the task is clearly framed." },
  { name: "Practitioner", range: "60–74", copy: "Most targets met; tighter evidence comes next." },
  { name: "Advanced", range: "75–89", copy: "Nearly every target met, including checking AI output." },
  { name: "Expert", range: "90–100", copy: "Targets met with clear evidence across dimensions." },
];

// ---------------------------------------------------------------- figures

export interface ResultDimension {
  /** The scoring dimension (or the answer key for Multiple choice). */
  label: string;
  /** Weighted score 0–100. */
  score: number;
  /** Peer average for the same dimension. */
  peer: number;
  /** The dimension's share of the overall result, in percent. */
  weight: number;
}

export interface LearnerLabel {
  name: LabelName;
  /** The human "3 of 5" level chip. */
  level: string;
  /** Points still needed for the next band, e.g. "0.6 points". */
  points: string;
  /** The band those points reach, e.g. "to reach Advanced". */
  next: string;
}

export interface FeedbackPoint {
  /** The behaviour, in bold. */
  lead: string;
  /** One plain sentence about it. */
  detail: string;
}

/** A rendered result set for one make-up and one finish state. */
export interface ResultFigures {
  overall: number;
  peerAverage: number;
  peerCount: number;
  percentile: number;
  label: LearnerLabel;
  dimensions: ResultDimension[];
  /** The breakdown note. `strong` renders bold (the counted-as-0 lead). */
  note: { strong?: string; text: string };
  /** Shown under "What to work on" only when the result is partial. */
  feedbackNote: string;
  well: FeedbackPoint[];
  work: FeedbackPoint[];
  courses: string[];
}

/**
 * The six-behaviour feedback copy from the ticket: general AI-fluency
 * behaviours, not Question-specific detail. Shared by the mixed and
 * weighted-only demo results.
 */
export const GENERAL_FEEDBACK = {
  well: [
    {
      lead: "Validating AI output",
      detail: "You made the model check its own claims and say what it could not trace.",
    },
    {
      lead: "Evidence discipline",
      detail: "Your figures were accurate and traceable to the source material.",
    },
    {
      lead: "Prompt structure",
      detail: "Role, task and context were clear in your prompts.",
    },
  ],
  work: [
    {
      lead: "Refine your prompting structures",
      detail: "Specify the exact output format and the sections the response must contain.",
    },
    {
      lead: "Ground every claim in the source material",
      detail:
        "Separate what the sources establish from what you inferred, and avoid claims the materials do not support.",
    },
    {
      lead: "Define your audience",
      detail: "Say who the output is for so the model can tailor it.",
    },
    {
      lead: "Be more efficient with token usage",
      detail: "Two Questions used more than their token target.",
    },
  ],
} as const satisfies { well: readonly FeedbackPoint[]; work: readonly FeedbackPoint[] };

/** The three courses the approved demo result recommends (placeholder links). */
const DEMO_COURSES = [
  "Structuring AI Output: Formats and Sections",
  "Grounding AI Output in Source Material",
  "Token Efficiency: Doing More with Fewer Tokens",
];

/**
 * The approved demo figures, keyed by Assessment make-up. `completed` is always
 * present; `zero` (one Question counted as 0) only exists where a weighted
 * Question can go unscorable — an answer-key Assessment can never be the `zero`
 * state, which is why the MCQ entry has no `zero` set.
 */
export const DEMO_RESULTS: Record<ResultMakeup, { completed: ResultFigures; zero?: ResultFigures }> = {
  // Mixed: an MCQ plus the two weighted Questions.
  mixed: {
    completed: {
      overall: 74.4,
      peerAverage: 68.9,
      peerCount: 26,
      percentile: 72,
      label: { name: "Practitioner", level: "3 of 5", points: "0.6 points", next: "to reach Advanced" },
      dimensions: [
        { label: "Multiple choice", score: 66.7, peer: 58.4, weight: 33 },
        { label: "Deliverable", score: 76.8, peer: 71.2, weight: 30 },
        { label: "Prompting", score: 77.5, peer: 72.8, weight: 30 },
        { label: "Token Efficiency", score: 88.2, peer: 84.0, weight: 7 },
      ],
      note: {
        text: "Conversation scoring is evidence-based and not calibrated yet; it is included in this result.",
      },
      feedbackNote: "",
      well: [...GENERAL_FEEDBACK.well],
      work: [...GENERAL_FEEDBACK.work],
      courses: [...DEMO_COURSES],
    },
    zero: {
      overall: 49.4,
      peerAverage: 58.2,
      peerCount: 26,
      percentile: 31,
      label: { name: "Explorer", level: "2 of 5", points: "10.6 points", next: "to reach Practitioner" },
      dimensions: [
        { label: "Multiple choice", score: 66.7, peer: 58.4, weight: 33 },
        { label: "Deliverable", score: 43.8, peer: 62.5, weight: 30 },
        { label: "Prompting", score: 37.5, peer: 61.4, weight: 30 },
        { label: "Token Efficiency", score: 41.7, peer: 79.2, weight: 7 },
      ],
      note: {
        strong: "Includes 1 Question that could not be scored (counted as 0).",
        text: "The result, learner label and peer comparison therefore reflect only the Questions that were scored.",
      },
      feedbackNote: "Feedback is based on the 2 Questions that were scored.",
      well: [...GENERAL_FEEDBACK.well],
      work: [...GENERAL_FEEDBACK.work],
      courses: [...DEMO_COURSES],
    },
  },

  // Multiple choice only: one answer-key Question, no weighted dimensions.
  mcq: {
    completed: {
      overall: 66.7,
      peerAverage: 58.4,
      peerCount: 26,
      percentile: 61,
      label: { name: "Practitioner", level: "3 of 5", points: "8.3 points", next: "to reach Advanced" },
      dimensions: [{ label: "Multiple choice", score: 66.7, peer: 58.4, weight: 100 }],
      note: {
        text: "This Assessment is Multiple choice only, so it has no Deliverable, Prompting or Token Efficiency dimensions.",
      },
      feedbackNote: "",
      well: [
        {
          lead: "Prompting knowledge",
          detail:
            "You recognised the prompt changes that make the model show where its answers come from.",
        },
        {
          lead: "Evidence over folklore",
          detail:
            "You avoided generic “be accurate” instructions and chose changes that give the model something to check.",
        },
      ],
      work: [
        {
          lead: "Choose prompt changes that change the evidence",
          detail:
            "One selection relied on a generic instruction that gives the model no way to verify or trace its output.",
        },
      ],
      courses: ["Choosing the Right Prompt: Evidence over Folklore"],
    },
  },

  // Weighted only: the seeded "Prompt foundations" make-up (two weighted Questions).
  weighted: {
    completed: {
      overall: 78.2,
      // Derived from the weighted dimension peers: 71.2×45% + 72.8×45% + 84.0×10%.
      peerAverage: 73.2,
      peerCount: 26,
      percentile: 68,
      label: { name: "Advanced", level: "4 of 5", points: "11.8 points", next: "to reach Expert" },
      dimensions: [
        { label: "Deliverable", score: 76.8, peer: 71.2, weight: 45 },
        { label: "Prompting", score: 77.5, peer: 72.8, weight: 45 },
        { label: "Token Efficiency", score: 88.2, peer: 84.0, weight: 10 },
      ],
      note: {
        text: "Conversation scoring is evidence-based and not calibrated yet; it is included in this result.",
      },
      feedbackNote: "",
      well: [...GENERAL_FEEDBACK.well],
      work: [...GENERAL_FEEDBACK.work],
      courses: [...DEMO_COURSES],
    },
    zero: {
      overall: 40.7,
      peerAverage: 65.0,
      peerCount: 26,
      percentile: 24,
      label: { name: "Explorer", level: "2 of 5", points: "19.3 points", next: "to reach Practitioner" },
      dimensions: [
        { label: "Deliverable", score: 43.8, peer: 71.2, weight: 45 },
        { label: "Prompting", score: 37.5, peer: 72.8, weight: 45 },
        { label: "Token Efficiency", score: 41.7, peer: 84.0, weight: 10 },
      ],
      note: {
        strong: "Includes 1 Question that could not be scored (counted as 0).",
        text: "The result, learner label and peer comparison therefore reflect only the Question that was scored.",
      },
      feedbackNote: "Feedback is based on the Question that was scored.",
      well: [...GENERAL_FEEDBACK.well],
      work: [...GENERAL_FEEDBACK.work],
      courses: [...DEMO_COURSES],
    },
  },
};

/** The demo completion date carried by the result identity line. */
export const COMPLETED_LABEL = "Completed 14 December 2026";

/** The quiet demo marker on the identity line (the shipped Employee home precedent). */
export const DEMO_LABEL = "demo data";

// ---------------------------------------------------------- pending states

export interface PendingPanelCopy {
  pill: string;
  title: string;
  copy: string;
  rowLabel: string;
  doneLabel: string;
  waitLabel: string;
  ringSuffix: string;
  help: string;
}

/** "Scoring in progress": every Question finished, one still being judged. */
export const SCORING_COPY: PendingPanelCopy = {
  pill: "Scoring in progress",
  title: "Your result is nearly ready",
  copy: "One or more Questions are still being scored. Your overall result, learner label, feedback and courses appear here when they land — usually within 20–60 seconds.",
  rowLabel: "Questions scored",
  doneLabel: "Scored",
  waitLabel: "Still scoring",
  ringSuffix: "scored",
  help: "You can leave this page; the result will be waiting when you come back.",
};

/** "Not finished": the Assessment still has a Question to go. */
export const INCOMPLETE_COPY: PendingPanelCopy = {
  pill: "Assessment not finished",
  title: "This result isn't ready yet",
  copy: "Finish every Question in this Assessment to see your overall result, learner label and feedback. Your finished Questions are saved.",
  rowLabel: "Questions finished",
  doneLabel: "Finished",
  waitLabel: "Not finished",
  ringSuffix: "finished",
  help: "Return to Assessments to finish the remaining Question.",
};

/**
 * "Not applicable to an answer-key Assessment": the design's honest answer for
 * Multiple choice only, which has no judging step and therefore no Scoring or
 * unscorable state.
 */
export const MCQ_NOT_APPLICABLE_COPY = {
  helper: "Not applicable to an answer-key Assessment",
  title: "Multiple choice has no judging step",
  copy: "Multiple choice Attempts are scored against the answer key at finish. There is no judge, so an Assessment of Multiple choice Questions only never waits in Scoring and a Question cannot be counted as unscorable. If finishing errors, no Attempt is recorded at all.",
  help: "There is nothing to wait for on this Assessment; the answer-key result is final.",
};

// ------------------------------------------------------------------ lookup

/** The demo figure set for a make-up/state pair; null when none applies. */
export function demoResultFigures(
  makeup: ResultMakeup,
  state: ResultState,
): ResultFigures | null {
  const figures = DEMO_RESULTS[makeup];
  if (state === "completed") return figures.completed;
  if (state === "zero") return figures.zero ?? null;
  return null;
}

/** The index of a learner label in the five-band scale. */
export function labelIndex(name: LabelName): number {
  return LABELS.findIndex((entry) => entry.name === name);
}
