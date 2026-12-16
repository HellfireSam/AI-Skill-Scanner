/**
 * Static demo data for the admin "Organisation overview" (T-20261211-002).
 *
 * The approved proposal ships the mock's static demo data as-is: the ticket's
 * 66-employee PwC Hong Kong Organization — Business 46 / IT 20, Departments
 * Finance 18, Operations 8, Sales 20, IT Service Desk 12, IT Infrastructure 8 —
 * with 64 people assessed, so the heat map's Assessed column counts the assessed
 * subset (Finance 18, Operations 8, Sales 19, IT Service Desk 12,
 * IT Infrastructure 7), not the headcounts. Nothing in this module is queried from the database;
 * the analytics queries, the capability-area/level model and the assignment
 * programme are a later `docs/specs/` draft (see the ticket's "What the mock does
 * not decide"). Keeping every number here means the screen and any future test
 * change together.
 */

import { LEARNER_LABEL_BANDS, type LearnerLabelName } from "../../lib/learner-labels";

/**
 * The four learner label names (T-20261214-005 / ticket #365): the same
 * Foundational / Emerging / Practicing / Fluent bands the employee home and the
 * Assessment report use. There is no separate admin five-level taxonomy.
 */
export type LevelName = LearnerLabelName;

/** The level word as the mock prints it, including the two non-scoring states. */
export type EmployeeStatus = "Complete" | "In progress" | "Not started";

export type AssignmentState = "done" | "progress" | "todo";

/** One of the mock's five heat-map buckets (0 = under 35%, 4 = 65% and over). */
export type HeatStep = 0 | 1 | 2 | 3 | 4;

export interface LevelBand {
  name: LevelName;
  /** Inclusive score floor. */
  from: number;
  /** Exclusive score ceiling. */
  to: number;
}

/** One dot in the individual-score plot: a five-point interval midpoint. */
export interface ScoreDot {
  /** Horizontal position in percent on the 0–100 axis. */
  left: number;
  /** Symmetric stack offset: 0 is the centre line, +n up, -n down. */
  offset: number;
  level: LevelName;
}

export interface Benchmark {
  id: "company" | "business" | "it";
  label: string;
  /** The line's position and printed average, on the same 0–100 axis. */
  average: number;
}

export interface RingStat {
  value: string;
  label: string;
  meta: string;
  /** Ring fill, 0–100. */
  percent: number;
  /** A level name is set smaller than a number. */
  isName?: boolean;
}

export interface AreaProgress {
  name: string;
  /** Share of employees at Practicing or above, in percent. */
  share: number;
  onTrack: boolean;
}

export interface HeatCell {
  value: number;
  step: HeatStep;
}

export interface HeatRow {
  kind: "group" | "team" | "total";
  label: string;
  assessed: number;
  /** Four columns: AI Essentials, Role-based Simulations, Prompting, Overall. */
  cells: HeatCell[];
}

export interface Assignment {
  name: string;
  type: string;
  due: string;
  state: AssignmentState;
  /** Final Score of a completed assignment; null while it is not finished. */
  score: number | null;
}

export interface Employee {
  id: string;
  name: string;
  initials: string;
  level: string;
  meta: string;
  assignments: Assignment[];
}

export interface EmployeeTab {
  id: "complete" | "progress" | "not-started";
  label: string;
  count: number;
  employees: Employee[];
}

/** The Organization context the page head states; the headcount is static demo. */
export const ORGANISATION = {
  period: "Q4 2026",
  headcount: 66,
  assessed: 64,
  invited: 66,
} as const;

/** The two ring-stat tiles above the individual-score plot. */
export const RING_STATS: RingStat[] = [
  {
    value: String(ORGANISATION.assessed),
    label: "people assessed",
    meta: "97% of 66 invited",
    percent: 97,
  },
  {
    value: "Emerging",
    label: "most common level",
    meta: "24 people",
    percent: 37,
    isName: true,
  },
];

/**
 * The four learner label bands (ticket #365): the shared `learner-labels`
 * thresholds, Foundational [0, 40), Emerging [40, 65), Practicing [65, 85),
 * Fluent [85, 100]. The last band's exclusive ceiling is 101 so a score of 100
 * falls inside it. The 64-dot distribution puts 24 people in Emerging, the
 * largest band (matching the ring stat above).
 */
export const LEVEL_BANDS: LevelBand[] = LEARNER_LABEL_BANDS.map((band) => ({
  name: band.name,
  from: band.minScore,
  to: band.maxScore ?? 101,
}));

/** The three pattern-coded benchmark lines in the plot, and its legend. */
export const BENCHMARKS: Benchmark[] = [
  { id: "company", label: "Company average", average: 66.8 },
  { id: "business", label: "Business average", average: 72.4 },
  { id: "it", label: "IT average", average: 55.8 },
];

