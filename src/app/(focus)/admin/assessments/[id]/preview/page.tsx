import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdminIdentity } from "@/lib/auth/server";
import {
  assessmentPreviewBuilderHref,
  assessmentPreviewHref,
  assessmentPreviewReportHref,
  previewTimeLimitLabel,
} from "@/lib/assessment-preview";
import {
  loadAssessmentPreview,
  loadAssessmentPreviewReport,
} from "@/lib/assessment-preview-server";
import { examineeMaterials, isMultiSelect, materialItemsOrFallback } from "@/lib/examinee-view";
import { checkReadiness } from "@/lib/readiness";
import { getLatestValidation } from "@/lib/repository";
import { PreviewGateView } from "@/components/assessment-preview/PreviewGateView";
import { PreviewJourney } from "@/components/assessment-preview/PreviewJourney";
import { toSessionRunnerQuestion } from "@/components/session-runner";
import { PreviewReport } from "@/components/assessment-preview/PreviewReport";
import "../../../../../styles/session.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assessment preview" };

const LIST_HREF = "/admin/assessments";

/**
 * The admin **Assessment preview** (#346, T-20261214-007; settled decision 22,
 * spec §8), at the contract route `/admin/assessments/[id]/preview`.
 *
 * - `?question=<key>` walks the version's Questions in snapshot order;
 * - `?view=report` is the Assessment report in preview mode, computed in memory
 *   from the Preview Runs (`computeEmployeeAssessmentReport`);
 * - a material-invalid Question (or an Assessment with no Questions) blocks the
 *   preview with the same `previewMaterialValid` reason the Question log,
 *   Session register, Examinee preview page and builder show.
 *
 * A published Assessment previews its latest published version; a never-published
 * Draft previews its saved ordered Questions. Ready gates employees only. The
 * page itself is read-only: the Examinee runners create Preview Sessions through
 * `POST /api/sessions` (origin preview, no assessmentId, no attempt).
 */
export default async function AssessmentPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const assessmentId = Number(id);
  if (!Number.isSafeInteger(assessmentId) || assessmentId <= 0) notFound();
  const identity = await requireAdminIdentity();
  const builderHref = assessmentPreviewBuilderHref(assessmentId);
  const reportHref = assessmentPreviewReportHref(assessmentId);
  const wantsReport =
    query.view === "report" || query.finish === "1" || query.finish === "true" || query.report === "1";

  if (wantsReport) {
    const loaded = await loadAssessmentPreviewReport(identity.organizationId, assessmentId);
    if (!loaded) notFound();
    const { context, report, nextQuestionKey, previewRuns } = loaded;
    if (!context.gate.ok || report === null) {
      return (
        <PreviewGateView
          assessment={context.assessment}
          gate={context.gate}
          builderHref={builderHref}
          listHref={LIST_HREF}
        />
      );
    }
    const sourceLabel =
      context.source === "published"
        ? `Published version ${context.version?.version ?? ""}`.trim()
        : "Draft — not published yet";
    const unfinished = context.gate.questions.find((entry) => entry.questionKey === nextQuestionKey);
    const continueHref = assessmentPreviewHref(
      assessmentId,
      unfinished?.questionKey ?? context.gate.questions[0]?.questionKey ?? null,
    );
    return (
      <PreviewReport
        assessmentName={context.assessment.name}
        sourceLabel={sourceLabel}
        report={report}
        reportHref={reportHref}
        builderHref={builderHref}
        listHref={LIST_HREF}
        continueHref={continueHref}
        previewRuns={previewRuns}
      />
    );
  }

  const context = await loadAssessmentPreview(identity.organizationId, assessmentId);
  if (!context) notFound();
  if (!context.gate.ok) {
    return (
      <PreviewGateView
        assessment={context.assessment}
        gate={context.gate}
        builderHref={builderHref}
        listHref={LIST_HREF}
      />
    );
  }
  const requestedKey = typeof query.question === "string" ? query.question : null;
  const requestedIndex = context.questions.findIndex((entry) => entry.summary.key === requestedKey);
  const index = requestedIndex >= 0 ? requestedIndex : 0;
  const selected = context.questions[index] ?? context.questions[0];
  const question = selected?.question ?? null;
  if (!selected || question === null) notFound();

  const validation = await getLatestValidation(identity.organizationId, question.id);
  const readiness = checkReadiness(question, validation);
  const materialItems = materialItemsOrFallback(
    examineeMaterials(question, identity.organizationId),
    readiness.material,
  );
  const multiSelect = isMultiSelect(question);
  const nextKey = context.questions[index + 1]?.summary.key ?? null;
  const sourceLabel =
    context.source === "published"
      ? `Published version ${context.version?.version ?? ""}`.trim()
      : "Draft — not published yet";

  return (
    <PreviewJourney
      assessmentName={context.assessment.name}
      sourceLabel={sourceLabel}
      question={toSessionRunnerQuestion({
        key: question.key,
        title: question.title,
        type: question.type,
        statement: question.statement,
        desiredAnswer: question.desiredAnswer,
        allowCopy: question.allowCopy,
        timeLimitSeconds: context.snapshot.timeLimitSeconds,
        options: question.options.map((option) => ({
          id: option.id,
          label: option.label,
          text: option.text,
        })),
      })}
      materialItems={materialItems}
      multiSelect={multiSelect}
      questionNumber={index + 1}
      questionTotal={context.questions.length}
      timeLimitLabel={previewTimeLimitLabel(context.snapshot.timeLimitSeconds)}
      nextQuestionHref={nextKey === null ? null : assessmentPreviewHref(assessmentId, nextKey)}
      reportHref={reportHref}
      builderHref={builderHref}
      listHref={LIST_HREF}
      notReadyReason={readiness.status === "ready" ? null : readiness.reason}
    />
  );
}
