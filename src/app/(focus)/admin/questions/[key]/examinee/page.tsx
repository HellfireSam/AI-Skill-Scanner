import Link from "next/link";
import { notFound } from "next/navigation";
import { getLatestValidation, getQuestionByKey } from "@/lib/repository";
import { checkReadiness, previewMaterialValid } from "@/lib/readiness";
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
 * Both Question types preview in focus mode with the app chrome absent: the
 * Conversation preview is the chatbot surface, and a Multiple choice or Single
 * prompt preview is the single-turn workspace on the same three-column shell
 * (T-R1-271). The back link returns to the Question log and the config view is
 * one link away from the not-ready plate.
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
  // The one preview gate (#346): material-valid, not Ready. A not-ready Question
  // with structurally valid material previews for all three Question types; only
  // a material-invalid Question blocks the preview, with the concrete reason.
  const preview = previewMaterialValid(question);
  const previewWarning = readiness.status === "ready" ? null : readiness.reason;
  const previewable = preview.ok;
  const backHref = "/admin/questions";
  const exitHref = `/admin/questions/${question.key}/config`;

  if (previewable && question.type === "conversation") {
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
        previewWarning={previewWarning}
        backHref={backHref}
        backLabel="Question log"
        exitHref={exitHref}
      />
    );
  }

  if (!previewable) {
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
              meta={
                <>
                  <TypeMark type={question.type} multiSelect={multiSelect} />
                  <StatusStamp status={readiness.status} reason={readiness.reason} />
                </>
              }
            />

            <div className="plate">
              <div className="plate-head">
                <SectionHeading title="This question cannot be previewed yet" />
                <StatusStamp status="not_ready" reason={preview.reason} />
              </div>
              <div className="plate-body">
                <p className="text-[13px] leading-relaxed text-graphite">{preview.reason}</p>
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                  A preview needs structurally valid material before it can start. Ready gates
                  employees, not the admin preview.
                </p>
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
          </div>
        </main>
      </div>
    );
  }

  // A ready single-turn Preview is the same focus-mode workspace an employee gets
  // (T-R1-271): the runner owns the header and the three columns, and the Preview
  // disclosure rides above the workspace rather than in a page wrapper.
  return (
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
      backHref={backHref}
      backLabel="Question log"
      contextBanner={{
        label: "Preview",
        parts: [
          "Examinee view · Preview Run — no Attempt recorded",
          ...(previewWarning === null
            ? []
            : [`Not Ready — ${previewWarning} The preview still runs; employees are gated.`]),
        ],
      }}
    />
  );
}
