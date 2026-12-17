/**
 * The Employee home dashboard analytics (ticket #397).
 *
 * Pure derivation from stored Assessment facts: the unweighted mean of the
 * employee's per-Assessment Final Scores across every **completed** Assessment
 * (including Multiple-choice-only Assessments), the aggregate four-band Learner
 * label, Department / Function / Organization percentiles against peers with at
 * least one completed Assessment, movement against the previous completed
 * Assessment, real Assessment progress by type, the score breakdown by type
 * against the 80 target, and Key takeaways from the most recent completed Attempt
 * with scored field outcomes. Key takeaways render the shared code-owned general
 * prompting advice (#412), not stored per-Question commentary.
 *
 * Preview Runs and in-progress Attempts never enter (the caller passes only
 * submitted Assessment Attempts); the Assessment-level 0-rule is already applied
 * when each Attempt result is computed. The Admin Organisation overview stays
 * static and is not derived here. Course counters stay the approved static
 * figures in the component; the course journey was removed from Learning
 * progress. This module only owns the real Assessment parts.
 */

import {
  ASSESSMENT_TYPES,
  courseLibraryHref,
  coursesInCategory,
  defaultAssessmentType,
  type AssessmentType,
} from "./classification-taxonomy";
import {
  learnerLabelForScore,
  type LearnerLabelBand,
} from "./learner-labels";
import { promptingAdviceForField } from "./prompting-advice";
import type { FieldDimension, QuestionType } from "./types";

/** One employee as the cohort calculations see them. */
export interface DashboardEmployee {
  id: number;
  name: string;
  departmentId: number;
  departmentName: string;
  functionId: number;
  functionName: string;
}

/** One published Assessment delivered to a set of named Examinees. */
export interface DashboardDeliveredAssessment {
  assessmentId: number;
  name: string;
  type: AssessmentType;
  examineeIds: readonly number[];
}

/** One employee's completed Assessment (one Final Score per Assessment). */
export interface DashboardCompletedAssessment {
  assessmentId: number;
  assessmentName: string;
  type: AssessmentType;
  employeeId: number;
  /** The Assessment's Final Score across its finished Attempts (0-rule applied). */
  finalScore: number;
  /** The latest completed Attempt's submission instant for this Assessment. */
  completedAt: string;
  /** The assessment type is completed even if it has no weighted Questions. */
}

/** One stored field outcome from a completed Attempt, for Key takeaways. */
export interface DashboardFieldOutcome {
  key: string;
  label: string;
  dimension: FieldDimension;
  score: number | null;
  /** Stored field commentary; kept for the input shape but no longer rendered (#412). */
  overview: string | null;
  tip: string | null;
  /** The authored Behaviour tag copied from the pinned Rubric Field, when stored. */
  behaviour?: string | null;
}

/** One completed Attempt of the viewed employee, with its stored feedback. */
export interface DashboardFeedbackAttempt {
  assessmentId: number;
  assessmentName: string;
  attemptNumber: number;
  completedAt: string;
  fields: readonly DashboardFieldOutcome[];
}

export interface DashboardPercentile {
  /** Share of peers scoring strictly lower, whole percent; null below one peer. */
  percentile: number | null;
  /** Peers in the comparison cohort (same Department/Function/Organization). */
  peerCount: number;
}

export interface DashboardFluency {
  /** Unweighted mean of per-Assessment Final Scores; null with no completed Assessment. */
  score: number | null;
  /** The aggregate four-band Learner label; null with no completed Assessment. */
  label: LearnerLabelBand | null;
  /** Movement against the previous completed Assessment; null with fewer than two. */
  movement: { points: number; previousAssessmentName: string; previousCompletedAt: string } | null;
  percentiles: {
    department: DashboardPercentile;
    function: DashboardPercentile;
    organization: DashboardPercentile;
  };
}

export interface DashboardTypeProgress {
  type: AssessmentType;
  completed: number;
  delivered: number;
}

export interface DashboardBreakdownType {
  type: AssessmentType;
  /** Mean Final Score across the employee's completed Assessments of this type. */
  yourAverage: number;
  /** Mean of peers' own per-type averages; null when no peer completed this type. */
  peerAverage: number | null;
  /** How many of the employee's completed Assessments back yourAverage. */
  assessments: number;
}

export interface DashboardTakeawayItem {
  /** One-sentence general prompting advice from the shared catalogue (#412). */
  text: string;
}

export interface DashboardTakeaways {
  strengths: DashboardTakeawayItem[];
  improvements: DashboardTakeawayItem[];
  /** The Assessment the takeaways came from; null when no feedback exists. */
  sourceAssessmentName: string | null;
  sourceAttemptNumber: number | null;
}

/** One course row in the home's Next Steps column (T-20261217-001). */
export interface DashboardNextStepCourse {
  slug: string;
  name: string;
  category: string;
  lengthMinutes: number;
  /** The Course Library row anchor. */
  href: string;
}

