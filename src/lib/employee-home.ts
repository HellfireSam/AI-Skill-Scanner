/**
 * Employee home read model — ticket #345 (approved dashboard T-20261211-001,
 * settled T-20261214-006; decisions 9 and 16–18).
 *
 * The home's live half comes from the canonical Assessment read model
 * (`buildEmployeeHomeData` in `src/lib/assessment-attempt-reads.ts`): the
 * delivered Assessments split into outstanding and completed rows, their real
 * state, Questions done of N, Attempts used, Final Score with Attempt context,
 * display-only due date and the one next-work action (a live Session resume, an
 * in-progress Attempt resume or the next not-started Assessment). Nothing here
 * recomputes a score, state or route: the read model owns them.
 *
 * The analytics cards derive their real figures through
 * `src/lib/employee-dashboard.ts`; only the course counters keep the approved
 * static figures in `src/components/employee-home/static-figures.ts`. Key
 * takeaways render the shared code-owned general prompting advice (#412).
 * Nothing here writes.
 *
 * Server-only: it reads Postgres through the Assessment Attempt read models.
 */

import { asc, desc, eq } from "drizzle-orm";
import { buildEmployeeHomeData } from "./assessment-attempt-reads";
import {
  aggregateFinalScore,
  computeAttemptResult,
  selectAttemptSession,
  type AttemptOutcomeForAggregate,
} from "./assessment-attempt-result";
import { listAttemptSessionFacts } from "./assessment-attempts";
import { normaliseAssessmentVersionSnapshot } from "./assessment-rules";
import type { AuthIdentity } from "./auth/identity";
import { COURSE_LIBRARY_PATH, normaliseAssessmentType, type AssessmentType } from "./classification-taxonomy";
import { getDb } from "./db/client";
import { assessmentAttempts, assessments, assessmentVersions } from "./db/schema";
import {
  computeEmployeeDashboard,
  type DashboardCompletedAssessment,
  type DashboardDeliveredAssessment,
  type DashboardEmployee,
  type DashboardFeedbackAttempt,
  type DashboardFieldOutcome,
  type EmployeeDashboardModel,
} from "./employee-dashboard";
import { listEmployees } from "./repository";
import type {
  AssessmentAttemptRecord,
  AssessmentVersionSnapshot,
  EmployeeAssessmentRow,
  EmployeeHomeData,
} from "./types";

export interface EmployeeHomeModel {
  /** First name for the page greeting ("Welcome back, Amara"). */
  greetingName: string;
  organizationName: string;
  /** The employee's Department (the primary percentile cohort). */
  departmentName: string | null;
  /** The employee's Function (the second percentile cohort). */
  functionName: string | null;
  /** The employee's authored job title, when their record has one. */
  jobTitle: string | null;
  /** Delivered Assessments with work still to do (not started / in progress). */
  outstanding: EmployeeAssessmentRow[];
  /** Delivered Assessments with a finished Attempt (scoring / completed). */
  completed: EmployeeAssessmentRow[];
  /** The read model's one next-work action; null when nothing is outstanding. */
  nextWork: EmployeeHomeData["nextWork"];
  /** The canonical Course Library route for the nav and the course actions. */
  courseLibraryHref: string;
  /** The real derived analytics for the dashboard cards (#397). */
  dashboard: EmployeeDashboardModel;
}

/** The honest empty dashboard: no completed Assessment, no peers, no feedback. */
export function emptyEmployeeDashboard(): EmployeeDashboardModel {
  return computeEmployeeDashboard({
    employee: { id: 0, name: "", departmentId: 0, departmentName: "", functionId: 0, functionName: "" },
    employees: [],
    delivered: [],
    completed: [],
    feedbackAttempts: [],
  });
}

interface DashboardAttemptRow {
  attempt: AssessmentAttemptRecord;
  snapshot: AssessmentVersionSnapshot;
}

function fieldOutcomesFromResultJson(resultJson: string | null): DashboardFieldOutcome[] {
  if (!resultJson) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(resultJson);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  const raw = parsed as { fieldResults?: unknown; promptFieldResults?: unknown };
  const rows = [
    ...(Array.isArray(raw.fieldResults) ? raw.fieldResults : []),
    ...(Array.isArray(raw.promptFieldResults) ? raw.promptFieldResults : []),
  ] as Array<Record<string, unknown>>;
  const outcomes: DashboardFieldOutcome[] = [];
  for (const row of rows) {
    if (typeof row.key !== "string" || typeof row.label !== "string") continue;
    outcomes.push({
      key: row.key,
      label: row.label,
      dimension: row.dimension === "prompt" ? "prompt" : "output",
      score: typeof row.score === "number" && Number.isFinite(row.score) ? row.score : null,
      overview: typeof row.overview === "string" ? row.overview : null,
      tip: typeof row.tip === "string" ? row.tip : null,
      behaviour: typeof row.behaviour === "string" ? row.behaviour : null,
    });
  }
  return outcomes;
}

