/**
 * The four learner labels (Ticket #365; settled on T-20261214-005).
 *
 * One source for every product surface that names a learner's standing: the
 * employee home's standing ladder, the Assessment report's learner label and
 * the Admin Organisation overview's level bands. The four bands and their
 * issuer definitions are:
 *
 * - **Foundational** [0, 40) — A foundational AI user knows basic AI concepts,
 *   experiments with AI tools and understands AI outputs need checking.
 * - **Emerging** [40, 65) — An emerging AI user crafts clear, context-based
 *   prompts, knows AI's limits, and reviews AI outputs critically.
 * - **Practicing** [65, 85) — A practicing AI user plans and evaluates AI
 *   outputs carefully, designs safe and reusable AI prompts, and builds simple
 *   workflows incorporating human oversight.
 * - **Fluent** [85, 100] — A fluent AI user leads responsible AI projects with
 *   strong governance, data and access controls, and continually monitors AI
 *   performance.
 *
 * The label is shown for every completed Attempt, including an answer-key-only
 * Attempt (Multiple choice and/or Ordering); pending and incomplete reports show
 * none. A label is computed from the current Attempt's result only; there is no
 * rolling profile in v1 and a label can move down.
 *
 * Pure data and helpers only — safe to import from server and client modules.
 */

export type LearnerLabelName = "Foundational" | "Emerging" | "Practicing" | "Fluent";

export interface LearnerLabelBand {
  name: LearnerLabelName;
  /** The band as printed on the scale, e.g. "65–84.9". */
  range: string;
  /** The issuer's one-sentence definition of the band. */
  copy: string;
  /** Lowest score that earns this band (inclusive). */
  minScore: number;
  /** Exclusive upper bound; `null` for the top band (100 is inclusive). */
  maxScore: number | null;
}

/** The four settled bands, lowest first. A label can move down. */
export const LEARNER_LABEL_BANDS: readonly LearnerLabelBand[] = [
  {
    name: "Foundational",
    range: "0–39.9",
    copy: "A foundational AI user knows basic AI concepts, experiments with AI tools and understands AI outputs need checking.",
    minScore: 0,
    maxScore: 40,
  },
  {
    name: "Emerging",
    range: "40–64.9",
    copy: "An emerging AI user crafts clear, context-based prompts, knows AI's limits, and reviews AI outputs critically.",
    minScore: 40,
    maxScore: 65,
  },
  {
    name: "Practicing",
    range: "65–84.9",
    copy: "A practicing AI user plans and evaluates AI outputs carefully, designs safe and reusable AI prompts, and builds simple workflows incorporating human oversight.",
    minScore: 65,
    maxScore: 85,
  },
  {
    name: "Fluent",
    range: "85–100",
    copy: "A fluent AI user leads responsible AI projects with strong governance, data and access controls, and continually monitors AI performance.",
    minScore: 85,
    maxScore: null,
  },
];

/**
 * The band for a 0–100 score: Foundational <40, Emerging 40–64.9,
 * Practicing 65–84.9, Fluent ≥85. Scores outside 0–100 are clamped.
 */
export function learnerLabelForScore(score: number): LearnerLabelBand {
  const clamped = Math.max(0, Math.min(100, score));
  let band = LEARNER_LABEL_BANDS[0]!;
  for (const entry of LEARNER_LABEL_BANDS) {
    if (clamped >= entry.minScore) band = entry;
  }
  return band;
}

/** The four band names in ascending order. */
export const LEARNER_LABEL_NAMES: readonly LearnerLabelName[] = LEARNER_LABEL_BANDS.map(
  (entry) => entry.name,
);
