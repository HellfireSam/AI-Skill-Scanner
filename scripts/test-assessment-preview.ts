/**
 * Admin Assessment preview model (#346, T-20261214-007).
 *
 * Pure unit coverage, no database/browser:
 * - the preview gate is material-valid only (Ready never gates an admin
 *   preview; the first blocker's reason is word for word, empty Assessments
 *   block);
 * - the in-memory preview report input maps Preview Sessions (origin preview,
 *   no attempts row) from their stored `resultJson`/judge state through the same
 *   equal-question@1 aggregation and `computeEmployeeAssessmentReport`;
 * - the preview report has no cohort / peers / percentiles, no Final Score and
 *   no Attempt context, and never fabricates figures while scoring or
 *   incomplete;
 * - a mixed preview computes the real score, dimensions, learner label,
 *   strengths/gaps and courses with Course Library anchors;
 * - a never-published Draft builds its snapshot from the saved Assessment.
 *
 * Run with: npm run test:assessment-preview
 */

import {
  PREVIEW_NO_QUESTIONS_REASON,
  buildPreviewReportInput,
  draftPreviewSnapshot,
  evaluateAssessmentPreviewGate,
  firstUnfinishedPreviewQuestionKey,
  previewTimeLimitLabel,
  type AssessmentPreviewQuestionState,
  type PreviewSessionRecord,
} from "../src/lib/assessment-preview";
import { computeEmployeeAssessmentReport } from "../src/lib/employee-assessment-report";
import { courseLibraryHref } from "../src/lib/classification-taxonomy";
import type {
  AssessmentQuestionSummary,
  AssessmentRecord,
  AssessmentVersionSnapshot,
  AttemptPolicy,
  DimensionWeights,
  QuestionType,
} from "../src/lib/types";
import { assert, equal, suite } from "../tests/harness/index";

const BASE = "2026-12-14T10:00:00.000Z";
const WEIGHTS: DimensionWeights = { output: 45, prompt: 45, token_efficiency: 10 };
const POLICY: AttemptPolicy = { maxAttempts: 2, unlimitedAttempts: false, attemptAggregation: "highest" };

function question(
  id: number,
  key: string,
  type: QuestionType,
  sortOrder: number,
): AssessmentQuestionSummary {
  return {
    questionId: id,
    key,
    title: `Question ${id}`,
    type,
    sortOrder,
    functionSlug: "business",
    functionName: "Business",
  };
}