/**
 * Loads the stored facts the pure dashboard derivation consumes. Only submitted
 * Assessment Attempts are read: Preview Runs never create one, and in-progress
 * Attempts are excluded by the `submitted` filter.
 */
export async function buildEmployeeDashboard(
  organizationId: number,
  employeeId: number,
): Promise<EmployeeDashboardModel> {
  const db = getDb();
  const employeeRows = await listEmployees(organizationId);
  const employees: DashboardEmployee[] = employeeRows.map((row) => ({
    id: row.id,
    name: row.name,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    functionId: row.functionId,
    functionName: row.functionName,
  }));
  const viewed = employees.find((entry) => entry.id === employeeId);
  if (!viewed) return emptyEmployeeDashboard();

  const versionRows = await db
    .select({
      assessmentId: assessments.id,
      assessmentName: assessments.name,
      assessmentType: assessments.assessmentType,
      versionId: assessmentVersions.id,
      version: assessmentVersions.version,
      snapshotJson: assessmentVersions.snapshotJson,
    })
    .from(assessments)
    .innerJoin(assessmentVersions, eq(assessmentVersions.assessmentId, assessments.id))
    .where(eq(assessments.organizationId, organizationId))
    .orderBy(asc(assessments.id), desc(assessmentVersions.version));

  const snapshotsByVersionId = new Map<number, AssessmentVersionSnapshot>();
  const latestByAssessment = new Map<
    number,
    { assessmentId: number; name: string; type: AssessmentType; snapshot: AssessmentVersionSnapshot }
  >();
  for (const row of versionRows) {
    const snapshot = normaliseAssessmentVersionSnapshot(JSON.parse(row.snapshotJson));
    snapshotsByVersionId.set(row.versionId, snapshot);
    if (!latestByAssessment.has(row.assessmentId)) {
      latestByAssessment.set(row.assessmentId, {
        assessmentId: row.assessmentId,
        name: row.assessmentName,
        type: normaliseAssessmentType(row.assessmentType),
        snapshot,
      });
    }
  }
  const delivered: DashboardDeliveredAssessment[] = [...latestByAssessment.values()].map((entry) => ({
    assessmentId: entry.assessmentId,
    name: entry.name,
    type: entry.type,
    examineeIds: entry.snapshot.examinees.map((examinee) => examinee.employeeId),
  }));

  const attemptRows = await db
    .select()
    .from(assessmentAttempts)
    .where(eq(assessmentAttempts.organizationId, organizationId))
    .orderBy(asc(assessmentAttempts.employeeId), asc(assessmentAttempts.assessmentId), asc(assessmentAttempts.attemptNumber));
  const submitted: DashboardAttemptRow[] = [];
  for (const row of attemptRows) {
    if (row.status !== "submitted") continue;
    const snapshot = snapshotsByVersionId.get(row.assessmentVersionId);
    if (!snapshot) continue;
    submitted.push({
      snapshot,
      attempt: {
        id: row.id,
        organizationId: row.organizationId,
        assessmentId: row.assessmentId,
        assessmentVersionId: row.assessmentVersionId,
        employeeId: row.employeeId,
        attemptNumber: row.attemptNumber,
        status: "submitted",
        startedAt: row.startedAt,
        deadlineAt: row.deadlineAt,
        submittedAt: row.submittedAt,
        submissionReason: row.submissionReason as AssessmentAttemptRecord["submissionReason"],
        attemptPolicy: {
          maxAttempts: row.maxAttempts,
          unlimitedAttempts: row.unlimitedAttempts,
          attemptAggregation: row.attemptAggregation as AssessmentAttemptRecord["attemptPolicy"]["attemptAggregation"],
        },
        createdAt: row.createdAt,
      },
    });
  }
  const factsByAttempt = await listAttemptSessionFacts(
    organizationId,
    submitted.map((entry) => entry.attempt.id),
  );

  const outcomesByKey = new Map<string, { outcomes: AttemptOutcomeForAggregate[]; latestSubmittedAt: string }>();
  const feedbackAttempts: DashboardFeedbackAttempt[] = [];
  for (const entry of submitted) {
    const facts = factsByAttempt.get(entry.attempt.id) ?? [];
    const result = computeAttemptResult(entry.snapshot.questions, facts, entry.snapshot.weights ?? null, {
      inProgress: false,
    });
    const key = `${entry.attempt.employeeId}:${entry.attempt.assessmentId}`;
    const group = outcomesByKey.get(key) ?? { outcomes: [], latestSubmittedAt: entry.attempt.createdAt };
    group.outcomes.push({ attempt: entry.attempt, resultState: result.resultState, score: result.score });
    const submittedAt = entry.attempt.submittedAt ?? entry.attempt.createdAt;
    if (submittedAt > group.latestSubmittedAt) group.latestSubmittedAt = submittedAt;
    outcomesByKey.set(key, group);

    if (entry.attempt.employeeId === employeeId && result.resultState === "completed") {
      const assessment = latestByAssessment.get(entry.attempt.assessmentId);
      const fields: DashboardFieldOutcome[] = [];
      for (const question of entry.snapshot.questions) {
        const fact = selectAttemptSession(facts, question.questionId);
        if (!fact || fact.status !== "finished") continue;
        if (fact.outcome?.resultJson) fields.push(...fieldOutcomesFromResultJson(fact.outcome.resultJson));
      }
      feedbackAttempts.push({
        assessmentId: entry.attempt.assessmentId,
        assessmentName: assessment?.name ?? "Assessment",
        attemptNumber: entry.attempt.attemptNumber,
        completedAt: submittedAt,
        fields,
      });
    }
  }

  const completed: DashboardCompletedAssessment[] = [];
  for (const [key, group] of outcomesByKey) {
    const [employeeIdText, assessmentIdText] = key.split(":");
    const attemptEmployeeId = Number(employeeIdText);
    const assessmentId = Number(assessmentIdText);
    const assessment = latestByAssessment.get(assessmentId);
    if (!assessment) continue;
    // The Assessment is `scoring` while any submitted Attempt still awaits a
    // judge; only a fully completed Assessment contributes a Final Score.
    if (group.outcomes.some((outcome) => outcome.resultState === "scoring")) continue;
    const final = aggregateFinalScore(
      group.outcomes,
      assessment.snapshot.attemptPolicy.attemptAggregation,
    );
    if (final.finalScore === null) continue;
    completed.push({
      assessmentId,
      assessmentName: assessment.name,
      type: assessment.type,
      employeeId: attemptEmployeeId,
      finalScore: final.finalScore,
      completedAt: group.latestSubmittedAt,
    });
  }

  return computeEmployeeDashboard({
    employee: viewed,
    employees,
    delivered,
    completed,
    feedbackAttempts,
  });
}

