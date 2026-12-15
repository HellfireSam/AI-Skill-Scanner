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
 * - the AI-fluency score, role level and movement;
 * - the Department / Function / Company percentiles;
 * - the peer averages (74 overall, 80 / 80 / 76 by assessment type);
 * - the learning progress and course/module names;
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
 */

/** The five agreed role levels, lowest first (0–39 / 40–59 / 60–79 / 80–89 / 90–100). */
export const LEVELS = ["Novice", "Explorer", "Practitioner", "Advanced", "Expert"] as const;

/** Which level the approved figures put the employee on (third of five). */
export const CURRENT_LEVEL_INDEX = 2;

// ---------------------------------------------------------------- AI fluency

export const FLUENCY = {
  score: 78,
  scoreOutOf: 100,
  level: "Practitioner",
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
      meta: "(of 4 enrolled)",
      tone: "orange",
    },
  ],
  /** The learning journey modules and their completion. */
  journey: [
    { title: "Prompting Foundations", done: 7, total: 10, percent: 70 },
    { title: "Structuring context for AI", done: 1, total: 6, percent: 16.7 },
    { title: "Judgement and verification", done: 0, total: 4, percent: 0 },
  ],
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