/**
 * The 64 assessed employees' scores as ten-point bucket counts from the ticket,
 * split into the five-point intervals the dot plot uses:
 * 0–9: 1 · 10–19: 1 · 20–29: 3 · 30–39: 4 · 40–49: 8 · 50–59: 9 ·
 * 60–69: 13 · 70–79: 11 · 80–89: 11 · 90–100: 3.
 *
 * Per five-point interval (the plot's columns): 0–4: 1, 5–9: 0, 10–14: 1,
 * 15–19: 0, 20–24: 2, 25–29: 1, 30–34: 2, 35–39: 2, 40–44: 4, 45–49: 4,
 * 50–54: 5, 55–59: 4, 60–64: 7, 65–69: 6, 70–74: 6, 75–79: 5, 80–84: 6,
 * 85–89: 5, 90–94: 1, 95–99: 2. It totals 64 and matches the documented
 * ten-point distribution.
 */
const FIVE_POINT_COUNTS = [1, 0, 1, 0, 2, 1, 2, 2, 4, 4, 5, 4, 7, 6, 6, 5, 6, 5, 1, 2];

/** The level a score falls in; bands are the four shared learner-label thresholds above. */
export function levelForScore(score: number): LevelName {
  for (const band of LEVEL_BANDS) {
    if (score >= band.from && score < band.to) return band.name;
  }
  return "Fluent";
}

/**
 * One dot per assessed employee. Dots in an interval stack symmetrically around
 * the plot's centre line: the first sits on the centre, the next goes up, the
 * next down, and so on. `offset` is that stack step (0 centre, +n up, -n down).
 */
export function buildScoreDots(): ScoreDot[] {
  const dots: ScoreDot[] = [];
  FIVE_POINT_COUNTS.forEach((count, interval) => {
    const left = interval * 5 + 2.5;
    for (let index = 0; index < count; index += 1) {
      const pair = Math.ceil(index / 2);
      const offset = index === 0 ? 0 : pair * (index % 2 === 1 ? 1 : -1);
      dots.push({ left, offset, level: levelForScore(left) });
    }
  });
  return dots;
}

export const SCORE_DOTS = buildScoreDots();

/** The documented ten-point bucket counts, spoken in the plot's aria label. */
export const SCORE_BUCKET_SUMMARY =
  "0 to 9: 1, 10 to 19: 1, 20 to 29: 3, 30 to 39: 4, 40 to 49: 8, 50 to 59: 9, 60 to 69: 13, 70 to 79: 11, 80 to 89: 11, 90 to 100: 3";

/** The x-axis ticks printed under the plot. */
export const SCORE_AXIS = [0, 20, 40, 60, 80, 100] as const;

/** Level pill label positions, centred over their threshold-true bands. */
export const LEVEL_PILLS = LEVEL_BANDS.map((band) => ({
  name: band.name,
  // Position on the 0–100 axis, clamped at the ends for the outer pills.
  left: Math.min(95, Math.max(20, (band.from + Math.min(band.to, 100)) / 2)),
}));

/** The three 270° target gauges and their shared 60% target. */
export const AREA_TARGET = 60;
export const AREAS: AreaProgress[] = [
  { name: "AI Essentials", share: 60, onTrack: true },
  { name: "Role-based Simulations", share: 39, onTrack: false },
  { name: "Prompting", share: 51, onTrack: false },
];

/** The five-step orange scale printed in the heat-map legend. */
export const HEAT_LEGEND = {
  low: "Under 35%",
  high: "65% and over",
  steps: 5,
} as const;

/**
 * Function × team (Department) heat map. Cells are percentages of employees at
 * Practicing or above; the mock fixed each cell's step, so it is stored rather
 * than re-derived from a threshold (the agreed legend is qualitative).
 */
export const HEAT_ROWS: HeatRow[] = [
  {
    kind: "group",
    label: "Business",
    assessed: 45,
    cells: [
      { value: 62, step: 3 },
      { value: 43, step: 1 },
      { value: 55, step: 2 },
      { value: 53, step: 2 },
    ],
  },
  {
    kind: "team",
    label: "Finance",
    assessed: 18,
    cells: [
      { value: 63, step: 3 },
      { value: 45, step: 1 },
      { value: 58, step: 3 },
      { value: 55, step: 2 },
    ],
  },
  {
    kind: "team",
    label: "Operations",
    assessed: 8,
    cells: [
      { value: 55, step: 2 },
      { value: 36, step: 1 },
      { value: 47, step: 1 },
      { value: 46, step: 1 },
    ],
  },
  {
    kind: "team",
    label: "Sales",
    assessed: 19,
    cells: [
      { value: 64, step: 3 },
      { value: 44, step: 1 },
      { value: 56, step: 2 },
      { value: 55, step: 2 },
    ],
  },
  {
    kind: "group",
    label: "IT",
    assessed: 19,
    cells: [
      { value: 54, step: 2 },
      { value: 30, step: 0 },
      { value: 41, step: 1 },
      { value: 42, step: 1 },
    ],
  },
  {
    kind: "team",
    label: "IT Service Desk",
    assessed: 12,
    cells: [
      { value: 55, step: 2 },
      { value: 31, step: 0 },
      { value: 43, step: 1 },
      { value: 43, step: 1 },
    ],
  },
  {
    kind: "team",
    label: "IT Infrastructure",
    assessed: 7,
    cells: [
      { value: 52, step: 2 },
      { value: 28, step: 0 },
      { value: 38, step: 1 },
      { value: 39, step: 1 },
    ],
  },
  {
    kind: "total",
    label: "All employees",
    assessed: ORGANISATION.assessed,
    cells: [
      { value: 60, step: 0 },
      { value: 39, step: 0 },
      { value: 51, step: 0 },
      { value: 50, step: 0 },
    ],
  },
];

