/**
 * Server loaders for the admin **Assessment preview** (#346).
 *
 * Read-only: loads the Assessment, the version to walk (the latest published
 * snapshot, else the saved Draft), the material-valid preview gate from the one
 * shared `previewMaterialValid` helper, and the Preview Sessions' stored result
 * data for the in-memory report. Nothing is written — a Preview Session is
 * created by the Examinee runners' `POST /api/sessions` (origin preview).
 */

import { and, asc, eq, inArray } from "drizzle-orm";
import {
  evaluateAssessmentPreviewGate,
  draftPreviewSnapshot,
  buildPreviewReportInput,
  PREVIEW_MISSING_QUESTION_REASON,
  type AssessmentPreviewGate,
  type AssessmentPreviewQuestionState,
  type PreviewSessionRecord,
  type BuiltPreviewReportInput,
} from "./assessment-preview";
import {
  getAssessment,
  getLatestAssessmentVersion,
} from "./assessment-repository";
import { getDb } from "./db/client";
import { sessions } from "./db/schema";
import { previewMaterialValid } from "./readiness";
import { getQuestionById } from "./repository";
import { computeEmployeeAssessmentReport, type AssessmentReportModel } from "./employee-assessment-report";
import type {
  AssessmentQuestionSummary,
  AssessmentRecord,
  AssessmentVersionRecord,
  AssessmentVersionSnapshot,
  QuestionRecord,
} from "./types";

export interface AssessmentPreviewQuestionContext {
  summary: AssessmentQuestionSummary;
  question: QuestionRecord | null;
  materialValid: boolean;
  materialReason: string;
}

/** Everything the preview page, gate and journey need for one Assessment. */
export interface AssessmentPreviewContext {
  assessment: AssessmentRecord;
  source: "published" | "draft";
  version: AssessmentVersionRecord | null;
  snapshot: AssessmentVersionSnapshot;
  gate: AssessmentPreviewGate;
  questions: AssessmentPreviewQuestionContext[];
}

