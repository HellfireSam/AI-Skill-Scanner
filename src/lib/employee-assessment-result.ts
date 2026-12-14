/**
 * Employee per-Assessment result read model — ticket T-20261214-002 (confirmed).
 *
 * The confirmed design (`proposal/assessment-result.html?design=dashboard`) was
 * approved for shipping AS an approved demo-data result surface, the same
 * precedent as the shipped Employee home dashboards (T-20261211-001/002). This
 * module therefore supplies the two halves separately:
 *
 * - **Real**: the delivered Assessment's identity, name and Question composition.
 *   The Assessment must be delivered to the signed-in employee — the page looks
 *   the Assessment up through `listDeliveredAssessmentsForEmployee` and renders
 *   `notFound()` when it is not assigned, so the route never reveals another
 *   employee's Assessment.
 * - **Approved demo data**: every result figure — the overall score, peer
 *   average/count and percentile, the learner label, the dimension scores/peer
 *   values/weights, the strengths/gaps copy and the recommended courses. They are
 *   selected from `src/components/employee-result/demo-data.ts` by the
 *   Assessment's make-up (MCQ-only / weighted-only / mixed).
 *
 * The unmodelled backend rules those figures stand in for — per-Assessment
 * aggregation, the peer cohort and percentile seam, learner labels, the coaching
 * rollup and the course catalogue — stay demo data and are recorded as risks by
 * the Lead. This module writes nothing and computes no new analytics.
 *
 * Server-only: it reads Postgres through the delivery and Session read models.
 */

import { and, eq } from "drizzle-orm";
import {
  COMPLETED_LABEL,
  demoResultFigures,
  type ResultFigures,
  type ResultMakeup,
  type ResultState,
} from "@/components/employee-result/demo-data";
import type { AuthIdentity } from "./auth/identity";
import { getDb } from "./db/client";
import { sessions } from "./db/schema";
import { listDeliveredAssessmentsForEmployee } from "./assessment-delivery";

export type { ResultMakeup, ResultState } from "@/components/employee-result/demo-data";

/** The Assessment's Question counts by type, from the delivered published version. */
export interface AssessmentComposition {
  total: number;
  multipleChoice: number;
  singlePrompt: number;
  conversation: number;
}

/** Everything the result surface renders. Serializable: it crosses to a client component. */
export interface EmployeeAssessmentResultModel {
  assessmentId: number;
  assessmentName: string;
  composition: AssessmentComposition;
  /** Which approved demo figure set applies to this Assessment's make-up. */
  makeup: ResultMakeup;
  /**
   * The finish state the surface renders. Modelled states are `completed`,
   * `scoring`, `incomplete` and `zero`; the route ships `completed` (below).
   */
  state: ResultState;
  /** The demo completion date on the identity line (`Completed 14 December 2026`). */
  completedLabel: string;
  /** The approved demo result for the state; null for pending states and MCQ `zero`. */
  figures: ResultFigures | null;
}

/**
 * The finish state the shipped route renders. The Assessment-level finish and
 * attempt rules are not modelled yet (they are approved demo data here), so the
 * route always ships the completed result; `scoring`, `incomplete` and `zero`
 * are implemented code paths the surface renders when this value says so.
 */
const SHIPPED_RESULT_STATE: ResultState = "completed";

/** The make-up implied by the Assessment's real Question composition. */
function makeupFor(composition: AssessmentComposition): ResultMakeup {
  const weighted = composition.singlePrompt + composition.conversation;
  if (composition.multipleChoice > 0 && weighted > 0) return "mixed";
  return composition.multipleChoice > 0 ? "mcq" : "weighted";
}

/** Counts the delivered Questions by type. */
function compositionOf(
  questions: Awaited<ReturnType<typeof listDeliveredAssessmentsForEmployee>>[number]["questions"],
): AssessmentComposition {
  let multipleChoice = 0;
  let singlePrompt = 0;
  let conversation = 0;
  for (const question of questions) {
    if (question.type === "multiple_choice") multipleChoice += 1;
    else if (question.type === "conversation") conversation += 1;
    else singlePrompt += 1;
  }
  return {
    total: questions.length,
    multipleChoice,
    singlePrompt,
    conversation,
  };
}

/**
 * Builds the result surface for one Assessment, or null when the employee is not
 * assigned it (the page turns that into `notFound()`).
 */
export async function buildEmployeeAssessmentResult(
  identity: AuthIdentity,
  assessmentId: number,
): Promise<EmployeeAssessmentResultModel | null> {
  if (identity.employeeId === null) return null;

  const delivered = await listDeliveredAssessmentsForEmployee(
    identity.organizationId,
    identity.employeeId,
  );
  const assessment = delivered.find((entry) => entry.assessmentId === assessmentId);
  if (!assessment) return null;

  const composition = compositionOf(assessment.questions);
  const makeup = makeupFor(composition);
  const state = SHIPPED_RESULT_STATE;

  return {
    assessmentId: assessment.assessmentId,
    assessmentName: assessment.name,
    composition,
    makeup,
    state,
    completedLabel: COMPLETED_LABEL,
    figures: demoResultFigures(makeup, state),
  };
}

/**
 * The published Assessment a Session ran under, for the per-Question Session
 * report's "Assessment result" entry point. Null for a directly-delivered
 * Session; the report then keeps its existing actions only.
 */
export async function findAssessmentIdForSession(
  organizationId: number,
  sessionId: number,
): Promise<number | null> {
  const [row] = await getDb()
    .select({ assessmentId: sessions.assessmentId })
    .from(sessions)
    .where(and(eq(sessions.organizationId, organizationId), eq(sessions.id, sessionId)))
    .limit(1);
  return row?.assessmentId ?? null;
}
