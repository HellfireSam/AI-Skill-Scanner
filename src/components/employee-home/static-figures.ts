/**
 * Approved static figures for the Employee home dashboard — ticket
 * T-20261211-001 (confirmed), kept by the settled T-20261214-006 home model
 * (revised T-006 proposal, 14 Dec 2026).
 *
 * The issuer approved shipping the dashboard's four analytics cards with these
 * figures; they are **approved static figures** rather than a derivation from
 * stored Sessions/Attempts, and the client-facing surfaces never label their
 * provenance (settled decision 16). They stay unlabelled until their models land:
 *
 * - the AI-fluency score, learner label and movement;
 * - the Department / Function / Company percentiles;
 * - the peer averages (74 overall, 80 / 80 / 76 by assessment type);
 * - the learning journey's approved completion counts per category;
 * - the coaching copy.
 *
 * The live half of the home — the Outstanding work rows, the page-head status
 * strip and the next-work action — comes from the read model in
 * `src/lib/employee-home.ts` and `src/lib/assessment-attempt-reads.ts`, never
 * from this module. Replacing the figures below needs the model/spec decisions
 * the ticket notes list: the assignment model, the course/enrolment model, the
 * AI-fluency derivation and level-band thresholds, and the peer-cohort/privacy
 * rule.
 *
 * Keep this module free of JSX and of any database/identity import so the
 * approved figures stay easy to find, compare with the proposal and replace.
 *
 * The four learner labels come from `src/lib/learner-labels.ts`, and the
 * learning-journey categories and totals come from `src/lib/course-catalogue.ts`
 * (T-20261214-005 / T-20261214-008, ticket #365): the journey's names and totals
 * are derived from the shared ten-course catalogue, never copied here, while its
 * completion counts are approved static figures.
 */

import { LEARNER_LABEL_BANDS } from "../../lib/learner-labels";
import {
  COURSE_CATEGORIES,
  COURSE_CATALOGUE,
  courseCategoryCount,
  type CourseCategory,
} from "../../lib/course-catalogue";

/**
 * The four learner label bands in standing order (Foundational → Emerging →
 * Practicing → Fluent), from the shared `learner-labels` source. The standing
 * ladder renders these bands; the current band is `FLUENCY.level`.
 */
export const STANDING_BANDS = LEARNER_LABEL_BANDS;

// ---------------------------------------------------------------- AI fluency

export const FLUENCY = {
  score: 78,
  scoreOutOf: 100,
  /** The approved standing for 78 on the four-band scale (65–84.9). */
  level: "Practicing",
  percentile: 76,
  movement: { points: 6, since: "August" },
  /**
   * Ranks are shown Department first, then Function, then Company (the agreed
   * nested comparison hierarchy). The percentile numbers are approved static
   * figures; the Department/Function/Company names beside them are the
   * employee's real ones.
   */
  ranks: [
    { key: "department", label: "Department", percentile: 76 },
    { key: "function", label: "Function", percentile: 78 },
    { key: "company", label: "Company", percentile: 84 },
  ],
} as const;

// ---------------------------------------------------------- Learning progress

/**
 * The approved completion counts for the three learning categories (static
 * figures). The category names and totals are derived from the ten-course
 * catalogue below so the journey can never drift from the Course Library.
 */
const JOURNEY_COMPLETED: Record<CourseCategory, number> = {
  "Foundational AI Skills": 1,
  "Using AI Skills": 1,
  "Building AI Skills": 0,
};

export const LEARNING = {
  stats: [
    {
      key: "outstanding",
      icon: "trophy",
      value: 3,
      label: "Outstanding",
      meta: "(2 courses · 1 assessment)",
      tone: "orange",
    },
    {
      key: "assessments",
      icon: "checkCircle",
      value: 5,
      label: "Assessments completed",
      meta: "(of 6 assigned)",
      tone: "green",
    },
    {
      key: "courses",
      icon: "cap",
      value: 2,
      label: "Courses completed",
      meta: `(of ${COURSE_CATALOGUE.length} in the library)`,
      tone: "orange",
    },
  ],
  /**
   * The learning journey: the three catalogue categories in journey order, with
   * the approved done count out of each category's catalogue total (3 / 5 / 2).
   */
  journey: COURSE_CATEGORIES.map((category) => {
    const done = JOURNEY_COMPLETED[category];
    const total = courseCategoryCount(category);
    return {
      title: category,
      done,
      total,
      percent: total === 0 ? 0 : Math.round((done / total) * 1000) / 10,
    };
  }),
} as const;

// ----------------------------------------------------------- Score breakdown

/** The 80-point target each assessment type is measured against. */
export const SCORE_TARGET = 80;

export const BREAKDOWN = {
  peers: { yourScore: 78, average: 74 },
  /** You vs peer average vs the 80 target, by assessment type. */
  types: [
    {
      name: "AI essentials",
      you: 84,
      peer: 80,
      note: "2 assessments · 4 above target",
    },
    {
      name: "Role-based simulation",
      you: 71,
      peer: 80,
      note: "1 assessment · 9 below target",
    },
    {
      name: "Prompting",
      you: 79,
      peer: 76,
      note: "2 assessments · 1 below target",
    },
  ],
} as const;

// ----------------------------------------------------------- Key takeaways

export const TAKEAWAYS = {
  strengths: {
    heading: "What you do well",
    items: [
      { lead: "Check AI output against its source", text: "before relying on it." },
      { lead: "Frame one clear task at a time", text: "for the agent." },
    ],
  },
  improvements: {
    heading: "What to improve",
    items: [
      {
        lead: "Name the format, units and audience up front",
        text: "so the response is usable without rework.",
      },
      {
        lead: "Ask for the reasoning behind a plausible first answer",
        text: "before accepting it.",
      },
    ],
  },
} as const;
