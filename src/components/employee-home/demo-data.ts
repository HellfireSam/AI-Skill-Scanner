/**
 * STATIC DEMO DATA for the Employee home dashboard — ticket T-20261211-001.
 *
 * The issuer confirmed the agreed proposal AS-IS, including this content, so
 * everything below is deliberately **static demo data** rather than a
 * derivation from stored Sessions/Attempts:
 *
 * - the AI-fluency score, role level and movement;
 * - the Department / Function / Company percentiles;
 * - the peer averages (74 overall, 80 / 80 / 76 by assessment type);
 * - the learning progress, course/module names and due dates;
 * - the outstanding-work rows and the coaching copy.
 *
 * The real identity (name, Organization, Department, Function) and the real
 * "next piece of work" link come from the server helper in
 * `src/lib/employee-home.ts`; they are not demo values. Replacing the numbers
 * below needs the model/spec decisions the ticket notes list: the assignment
 * model, the course/enrolment model, the AI-fluency derivation and level-band
 * thresholds, and the peer-cohort/privacy rule. Until then the dashboard is a
 * faithful reading of the confirmed mock.
 *
 * Keep this module free of JSX and of any database/identity import so the demo
 * numbers stay easy to find, compare with the proposal and delete.
 */

/** The five agreed role levels, lowest first (0–39 / 40–59 / 60–79 / 80–89 / 90–100). */
export const LEVELS = ["Novice", "Explorer", "Practitioner", "Advanced", "Expert"] as const;

/** Which level the demo employee sits on (third of five). */
export const CURRENT_LEVEL_INDEX = 2;

export const PROPOSAL = {
  /** Assessment cycle label used by the page head, the cycle selector and the meta line. */
  cycleLine: "Q4 2026 assessment cycle",
  cycleShort: "Q4 2026 cycle",
  demoLabel: "demo data",
  /** The strip under the page title. */
  nextDeadline: { date: "22 Dec 2026", days: "11 days" },
} as const;

// ---------------------------------------------------------------- AI fluency

export const FLUENCY = {
  score: 78,
  scoreOutOf: 100,
  updated: "Updated 28 Nov 2026",
  level: "Practitioner",
  percentile: 76,
  movement: { points: 6, since: "August" },
  /**
   * Ranks are shown Department first, then Function, then Company (the agreed
   * nested comparison hierarchy). The percentile numbers are demo data; the
   * Department/Function/Company names beside them are the employee's real ones.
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
  hint: {
    nextModule: "Specifying output format · 18 min",
    note: "Agentic Workflows opens 12 Jan 2027",
  },
} as const;

// ----------------------------------------------------------- Score breakdown

/** The 80-point target each assessment type is measured against. */
export const SCORE_TARGET = 80;

export const BREAKDOWN = {
  weightedScore: 78,
  peers: { yourScore: 78, average: 74, delta: 4 },
  /** You vs peer average vs the 80 target, by assessment type (demo figures). */
  types: [
    {
      name: "AI essentials",
      you: 84,
      peer: 80,
      movement: "+3",
      note: "2 assessments · 4 above target",
    },
    {
      name: "Role-based simulation",
      you: 71,
      peer: 80,
      movement: "−2",
      note: "1 assessment · 9 below target",
      focus: true,
    },
    {
      name: "Prompting",
      you: 79,
      peer: 76,
      movement: "+6",
      note: "2 assessments · 1 below target",
    },
  ],
} as const;

// ------------------------------------------------------------ Outstanding work

export const OUTSTANDING = {
  dueCount: 3,
  nextDue: "22 Dec",
  rows: [
    {
      key: "verifying-ai-output",
      day: "22",
      month: "Dec",
      countdown: "(11 days)",
      title: "Verifying AI output",
      meta: "Course · 30 min · Discernment gap",
      actionable: true,
      /** Wired to the employee's real assessment/take surface when one exists. */
      takeSurface: false,
    },
    {
      key: "writing-precise-instructions",
      day: "5",
      month: "Jan",
      countdown: "(25 days)",
      title: "Writing precise instructions",
      meta: "Course · 45 min · Description gap",
      actionable: true,
      takeSurface: false,
    },
    {
      key: "responsible-ai-data-handling",
      day: "9",
      month: "Jan",
      countdown: "(29 days)",
      title: "Responsible AI & Data Handling",
      meta: "Assessment · 2 questions · 1 attempt left",
      actionable: true,
      takeSurface: true,
    },
    {
      key: "agentic-workflows",
      day: "12",
      month: "Jan",
      countdown: "(32 days)",
      title: "Agentic Workflows",
      meta: "Assessment · 2 questions · window not open",
      actionable: false,
      takeSurface: false,
    },
  ],
} as const;

// ------------------------------------------------- Key takeaways and next steps

export const TAKEAWAYS = {
  strengths: {
    heading: "What you do well",
    items: [
      { lead: "Verification", text: "(check AI output against its source; Diligence 88)" },
      { lead: "Task framing", text: "(hand the agent one step at a time; Delegation 82)" },
    ],
  },
  improvements: {
    heading: "What to improve",
    items: [
      { lead: "Output format", text: "(name format, units and audience; Description 61)" },
      {
        lead: "Second answers",
        text: "(ask for the reasoning before accepting a plausible first response; Discernment 74)",
      },
    ],
  },
  nextSteps: {
    heading: "Your next steps",
    items: [
      { date: "22 Dec", action: "Take Verifying AI output", meta: "30 min" },
      { date: "5 Jan", action: "Take Writing precise instructions", meta: "45 min" },
      { date: "9 Jan", action: "Finish Responsible AI & Data Handling", meta: "2 questions" },
    ],
  },
} as const;
