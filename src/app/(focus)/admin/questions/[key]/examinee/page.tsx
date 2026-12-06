import Link from "next/link";
import { notFound } from "next/navigation";
import { getLatestValidation, getQuestionByKey } from "@/lib/repository";
import { checkReadiness, materialGate } from "@/lib/readiness";
import { requireAdminIdentity } from "@/lib/auth/server";
import { examineeMaterials, isMultiSelect, materialItemsOrFallback } from "@/lib/examinee-view";
import { ConversationRunner } from "@/components/examinee/ConversationRunner";
import { ExamineeRunner } from "@/components/examinee/ExamineeRunner";
import { ArrowLeftIcon } from "@/components/icons";
import { PageHeader, SectionHeading, StatusStamp, TypeMark } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * The admin Preview of the Examinee View.
 *
 * The Conversation preview is the chatbot surface in focus mode: the app chrome
 * is absent, the session header carries the single Preview disclosure, and the
 * back/exit links return to the Question log and config. A Single-Turn preview
 * stays on a non-chat layout but keeps the same focus shell so what an admin
 * previews is what an employee gets.
 */
export default async function ExamineePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { organizationId } = await requireAdminIdentity();
  const question = await getQuestionByKey(organizationId, key);
  if (!question) notFound();

  const validation = await getLatestValidation(organizationId, question.id);
  const readiness = checkReadiness(question, validation);
  const materialItems = materialItemsOrFallback(examineeMaterials(question, organizationId), readiness.material);
  const multiSelect = isMultiSelect(question);
  // A Conversation preview runs its real harness, so an admin may preview even
  // while Validation is stale: only employees are gated by Ready.
  const previewableConversation = question.type === "conversation" && materialGate(question).ok;
  const backHref = "/admin/questions";
  const exitHref = `/admin/questions/${question.key}/config`;

  if (previewableConversation) {
    return (
      <ConversationRunner
        question={{
            key: question.key,
            title: question.title,
            statement: question.statement,
            desiredAnswer: question.desiredAnswer,
          timeLimitSeconds: question.timeLimitSeconds,
        }}
        materialItems={materialItems}
        preview
        previewWarning={readiness.status === "ready" ? null : readiness.reason}
        backHref={backHref}
        backLabel="Question log"
        exitHref={exitHref}
      />
    );
  }

  const unavailable = readiness.status !== "ready";
  return (
    <div className="focus-page">
      <header className="session-header">
        <div className="session-header-inner">
          <Link className="session-back" href={backHref}>
            <ArrowLeftIcon aria-hidden="true" />
            Question log
          </Link>
          <div className="session-title">
            <div className="name">{question.title}</div>
            <div className="sub">Examinee view · Preview</div>
          </div>
          <div className="session-meta">
            <span className="session-preview">Preview session — not recorded as an attempt</span>
            <div className="session-actions">
              <Link className="btn btn-secondary btn-sm" href={exitHref}>
                Back to config
              </Link>
              <Link className="btn btn-secondary btn-sm" href={backHref}>
                Exit
              </Link>
            </div>
          </div>
        </div>
      </header>

      <main className="focus-scroll">
        <div className="wrap">
          <PageHeader
            title={question.title}
            subtitle={
              question.type === "open_ended"
                ? "This is the real assessment experience: a countdown, a single submission, a live agent, queued judging, and full scoring evidence. Your run is stored as a Preview Session — it never becomes an Attempt or appears in analytics."
                : "This is the real assessment experience: a countdown, a single submission, and deterministic answer-key scoring. Your run is stored as a Preview Session — it never becomes an Attempt or appears in analytics."
            }
            meta={
              <>
                <TypeMark type={question.type} multiSelect={multiSelect} />
                <StatusStamp status={readiness.status} reason={readiness.reason} />
              </>
            }
          />

          {unavailable ? (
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
                  <Link href={exitHref} className="btn btn-primary">
                    Open config view
                  </Link>
                  <Link href={backHref} className="btn btn-secondary">
                    Back to question log
                  </Link>
                </div>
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
                options: question.options.map((option) => ({
                  id: option.id,
                  label: option.label,
                  text: option.text,
                })),
              }}
              materialItems={materialItems}
              multiSelect={multiSelect}
              preview
            />
          )}
        </div>
      </main>
    </div>
  );
}