function iso(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Resolves the Question set the preview walks:
 * - a published Assessment walks the **latest published version**'s Questions
 *   (what an employee would take), even while a newer Draft is being edited;
 * - a never-published Draft walks its saved ordered Questions, so the admin can
 *   preview before the first publish.
 * Each Question's material validity is the one `previewMaterialValid` gate.
 */
export async function loadAssessmentPreview(
  organizationId: number,
  assessmentId: number,
): Promise<AssessmentPreviewContext | null> {
  const assessment = await getAssessment(organizationId, assessmentId);
  if (!assessment) return null;
  const version =
    assessment.publishedVersion !== null
      ? await getLatestAssessmentVersion(organizationId, assessmentId)
      : null;
  const source: AssessmentPreviewContext["source"] = version ? "published" : "draft";
  const snapshot = version ? version.snapshot : draftPreviewSnapshot(assessment);
  const records = await Promise.all(
    snapshot.questions.map((summary) => getQuestionById(organizationId, summary.questionId)),
  );
  const questions: AssessmentPreviewQuestionContext[] = snapshot.questions.map((summary, index) => {
    const question = records[index] ?? null;
    const material = question
      ? previewMaterialValid(question)
      : { ok: false, reason: PREVIEW_MISSING_QUESTION_REASON };
    return {
      summary,
      question,
      materialValid: material.ok,
      materialReason: material.reason,
    };
  });
  const states: AssessmentPreviewQuestionState[] = questions.map((entry) => ({
    questionId: entry.summary.questionId,
    questionKey: entry.summary.key,
    title: entry.summary.title,
    type: entry.summary.type,
    sortOrder: entry.summary.sortOrder,
    materialValid: entry.materialValid,
    materialReason: entry.materialReason,
  }));
  const gate = evaluateAssessmentPreviewGate({
    source,
    versionId: version?.id ?? null,
    versionNumber: version?.version ?? null,
    questions: states,
  });
  return { assessment, source, version, snapshot, gate, questions };
}

/** The gate for one Assessment, or a blocked "not found" gate. */
export async function loadAssessmentPreviewGate(
  organizationId: number,
  assessmentId: number,
): Promise<AssessmentPreviewGate> {
  const context = await loadAssessmentPreview(organizationId, assessmentId);
  if (context) return context.gate;
  return {
    ok: false,
    reason: "This Assessment was not found.",
    source: "draft",
    versionId: null,
    versionNumber: null,
    questions: [],
    blockers: [],
  };
}

/** Batch gate lookup for the Assessments list (one read per Assessment). */
export async function loadAssessmentPreviewGates(
  organizationId: number,
  assessmentIds: readonly number[],
): Promise<Map<number, AssessmentPreviewGate>> {
  const entries = await Promise.all(
    assessmentIds.map(async (assessmentId) => {
      const gate = await loadAssessmentPreviewGate(organizationId, assessmentId);
      return [assessmentId, gate] as const;
    }),
  );
  return new Map(entries);
}

/** Preview Sessions for the version's Questions (all admins, newest per Question used). */
async function loadPreviewSessionRecords(
  organizationId: number,
  questionIds: readonly number[],
): Promise<PreviewSessionRecord[]> {
  if (questionIds.length === 0) return [];
  const rows = await getDb()
    .select({
      id: sessions.id,
      questionId: sessions.questionId,
      status: sessions.status,
      startedAt: sessions.startedAt,
      endedAt: sessions.endedAt,
      judgeStatus: sessions.judgeStatus,
      judgeError: sessions.judgeError,
      resultJson: sessions.resultJson,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.organizationId, organizationId),
        eq(sessions.origin, "preview"),
        inArray(sessions.questionId, [...questionIds]),
      ),
    )
    .orderBy(asc(sessions.id));
  return rows.map((row) => ({
    id: row.id,
    questionId: row.questionId,
    status: row.status as PreviewSessionRecord["status"],
    startedAt: iso(row.startedAt) ?? new Date(0).toISOString(),
    endedAt: iso(row.endedAt),
    judgeStatus: row.judgeStatus as PreviewSessionRecord["judgeStatus"],
    judgeError: row.judgeError,
    resultJson: row.resultJson,
  }));
}

export interface LoadedAssessmentPreviewReport {
  context: AssessmentPreviewContext;
  /** Null when the material gate is blocked (the page renders the blocked plate). */
  report: AssessmentReportModel | null;
  built: BuiltPreviewReportInput | null;
  nextQuestionKey: string | null;
  previewRuns: number;
}

/**
 * Builds the **Assessment report in preview mode** in memory:
 * the latest Preview Session per version Question → the synthetic Attempt input
 * (`buildPreviewReportInput`) → the same `computeEmployeeAssessmentReport` the
 * employee report uses. No Attempt, report or monitoring row is written and the
 * cohort is empty (Preview Runs never enter peers/percentiles).
 */
export async function loadAssessmentPreviewReport(
  organizationId: number,
  assessmentId: number,
  now?: string,
): Promise<LoadedAssessmentPreviewReport | null> {
  const context = await loadAssessmentPreview(organizationId, assessmentId);
  if (!context) return null;
  if (!context.gate.ok) {
    return {
      context,
      report: null,
      built: null,
      nextQuestionKey: context.gate.questions[0]?.questionKey ?? null,
      previewRuns: 0,
    };
  }
  const questionIds = context.snapshot.questions.map((question) => question.questionId);
  const records = await loadPreviewSessionRecords(organizationId, questionIds);
  const built = buildPreviewReportInput({
    organizationId,
    assessmentId,
    version: context.version
      ? { id: context.version.id, version: context.version.version }
      : null,
    snapshot: context.snapshot,
    sessions: records,
    now,
  });
  return {
    context,
    report: computeEmployeeAssessmentReport(built.input, now ? { now } : {}),
    built,
    nextQuestionKey: built.nextQuestionKey,
    previewRuns: records.length,
  };
}