export interface EmployeeDashboardModel {
  fluency: DashboardFluency;
  learning: {
    assessmentsCompleted: number;
    assessmentsDelivered: number;
    byType: DashboardTypeProgress[];
  };
  breakdown: {
    target: number;
    /** Mean of the employee's type averages and of available peer type averages. */
    overall: { yourAverage: number; peerAverage: number | null };
    types: DashboardBreakdownType[];
  };
  takeaways: DashboardTakeaways;
  /** The three Foundational AI Skills courses, once the employee has a result. */
  nextSteps: DashboardNextStepCourse[];
}

/** The 80-point target shown in the Score breakdown. */
export const EMPLOYEE_SCORE_TARGET = 80;

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}



/** Share of peers strictly lower than the employee's score, rounded to a whole percent. */
function percentileAgainst(score: number, peerScores: readonly number[]): number | null {
  if (peerScores.length === 0) return null;
  const lower = peerScores.filter((peer) => peer < score).length;
  return Math.round((lower / peerScores.length) * 100);
}

const EMPTY_PERCENTILE: DashboardPercentile = { percentile: null, peerCount: 0 };

function aggregateScoresByEmployee(
  completed: readonly DashboardCompletedAssessment[],
): Map<number, number> {
  const byEmployee = new Map<number, number[]>();
  for (const entry of completed) {
    byEmployee.set(entry.employeeId, [...(byEmployee.get(entry.employeeId) ?? []), entry.finalScore]);
  }
  const aggregate = new Map<number, number>();
  for (const [employeeId, scores] of byEmployee) {
    const value = mean(scores);
    if (value !== null) aggregate.set(employeeId, value);
  }
  return aggregate;
}

function typeAveragesByEmployee(
  completed: readonly DashboardCompletedAssessment[],
  type: AssessmentType,
): Map<number, number> {
  const byEmployee = new Map<number, number[]>();
  for (const entry of completed) {
    if (entry.type !== type) continue;
    byEmployee.set(entry.employeeId, [...(byEmployee.get(entry.employeeId) ?? []), entry.finalScore]);
  }
  const averages = new Map<number, number>();
  for (const [employeeId, scores] of byEmployee) {
    const value = mean(scores);
    if (value !== null) averages.set(employeeId, value);
  }
  return averages;
}

function takeawaysFromAttempts(attempts: readonly DashboardFeedbackAttempt[]): DashboardTakeaways {
  const ordered = [...attempts].sort((left, right) => {
    if (left.completedAt !== right.completedAt) return right.completedAt.localeCompare(left.completedAt);
    return right.attemptNumber - left.attemptNumber;
  });
  for (const attempt of ordered) {
    const strengths: DashboardTakeawayItem[] = [];
    const improvements: DashboardTakeawayItem[] = [];
    const seenStrength = new Set<string>();
    const seenImprovement = new Set<string>();
    for (const field of attempt.fields) {
      if (typeof field.score !== "number" || !Number.isFinite(field.score)) continue;
      const advice = promptingAdviceForField({
        key: field.key,
        behaviour: field.behaviour ?? null,
      });
      if (field.score >= 100) {
        const text = advice.strength;
        if (seenStrength.has(text)) continue;
        seenStrength.add(text);
        if (strengths.length < 2) strengths.push({ text });
      } else {
        const text = advice.improvement;
        if (seenImprovement.has(text)) continue;
        seenImprovement.add(text);
        if (improvements.length < 2) improvements.push({ text });
      }
      if (strengths.length >= 2 && improvements.length >= 2) break;
    }
    if (strengths.length > 0 || improvements.length > 0) {
      return {
        strengths,
        improvements,
        sourceAssessmentName: attempt.assessmentName,
        sourceAttemptNumber: attempt.attemptNumber,
      };
    }
  }
  return { strengths: [], improvements: [], sourceAssessmentName: null, sourceAttemptNumber: null };
}

/**
 * Computes the Employee home analytics from stored facts.
 *
 * `delivered` is the current published version's Examinee set per Assessment;
 * `completed` carries one Final Score per employee per completed Assessment;
 * `feedbackAttempts` are the viewed employee's submitted Attempts with stored
 * field outcomes. The viewed employee's own record determines the Department and
 * Function cohorts.
 */
