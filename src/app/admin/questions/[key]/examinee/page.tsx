import Link from "next/link";
import { notFound } from "next/navigation";
import { getLatestValidation, getQuestionByKey } from "@/lib/repository";
import { checkReadiness, materialGate } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { loadDeveloperMaterial } from "@/lib/developer-material";
import { ConversationRunner } from "@/components/examinee/ConversationRunner";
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
  const materials = question.materials.trim()
    ? question.materials
    : material?.manifest.testCases[0]?.input ?? null;
  const correctCount = question.options.filter((option) => option.isCorrect).length;
  // A Conversation preview runs its real harness, so an admin may preview even
  // while Validation is stale: only employees are gated by Ready.
  const previewableConversation = question.type === "conversation" && materialGate(question).ok;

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
            : question.type === "conversation"
              ? "This is the real Conversation experience: the Standard harness, a multi-Turn transcript, branching when enabled, and the active path that will be assessed. Your run is stored as a Preview Session — it never becomes an Attempt or appears in analytics."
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

      {readiness.status !== "ready" && !previewableConversation ? (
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
        <>
          {readiness.status !== "ready" ? (
            <div className="note note-warn mb-4">
              <span className="note-title">Preview of a not-ready Conversation</span>
              {readiness.reason} Employees cannot take this Question until a Golden Script replay passes.
            </div>
          ) : null}
          <ConversationRunner
          question={{
            key: question.key,
            title: question.title,
            statement: question.statement,
            desiredAnswer: question.desiredAnswer,
            timeLimitSeconds: question.timeLimitSeconds,
          }}
            materials={materials}
            preview
          />
        </>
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
          preview
        />
      )}
    </div>
  );
}
