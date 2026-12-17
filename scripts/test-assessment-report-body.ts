/**
 * The Assessment report body (#358).
 *
 * One Report body renders the Assessment report model for the completed,
 * scoring and incomplete states, and both page frames — the employee's
 * Assessment report and the Assessment report in preview mode — render that
 * body. This suite renders the shipping body and frames through
 * `react-dom/server` and pins:
 *
 * - one set of cards in both employee Attempt and Preview Run contexts:
 *   completed, scoring, incomplete and the answer-key-only not-applicable
 *   state;
 * - Preview Run wording and actions come from the presentation context, while
 *   the figures and cards are the ones employees receive;
 * - notes come from the model or the presentation context, never from a
 *   preview-side string rewrite, and the report computation stays read-only;
 * - the preview frame has no second card implementation, no copied card CSS and
 *   no note rewrite shim.
 *
 * No database, browser or network.
 *
 * Run with: npm run test:assessment-report-body
 */

import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { createElement, type ReactElement } from "react";
import type { AuthIdentity } from "../src/lib/auth/identity";
import { computeAttemptResult } from "../src/lib/assessment-attempt-result";
import {
  buildPreviewReportInput,
  type PreviewSessionRecord,
} from "../src/lib/assessment-preview";
import {
  computeEmployeeAssessmentReport,
  type AssessmentReportModel,
} from "../src/lib/employee-assessment-report";
import type {
  AssessmentAttemptResultInput,
  AssessmentAttemptSessionFact,
  AssessmentCohortScore,
  AssessmentQuestionSummary,
  AssessmentVersionSnapshot,
  AttemptPolicy,
  DimensionWeights,
  QuestionType,
} from "../src/lib/types";
import { isWeightedQuestionType } from "../src/lib/types";
import { LEARNER_LABEL_BANDS } from "../src/lib/learner-labels";
import { CLASSIFICATION_TAXONOMY } from "../src/lib/classification-taxonomy";
import { assert, equal, renderToStaticMarkup, suite } from "../tests/harness/index";