/** A first name for the greeting; the full name is the fallback. */
function firstNameOf(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first && first.length > 0 ? first : name.trim();
}

/**
 * Builds the Employee home model: the real identity strings for the page head
 * plus the canonical Assessment Attempt home data. An identity with no linked
 * Employee record has no delivered Assessments, so it renders the empty state.
 */
export async function buildEmployeeHome(identity: AuthIdentity): Promise<EmployeeHomeModel> {
  const base: EmployeeHomeModel = {
    greetingName: firstNameOf(identity.name),
    organizationName: identity.organizationName,
    departmentName: identity.departmentName,
    functionName: identity.functionName,
    jobTitle: identity.jobTitle,
    outstanding: [],
    completed: [],
    nextWork: null,
    courseLibraryHref: COURSE_LIBRARY_PATH,
    dashboard: emptyEmployeeDashboard(),
  };
  if (identity.employeeId === null) return base;

  // Reconcile the Attempt clock first (buildEmployeeHomeData settles any due
  // Attempt), then derive the dashboard from the settled Attempts (#397).
  const home = await buildEmployeeHomeData({
    organizationId: identity.organizationId,
    employeeId: identity.employeeId,
  });
  const dashboard = await buildEmployeeDashboard(identity.organizationId, identity.employeeId);
  return {
    ...base,
    outstanding: home.outstanding,
    completed: home.completed,
    nextWork: home.nextWork,
    courseLibraryHref: home.courseLibraryHref,
    dashboard,
  };
}
