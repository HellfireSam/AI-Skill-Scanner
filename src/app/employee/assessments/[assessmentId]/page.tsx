import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppTopbar } from "@/components/AppTopbar";
import { AttemptEntry } from "@/components/assessment-attempt/AttemptEntry";
import { PageHeader } from "@/components/ui";
import { requireEmployeeIdentity } from "@/lib/auth/server";
import {
  buildEmployeeAttemptEntryView,
  parsePositiveInteger,
} from "@/lib/employee-assessment-attempt";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assessment" };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The Attempt entry / overview page (#343; contract route
 * `/employee/assessments/[assessmentId]`).
 *
 * Overview first: Start, Resume or Retake call the Attempt start API and enter
 * the journey at the current Question. `?action=start` and `?action=retake` (the
 * Assessments list links) auto-trigger that call. A completed or scoring
 * Assessment links to its per-Attempt Assessment report; Retake is offered here
 * while the Attempt Policy allows it and never on the report itself.
 */
export default async function EmployeeAssessmentEntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ assessmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { assessmentId: rawAssessmentId } = await params;
  const query = await searchParams;
  const assessmentId = parsePositiveInteger(rawAssessmentId);
  if (assessmentId === null) notFound();

  const identity = await requireEmployeeIdentity();
  const view = await buildEmployeeAttemptEntryView(identity, assessmentId);
  if (view === null) notFound();

  const action = firstParam(query.action);
  const autoAction = action === "start" || action === "retake" ? action : null;

  return (
    <div className="shell">
      <AppTopbar identity={identity} homeHref="/employee" />
      <main className="wrap">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/employee">Employee home</Link>
          <span>/</span>
          <Link href="/employee/assessments">Assessments</Link>
          <span>/</span>
          <span>{view.assessmentName}</span>
        </nav>
        <PageHeader
          kicker="Assessment"
          title={view.assessmentName}
          subtitle={view.description || undefined}
        />
        <AttemptEntry view={view} autoAction={autoAction} />
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <span>Employee view</span>
          <span>Attempt overview</span>
        </div>
      </footer>
    </div>
  );
}