/**
 * The shipping Report body imports its CSS Module. Node has no CSS pipeline, so
 * this suite stubs `.css` imports with class-name-preserving proxies. Registering
 * the hook here keeps the CSS stub local to this render suite.
 */
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) {
      return {
        format: "module",
        source: "export default new Proxy({}, { get: (_target, key) => String(key) });",
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const BASE = "2026-12-14T10:00:00.000Z";
const ASSESSMENT_ID = 7;
const EMPLOYEE_ID = 5;
const EMPLOYEE_IDENTITY: AuthIdentity = {
  userId: 41,
  organizationId: 1,
  organizationSlug: "pwc-hk",
  organizationName: "PwC Hong Kong",
  role: "employee",
  employeeId: EMPLOYEE_ID,
  name: "Amara Okafor",
  email: "amara.okafor@hk.pwc.com",
  functionId: 1,
  functionSlug: "business",
  functionName: "Business",
  departmentId: 1,
  departmentSlug: "finance",
  departmentName: "Finance",
  jobTitle: "Senior Consultant",
};
const WEIGHTS: DimensionWeights = { output: 45, prompt: 45, token_efficiency: 10 };
const POLICY: AttemptPolicy = { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "highest" };

const SP_RESULT_JSON = JSON.stringify({
  fieldResults: [
    { key: "unsupported_claims", label: "Unsupported claims", dimension: "output", score: 100, overview: "Every claim was supported.", noAction: true },
    { key: "evidence_gaps", label: "Missing evidence quotes", dimension: "output", score: 100, overview: "Every figure carries a source quote.", noAction: true },
  ],
  promptFieldResults: [
    { key: "prompt_role", label: "Role", dimension: "prompt", score: 100, overview: "The prompt gave the agent a clear role.", noAction: true },
    {
      key: "prompt_task",
      label: "Task",
      dimension: "prompt",
      score: 0,
      overview: "The task was implied rather than stated.",
      tip: "State the task as a direct instruction up front.",
    },
  ],
  dimensions: [
    { dimension: "token_efficiency", label: "Token Efficiency", score: 83.3, weight: 10, applicable: true, basis: "" },
  ],
});

interface Seed {
  id: number;
  key: string;
  title: string;
  type: QuestionType;
  outcome: "scored" | "scoring" | "failed" | "unfinished";
  weightedTotal?: number | null;
  outputScore?: number | null;
  promptScore?: number | null;
  tokenScore?: number | null;
  resultJson?: string | null;
}

function mcqSeed(overrides: Partial<Seed> = {}): Seed {
  return {
    id: 1,
    key: "mcq",
    title: "Answer-key question",
    type: "multiple_choice",
    outcome: "scored",
    weightedTotal: 100,
    outputScore: 100,
    ...overrides,
  };
}

function orderingSeed(overrides: Partial<Seed> = {}): Seed {
  return {
    id: 3,
    key: "ordering",
    title: "Ordering question",
    type: "ordering",
    outcome: "scored",
    weightedTotal: 100,
    outputScore: 100,
    ...overrides,
  };
}

function conversationSeed(overrides: Partial<Seed> = {}): Seed {
  return {
    id: 4,
    key: "conversation",
    title: "Conversation question",
    type: "conversation",
    outcome: "scored",
    weightedTotal: 75,
    outputScore: 66,
    promptScore: 80,
    tokenScore: 93,
    resultJson: JSON.stringify({
      fieldResults: [
        { key: "del_delivers_response", label: "Delivers the requested response", dimension: "output", score: 66 },
      ],
      promptFieldResults: [
        { key: "conv_prompt_clarity", label: "Prompt Clarity", dimension: "prompt", score: 80 },
      ],
      dimensions: [
        { dimension: "token_efficiency", label: "Token Efficiency", score: 93, weight: 10, applicable: true, basis: "" },
      ],
    }),
    ...overrides,
  };
}

function openSeed(overrides: Partial<Seed> = {}): Seed {
  return {
    id: 2,
    key: "single",
    title: "Prompt question",
    type: "open_ended",
    outcome: "scored",
    weightedTotal: 81.4,
    outputScore: 87.5,
    promptScore: 74.9,
    tokenScore: 83.3,
    resultJson: SP_RESULT_JSON,
    ...overrides,
  };
}

function summaryOf(seed: Seed, sortOrder: number): AssessmentQuestionSummary {
  return {
    questionId: seed.id,
    key: seed.key,
    title: seed.title,
    type: seed.type,
    sortOrder,
    functionSlug: "business",
    functionName: "Business",
  };
}

function factOf(seed: Seed, index: number): AssessmentAttemptSessionFact | null {
  if (seed.outcome === "unfinished") return null;
  const scored = seed.outcome === "scored";
  const failed = seed.outcome === "failed";
  return {
    sessionId: 1000 + index,
    questionId: seed.id,
    status: "finished",
    startedAt: BASE,
    endedAt: BASE,
    judgeStatus: scored ? "completed" : failed ? "failed" : "pending",
    judgeError: failed ? "judge failed" : null,
    outcome: scored
      ? {
          id: 2000 + index,
          status: "scored",
          weightedTotal: seed.weightedTotal ?? null,
          outputScore: seed.outputScore ?? null,
          promptScore: seed.promptScore ?? null,
          tokenScore: seed.tokenScore ?? null,
          resultJson: seed.resultJson ?? null,
          scoredAt: BASE,
          error: null,
        }
      : failed
        ? {
            id: 2000 + index,
            status: "failed",
            weightedTotal: null,
            outputScore: null,
            promptScore: null,
            tokenScore: null,
            resultJson: null,
            scoredAt: null,
            error: "judge failed",
          }
        : {
            id: 2000 + index,
            status: "scoring",
            weightedTotal: null,
            outputScore: null,
            promptScore: null,
            tokenScore: null,
            resultJson: null,
            scoredAt: null,
            error: null,
          },
  };
}

function snapshotOf(
  questions: AssessmentQuestionSummary[],
  weights: DimensionWeights | null,
): AssessmentVersionSnapshot {
  return {
    name: "Prompt foundations",
    description: "Report body render test.",
    type: "Foundational AI Skills",
    weights,
    attemptPolicy: POLICY,
    timeLimitSeconds: 1800,
    dueDate: null,
    resultRule: "equal-question@1",
    questions,
    functions: [],
    examinees: [],
    publishedAt: BASE,
  };
}

function peer(
  attemptId: number,
  employeeId: number,
  score: number,
  dimensions: AssessmentCohortScore["dimensionScores"],
): AssessmentCohortScore {
  return { attemptId, employeeId, attemptNumber: 1, score, dimensionScores: dimensions };
}

function buildReportInput(args: {
  seeds: Seed[];
  inProgress?: boolean;
  attemptNumber?: number;
  weights?: DimensionWeights | null;
  cohort?: AssessmentCohortScore[];
  attemptScores?: AssessmentAttemptResultInput["attemptScores"];
  finalScore?: number | null;
  sourceAttemptNumber?: number | null;
  submittedAt?: string | null;
}): AssessmentAttemptResultInput {
  const attemptNumber = args.attemptNumber ?? 1;
  const summaries = args.seeds.map(summaryOf);
  const facts = args.seeds
    .map(factOf)
    .filter((fact): fact is AssessmentAttemptSessionFact => fact !== null);
  const hasWeighted = args.seeds.some((seed) => isWeightedQuestionType(seed.type));
  const weights = args.weights !== undefined ? args.weights : hasWeighted ? WEIGHTS : null;
  const result = computeAttemptResult(summaries, facts, weights, {
    inProgress: args.inProgress === true,
  });
  const submitted = !args.inProgress;
  const finalScore =
    args.finalScore !== undefined
      ? args.finalScore
      : result.resultState === "completed"
        ? result.score
        : null;
  const sourceAttemptNumber =
    args.sourceAttemptNumber !== undefined
      ? args.sourceAttemptNumber
      : finalScore !== null
        ? attemptNumber
        : null;
  return {
    assessmentId: ASSESSMENT_ID,
    assessmentName: "Prompt foundations",
    description: "Report body render test.",
    attempt: {
      id: 100,
      organizationId: 1,
      assessmentId: ASSESSMENT_ID,
      assessmentVersionId: 1,
      employeeId: EMPLOYEE_ID,
      attemptNumber,
      status: submitted ? "submitted" : "in_progress",
      startedAt: BASE,
      deadlineAt: "2026-12-14T10:30:00.000Z",
      submittedAt: submitted ? (args.submittedAt ?? BASE) : null,
      submissionReason: submitted ? "employee" : null,
      attemptPolicy: POLICY,
      createdAt: BASE,
    },
    version: { id: 1, version: 1, snapshot: snapshotOf(summaries, weights) },
    result,
    sessions: facts,
    completedAt: submitted ? (args.submittedAt ?? BASE) : null,
    finalScore: submitted ? finalScore : null,
    finalScoreContext: {
      aggregation: "highest",
      attemptsUsed: submitted ? 1 : 0,
      scoredAttempts: finalScore !== null ? 1 : 0,
      sourceAttemptId: finalScore !== null ? 100 : null,
      sourceAttemptNumber: finalScore !== null ? sourceAttemptNumber : null,
    },
    finalScoreReportHref: null,
    cohort: args.cohort ?? [],
    attemptScores:
      args.attemptScores ??
      (submitted
        ? [
            {
              attemptNumber,
              attemptId: 100,
              score: result.resultState === "completed" ? result.score : null,
              resultState: result.resultState === "scoring" ? "scoring" : "completed",
              submittedAt: args.submittedAt ?? BASE,
            },
          ]
        : []),
    reportHref: `/employee/assessments/${ASSESSMENT_ID}/result?attempt=${attemptNumber}`,
    viewAttemptsHref: `/employee/assessments?expanded=${ASSESSMENT_ID}#assessment-${ASSESSMENT_ID}`,
    courseLibraryHref: "/employee/course-library",
  };
}

function completedMixedReport(): AssessmentReportModel {
  return computeEmployeeAssessmentReport(
    buildReportInput({
      seeds: [mcqSeed(), openSeed()],
      attemptNumber: 2,
      cohort: [
        peer(801, 71, 60, { multipleChoice: 50, ordering: null, output: 60, prompt: 60, token_efficiency: 70 }),
        peer(802, 72, 70, { multipleChoice: 70, ordering: null, output: 70, prompt: 70, token_efficiency: 80 }),
        peer(803, 73, 80, { multipleChoice: 90, ordering: null, output: 80, prompt: 80, token_efficiency: 90 }),
      ],
      attemptScores: [
        {
          attemptNumber: 1,
          attemptId: 99,
          score: 60,
          resultState: "completed",
          submittedAt: "2026-12-10T10:00:00.000Z",
        },
        {
          attemptNumber: 2,
          attemptId: 100,
          score: 90.7,
          resultState: "completed",
          submittedAt: BASE,
        },
      ],
      finalScore: 90.7,
      sourceAttemptNumber: 2,
    }),
  );
}

function scoringReport(): AssessmentReportModel {
  return computeEmployeeAssessmentReport(
    buildReportInput({
      seeds: [mcqSeed(), openSeed({ outcome: "scoring" })],
      attemptNumber: 1,
    }),
  );
}

function incompleteReport(): AssessmentReportModel {
  return computeEmployeeAssessmentReport(
    buildReportInput({
      seeds: [mcqSeed(), openSeed({ outcome: "unfinished" })],
      inProgress: true,
      attemptNumber: 1,
    }),
  );
}

function previewResultJson(seed: Seed): string {
  if (seed.type === "multiple_choice" || seed.type === "ordering") {
    return JSON.stringify({ weightedTotal: seed.weightedTotal ?? 100 });
  }
  return JSON.stringify({
    weightedTotal: seed.weightedTotal ?? 81.4,
    fieldResults: [
      { key: "unsupported_claims", label: "Unsupported claims", dimension: "output", score: 100 },
      { key: "evidence_gaps", label: "Missing evidence quotes", dimension: "output", score: 100 },
    ],
    promptFieldResults: [
      { key: "prompt_role", label: "Role", dimension: "prompt", score: 100 },
      { key: "prompt_task", label: "Task", dimension: "prompt", score: 0 },
    ],
    dimensions: [
      { dimension: "output", score: seed.outputScore ?? 87.5 },
      { dimension: "prompt", score: seed.promptScore ?? 74.9 },
      { dimension: "token_efficiency", score: seed.tokenScore ?? 83.3 },
    ],
  });
}

/**
 * Builds a Preview Run report through the real preview input; the preview page
 * frame adds its Preview Run presentation context (wording, notes and actions)
 * when it renders the shared Report body.
 */
function previewReportFor(seeds: Seed[]): AssessmentReportModel {
  const summaries = seeds.map(summaryOf);
  const hasWeighted = seeds.some((seed) => isWeightedQuestionType(seed.type));
  const sessions: PreviewSessionRecord[] = seeds.map((seed, index) => ({
    id: 500 + index,
    questionId: seed.id,
    status: seed.outcome === "unfinished" ? "active" : "finished",
    startedAt: BASE,
    endedAt: seed.outcome === "unfinished" ? null : BASE,
    judgeStatus:
      seed.outcome === "scored"
        ? "completed"
        : seed.outcome === "scoring"
          ? "pending"
          : seed.outcome === "failed"
            ? "failed"
            : null,
    judgeError: seed.outcome === "failed" ? "judge failed" : null,
    resultJson: seed.outcome === "scored" ? previewResultJson(seed) : null,
  }));
  const built = buildPreviewReportInput({
    organizationId: 1,
    assessmentId: ASSESSMENT_ID,
    version: null,
    snapshot: snapshotOf(summaries, hasWeighted ? WEIGHTS : null),
    sessions,
    now: "2026-12-14T10:10:00.000Z",
  });
  return computeEmployeeAssessmentReport(built.input);
}

interface ReportModules {
  ReportBody: typeof import("../src/components/assessment-report/ReportBody").ReportBody;
  attemptReportPresentation: typeof import("../src/components/assessment-report/presentation").attemptReportPresentation;
  previewReportPresentation: typeof import("../src/components/assessment-report/presentation").previewReportPresentation;
  AssessmentResult: typeof import("../src/components/employee-result/AssessmentResult").AssessmentResult;
  PreviewReport: typeof import("../src/components/assessment-preview/PreviewReport").PreviewReport;
}

let modulesPromise: Promise<ReportModules> | null = null;

function loadModules(): Promise<ReportModules> {
  modulesPromise ??= Promise.all([
    import("../src/components/assessment-report/ReportBody"),
    import("../src/components/assessment-report/presentation"),
    import("../src/components/employee-result/AssessmentResult"),
    import("../src/components/assessment-preview/PreviewReport"),
  ]).then(([body, presentation, employee, preview]) => ({
    ReportBody: body.ReportBody,
    attemptReportPresentation: presentation.attemptReportPresentation,
    previewReportPresentation: presentation.previewReportPresentation,
    AssessmentResult: employee.AssessmentResult,
    PreviewReport: preview.PreviewReport,
  }));
  return modulesPromise;
}

/** Rendered text without tags or React's SSR comment markers. */
function textFromHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}

function textOf(element: ReactElement): string {
  return textFromHtml(renderToStaticMarkup(element));
}

function cardCount(html: string): number {
  return (html.match(/data-fit="card"/g) ?? []).length;
}

function actionLink(label: string, href: string): ReactElement {
  return createElement("a", { href }, label);
}

function previewPresentationFor(
  previewReportPresentation: ReportModules["previewReportPresentation"],
  report: AssessmentReportModel,
) {
  return previewReportPresentation({
    report,
    scoringActions: actionLink(
      "Refresh report",
      `/admin/assessments/${report.assessmentId}/preview?view=report`,
    ),
    incompleteActions: actionLink(
      "Continue preview",
      `/admin/assessments/${report.assessmentId}/preview?question=single`,
    ),
  });
}

function previewFrameHtml(
  PreviewReport: ReportModules["PreviewReport"],
  report: AssessmentReportModel,
): string {
  return renderToStaticMarkup(
    createElement(PreviewReport, {
      assessmentName: report.assessmentName,
      sourceLabel: "Published version 1",
      report,
      reportHref: `/admin/assessments/${report.assessmentId}/preview?view=report`,
      builderHref: `/admin/assessments/${report.assessmentId}`,
      listHref: "/admin/assessments",
      continueHref: `/admin/assessments/${report.assessmentId}/preview?question=single`,
      previewRuns: 2,
    }),
  );
}

suite("assessment-report-body", async () => {
  const modules = await loadModules();
  const {
    ReportBody,
    attemptReportPresentation,
    previewReportPresentation,
    AssessmentResult,
    PreviewReport,
  } = modules;

  console.log("employee Attempt context: one Report body renders the completed cards");
  {
    const report = completedMixedReport();
    equal(report.state, "completed", "the employee fixture is completed");
    const html = renderToStaticMarkup(
      createElement(ReportBody, {
        report,
        presentation: attemptReportPresentation({
          scoringActions: actionLink("Refresh report", report.reportHref),
          incompleteActions: actionLink("Continue assessment", report.actions.continueAssessmentHref),
        }),
      }),
    );
    const text = textOf(
      createElement(ReportBody, {
        report,
        presentation: attemptReportPresentation({
          scoringActions: actionLink("Refresh report", report.reportHref),
          incompleteActions: actionLink("Continue assessment", report.actions.continueAssessmentHref),
        }),
      }),
    );

    equal(cardCount(html), 5, "the completed C Dossier body renders five cards");
    assert(html.includes('data-fit="grid"'), "the completed body keeps the report grid");
    assert(html.includes('data-makeup="mixed"'), "the completed body carries its make-up");
    for (const copy of [
      "Your learner label",
      "What you did well",
      "Result breakdown",
      "What to work on",
      "Next steps",
      "Open Course Library",
      "Weighting",
      "Multiple choice 50% · Deliverable 23% · Prompting 23% · Token Efficiency 5%",
    ]) {
      assert(text.includes(copy), `the employee completed body renders ${copy}`);
    }
    for (const removed of [
      "This Attempt's result",
      "This Preview Run's result",
      "Overall score",
      "Recommended courses",
      "3 recommended",
      "Recommended to close the gaps",
      "Attempt context",
    ]) {
      assert(!text.includes(removed), `the C Dossier body removes ${removed}`);
    }
    assert(!text.includes("—"), "the completed report body has no visible em-dash");
    assert(
      /aria-label="This Attempt(?:&#x27;|')s overall score 90\.7 out of 100"/.test(html),
      "the score plate names the Attempt subject",
    );

    // The Attempts selector belongs to the Attempt report body, not the frame.
    assert(text.includes("Attempts"), "the Attempts selector renders in the completed body");
    assert(text.includes("Highest score"), "the Final Score source carries its aggregation flag");
    assert(text.includes("Attempt 1") && text.includes("Attempt 2"), "both Attempts appear");

    // Canonical result figures and peer comparison present.
    for (const dimension of report.dimensions) {
      assert(text.includes(dimension.label), `the breakdown renders ${dimension.label}`);
      assert(text.includes(`Weight ${dimension.weight}%`), `the breakdown renders the weight for ${dimension.label}`);
    }
    assert(html.includes("data-peer-value"), "per-dimension peer values render");
    assert(html.includes("data-peer-marker"), "per-dimension peer markers render");
    assert(html.includes("data-legend-score") && html.includes("data-legend-peer"), "the breakdown legend renders");
    assert(text.includes("Peer 70.0"), "a dimension row prints its peer value");
    assert(text.includes("from 3 employees"), "the comparison names the peer count");
    assert(
      text.includes(report.comparison?.percentileSentence ?? "missing percentile sentence"),
      "the percentile sentence renders from the three peer Attempts (#392)",
    );

    // Strengths, gaps and their Next steps course links. Each coaching card
    // shows at most three advice sentences; this fixture has four strengths
    // and one gap.
    assert(report.strengths.length > 3, "the fixture exercises the three-point strength cap");
    for (const point of [...report.strengths.slice(0, 3), ...report.gaps.slice(0, 3)]) {
      assert(text.includes(point.text), `the feedback renders the general advice ${point.text}`);
    }
    for (const point of report.strengths.slice(3)) {
      assert(
        !text.includes(point.text),
        `the strength card caps at three points (${point.text} is hidden)`,
      );
    }
    const feedbackLists = html.match(/<ul class="points">[\s\S]*?<\/ul>/g) ?? [];
    equal(feedbackLists.length, 2, "the two coaching cards each render a points list");
    for (const list of feedbackLists) {
      const bulletCount = (list.match(/<li>/g) ?? []).length;
      assert(bulletCount <= 3, `a coaching card renders at most three bullets (got ${bulletCount})`);
    }
    const gap = report.gaps.find((point) => point.keys.includes("prompt_task"));
    assert(gap !== undefined, "the Task field is a gap in the model");
    assert(text.includes("State the task clearly in your prompts."), "the gap renders the general improvement advice");
    const feedbackHtml = feedbackLists.join("");
    for (const absent of [
      "Task · Question 2",
      "The task was implied rather than stated.",
      "The prompt gave the agent a clear role.",
      "Prompting tip:",
      "State the task as a direct instruction up front.",
      "Unsupported claims",
      "Evidence gaps",
      "Role",
    ]) {
      assert(!feedbackHtml.includes(absent), `the coaching cards do not render ${absent}`);
    }
    for (const point of [...report.strengths, ...report.gaps]) {
      assert(!point.text.includes("—"), "rendered advice has no em-dash");
      assert(!point.text.includes("Task") && !point.text.includes("Question"), "advice has no field or Question wording");
    }
    assert(report.courses.length > 0, "the fixture has recommended Next steps");
    for (const course of report.courses) {
      assert(text.includes(course.name), `the Next steps course ${course.name} renders`);
      assert(html.includes(`href="${course.href}"`), `the course links to ${course.href}`);
      assert(
        text.includes(`${course.category} · ${course.lengthMinutes} min`),
        `the Next steps meta prints the category and length for ${course.slug}`,
      );
    }
    assert(
      html.includes('href="/employee/course-library"'),
      "the Next steps footer links to the Course Library",
    );
  }

  console.log("Coaching cards cap both lists at three points while the model keeps every point");
  {
    const manyFields = JSON.stringify({
      fieldResults: [
        { key: "unsupported_claims", label: "Unsupported claims", dimension: "output", score: 100 },
        { key: "evidence_gaps", label: "Missing evidence quotes", dimension: "output", score: 100 },
        { key: "del_no_pii", label: "Contains no personal data", dimension: "output", score: 100 },
        { key: "del_requested_sections", label: "Delivers the requested structure", dimension: "output", score: 100 },
      ],
      promptFieldResults: [
        { key: "prompt_role", label: "Role", dimension: "prompt", score: 0 },
        { key: "prompt_task", label: "Task", dimension: "prompt", score: 0 },
        { key: "prompt_context", label: "Context", dimension: "prompt", score: 0 },
        { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 0 },
      ],
      dimensions: [
        { dimension: "token_efficiency", label: "Token Efficiency", score: 50, weight: 10, applicable: true, basis: "" },
      ],
    });
    const report = computeEmployeeAssessmentReport(
      buildReportInput({
        seeds: [
          openSeed({
            weightedTotal: 60,
            outputScore: 60,
            promptScore: 60,
            tokenScore: 50,
            resultJson: manyFields,
          }),
        ],
      }),
    );
    assert(report.strengths.length > 3, "the fixture has more than three strengths");
    assert(report.gaps.length > 3, "the fixture has more than three gaps");
    const html = renderToStaticMarkup(
      createElement(ReportBody, {
        report,
        presentation: attemptReportPresentation({
          scoringActions: actionLink("Refresh report", report.reportHref),
          incompleteActions: actionLink("Continue assessment", report.actions.continueAssessmentHref),
        }),
      }),
    );
    const text = textFromHtml(html);
    const lists = html.match(/<ul class="points">[\s\S]*?<\/ul>/g) ?? [];
    equal(lists.length, 2, "both coaching cards render a points list");
    for (const list of lists) {
      equal(
        (list.match(/<li>/g) ?? []).length,
        3,
        "each coaching card renders exactly three of its many points",
      );
    }
    for (const point of [...report.strengths.slice(0, 3), ...report.gaps.slice(0, 3)]) {
      assert(html.includes(point.text), `the capped card renders ${point.text}`);
    }
    for (const point of [...report.strengths.slice(3), ...report.gaps.slice(3)]) {
      assert(!html.includes(point.text), `the capped card hides ${point.text}`);
    }
    equal(report.strengths.length + report.gaps.length, 9, "the model still carries every feedback point");
    assert(text.includes("What to work on"), "the capped work card still renders its heading");
  }

  console.log("Preview Run context: the same cards, presentation notes and no rewrite shim");
  {
    const report = previewReportFor([mcqSeed(), openSeed()]);
    equal(report.state, "completed", "the preview fixture is completed");
    const presentation = previewPresentationFor(previewReportPresentation, report);
    const html = renderToStaticMarkup(createElement(ReportBody, { report, presentation }));
    const text = textFromHtml(html);

    equal(cardCount(html), 5, "the preview context renders the same five cards as the employee report");
    assert(html.includes('data-fit="grid"'), "the preview context uses the shared report grid");
    assert(html.includes('data-makeup="mixed"'), "the preview body carries its make-up");
    for (const copy of [
      "Your learner label",
      "What you did well",
      "Result breakdown",
      "What to work on",
      "Next steps",
      "Open Course Library",
      "This is the preview's own result. It is not an Attempt and does not change any employee's figure.",
    ]) {
      assert(text.includes(copy), `the preview completed body renders ${copy}`);
    }
    for (const removed of [
      "This Attempt's result",
      "This Preview Run's result",
      "Overall score",
      "Recommended courses",
    ]) {
      assert(!text.includes(removed), `the preview C Dossier body removes ${removed}`);
    }
    assert(!text.includes("—"), "the preview report body has no visible em-dash");
    assert(
      /aria-label="This Preview Run(?:&#x27;|')s overall score 90\.7 out of 100"/.test(html),
      "the preview score plate names the Preview Run subject",
    );
    assert(!text.includes("Attempts"), "a Preview Run renders no Attempts selector");

    // The report computation stays read-only: the model's notes still name an
    // Attempt, while the preview presentation supplies Preview Run wording
    // without rewriting a model string. (The empty Next steps/feedback fixture is
    // a weighted Attempt whose judge failed; answer-key-only reports now have the
    // foundation courses and no no-info notes.)
    const empty = previewReportFor([openSeed({ outcome: "failed" })]);
    equal(
      empty.notes.coursesEmpty,
      "No recommended next steps for this Attempt.",
      "the read-only model keeps its Attempt fallback wording",
    );
    equal(
      empty.notes.coursesEmptyNote,
      "Recommendations appear here when an Attempt identifies a gap that a course can help close.",
      "the read-only model keeps its Attempt fallback note wording",
    );
    assert(
      empty.notes.feedbackEmpty !== null &&
        empty.notes.feedbackEmpty.includes("no scored field outcomes, so there is no feedback."),
      "the read-only model keeps its Attempt feedback note",
    );
    const emptyText = textFromHtml(
      renderToStaticMarkup(
        createElement(ReportBody, {
          report: empty,
          presentation: previewPresentationFor(previewReportPresentation, empty),
        }),
      ),
    );
    assert(
      emptyText.includes("No recommended next steps for this Preview Run."),
      "the preview context supplies the Preview Run fallback title",
    );
    assert(
      emptyText.includes(
        "Recommendations appear here when a Preview Run identifies a gap that a course can help close.",
      ),
      "the preview context supplies the Preview Run fallback note",
    );
    assert(
      emptyText.includes("This Preview Run has no scored field outcomes, so there is no feedback."),
      "the preview context supplies the Preview Run empty-feedback note",
    );
    assert(
      !emptyText.includes("No recommended next steps for this Attempt."),
      "the preview body never prints Attempt fallback wording",
    );
    assert(
      !emptyText.includes("Recommendations appear here when an Attempt identifies"),
      "the preview body never prints the Attempt fallback note",
    );

    // The counted-as-zero note keeps its dynamic count in Preview Run wording.
    const failed = previewReportFor([mcqSeed(), openSeed({ outcome: "failed" })]);
    equal(failed.state, "completed", "a failed judge still completes the preview result under the 0-rule");
    assert(
      failed.notes.zero !== null && failed.notes.zero.includes("in this Attempt's result"),
      "the read-only model still words the zero note for an Attempt",
    );
    const failedText = textFromHtml(
      renderToStaticMarkup(
        createElement(ReportBody, {
          report: failed,
          presentation: previewPresentationFor(previewReportPresentation, failed),
        }),
      ),
    );
    assert(
      failedText.includes("Includes 1 Question that counted as 0 in this Preview Run's result."),
      "the preview context supplies the counted-as-zero note with its count",
    );
    assert(
      !failedText.includes("this Attempt's result"),
      "the preview body never prints Attempt note wording",
    );

    // The employee default wording is unchanged (weighted failed fixture).
    const employeeDefault = computeEmployeeAssessmentReport(
      buildReportInput({ seeds: [openSeed({ outcome: "failed" })] }),
    );
    equal(
      employeeDefault.notes.coursesEmpty,
      "No recommended next steps for this Attempt.",
      "the employee model keeps its Attempt fallback title",
    );
    equal(
      employeeDefault.notes.coursesEmptyNote,
      "Recommendations appear here when an Attempt identifies a gap that a course can help close.",
      "the employee model keeps its Attempt fallback note",
    );
  }

  console.log("preview page frame: shared Report body, preview chrome and Preview Run actions");
  {
    const completed = previewReportFor([mcqSeed(), openSeed()]);
    const completedHtml = previewFrameHtml(PreviewReport, completed);
    const completedText = textFromHtml(completedHtml);
    equal(cardCount(completedHtml), 5, "the preview frame renders the shared five-card body");
    assert(completedHtml.includes('data-fit="grid"'), "the preview frame has no second card implementation");
    for (const copy of [
      "Assessment report",
      "Preview Run — no Attempt recorded",
      "not an Attempt · Final Score not recorded",
      "What you did well",
      "Result breakdown",
      "What to work on",
      "Next steps",
      "Open Course Library",
      "Weighting",
      "Multiple choice 50% · Deliverable 23% · Prompting 23% · Token Efficiency 5%",
      "This is the preview's own result. It is not an Attempt and does not change any employee's figure.",
    ]) {
      assert(completedText.includes(copy), `the preview frame renders ${copy}`);
    }
    assert(
      /aria-label="This Preview Run(?:&#x27;|')s overall score 90\.7 out of 100"/.test(completedHtml),
      "the preview frame's score plate keeps the Preview Run subject wording",
    );
    assert(!completedText.includes("This Preview Run's result"), "the preview C Dossier has no result heading");
    assert(!completedText.includes("Recommended courses"), "the preview C Dossier has no Recommended courses card");
    assert(completedText.includes("Open builder"), "the preview frame offers Open builder");
    assert(completedHtml.includes('href="/admin/assessments/7"'), "Open builder links to the builder");
    assert(completedHtml.includes('href="/admin/assessments/7/preview"'), "Preview again links to the preview route");
    assert(completedHtml.includes('href="/admin/assessments"'), "Back to Assessments links to the list");
    assert(!completedText.includes("This Attempt's result"), "the preview frame never prints Attempt result wording");
    assert(!/\bAttempt 1 of \d+\b/.test(completedText), "the preview frame prints no Attempt number");
    assert(!/\bFinal Score \d/.test(completedText), "the preview frame prints no Final Score figure");

    const scoring = previewReportFor([mcqSeed(), openSeed({ outcome: "scoring" })]);
    equal(scoring.state, "scoring", "the preview scoring fixture is scoring");
    const scoringHtml = previewFrameHtml(PreviewReport, scoring);
    const scoringText = textFromHtml(scoringHtml);
    for (const copy of [
      "Scoring in progress",
      "The preview report is nearly ready",
      "Questions scored",
      "1 of 2",
      "Refresh this preview report after the judge result lands.",
    ]) {
      assert(scoringText.includes(copy), `the preview scoring card renders ${copy}`);
    }
    assert(scoringText.includes("Refresh report") && scoringText.includes("Open builder"), "the preview scoring card offers its actions");
    assert(scoringHtml.includes('href="/admin/assessments/7/preview?view=report"'), "Refresh report links to the preview report");
    assert(!scoringText.includes("Your Assessment report is nearly ready"), "the preview scoring card does not use employee copy");
    equal(cardCount(scoringHtml), 0, "the preview scoring state renders no result cards");

    const incomplete = previewReportFor([mcqSeed(), openSeed({ outcome: "unfinished" })]);
    equal(incomplete.state, "incomplete", "the preview incomplete fixture is incomplete");
    const incompleteHtml = previewFrameHtml(PreviewReport, incomplete);
    const incompleteText = textFromHtml(incompleteHtml);
    for (const copy of [
      "Preview not finished",
      "Questions finished",
      "1 of 2",
      "Continue this preview at the next unfinished Question.",
    ]) {
      assert(incompleteText.includes(copy), `the preview incomplete card renders ${copy}`);
    }
    assert(incompleteText.includes("Continue preview") && incompleteText.includes("Open builder"), "the preview incomplete card offers its actions");
    assert(
      incompleteHtml.includes('href="/admin/assessments/7/preview?question=single"'),
      "Continue preview links to the first unfinished Question",
    );
    assert(!incompleteText.includes("This result isn't ready yet"), "the preview incomplete card does not use employee copy");
    equal(cardCount(incompleteHtml), 0, "the preview incomplete state renders no result cards");
  }

  console.log("employee page frame: shared Report body plus employee chrome and actions");
  {
    const completed = completedMixedReport();
    const completedHtml = renderToStaticMarkup(
      createElement(AssessmentResult, { identity: EMPLOYEE_IDENTITY, report: completed }),
    );
    const completedText = textFromHtml(completedHtml);
    equal(cardCount(completedHtml), 5, "the employee frame renders the shared five-card body");
    assert(completedHtml.includes('data-fit="wrap"'), "the employee frame keeps the fit wrapper");
    for (const copy of [
      "Assessment report",
      completed.identityLine,
      completed.contextLine,
      "Back to home",
      "Return to Assessments",
      "Highest score",
      "Next steps",
      "Your learner label",
    ]) {
      assert(completedText.includes(copy), `the employee frame renders ${copy}`);
    }
    assert(!completedText.includes("This Attempt's result"), "the employee C Dossier has no result heading");
    assert(!completedText.includes("Attempt context"), "the employee rail has no Attempt context footer");
    assert(!completedText.includes("Recommended courses"), "the employee C Dossier has no Recommended courses card");
    assert(
      completedHtml.includes('href="/employee"') &&
        completedHtml.includes('href="/employee/assessments?tab=completed"'),
      "the employee frame renders its two actions",
    );
    assert(!completedText.includes("Preview Run"), "the employee frame never prints preview wording");
    assert(!completedText.includes("preview's own result"), "the employee report omits the preview caveat");

    const incomplete = incompleteReport();
    const incompleteHtml = renderToStaticMarkup(
      createElement(AssessmentResult, { identity: EMPLOYEE_IDENTITY, report: incomplete }),
    );
    const incompleteText = textFromHtml(incompleteHtml);
    for (const copy of [
      "Assessment report",
      "Assessment not finished",
      "This result isn't ready yet",
      "Continue assessment",
    ]) {
      assert(incompleteText.includes(copy), `the employee incomplete frame renders ${copy}`);
    }
    assert(
      incompleteHtml.includes('href="/employee/assessments/7"'),
      "Continue assessment links to the Attempt entry",
    );
    equal(cardCount(incompleteHtml), 0, "the employee incomplete state renders no result cards");
    assert(!incompleteText.includes("This Attempt's result"), "the incomplete report shows no result card");
    assert(!incompleteHtml.includes('aria-label="Attempts"'), "the incomplete report shows no Attempts selector");

    const scoring = scoringReport();
    const scoringHtml = renderToStaticMarkup(
      createElement(AssessmentResult, { identity: EMPLOYEE_IDENTITY, report: scoring }),
    );
    const scoringText = textFromHtml(scoringHtml);
    for (const copy of [
      "Scoring in progress",
      "Your Assessment report is nearly ready",
      "Questions scored",
      "1 of 2",
      "Refresh report",
      "Return to Assessments",
      "Back to home",
    ]) {
      assert(scoringText.includes(copy), `the employee scoring card renders ${copy}`);
    }
    assert(scoringHtml.includes('href="/employee/assessments?tab=scoring"'), "the scoring card returns to the scoring tab");
    equal(cardCount(scoringHtml), 0, "the employee scoring state renders no result cards");
  }

  console.log("Answer-key-only reports (MCQ, Ordering and mixed) and mixed Ordering reports");
  {
    const presentationFor = (report: AssessmentReportModel) =>
      attemptReportPresentation({
        scoringActions: actionLink("Refresh report", report.reportHref),
        incompleteActions: actionLink("Continue assessment", report.actions.continueAssessmentHref),
      });
    const foundationNextSteps = [
      {
        slug: "prompting-foundations",
        title: "Prompting Foundations: Role, Task and Context",
        meta: "Foundational AI Skills · 25 min",
      },
      {
        slug: "structuring-ai-output",
        title: "Structuring AI Output: Formats and Sections",
        meta: "Foundational AI Skills · 20 min",
      },
      {
        slug: "defining-your-audience",
        title: "Defining Your Audience in AI Prompts",
        meta: "Foundational AI Skills · 20 min",
      },
    ];
    const assertAnswerKeyBody = (
      html: string,
      label: string,
      expectedLabelName: string,
      options: { previewFrame?: boolean } = {},
    ) => {
      const text = textFromHtml(html);
      equal(cardCount(html), 1, `${label}: the answer-key report renders one card`);
      assert(html.includes('data-fit="grid"'), `${label}: the answer-key report uses the shared fit grid`);
      assert(html.includes('data-makeup="answer-key"'), `${label}: the answer-key report carries the answer-key makeup`);
      assert(text.includes("Overall score"), `${label}: labels the score wheel`);
      assert(text.includes("Your learner label"), `${label}: labels the learner label`);
      assert(
        new RegExp(`class="labelName">${expectedLabelName}<`).test(html),
        `${label}: the active learner label is ${expectedLabelName}`,
      );
      for (const band of LEARNER_LABEL_BANDS) {
        assert(text.includes(band.name), `${label}: names ${band.name}`);
        assert(text.includes(band.range), `${label}: prints the ${band.name} range`);
        assert(text.includes(band.copy), `${label}: prints the ${band.name} definition`);
      }
      assert(html.includes('aria-current="true"'), `${label}: highlights the current learner label band`);
      assert(text.includes("Next steps"), `${label}: renders Next steps`);
      for (const course of foundationNextSteps) {
        assert(text.includes(course.title), `${label}: renders ${course.title}`);
        assert(text.includes(course.meta), `${label}: prints ${course.meta}`);
        assert(
          html.includes(`href="/employee/course-library#${course.slug}"`),
          `${label}: links ${course.slug} to its Course Library row`,
        );
        assert(html.includes(`data-course-slug="${course.slug}"`), `${label}: tags ${course.slug} as a Next step`);
      }
      assert(text.includes("Open Course Library"), `${label}: keeps the Course Library footer`);
      for (const removed of [
        "No learner label for this Assessment",
        "Answer-key-only Assessment",
        "The score is the answer-key share",
        "Result breakdown",
        "What you did well",
        "What to work on",
        "No recommended next steps for this Attempt.",
        "Choosing the Right Prompt: Evidence over Folklore",
        "This Attempt's result",
        "Recommended courses",
        "Attempt context",
        "Token Efficiency",
        "counted as 0",
        "Feedback is based on",
      ]) {
        assert(!text.includes(removed), `${label}: renders no ${removed}`);
      }
      if (!options.previewFrame) {
        assert(!text.includes("—"), `${label}: has no visible em-dash`);
      }
      return text;
    };

    // Perfect MCQ-only with no peers: label Fluent, the honest peer fallback and
    // the three foundation courses (never the answer-key concept course).
    const perfect = computeEmployeeAssessmentReport(
      buildReportInput({ seeds: [mcqSeed({ weightedTotal: 100 })], weights: null }),
    );
    equal(perfect.state, "completed", "the perfect MCQ fixture is completed");
    equal(perfect.makeup, "answer-key", "the perfect answer-key fixture is Multiple choice only");
    const perfectHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: perfect, presentation: presentationFor(perfect) }),
    );
    const perfectText = assertAnswerKeyBody(perfectHtml, "MCQ-only 100", "Fluent");
    assert(
      perfectText.includes(
        "No peer attempts yet. The peer average and percentile appear once another employee has submitted this Assessment.",
      ),
      "the MCQ-only body shows the honest no-peers-yet comparison below the wheel",
    );

    // Below-full MCQ-only: still every foundation course; the label follows the score.
    const below = computeEmployeeAssessmentReport(
      buildReportInput({ seeds: [mcqSeed({ weightedTotal: 0, outputScore: 0 })], weights: null }),
    );
    const belowHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: below, presentation: presentationFor(below) }),
    );
    assertAnswerKeyBody(belowHtml, "MCQ-only 0", "Foundational");

    // MCQ-only with peers: the populated peer average and percentile render inside
    // the score panel, using the shared comparison wording.
    const nullDimensions = {
      multipleChoice: null,
      ordering: null,
      output: null,
      prompt: null,
      token_efficiency: null,
    };
    const withPeers = computeEmployeeAssessmentReport(
      buildReportInput({
        seeds: [mcqSeed({ weightedTotal: 66.7 })],
        weights: null,
        cohort: [peer(801, 71, 50, nullDimensions), peer(802, 72, 70, nullDimensions)],
      }),
    );
    const withPeersHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: withPeers, presentation: presentationFor(withPeers) }),
    );
    const withPeersText = assertAnswerKeyBody(withPeersHtml, "MCQ-only with peers", "Practicing");
    for (const copy of [
      "Peer average",
      "60.0",
      "from 2 employees",
      "You scored higher than 50% of employees who completed this Assessment.",
    ]) {
      assert(withPeersText.includes(copy), `the MCQ-only body with peers renders ${copy}`);
    }
    assert(!withPeersText.includes("No peer attempts yet."), "the populated comparison renders no fallback");

    // Ordering-only uses the same answer-key report format.
    const orderingOnly = computeEmployeeAssessmentReport(
      buildReportInput({ seeds: [orderingSeed({ weightedTotal: 0, outputScore: 0 })], weights: null }),
    );
    equal(orderingOnly.makeup, "answer-key", "an Ordering-only Attempt has answer-key makeup");
    equal(orderingOnly.composition.ordering, 1, "the composition counts Ordering");
    equal(orderingOnly.composition.multipleChoice, 0, "Ordering is not counted as Multiple choice");
    const orderingHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: orderingOnly, presentation: presentationFor(orderingOnly) }),
    );
    assertAnswerKeyBody(orderingHtml, "Ordering-only", "Foundational");
    const orderingEmployeeHtml = renderToStaticMarkup(
      createElement(AssessmentResult, { identity: EMPLOYEE_IDENTITY, report: orderingOnly }),
    );
    assert(orderingEmployeeHtml.includes("Ordering: 1"), "the employee report meta shows the Ordering composition count");
    assert(orderingEmployeeHtml.includes("Multiple choice: 0"), "the employee report meta still shows the Multiple choice count");

    // Mixed answer-key-only (Multiple choice + Ordering) uses the same format.
    const mixedAnswerKeyOnly = computeEmployeeAssessmentReport(
      buildReportInput({
        seeds: [mcqSeed(), orderingSeed({ weightedTotal: 0, outputScore: 0 })],
        weights: null,
      }),
    );
    equal(mixedAnswerKeyOnly.makeup, "answer-key", "Multiple choice plus Ordering is answer-key-only makeup");
    equal(mixedAnswerKeyOnly.composition.ordering, 1, "the mixed answer-key-only composition counts Ordering");
    const mixedAnswerKeyHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: mixedAnswerKeyOnly, presentation: presentationFor(mixedAnswerKeyOnly) }),
    );
    assertAnswerKeyBody(mixedAnswerKeyHtml, "Multiple choice plus Ordering", "Emerging");

    // No foundation courses: the answer-key layout still renders the heading and
    // never a "No recommended next steps" fallback or explanatory note.
    const noFoundation = computeEmployeeAssessmentReport(
      buildReportInput({ seeds: [mcqSeed()], weights: null }),
      { taxonomy: { ...CLASSIFICATION_TAXONOMY, courses: [] } },
    );
    const noFoundationHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: noFoundation, presentation: presentationFor(noFoundation) }),
    );
    const noFoundationText = textFromHtml(noFoundationHtml);
    assert(noFoundationText.includes("Next steps"), "the no-foundation answer-key body keeps the Next steps heading");
    assert(!noFoundationHtml.includes('class="nextEmpty"'), "the no-foundation answer-key body renders no fallback block");
    assert(
      !noFoundationText.includes("No recommended next steps for this Attempt."),
      "the no-foundation answer-key body renders no Next steps fallback title",
    );
    assert(
      !noFoundationText.includes("Recommendations appear here"),
      "the no-foundation answer-key body renders no Next steps fallback note",
    );

    // Preview Run: the same answer-key report body, with Preview Run wording, the
    // preview caveat and no Attempts selector.
    const orderingPreview = previewReportFor([orderingSeed({ weightedTotal: 0, outputScore: 0 })]);
    equal(orderingPreview.makeup, "answer-key", "the Ordering-only Preview report is answer-key makeup");
    const orderingPreviewHtml = previewFrameHtml(PreviewReport, orderingPreview);
    const orderingPreviewText = assertAnswerKeyBody(
      orderingPreviewHtml,
      "Ordering-only preview",
      "Foundational",
      { previewFrame: true },
    );
    assert(orderingPreviewText.includes("Ordering: 1"), "the preview report meta shows the Ordering composition count");
    assert(
      orderingPreviewText.includes(
        "This is the preview's own result. It is not an Attempt and does not change any employee's figure.",
      ),
      "the preview answer-key body keeps the preview learner-label caveat",
    );
    assert(
      /aria-label="This Preview Run(?:&#x27;|')s overall score 0\.0 out of 100"/.test(orderingPreviewHtml),
      "the preview answer-key score plate names the Preview Run subject",
    );
    assert(!orderingPreviewHtml.includes('aria-label="Attempts"'), "a Preview Run renders no Attempts selector");

    // Mixed weighted + Ordering: the Ordering row, weight and answer-key course render.
    const mixedOrdering = computeEmployeeAssessmentReport(
      buildReportInput({
        seeds: [orderingSeed({ weightedTotal: 0, outputScore: 0 }), openSeed()],
      }),
    );
    equal(mixedOrdering.makeup, "mixed", "Ordering plus a weighted Question is mixed makeup");
    const mixedOrderingHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: mixedOrdering, presentation: presentationFor(mixedOrdering) }),
    );
    const mixedOrderingText = textFromHtml(mixedOrderingHtml);
    assert(mixedOrderingHtml.includes('data-makeup="mixed"'), "the mixed Ordering report carries the mixed makeup");
    assert(mixedOrderingText.includes("Ordering"), "the mixed report breakdown shows the Ordering row");
    assert(mixedOrderingText.includes("Weight 50%"), "the Ordering row shows its whole-percent weight");
    assert(
      mixedOrderingText.includes("Choosing the Right Prompt: Evidence over Folklore"),
      "a below-full Ordering Question in a mixed Attempt offers the answer-key concept course",
    );
    assert(!mixedOrderingText.includes("Answer-key-only Assessment"), "a mixed Attempt does not use answer-key-only breakdown copy");

    const mixedOrderingEmployeeHtml = renderToStaticMarkup(
      createElement(AssessmentResult, { identity: EMPLOYEE_IDENTITY, report: mixedOrdering }),
    );
    assert(mixedOrderingEmployeeHtml.includes("Ordering: 1"), "the mixed employee report meta shows the Ordering count");
    const mixedOrderingPreview = previewReportFor([
      orderingSeed({ weightedTotal: 0, outputScore: 0 }),
      openSeed(),
    ]);
    assert(
      previewFrameHtml(PreviewReport, mixedOrderingPreview).includes("Ordering: 1"),
      "the mixed preview report meta shows the Ordering count",
    );
    const mixedOrderingPreviewText = textFromHtml(previewFrameHtml(PreviewReport, mixedOrderingPreview));
    assert(
      mixedOrderingPreviewText.includes(
        "Weighting Ordering 50% · Deliverable 23% · Prompting 23% · Token Efficiency 5%",
      ),
      "the mixed preview report's weighting line names Ordering with the question shares",
    );

    // A four-type mixed Attempt (Multiple choice + Ordering + Single prompt +
    // Conversation) renders both answer-key rows beside the three weighted rows.
    const fourType = computeEmployeeAssessmentReport(
      buildReportInput({
        seeds: [
          mcqSeed(),
          orderingSeed({ weightedTotal: 0, outputScore: 0 }),
          openSeed(),
          conversationSeed(),
        ],
      }),
    );
    equal(fourType.makeup, "mixed", "the four-type report is mixed makeup");
    equal(fourType.composition.total, 4, "the four-type composition counts every Question");
    const fourTypeHtml = renderToStaticMarkup(
      createElement(ReportBody, { report: fourType, presentation: presentationFor(fourType) }),
    );
    const fourTypeText = textFromHtml(fourTypeHtml);
    assert(fourTypeHtml.includes('data-makeup="mixed"'), "the four-type report carries the mixed makeup");
    for (const row of ["Multiple choice", "Ordering", "Deliverable", "Prompting", "Token Efficiency"]) {
      assert(fourTypeText.includes(row), `the four-type breakdown shows the ${row} row`);
    }
    equal(
      (fourTypeText.match(/Weight 25%/g) ?? []).length,
      2,
      "the Multiple choice and Ordering rows each carry their 25% share",
    );
    assert(!fourTypeText.includes("Answer-key-only Assessment"), "the four-type report is not answer-key-only");
    const fourTypeEmployeeHtml = renderToStaticMarkup(
      createElement(AssessmentResult, { identity: EMPLOYEE_IDENTITY, report: fourType }),
    );
    assert(fourTypeEmployeeHtml.includes("Ordering: 1"), "the four-type employee meta counts Ordering");
    assert(fourTypeEmployeeHtml.includes("Multiple choice: 1"), "the four-type employee meta counts Multiple choice");
  }

  console.log("Zero-weight dimensions: no breakdown row, gap or course in the rendered body");
  {
    const weights: DimensionWeights = { output: 50, prompt: 50, token_efficiency: 0 };
    const zeroWeightResultJson = JSON.stringify({
      fieldResults: [
        { key: "del_no_invented_claims", label: "No invented claims", dimension: "output", score: 0 },
      ],
      promptFieldResults: [
        { key: "prompt_role", label: "Role", dimension: "prompt", score: 0 },
        { key: "conv_audience_defined", label: "Audience Defined", dimension: "prompt", score: 0 },
      ],
      dimensions: [
        { dimension: "token_efficiency", label: "Token Efficiency", score: 0, weight: 0, applicable: true, basis: "" },
      ],
    });
    const report = computeEmployeeAssessmentReport(
      buildReportInput({
        seeds: [
          openSeed({
            weightedTotal: 70,
            outputScore: 70,
            promptScore: 70,
            tokenScore: 0,
            resultJson: zeroWeightResultJson,
          }),
        ],
        weights,
      }),
    );
    equal(
      report.dimensions.map((dimension) => dimension.key).join(","),
      "output,prompt",
      "the model carries only the two non-zero dimensions",
    );
    const html = renderToStaticMarkup(
      createElement(ReportBody, {
        report,
        presentation: attemptReportPresentation({
          scoringActions: actionLink("Refresh report", report.reportHref),
          incompleteActions: actionLink("Continue assessment", report.actions.continueAssessmentHref),
        }),
      }),
    );
    const text = textFromHtml(html);
    assert(text.includes("Deliverable"), "the Deliverable row renders");
    assert(text.includes("Prompting"), "the Prompting row renders");
    assert(!text.includes("Token Efficiency"), "no weight-0 Token Efficiency row, gap or course renders");
    assert(!text.includes("Weight 0%"), "no 0% weight row renders");
    assert(text.includes("Weight 50%"), "the 50% weights render");
    assert(text.includes("Keep your prompts concise and efficient.") === false, "no token gap renders");
    equal((html.match(/data-course-slug=/g) ?? []).length, 3, "three Next steps render from the active gaps");
    assert(html.includes('data-course-slug="defining-your-audience"'), "Defining Your Audience is a Next step");
    assert(!html.includes('data-course-slug="token-efficiency"'), "no Token Efficiency course renders");
    assert(text.includes("Foundational AI Skills · 20 min"), "Next steps meta prints the catalogue category and length");
    assert(!text.includes("—"), "the zero-weight report body has no visible em-dash");
  }

  console.log("Answer-key-only not-applicable state renders the same panel in both contexts");
  {
    const employee = computeEmployeeAssessmentReport(
      buildReportInput({ seeds: [mcqSeed({ outcome: "scoring" })], weights: null }),
    );
    equal(employee.state, "scoring", "the employee fixture is scoring");
    equal(employee.makeup, "answer-key", "the employee fixture is Multiple choice only");
    const employeeHtml = renderToStaticMarkup(
      createElement(ReportBody, {
        report: employee,
        presentation: attemptReportPresentation({
          scoringActions: actionLink("Refresh report", employee.reportHref),
          incompleteActions: actionLink("Continue assessment", employee.actions.continueAssessmentHref),
        }),
      }),
    );
    const preview = previewReportFor([mcqSeed({ outcome: "scoring" })]);
    equal(preview.state, "scoring", "the preview fixture is scoring");
    equal(preview.makeup, "answer-key", "the preview fixture is Multiple choice only");
    const previewHtml = renderToStaticMarkup(
      createElement(ReportBody, {
        report: preview,
        presentation: previewPresentationFor(previewReportPresentation, preview),
      }),
    );
    for (const [label, html] of [
      ["employee", employeeHtml],
      ["preview", previewHtml],
    ] as const) {
      const text = textFromHtml(html);
      assert(text.includes("Answer-key Questions have no judging step"), `${label} renders the shared not-applicable panel`);
      assert(text.includes("Not applicable to an answer-key Assessment"), `${label} names the honest no-judge state`);
      assert(!text.includes("Questions scored"), `${label} does not fabricate a scoring wait`);
      equal(cardCount(html), 0, `${label} renders no result cards`);
      assert(html.includes('data-fit="panel"'), `${label} renders the shared state panel`);
    }
  }

  console.log("preview frame: no copied report-card CSS and no note rewrite shim");
  {
    const read = (relative: string): string =>
      fs.readFileSync(path.join(process.cwd(), relative), "utf8");
    const previewCss = read("src/components/assessment-preview/PreviewReport.module.css");
    const bodyCss = read("src/components/assessment-report/ReportBody.module.css");
    const previewFrame = read("src/components/assessment-preview/PreviewReport.tsx");
    for (const selector of [".repCard", ".repGrid", ".statePanel", ".overallCard", ".card", ".grid", ".panel"]) {
      assert(
        !previewCss.includes(selector),
        `the preview frame CSS does not copy the ${selector} report-card selector`,
      );
    }
    assert(previewCss.includes("--rep-dh: 1"), "the preview frame sets the shared body scale");
    for (const selector of [".repCard", ".repGrid", ".statePanel"]) {
      assert(bodyCss.includes(selector), `the shared Report body owns ${selector}`);
    }
    assert(
      !previewFrame.includes("previewNote") && !previewFrame.includes(".replaceAll("),
      "the preview frame keeps no note rewrite shim",
    );
    assert(previewFrame.includes("ReportBody"), "the preview frame renders the shared Report body");
  }
});
