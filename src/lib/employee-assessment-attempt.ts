/**
 * Employee Attempt journey read models and page view data (#343).
 *
 * This module is the server-only seam between the frozen Attempt read models
 * (`assessment-attempt-reads.ts`) and the employee Attempt surfaces: the entry
 * resolver (`/employee/assessments/[assessmentId]`, which redirects straight
 * into the journey — there is no overview page) and the Attempt-aware take
 * route (`/employee/questions/[key]?assessmentId=…&attempt=…`). It derives the
 * display view data, resolves the current Question/Session for the take route,
 * and never writes beyond the documented Attempt lifecycle (a legacy take link
 * without an Attempt starts the Attempt through the runtime wrapper, exactly as
 * the engine would on Session start). Every Attempt is the single-Submit quiz
 * journey: the arrows traverse the Questions and Submit assessment is the one
 * scoring action.
 */

import {
  buildAttemptEntryHref,
  buildAttemptQuestionHref,
  buildAttemptReportHref,
  describeAssessmentDueDate,
} from "./assessment-attempts";
import { buildAssessmentAttemptEntry, buildAssessmentAttemptState } from "./assessment-attempt-reads";
import { startOrResumeAssessmentAttemptWithSessions } from "./assessment-attempt-runtime";
import { getAssessmentVersion } from "./assessment-repository";
import type { AuthIdentity } from "./auth/identity";
import { getSession } from "./engine";
import { SessionEngineError } from "./engine/types";
import {
  examineeMaterials,
  isMultiSelect,
  materialItemsOrFallback,
  type ExamineeMaterialItem,
} from "./examinee-view";
import { checkReadiness } from "./readiness";
import { getLatestValidation, getQuestionByKey } from "./repository";
import {
  ATTEMPT_AGGREGATION_LABELS,
  type AllowCopySettings,
  type AssessmentAttemptEntry,
  type AssessmentAttemptState,
  type AssessmentDueDateStatus,
  type AssessmentFinalScoreContext,
  type AttemptPolicy,
  type EmployeeAssessmentState,
  type QuestionType,
} from "./types";
import {
  attemptPositionLabel,
  questionPositionLabel,
  type AttemptRunnerContext,
} from "@/components/assessment-attempt/attempt-context";

/** The employee-facing one-line Attempt Policy for the entry/list surfaces. */
export function assessmentAttemptPolicyLine(
  policy: Pick<AttemptPolicy, "maxAttempts" | "unlimitedAttempts" | "attemptAggregation">,
): string {
  const attempts =
    policy.unlimitedAttempts === true
      ? "Unlimited attempts"
      : `${policy.maxAttempts} attempt${policy.maxAttempts === 1 ? "" : "s"}`;
  return `${attempts} · ${ATTEMPT_AGGREGATION_LABELS[policy.attemptAggregation]}`;
}

