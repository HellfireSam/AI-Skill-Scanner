import Link from "next/link";
import { ArrowLeftIcon } from "@/components/icons";
import { PageHeader, SectionHeading, StatusStamp } from "@/components/ui";
import type { AssessmentPreviewGate } from "@/lib/assessment-preview";
import type { AssessmentRecord } from "@/lib/types";

/**
 * The Assessment preview's material-valid blocked plate (#346): the same rule
 * and the same reason word for word as the Question log, Session register and
 * Examinee preview page. Ready gates employees only.
 */
export function PreviewGateView({
  assessment,
  gate,
  builderHref,
  listHref,
}: {
  assessment: AssessmentRecord;
  gate: AssessmentPreviewGate;
  builderHref: string;
  listHref: string;
}) {
  return (
    <div className="focus-page">
      <header className="session-header">
        <div className="session-header-inner">
          <Link className="session-back" href={builderHref}>
            <ArrowLeftIcon aria-hidden="true" />
            Open builder
          </Link>
          <div className="session-title">
            <div className="name">{assessment.name}</div>
            <div className="sub">Assessment preview</div>
          </div>
          <div className="session-meta">
            <div className="session-actions">
              <Link className="btn btn-secondary btn-sm" href={listHref}>
                Back to Assessments
              </Link>
              <Link className="btn btn-secondary btn-sm" href={builderHref}>
                Open builder
              </Link>
            </div>
          </div>
        </div>
      </header>
      <main className="focus-scroll">
        <div className="wrap">
          <PageHeader
            kicker="Assessment preview"
            title={assessment.name}
            meta={
              <>
                <span className="helper" data-preview-disclosure>
                  <b>Preview Run</b> — no Attempt recorded
                </span>
                <StatusStamp status="not_ready" reason={gate.reason} />
              </>
            }
          />
          <div className="plate">
            <div className="plate-head">
              <SectionHeading title="This Assessment cannot be previewed yet" />
              <StatusStamp status="not_ready" reason={gate.reason} />
            </div>
            <div className="plate-body">
              <p className="text-[13px] leading-relaxed text-graphite">{gate.reason}</p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                An Assessment preview walks its Questions in delivery order, so it starts only when
                every included Question is material-valid. Ready gates employees, not the admin
                preview.
              </p>
              {gate.blockers.length > 0 ? (
                <ul className="mt-4 space-y-2 text-[13px]">
                  {gate.blockers.map((blocker) => (
                    <li key={blocker.questionId}>
                      <b>{blocker.title}</b> — {blocker.reason}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href={builderHref} className="btn btn-primary">
                  Open builder
                </Link>
                <Link href={listHref} className="btn btn-secondary">
                  Back to Assessments
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