export function computeEmployeeDashboard(args: {
  employee: DashboardEmployee;
  employees: readonly DashboardEmployee[];
  delivered: readonly DashboardDeliveredAssessment[];
  completed: readonly DashboardCompletedAssessment[];
  feedbackAttempts: readonly DashboardFeedbackAttempt[];
}): EmployeeDashboardModel {
  const { employee, employees, delivered, completed, feedbackAttempts } = args;
  const deliveredToEmployee = delivered.filter((entry) => entry.examineeIds.includes(employee.id));
  // "Every completed Assessment" is the employee's whole submitted history: a
  // later audience change must not silently drop a completed Assessment from the
  // aggregate, movement or breakdown (#397).
  const employeeCompleted = completed
    .filter((entry) => entry.employeeId === employee.id)
    .sort((left, right) => {
      if (left.completedAt !== right.completedAt) return right.completedAt.localeCompare(left.completedAt);
      return left.assessmentId - right.assessmentId;
    });
  const ownScores = employeeCompleted.map((entry) => entry.finalScore);
  const aggregate = mean(ownScores);
  const score = aggregate === null ? null : roundOne(aggregate);
  const label = score === null ? null : learnerLabelForScore(score);

  // Cohort aggregates: every employee with at least one completed Assessment,
  // including the viewed employee only in the aggregate map (peers exclude self).
  const aggregateByEmployee = aggregateScoresByEmployee(completed);
  const peerScores = (predicate: (candidate: DashboardEmployee) => boolean): number[] =>
    employees
      .filter((candidate) => candidate.id !== employee.id && predicate(candidate))
      .map((candidate) => aggregateByEmployee.get(candidate.id))
      .filter((value): value is number => value !== undefined);

  const departmentPeers = score === null ? [] : peerScores((candidate) => candidate.departmentId === employee.departmentId);
  const functionPeers = score === null ? [] : peerScores((candidate) => candidate.functionId === employee.functionId);
  const organizationPeers = score === null ? [] : peerScores(() => true);
  const percentile = (peers: number[]): DashboardPercentile =>
    score === null
      ? EMPTY_PERCENTILE
      : { percentile: percentileAgainst(score, peers), peerCount: peers.length };

  const movement =
    employeeCompleted.length >= 2
      ? {
          points: roundOne(employeeCompleted[0]!.finalScore - employeeCompleted[1]!.finalScore),
          previousAssessmentName: employeeCompleted[1]!.assessmentName,
          previousCompletedAt: employeeCompleted[1]!.completedAt,
        }
      : null;

  // Learning progress: real Assessment counts and the three Assessment types.
  const byType: DashboardTypeProgress[] = ASSESSMENT_TYPES.map((type) => ({
    type,
    delivered: deliveredToEmployee.filter((entry) => entry.type === type).length,
    completed: employeeCompleted.filter((entry) => entry.type === type).length,
  }));

  // Score breakdown by type: only types the employee has completed.
  const breakdownTypes: DashboardBreakdownType[] = [];
  for (const type of ASSESSMENT_TYPES) {
    const own = employeeCompleted.filter((entry) => entry.type === type);
    if (own.length === 0) continue;
    const yourAverage = mean(own.map((entry) => entry.finalScore));
    if (yourAverage === null) continue;
    const peerAverages = typeAveragesByEmployee(completed, type);
    const peers = employees
      .filter((candidate) => candidate.id !== employee.id)
      .map((candidate) => peerAverages.get(candidate.id))
      .filter((value): value is number => value !== undefined);
    const peerAverage = mean(peers);
    breakdownTypes.push({
      type,
      yourAverage: roundOne(yourAverage),
      peerAverage: peerAverage === null ? null : roundOne(peerAverage),
      assessments: own.length,
    });
  }

  return {
    fluency: {
      score,
      label,
      movement,
      percentiles: {
        department: percentile(departmentPeers),
        function: percentile(functionPeers),
        organization: percentile(organizationPeers),
      },
    },
    learning: {
      assessmentsCompleted: employeeCompleted.length,
      assessmentsDelivered: deliveredToEmployee.length,
      byType,
    },
    breakdown: {
      target: EMPLOYEE_SCORE_TARGET,
      overall: {
        yourAverage:
          breakdownTypes.length === 0
            ? 0
            : roundOne(
                breakdownTypes.reduce((sum, entry) => sum + entry.yourAverage, 0) / breakdownTypes.length,
              ),
        peerAverage: (() => {
          const available = breakdownTypes
            .map((entry) => entry.peerAverage)
            .filter((value): value is number => value !== null);
          if (available.length === 0) return null;
          return roundOne(available.reduce((sum, value) => sum + value, 0) / available.length);
        })(),
      },
      types: breakdownTypes,
    },
    takeaways: takeawaysFromAttempts(feedbackAttempts),
    // Category-based Next Steps (T-20261217-001): the three Foundational AI
    // Skills courses — the catalogue's default/foundation category — once the
    // employee has at least one completed Assessment. Before any result there is
    // no Next Steps recommendation, so the list is empty.
    nextSteps:
      breakdownTypes.length === 0
        ? []
        : coursesInCategory(defaultAssessmentType()).slice(0, 3).map((course) => ({
            slug: course.slug,
            name: course.name,
            category: course.category,
            lengthMinutes: course.lengthMinutes,
            href: courseLibraryHref(course.slug),
          })),
  };
}