/** A positive whole number route/query parameter, or null when malformed. */
export function parsePositiveInteger(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** The Attempt entry resolution: where the entry route sends the employee. */
export interface AttemptEntryView {
  assessmentId: number;
  assessmentName: string;
  description: string;
  state: EmployeeAssessmentState;
  dueDateLabel: string | null;
  dueDateStatus: AssessmentDueDateStatus;
  policyLine: string;
  timeLimitSeconds: number;
  questionsTotal: number;
  questionsDone: number;
  currentQuestionKey: string | null;
  currentQuestionTitle: string | null;
  attemptsUsed: number;
  maxAttempts: number;
  unlimitedAttempts: boolean;
  remainingAttempts: number | null;
  canStart: boolean;
  canRetake: boolean;
  resuming: boolean;
  submitEligible: boolean;
  currentAttemptNumber: number | null;
  finalScore: number | null;
  finalScoreContext: AssessmentFinalScoreContext;
  /** The completed-row report link (View report), when an Attempt is finished. */
  reportHref: string | null;
  attemptsExhausted: boolean;
  nextAction: AssessmentAttemptEntry["nextAction"];
  /**
   * Where the journey resumes/lands now: the current Question, the last Question
   * (when every Question is finished and the explicit Submit is offered) or the
   * per-Attempt Assessment report. Null before an Attempt exists. Submit is
   * available at any stage (#420); this routing itself is unchanged.
   */
  journeyHref: string | null;
}

/**
 * The Attempt entry/journey resolution for one delivered Assessment, or null
 * when the Assessment is not delivered to this employee.
 */
export async function buildEmployeeAttemptEntryView(
  identity: AuthIdentity,
  assessmentId: number,
): Promise<AttemptEntryView | null> {
  if (identity.employeeId === null) return null;
  const entry = await buildAssessmentAttemptEntry({
    organizationId: identity.organizationId,
    assessmentId,
    employeeId: identity.employeeId,
  });
  if (!entry) return null;
  const { row, state } = entry;
  const currentQuestionKey = state
    ? state.currentQuestionKey
    : row.resuming
      ? row.currentQuestionKey
      : null;
  const currentQuestionTitle =
    state && currentQuestionKey
      ? (state.questions.find((question) => question.questionKey === currentQuestionKey)?.title ?? null)
      : null;
  const reportHref = row.finalReportHref ?? row.reportHref;
  const journeyHref = state
    ? state.status === "submitted" || state.deadlinePassed
      ? (reportHref ?? state.reportHref)
      : attemptJourneyHref(state)
    : row.resuming && currentQuestionKey !== null && row.currentAttemptNumber !== null
      ? buildAttemptQuestionHref({
          questionKey: currentQuestionKey,
          assessmentId: row.assessmentId,
          attemptNumber: row.currentAttemptNumber,
        })
      : null;
  return {
    assessmentId: row.assessmentId,
    assessmentName: row.name,
    description: row.description,
    state: row.state,
    dueDateLabel: row.dueDateLabel,
    dueDateStatus: row.dueDateStatus,
    policyLine: assessmentAttemptPolicyLine(row.attemptPolicy),
    timeLimitSeconds: row.timeLimitSeconds,
    questionsTotal: row.questionsTotal,
    questionsDone: row.questionsDone,
    currentQuestionKey,
    currentQuestionTitle,
    attemptsUsed: row.attemptsUsed,
    maxAttempts: row.maxAttempts,
    unlimitedAttempts: row.unlimitedAttempts,
    remainingAttempts: row.remainingAttempts,
    canStart: row.canStart,
    canRetake: row.canRetake,
    resuming: row.resuming,
    submitEligible: state?.submitEligible ?? false,
    currentAttemptNumber: state?.attemptNumber ?? row.currentAttemptNumber,
    finalScore: row.finalScore,
    finalScoreContext: row.finalScoreContext,
    reportHref,
    attemptsExhausted: row.remainingAttempts !== null && row.remainingAttempts <= 0,
    nextAction: entry.nextAction,
    journeyHref,
  };
}

/**
 * Where a resolved Attempt state lands in the journey: the report once the
 * Attempt is submitted or past its deadline, the current Question while one is
 * open, else the last Question when every Question is finished (the explicit
 * Submit confirmation lives there). Never an overview page.
 */
export function attemptJourneyHref(state: AssessmentAttemptState): string {
  if (state.status === "submitted" || state.deadlinePassed) return state.reportHref;
  if (state.currentQuestionKey !== null) {
    return buildAttemptQuestionHref({
      questionKey: state.currentQuestionKey,
      assessmentId: state.assessmentId,
      attemptNumber: state.attemptNumber,
    });
  }
  if (state.submitEligible) {
    const last = state.questions[state.questions.length - 1];
    if (last) {
      return buildAttemptQuestionHref({
        questionKey: last.questionKey,
        assessmentId: state.assessmentId,
        attemptNumber: state.attemptNumber,
      });
    }
  }
  return state.reportHref;
}

/** One Question as the Attempt take surface renders it. */
export interface AttemptQuestionView {
  key: string;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  /** The Session's remaining Attempt seconds at start (or the current remaining). */
  timeLimitSeconds: number;
  options: { id: number; label: string; text: string }[];
  /** The Question's Allow copying settings (#389). */
  allowCopy: AllowCopySettings;
}

/** The delivered take route's resolved view. */
export type AttemptTakeView =
  | { kind: "not_found" }
  | { kind: "redirect"; href: string }
  | {
      kind: "unavailable";
      context: AttemptRunnerContext;
      questionTitle: string | null;
      heading: string;
      body: string;
    }
  | {
      kind: "submit";
      context: AttemptRunnerContext;
      questionsDone: number;
      questionsTotal: number;
    }
  | {
      kind: "question";
      context: AttemptRunnerContext;
      question: AttemptQuestionView;
      materialItems: ExamineeMaterialItem[];
      activeSession: { sessionId: number; startedAt: string } | null;
      multiSelect: boolean;
    };

async function attemptContext(args: {
  state: AssessmentAttemptState;
  questionNumber: number;
  nextQuestionHref: string | null;
  previousQuestionHref?: string | null;
  dueDateLabel: string | null;
  savedSelection?: number[];
  savedInput?: string | null;
  savedForwardedIds?: string[];
  savedSessionId?: number | null;
  savedSessionStatus?: "active" | "finished" | null;
}): Promise<AttemptRunnerContext> {
  const { state } = args;
  const current = state.questions[args.questionNumber - 1] ?? null;
  const next =
    args.nextQuestionHref === null ? null : (state.questions[args.questionNumber] ?? null);
  return {
    assessmentId: state.assessmentId,
    assessmentName: state.assessmentName,
    attemptNumber: state.attemptNumber,
    attemptPolicy: state.attemptPolicy,
    questionNumber: args.questionNumber,
    questionTotal: state.questionsTotal,
    questionTitle: current?.title ?? "Question",
    questionType: current?.type ?? "open_ended",
    nextQuestion: next
      ? { number: args.questionNumber + 1, title: next.title, type: next.type }
      : null,
    deadlineAt: state.deadlineAt,
    serverNow: state.serverNow,
    dueDateLabel: args.dueDateLabel,
    nextQuestionHref: args.nextQuestionHref,
    previousQuestionHref: args.previousQuestionHref ?? null,
    quiz: state.quiz,
    savedSelection: args.savedSelection ?? [],
    savedInput: args.savedInput ?? null,
    savedForwardedIds: args.savedForwardedIds ?? [],
    savedSessionId: args.savedSessionId ?? null,
    savedSessionStatus: args.savedSessionStatus ?? null,
    questionsDone: state.questionsDone,
    reportHref: state.reportHref,
    exitHref: "/employee",
  };
}

async function dueDateLabelFor(
  organizationId: number,
  state: AssessmentAttemptState,
): Promise<string | null> {
  const version = await getAssessmentVersion(organizationId, state.versionId);
  if (!version) return null;
  const due = describeAssessmentDueDate(version.snapshot.dueDate ?? null, state.serverNow);
  return due.status === "none" ? null : due.label;
}

function nextQuestionHrefFor(
  state: AssessmentAttemptState,
  position: number,
): string | null {
  const next = state.questions[position + 1];
  if (!next) return null;
  return buildAttemptQuestionHref({
    questionKey: next.questionKey,
    assessmentId: state.assessmentId,
    attemptNumber: state.attemptNumber,
  });
}

function previousQuestionHrefFor(
  state: AssessmentAttemptState,
  position: number,
): string | null {
  const previous = state.questions[position - 1];
  if (!previous) return null;
  return buildAttemptQuestionHref({
    questionKey: previous.questionKey,
    assessmentId: state.assessmentId,
    attemptNumber: state.attemptNumber,
  });
}

/**
 * Resolves the Attempt-aware delivered take route.
 *
 * The optional `attemptNumber` names a historical/pinned Attempt; omitted, the
 * in-progress Attempt is used (and when none exists yet a bare take link starts
 * the first Attempt, the same way the engine does on Session start). A submitted
 * or expired Attempt lands on its Assessment report. Every Attempt is the quiz
 * journey: any answered Question reopens to show its saved answer, and a later
 * unanswered Question still redirects to the current one. A Question that is not
 * Ready shows the "not available yet" plate while the Attempt stays resumable.
 */
export async function buildEmployeeAttemptTakeView(args: {
  identity: AuthIdentity;
  assessmentId: number;
  questionKey: string;
  attemptNumber?: number | null;
}): Promise<AttemptTakeView> {
  if (args.identity.employeeId === null) return { kind: "not_found" };
  const organizationId = args.identity.organizationId;
  const employeeId = args.identity.employeeId;
  const assessmentId = args.assessmentId;
  const requestedAttempt = args.attemptNumber ?? null;

  let state: AssessmentAttemptState | null;
  if (requestedAttempt !== null) {
    state = await buildAssessmentAttemptState({
      organizationId,
      assessmentId,
      employeeId,
      attemptNumber: requestedAttempt,
    });
    if (!state) return { kind: "not_found" };
  } else {
    state = await buildAssessmentAttemptState({ organizationId, assessmentId, employeeId });
    if (!state) {
      try {
        const started = await startOrResumeAssessmentAttemptWithSessions({
          organizationId,
          assessmentId,
          employeeId,
        });
        state = await buildAssessmentAttemptState({
          organizationId,
          assessmentId,
          employeeId,
          attemptNumber: started.attempt.attemptNumber,
        });
      } catch (error) {
        if (error instanceof SessionEngineError) {
          if (error.code === "ATTEMPT_DEADLINE_PASSED") {
            const href =
              typeof error.details.reportHref === "string"
                ? error.details.reportHref
                : buildAttemptReportHref(assessmentId, 1);
            return { kind: "redirect", href };
          }
          if (
            error.code === "ATTEMPT_LIMIT_REACHED" ||
            error.code === "NOT_READY" ||
            error.code === "FORBIDDEN" ||
            error.code === "ASSESSMENT_NOT_FOUND"
          ) {
            return { kind: "redirect", href: buildAttemptEntryHref(assessmentId) };
          }
        }
        throw error;
      }
      if (!state) return { kind: "not_found" };
    }
  }

  if (state.status === "submitted" || state.deadlinePassed) {
    return { kind: "redirect", href: state.reportHref };
  }

  const position = state.questions.findIndex((question) => question.questionKey === args.questionKey);
  if (position < 0) return { kind: "not_found" };
  const questionState = state.questions[position]!;
  const lastPosition = state.questions.length - 1;
  const dueDateLabel = await dueDateLabelFor(organizationId, state);

  // Every Attempt is the quiz journey: every Question is reachable through the
  // arrows, an answered Question reopens to show its saved answer (and can be
  // re-answered where the surface supports it), and an unanswered Question may be
  // skipped and opened later (#420). The answer is saved when the employee moves
  // away from the Question or submits the whole Attempt.
  if (state.quiz) {
    const latestSessionId = questionState.activeSessionId ?? questionState.finishedSessionId;
    if (!questionState.available && latestSessionId === null) {
      const context = await attemptContext({
        state,
        questionNumber: position + 1,
        nextQuestionHref: nextQuestionHrefFor(state, position),
        previousQuestionHref: previousQuestionHrefFor(state, position),
        dueDateLabel,
      });
      return {
        kind: "unavailable",
        context,
        questionTitle: questionState.title,
        heading: "This Question is not available yet",
        body: `${questionState.title} is part of ${state.assessmentName}, but its developer material or Validation is being updated. Your Attempt stays resumable and the clock keeps running. Ask your admin to check the Config View; nothing is wrong with your account.`,
      };
    }
    if (latestSessionId === null && !questionState.canOpen) {
      if (state.currentQuestionKey && state.currentQuestionKey !== args.questionKey) {
        return {
          kind: "redirect",
          href: buildAttemptQuestionHref({
            questionKey: state.currentQuestionKey,
            assessmentId,
            attemptNumber: state.attemptNumber,
          }),
        };
      }
      return { kind: "redirect", href: buildAttemptEntryHref(assessmentId) };
    }
    const question = await getQuestionByKey(organizationId, args.questionKey);
    if (!question) return { kind: "not_found" };
    let session: Awaited<ReturnType<typeof getSession>> | null = null;
    if (latestSessionId !== null) {
      try {
        session = await getSession(organizationId, latestSessionId);
      } catch {
        return { kind: "redirect", href: buildAttemptEntryHref(assessmentId) };
      }
    }
    const savedSelection = session?.turns[0]?.selectedOptionIds ?? [];
    const savedInput = session?.turns[0]?.examineeInput ?? null;
    // A Single prompt's saved answer carries its forwarded Materials by
    // reference (#409); reopening hydrates them so a change to only the
    // attachment is saved as a new answer.
    const savedForwardedIds = [
      ...new Set(
        (session?.turns[0]?.inputs ?? [])
          .filter((input) => input.source === "material" && typeof input.materialItemId === "string")
          .map((input) => input.materialItemId as string),
      ),
    ];
    const savedSessionStatus: "active" | "finished" | null =
      session === null ? null : session.status === "active" ? "active" : "finished";
    const readiness = session
      ? null
      : checkReadiness(question, await getLatestValidation(organizationId, question.id));
    const materialItems = session
      ? session.materials
      : materialItemsOrFallback(examineeMaterials(question, organizationId), readiness?.material ?? null);
    if (state.remainingSeconds <= 0) return { kind: "redirect", href: state.reportHref };
    const context = await attemptContext({
      state,
      questionNumber: position + 1,
      nextQuestionHref: nextQuestionHrefFor(state, position),
      previousQuestionHref: previousQuestionHrefFor(state, position),
      dueDateLabel,
      savedSelection,
      savedInput,
      savedForwardedIds,
      savedSessionId: session?.id ?? null,
      savedSessionStatus,
    });
    return {
      kind: "question",
      context,
      question: {
        key: question.key,
        title: question.title,
        type: question.type,
        statement: question.statement,
        desiredAnswer: question.desiredAnswer,
        allowCopy: question.allowCopy,
        timeLimitSeconds: state.remainingSeconds,
        options: question.options.map((option) => ({
          id: option.id,
          label: option.label,
          text: option.text,
        })),
      },
      materialItems,
      // A Conversation surface that reopens a saved Conversation needs the Session
      // itself (active to continue, finished to read); the single-turn quiz reads
      // its saved answer from the context instead.
      activeSession: session ? { sessionId: session.id, startedAt: session.startedAt } : null,
      multiSelect: isMultiSelect(question),
    };
  }

  // A finished Question never reopens inside the same Attempt. All finished
  // Questions means the journey offers the explicit Submit on the last Question;
  // otherwise the employee returns to the current unfinished Question.
  if (questionState.state === "finished") {
    if (state.submitEligible) {
      if (position === lastPosition) {
        const context = await attemptContext({
          state,
          questionNumber: position + 1,
          nextQuestionHref: null,
          dueDateLabel,
        });
        return {
          kind: "submit",
          context,
          questionsDone: state.questionsDone,
          questionsTotal: state.questionsTotal,
        };
      }
      const last = state.questions[lastPosition]!;
      return {
        kind: "redirect",
        href: buildAttemptQuestionHref({
          questionKey: last.questionKey,
          assessmentId,
          attemptNumber: state.attemptNumber,
        }),
      };
    }
    if (state.currentQuestionKey && state.currentQuestionKey !== args.questionKey) {
      return {
        kind: "redirect",
        href: buildAttemptQuestionHref({
          questionKey: state.currentQuestionKey,
          assessmentId,
          attemptNumber: state.attemptNumber,
        }),
      };
    }
    return { kind: "redirect", href: buildAttemptEntryHref(assessmentId) };
  }

  // A Question that dropped out of Ready (or whose live record is missing) shows
  // the "not available yet" plate. The Attempt stays resumable, the deadline keeps
  // running, and restoring Ready allows continuation.
  if (!questionState.available && questionState.activeSessionId === null) {
    const context = await attemptContext({
      state,
      questionNumber: position + 1,
      nextQuestionHref: nextQuestionHrefFor(state, position),
      dueDateLabel,
    });
    return {
      kind: "unavailable",
      context,
      questionTitle: questionState.title,
      heading: "This Question is not available yet",
      body: `${questionState.title} is part of ${state.assessmentName}, but its developer material or Validation is being updated. Your Attempt stays resumable and the clock keeps running. Ask your admin to check the Config View; nothing is wrong with your account.`,
    };
  }

  if (!questionState.canOpen) {
    if (state.currentQuestionKey && state.currentQuestionKey !== args.questionKey) {
      return {
        kind: "redirect",
        href: buildAttemptQuestionHref({
          questionKey: state.currentQuestionKey,
          assessmentId,
          attemptNumber: state.attemptNumber,
        }),
      };
    }
    return { kind: "redirect", href: buildAttemptEntryHref(assessmentId) };
  }

  const question = await getQuestionByKey(organizationId, args.questionKey);
  if (!question) return { kind: "not_found" };

  let session: Awaited<ReturnType<typeof getSession>> | null = null;
  if (questionState.activeSessionId !== null) {
    try {
      session = await getSession(organizationId, questionState.activeSessionId);
    } catch {
      return { kind: "redirect", href: buildAttemptEntryHref(assessmentId) };
    }
    if (session.status !== "active") {
      return { kind: "redirect", href: buildAttemptEntryHref(assessmentId) };
    }
  }

  const readiness = session
    ? null
    : checkReadiness(question, await getLatestValidation(organizationId, question.id));
  const materialItems = session
    ? session.materials
    : materialItemsOrFallback(examineeMaterials(question, organizationId), readiness?.material ?? null);
  const timeLimitSeconds = session ? session.timeLimitSeconds : state.remainingSeconds;
  if (timeLimitSeconds <= 0) {
    return { kind: "redirect", href: state.reportHref };
  }
  const nextQuestionHref = nextQuestionHrefFor(state, position);
  const context = await attemptContext({
    state,
    questionNumber: position + 1,
    nextQuestionHref,
    dueDateLabel,
  });
  return {
    kind: "question",
    context,
    question: {
      key: question.key,
      title: question.title,
      type: question.type,
      statement: question.statement,
      desiredAnswer: question.desiredAnswer,
      allowCopy: question.allowCopy,
      timeLimitSeconds,
      options: question.options.map((option) => ({
        id: option.id,
        label: option.label,
        text: option.text,
      })),
    },
    materialItems,
    activeSession: session ? { sessionId: session.id, startedAt: session.startedAt } : null,
    multiSelect: isMultiSelect(question),
  };
}

/** Re-exported so the client-safe labels and the server view stay one copy. */
export { attemptPositionLabel, questionPositionLabel };