/** Legacy three-question programme shape from the ticket, used by the pop-up. */
const PROGRAMME = {
  prompting: { name: "AI Prompting Fundamentals", type: "Single prompt", due: "19 Dec 2026" },
  responsible: { name: "Responsible AI & Data Handling", type: "Multiple choice", due: "9 Jan 2027" },
  agentic: { name: "Agentic Workflows", type: "Conversation", due: "Opens 12 Jan 2027" },
} as const;

/** The Employees list: status tabs, their counts and the demo rows. */
export const EMPLOYEE_TABS: EmployeeTab[] = [
  {
    id: "complete",
    label: "Complete",
    count: 64,
    employees: [
      {
        id: "priya",
        name: "Priya Nair",
        initials: "PN",
        level: "Practicing",
        meta: "Finance · completed 2 days ago",
        assignments: [
          { ...PROGRAMME.prompting, state: "done", score: 78 },
          { ...PROGRAMME.responsible, state: "done", score: 82 },
          { ...PROGRAMME.agentic, state: "todo", score: null },
        ],
      },
      {
        id: "daniel",
        name: "Daniel Wong",
        initials: "DW",
        level: "Emerging",
        meta: "IT Service Desk · 3 days ago",
        assignments: [
          { ...PROGRAMME.prompting, state: "done", score: 64 },
          { ...PROGRAMME.responsible, state: "progress", score: null },
          { ...PROGRAMME.agentic, state: "todo", score: null },
        ],
      },
      {
        id: "sofia",
        name: "Sofia Marques",
        initials: "SM",
        level: "Fluent",
        meta: "Sales · completed yesterday",
        assignments: [
          { ...PROGRAMME.prompting, state: "done", score: 86 },
          { ...PROGRAMME.responsible, state: "progress", score: null },
          { ...PROGRAMME.agentic, state: "todo", score: null },
        ],
      },
      {
        id: "kenji",
        name: "Kenji Ito",
        initials: "KI",
        level: "Fluent",
        meta: "IT Infrastructure · 2 hours ago",
        assignments: [
          { ...PROGRAMME.prompting, state: "done", score: 91 },
          { ...PROGRAMME.responsible, state: "done", score: 88 },
          { ...PROGRAMME.agentic, state: "todo", score: null },
        ],
      },
      {
        id: "amara",
        name: "Amara Okafor",
        initials: "AO",
        level: "Practicing",
        meta: "Business · 28 Nov 2026",
        assignments: [
          { ...PROGRAMME.prompting, state: "done", score: 74 },
          { ...PROGRAMME.responsible, state: "todo", score: null },
          { ...PROGRAMME.agentic, state: "todo", score: null },
        ],
      },
    ],
  },
  {
    id: "progress",
    label: "In progress",
    count: 1,
    employees: [
      {
        id: "elena",
        name: "Elena Rossi",
        initials: "ER",
        level: "In progress",
        meta: "Finance · started 3 days ago",
        assignments: [
          { ...PROGRAMME.prompting, state: "progress", score: null },
          { ...PROGRAMME.responsible, state: "todo", score: null },
          { ...PROGRAMME.agentic, state: "todo", score: null },
        ],
      },
    ],
  },
  {
    id: "not-started",
    label: "Not started",
    count: 1,
    employees: [
      {
        id: "hugo",
        name: "Hugo Muller",
        initials: "HM",
        level: "Not started",
        meta: "IT Infrastructure · invited 6 days ago",
        assignments: [
          { ...PROGRAMME.prompting, state: "todo", score: null },
          { ...PROGRAMME.responsible, state: "todo", score: null },
          { ...PROGRAMME.agentic, state: "todo", score: null },
        ],
      },
    ],
  },
];

/** The Function segmented filter's static options. */
export const FUNCTION_FILTERS = ["All", "Business", "IT"] as const;

/** The team select's static options. */
export const TEAM_FILTERS = [
  "All teams",
  "Finance",
  "Operations",
  "Sales",
  "IT Service Desk",
  "IT Infrastructure",
] as const;

/** Assignment state → the window's status word. */
export const ASSIGNMENT_STATUS_COPY: Record<AssignmentState, string> = {
  done: "Completed",
  progress: "In progress",
  todo: "Not started",
};
