import Link from "next/link";
import { notFound } from "next/navigation";
import { getLatestValidation, getQuestionByKey } from "@/lib/repository";
import { checkReadiness } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { loadDeveloperMaterial } from "@/lib/developer-material";
import { ExamineeRunner } from "@/components/examinee/ExamineeRunner";
import { PageHeader, SectionHeading, Stamp, StatusStamp, TypeMark } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ExamineePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const question = await getQuestionByKey(organizationId, key);
  if (!question) notFound();

  const validation = await getLatestValidation(organizationId, question.id);
  const readiness = checkReadiness(question, validation);
  const { material } = loadDeveloperMaterial(question.key);
  const materials = material?.manifest.testCases[0]?.input ?? null;
  const correctCount = question.options.filter((option) => option.isCorrect).length;

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/questions">Question log</Link>
        <span>/</span>
        <Link href={`/admin/questions/${question.key}/config`}>{question.functionName}</Link>
        <span>/</span>
        <span>Examinee view</span>
      </nav>

      <PageHeader
        title={question.title}
        subtitle={
          question.type === "open_ended"
            ? "This is the real assessment experience: a countdown, a single submission, a live agent, queued judging, and full scoring evidence. Your run is stored as a Preview Session — it never becomes an Attempt or appears in analytics."
            : "This is the real assessment experience: a countdown, a single submission, and deterministic answer-key scoring. Your run is stored as a Preview Session — it never becomes an Attempt or appears in analytics."
        }
        meta={
          <>
            <TypeMark type={question.type} multiSelect={correctCount > 1} />
            <StatusStamp status={readiness.status} reason={readiness.reason} />
            <Stamp tone="measure">Preview Session · not an Attempt</Stamp>
          </>
        }
        actions={
          <Link href={`/admin/questions/${question.key}/config`} className="btn btn-secondary">
            Back to config
          </Link>
        }
      />

      {readiness.status !== "ready" ? (
        <div className="plate">
          <div className="plate-head">
            <SectionHeading
              title="This question is not available to examinees yet"
              subtitle="A question must pass its readiness gate before it can be taken."
            />
            <StatusStamp status="not_ready" reason={readiness.reason} />
          </div>
          <div className="plate-body">
            <p className="text-[13px] leading-relaxed text-graphite">{readiness.reason}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={`/admin/questions/${question.key}/config`} className="btn btn-primary">
                Open config view
              </Link>
              <Link href="/admin/questions" className="btn btn-secondary">
                Back to question log
              </Link>
            </div>
          </div>
        </div>
      ) : question.type === "conversation" ? (
        <div className="plate">
          <div className="plate-head">
            <SectionHeading
              title="The Conversation surface is on its way"
              subtitle="The engine and SSE API are in place (#16); the chat surface and Submission panel land with #17 and #19."
            />
          </div>
          <div className="plate-body">
            <p className="max-w-[62ch] text-[13px] leading-relaxed text-graphite">
              This Question is a Conversation: an examinee works with the Agent Under Test over several Turns, may
              branch by editing or regenerating, and declares a Submission before finishing. The assessable path is the
              root-to-active-leaf chain; displaced Turns are retained as evidence.
            </p>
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