function snapshotOf(questions: AssessmentQuestionSummary[]): AssessmentVersionSnapshot {
  return {
    name: "Preview foundations",
    description: "Preview report test.",
    type: "Foundational AI Skills",
    weights: WEIGHTS,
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

function session(
  id: number,
  questionId: number,
  overrides: Partial<PreviewSessionRecord> = {},
): PreviewSessionRecord {
  return {
    id,
    questionId,
    status: "finished",
    startedAt: BASE,
    endedAt: "2026-12-14T10:05:00.000Z",
    judgeStatus: "completed",
    judgeError: null,
    resultJson: null,
    ...overrides,
  };
}

function openEndedResult(overrides: { weightedTotal: number; output?: number; prompt?: number; token?: number }) {
  return JSON.stringify({
    questionKey: "open",
    questionTitle: "open",
    type: "open_ended",
    prompt: "A prompt",
    agentOutput: "Output",
    model: "deepseek-flash",
    tokens: null,
    agentDurationMs: null,
    judgeDurationMs: null,
    timeSpentMs: 1000,
    timeLimitSeconds: 1800,
    dimensions: [
      { dimension: "output", label: "Deliverable", score: overrides.output ?? 40, weight: 45, applicable: true, basis: "x" },
      { dimension: "prompt", label: "Prompting", score: overrides.prompt ?? 90, weight: 45, applicable: true, basis: "x" },
      {
        dimension: "token_efficiency",
        label: "Token Efficiency",
        score: overrides.token ?? 50,
        weight: 10,
        applicable: true,
        basis: "x",
      },
    ],
    weightedTotal: overrides.weightedTotal,
    fieldResults: [
      { key: "del_no_invented_claims", label: "No invented claims", dimension: "output", score: 40 },
      { key: "prompt_task", label: "Task", dimension: "prompt", score: 90 },
    ],
    promptFieldResults: [],
    mc: null,
    warnings: [],
    preview: true,
    evaluatedAt: "2026-12-14T10:05:00.000Z",
  });
}

function mcqResult(weightedTotal: number) {
  return JSON.stringify({
    questionKey: "mcq",
    questionTitle: "mcq",
    type: "multiple_choice",
    prompt: null,
    agentOutput: null,
    model: null,
    tokens: null,
    agentDurationMs: null,
    judgeDurationMs: null,
    timeSpentMs: 1000,
    timeLimitSeconds: 1800,
    dimensions: [],
    weightedTotal,
    fieldResults: [],
    promptFieldResults: [],
    mc: null,
    warnings: [],
    preview: true,
    evaluatedAt: "2026-12-14T10:05:00.000Z",
  });
}

function state(overrides: Partial<AssessmentPreviewQuestionState> = {}): AssessmentPreviewQuestionState {
  return {
    questionId: 1,
    questionKey: "q-one",
    title: "First Question",
    type: "open_ended",
    sortOrder: 0,
    materialValid: true,
    materialReason: "Open-Ended configuration gate passed.",
    ...overrides,
  };
}

suite("assessment-preview", async () => {
  console.log("preview gate is material-valid, not Ready");
  {
    const open = evaluateAssessmentPreviewGate({
      source: "draft",
      versionId: null,
      versionNumber: null,
      questions: [
        state(),
        state({
          questionId: 2,
          questionKey: "q-two",
          title: "Second Question",
          sortOrder: 1,
          type: "multiple_choice",
          materialValid: true,
          materialReason: "Ready — deterministic answer key.",
        }),
      ],
    });
    equal(open.ok, true, "material-valid Questions open the preview");
    equal(open.reason, "", "an open gate has no reason");
    equal(open.blockers.length, 0, "an open gate has no blockers");
    equal(open.questions.length, 2, "the gate keeps every Question in delivery order");

    // A Question with stale/absent Validation is still material-valid: the gate
    // never consults Ready.
    const notReady = evaluateAssessmentPreviewGate({
      source: "draft",
      versionId: null,
      versionNumber: null,
      questions: [state({ materialValid: true, materialReason: "Open-Ended configuration gate passed." })],
    });
    equal(notReady.ok, true, "a material-valid, not-ready Question still previews");

    const blocked = evaluateAssessmentPreviewGate({
      source: "published",
      versionId: 9,
      versionNumber: 2,
      questions: [
        state(),
        state({
          questionId: 2,
          questionKey: "q-two",
          title: "Broken Question",
          sortOrder: 1,
          materialValid: false,
          materialReason: "No Reference Answer — at least one Test Case needs one before the Question can be validated.",
        }),
        state({
          questionId: 3,
          questionKey: "q-three",
          title: "Another broken Question",
          sortOrder: 2,
          materialValid: false,
          materialReason: "No output rubric fields configured.",
        }),
      ],
    });
    equal(blocked.ok, false, "any material-invalid Question blocks the Assessment preview");
    equal(
      blocked.reason,
      "No Reference Answer — at least one Test Case needs one before the Question can be validated.",
      "the first blocker's reason is carried word for word",
    );
    equal(blocked.blockers.length, 2, "every blocker is reported");
    equal(blocked.source, "published", "the gate keeps the version source");
    equal(blocked.versionNumber, 2, "the gate keeps the version number");

    const empty = evaluateAssessmentPreviewGate({
      source: "draft",
      versionId: null,
      versionNumber: null,
      questions: [],
    });
    equal(empty.ok, false, "an empty Assessment cannot preview");
    equal(empty.reason, PREVIEW_NO_QUESTIONS_REASON, "an empty Assessment says why");
  }

  console.log("mixed preview report computes the real result in memory");
  {
    const questions = [question(1, "mcq-one", "multiple_choice", 0), question(2, "open-one", "open_ended", 1)];
    const snapshot = snapshotOf(questions);
    const sessions = [
      session(10, 1, { resultJson: mcqResult(100) }),
      session(11, 2, { resultJson: openEndedResult({ weightedTotal: 78.2, output: 40, prompt: 90, token: 50 }) }),
    ];
    const built = buildPreviewReportInput({
      organizationId: 1,
      assessmentId: 7,
      version: { id: 3, version: 2 },
      snapshot,
      sessions,
      now: "2026-12-14T10:10:00.000Z",
    });
    equal(built.incomplete, false, "all Questions have a terminal Preview Session");
    equal(built.input.result.resultState, "completed", "the Preview Runs are complete");
    equal(built.input.attempt.status, "submitted", "the synthetic Attempt is only in memory");
    equal(built.input.attempt.id < 0, true, "the synthetic Attempt id cannot collide with a stored row");
    equal(built.input.attempt.employeeId, -1, "the synthetic employee is not a real employee");
    equal(built.input.finalScore, null, "no Final Score is computed for a preview");
    equal(built.input.cohort.length, 0, "Preview Runs never enter the peer cohort");
    equal(built.input.attemptScores.length, 0, "preview history has no Attempt list");
    equal(built.input.reportHref, "/admin/assessments/7/preview?view=report", "the preview report href");

    equal(built.input.result.score, 89.1, "the preview input carries the canonical result score");
    equal(
      built.input.result.dimensions.find((dimension) => dimension.key === "output")?.score,
      40,
      "the preview input carries the canonical dimensions",
    );
    const report = computeEmployeeAssessmentReport(built.input);
    equal(report.state, "completed", "the preview report is completed");
    equal(report.attemptScore, 89.1, "equal-question@1 across the two Questions");
    equal(
      report.dimensions.find((dimension) => dimension.key === "output")?.score,
      built.input.result.dimensions.find((dimension) => dimension.key === "output")?.score,
      "the preview report renders the canonical dimension score",
    );
    equal(report.makeup, "mixed", "MCQ + weighted is mixed");
    equal(report.composition.multipleChoice, 1, "one Multiple choice Question");
    equal(report.composition.singlePrompt, 1, "one Single prompt Question");
    assert(report.dimensions.some((d) => d.key === "multiple_choice" && d.score === 100), "MCQ dimension");
    assert(report.dimensions.some((d) => d.key === "output" && d.score === 40), "Deliverable dimension");
    assert(report.dimensions.some((d) => d.key === "prompt" && d.score === 90), "Prompting dimension");
    assert(report.dimensions.some((d) => d.key === "token_efficiency" && d.score === 50), "Token Efficiency dimension");
    equal(report.learnerLabel?.name, "Fluent", "89.1 falls in the Fluent band");
    equal(report.learnerLabel?.level, "4 of 4", "Fluent is the top band");
    equal(report.learnerLabel?.nextLabel, null, "Fluent has no next band");
    assert(report.strengths.length === 0, "no field met in full, so no invented strength");
    assert(
      report.gaps.some(
        (point) =>
          point.keys.includes("del_no_invented_claims") &&
          point.behaviour === "Evidence discipline" &&
          point.text === "Tell the AI not to invent facts.",
      ),
      "the Evidence discipline field is a gap with general advice",
    );
    assert(
      report.gaps.some(
        (point) =>
          point.keys.includes("prompt_task") &&
          point.behaviour === "Prompt structure" &&
          point.text === "State the task clearly in your prompts.",
      ),
      "the Prompt structure field is a gap with general advice",
    );
    assert(report.gaps.some((point) => point.keys.includes("token_efficiency") && point.text === "Keep your prompts concise and efficient."), "token gap rollup");
    equal(
      report.gaps.find((point) => point.keys.includes("prompt_task"))?.text,
      "State the task clearly in your prompts.",
      "a field without stored commentary still receives general advice",
    );
    for (const point of report.gaps) {
      assert(!point.text.includes("Not met in full.") && !point.text.includes("—"), "preview advice is general and has no em-dash");
    }
    assert(report.courses.length > 0 && report.courses.length <= 3, "up to three Next steps courses");
    assert(
      report.courses.every((course) => course.href === courseLibraryHref(course.slug)),
      "courses link to their Course Library rows",
    );
    assert(
      report.courses.every(
        (course) => course.category !== undefined && course.category.length > 0 && course.lengthMinutes > 0,
      ),
      "Next steps carry the catalogue category and length for the meta line",
    );
    assert(
      !("conversation" in report.notes),
      "the conversation caveat is removed from the preview report notes",
    );
    equal(report.comparison?.peerCount, 0, "the preview cohort is empty");
    equal(report.comparison?.averageAvailable, false, "no peer average without peers");
    equal(report.finalScore, null, "no Final Score figure");
    equal(report.finalScoreContext.attemptsUsed, 0, "no Attempt count");
  }

  console.log("scoring, incomplete and scored-zero Preview Runs stay honest");
  {
    const questions = [question(1, "mcq-one", "multiple_choice", 0), question(2, "open-one", "open_ended", 1)];
    const snapshot = snapshotOf(questions);

    const scoring = buildPreviewReportInput({
      organizationId: 1,
      assessmentId: 7,
      version: null,
      snapshot,
      sessions: [
        session(10, 1, { resultJson: mcqResult(100) }),
        session(11, 2, { status: "finished", judgeStatus: "pending", resultJson: null }),
      ],
    });
    equal(scoring.incomplete, false, "a pending judge is not an unfinished preview");
    equal(scoring.input.result.resultState, "scoring", "a pending judge keeps the preview in scoring");
    equal(scoring.input.result.score, null, "the canonical scoring result fabricates no score");
    equal(scoring.input.result.dimensions.length, 0, "the canonical scoring result fabricates no dimensions");
    const scoringReport = computeEmployeeAssessmentReport(scoring.input);
    equal(scoringReport.state, "scoring", "the report renders scoring");
    equal(scoringReport.attemptScore, null, "no figure while scoring");

    const incomplete = buildPreviewReportInput({
      organizationId: 1,
      assessmentId: 7,
      version: null,
      snapshot,
      sessions: [session(10, 1, { resultJson: mcqResult(100) })],
    });
    equal(incomplete.incomplete, true, "a missing Preview Run leaves the preview unfinished");
    equal(incomplete.input.result.resultState, "in_progress", "an unfinished preview is in progress");
    equal(incomplete.input.result.score, null, "the canonical incomplete result fabricates no score");
    equal(incomplete.input.result.zeroFlag, false, "an unfinished preview does not apply the 0-rule");
    equal(incomplete.input.result.dimensions.length, 0, "an unfinished preview fabricates no dimensions");
    equal(incomplete.nextQuestionKey, "open-one", "continue goes to the first unfinished Question");
    const incompleteReport = computeEmployeeAssessmentReport(incomplete.input);
    equal(incompleteReport.state, "incomplete", "the report renders incomplete");
    equal(incompleteReport.attemptScore, null, "no fabricated figure for an unfinished preview");

    const failed = buildPreviewReportInput({
      organizationId: 1,
      assessmentId: 7,
      version: null,
      snapshot,
      sessions: [
        session(10, 1, { resultJson: mcqResult(100) }),
        session(11, 2, { status: "finished", judgeStatus: "failed", judgeError: "Judge failed", resultJson: null }),
      ],
    });
    equal(failed.incomplete, false, "a failed judge is a terminal Preview Run");
    equal(failed.input.result.resultState, "completed", "the 0-rule still completes the result");
    equal(failed.input.result.score, 50, "the failed Question counts 0 in equal-question@1");
    assert(failed.input.result.countedAsZeroQuestionIds.includes(2), "the failed Question is counted as zero");

    const active = buildPreviewReportInput({
      organizationId: 1,
      assessmentId: 7,
      version: null,
      snapshot,
      sessions: [
        session(10, 1, { resultJson: mcqResult(100) }),
        session(11, 2, { status: "active", endedAt: null, judgeStatus: null, resultJson: null }),
      ],
    });
    equal(active.incomplete, true, "an active Preview Run leaves the preview unfinished");
    equal(active.nextQuestionKey, "open-one", "continue goes to the active Question");
    equal(firstUnfinishedPreviewQuestionKey({ questions }, [
      session(10, 1, { resultJson: mcqResult(100) }),
      session(11, 2, { resultJson: mcqResult(0) }),
    ]), null, "all terminal Preview Runs have nothing left to continue");
  }

  console.log("Draft snapshot and time-limit label");
  {
    const assessment: AssessmentRecord = {
      id: 12,
      organizationId: 1,
      name: "Draft check",
      description: "A draft preview.",
      status: "draft",
      type: "Using AI Skills",
      weights: WEIGHTS,
      attemptPolicy: POLICY,
      timeLimitSeconds: 1800,
      dueDate: "2027-01-15",
      questions: [question(1, "mcq", "multiple_choice", 0)],
      examineeIds: [],
      publishedVersion: null,
      publishedAt: null,
      createdAt: BASE,
      updatedAt: "2026-12-14T09:00:00.000Z",
    };
    const snapshot = draftPreviewSnapshot(assessment);
    equal(snapshot.questions.length, 1, "the draft preview walks the saved Questions");
    equal(snapshot.timeLimitSeconds, 1800, "the draft snapshot keeps the Assessment time limit");
    equal(snapshot.dueDate, "2027-01-15", "the draft snapshot keeps the display-only due date");
    equal(snapshot.weights, null, "a Multiple choice-only draft has no weighted dimensions");
    equal(snapshot.resultRule, "equal-question@1", "the draft snapshot uses the frozen result rule");
    equal(previewTimeLimitLabel(1800), "30 min", "whole minutes");
    equal(previewTimeLimitLabel(300), "5 min", "the minimum time limit");
    equal(previewTimeLimitLabel(1855), "30 min 55 s", "a non-whole-minute limit");
  }
});
