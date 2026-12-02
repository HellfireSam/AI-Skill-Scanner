import Link from "next/link";
import { notFound } from "next/navigation";
import { getLatestValidation, getQuestionByKey } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { loadPipeline } from "@/lib/registry";
import { ExamineeRunner } from "@/components/examinee/ExamineeRunner";
import { PageHeader, StatusBadge, TypeBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ExamineePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const question = getQuestionByKey(key);
  if (!question) notFound();

  const validation = getLatestValidation(question.id);
  const readiness = checkReadiness(question, validation);
  const { entry } = loadPipeline(question.key);
  const materials = entry?.manifest.testCases[0]?.input ?? null;
  const correctCount = question.options.filter((option) => option.isCorrect).length;

  return (
    <div>
      <div className="mb-4 text-xs">
        <Link href={`/admin/questions/${question.key}/config`} className="text-ink-400 transition hover:text-ink-800">
          ← Config View
        </Link>
        <span className="mx-2 text-ink-300">/</span>
        <span className="text-ink-500">Examinee View</span>
      </div>

      <PageHeader
        eyebrow="Examinee View — preview run"
        title={question.title}
        subtitle={
          question.type === "open_ended"
            ? "This is the real assessment experience: countdown timer, single submission, live agent and judge pipeline, and full scoring evidence. Nothing you do here is recorded."
            : "This is the real assessment experience: countdown timer, a single submission, and deterministic answer-key scoring. Nothing you do here is recorded."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={question.type} multiSelect={correctCount > 1} />
            <StatusBadge status={readiness.status} reason={readiness.reason} />
            <span className="badge bg-accent-100 text-accent-600">Preview · not recorded</span>
          </div>
        }
      />

      {readiness.status !== "ready" ? (
        <div className="card-pad">
          <h2 className="section-title">This question is not available to examinees yet</h2>
          <p className="mt-2 text-sm text-ink-600">{readiness.reason}</p>
          <div className="mt-4 flex gap-2">
            <Link href={`/admin/questions/${question.key}/config`} className="btn-primary">
              Open Config View
            </Link>
            <Link href="/admin/questions" className="btn-secondary">
              Back to question log
            </Link>
          </div>
        </div>
      ) : (
        <ExamineeRunner
          question={{
            key: question.key,
            title: question.title,
            type: question.type,
            statement: question.statement,
            desiredAnswer: question.desiredAnswer,
            timeLimitSeconds: question.timeLimitSeconds,
            options: question.options.map((option) => ({ id: option.id, label: option.label, text: option.text })),
          }}
          materials={materials}
          multiSelect={correctCount > 1}
        />
      )}
    </div>
  );
}
