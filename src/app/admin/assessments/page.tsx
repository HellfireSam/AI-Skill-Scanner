import Link from "next/link";
import { listAssessments } from "@/lib/assessment-repository";
import { assessmentPreviewHref } from "@/lib/assessment-preview";
import { loadAssessmentPreviewGates } from "@/lib/assessment-preview-server";
import { requireAdminIdentity } from "@/lib/auth/server";
import { EmptyState, PageHeader, Stamp } from "@/components/ui";
import { EditIcon } from "@/components/icons";
import { AssessmentDeleteButton } from "@/components/assessments/AssessmentDeleteButton";
import type { AssessmentStatus } from "@/lib/types";
import { ASSESSMENT_TYPES, isAssessmentType, type AssessmentType } from "@/lib/classification-taxonomy";


export const dynamic = "force-dynamic";

const STATUS_TABS: { id: AssessmentStatus | null; label: string }[] = [
  { id: null, label: "All" },
  { id: "published", label: "Published" },
  { id: "draft", label: "Draft" },
];

function listHref(status: AssessmentStatus | null, type: AssessmentType | null, query: string): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (type) params.set("type", type);
  if (query) params.set("q", query);
  const search = params.toString();
  return search ? `/admin/assessments?${search}` : "/admin/assessments";
}

/**
 * The Assessments list (T-R1-242): one separator under the filter row, a name
 * search and the status tabs, with the edit-icon action into the builder. The
 * counts come from the Organization-scoped Assessment repository.
 */
export default async function AssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim() : "";
  const rawStatus = typeof params.status === "string" ? params.status : "";
  const status: AssessmentStatus | null = rawStatus === "draft" || rawStatus === "published" ? rawStatus : null;
  const rawType = typeof params.type === "string" ? params.type : "";
  const type: AssessmentType | null = isAssessmentType(rawType) ? rawType : null;
  const { organizationId } = await requireAdminIdentity();

  const assessments = await listAssessments(organizationId);
  const needle = query.toLowerCase();
  const filtered = assessments.filter(
    (assessment) =>
      (status === null || assessment.status === status) &&
      (type === null || assessment.type === type) &&
      (needle === "" || assessment.name.toLowerCase().includes(needle)),
  );
  // The preview gate is material-valid (not Ready, not Published): the same
  // `previewMaterialValid` rule the Question log, Session register and Examinee
  // preview page use. A blocked row shows the first blocker's reason.
  const previewGates = await loadAssessmentPreviewGates(
    organizationId,
    filtered.map((assessment) => assessment.id),
  );

  return (
    <div>
      <PageHeader
        title="Assessments"
        subtitle="Assessments delivered to named Examinees, each with one required type and one shared Attempt policy."
        actions={
          <Link href="/admin/assessments/new" className="btn btn-primary">
            New assessment
          </Link>
        }
      />

      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3 pt-7">
        <form method="get" action="/admin/assessments" role="search" className="flex items-baseline gap-2">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          {type ? <input type="hidden" name="type" value={type} /> : null}
          <label className="sr-only" htmlFor="assessment-search">
            Search assessments
          </label>
          <input
            id="assessment-search"
            className="input w-[280px]"
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search assessments"
          />
          <button type="submit" className="btn btn-secondary">
            Search
          </button>
        </form>
        <nav aria-label="Assessment status" className="flex items-baseline gap-x-5 text-[13px]">
          {STATUS_TABS.map((tab) => {
            const href = listHref(tab.id, type, query);
            const active = status === tab.id;
            return (
              <Link
                key={tab.label}
                href={href}
                aria-current={active ? "page" : undefined}
                className={active ? "filter-link filter-link-active" : "filter-link"}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <nav aria-label="Assessment type" className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[13px]">
        {[null, ...ASSESSMENT_TYPES].map((candidate) => {
          const active = type === candidate;
          return (
            <Link
              key={candidate ?? "all"}
              href={listHref(status, candidate, query)}
              aria-current={active ? "page" : undefined}
              className={active ? "filter-link filter-link-active" : "filter-link"}
            >
              {candidate ?? "All types"}
            </Link>
          );
        })}
      </nav>
      <hr className="mt-4 border-0 border-t border-rule" />

      <p className="mt-5 text-[12.5px] text-muted" role="status">
        {filtered.length} {filtered.length === 1 ? "assessment" : "assessments"}
        {query ? ` matching “${query}”` : ""}
      </p>

      {assessments.length === 0 ? (
        <div className="mt-2">
          <EmptyState
            title="No assessments yet"
            body="Create an Assessment to group Questions, set its type, scoring and Attempt policy, and deliver it to named Examinees."
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-2">
          <EmptyState title="No assessments match" body="Clear the search or the filters to see the whole list." />
          <p className="mt-4">
            <Link className="btn btn-secondary" href={listHref(status, type, "")}>
              Clear search
            </Link>
          </p>
        </div>
      ) : (
        <table className="mt-2 w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-rule-strong text-[11px] uppercase tracking-wide text-muted">
              <th scope="col" className="py-2.5 pr-4 font-semibold">
                Assessment
              </th>
              <th scope="col" className="py-2.5 pr-4 text-right font-semibold">
                Examinees
              </th>
              <th scope="col" className="py-2.5 pr-4 text-right font-semibold">
                Questions
              </th>
              <th scope="col" className="py-2.5 pr-4 font-semibold">
                Started
              </th>
              <th scope="col" className="py-2.5 pr-4 font-semibold">
                Status
              </th>
              <th scope="col" className="py-2.5 text-right font-semibold">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((assessment) => (
              <tr key={assessment.id} className="border-b border-rule align-top">
                <td className="py-3.5 pr-4">
                  <Link className="font-semibold text-ink underline-offset-2 hover:underline" href={`/admin/assessments/${assessment.id}`}>
                    {assessment.name}
                  </Link>
                  <div className="mt-0.5 text-[12px] text-muted" data-assessment-type={assessment.type}>
                    {assessment.type}
                  </div>
                </td>
                <td className="py-3.5 pr-4 text-right tabular-nums">{assessment.examineeCount}</td>
                <td className="py-3.5 pr-4 text-right tabular-nums">{assessment.questionCount}</td>
                <td className="py-3.5 pr-4 text-muted">
                  {assessment.startedCount === 0 ? "—" : `${assessment.startedCount} of ${assessment.examineeCount}`}
                </td>
                <td className="py-3.5 pr-4">
                  {assessment.status === "published" ? (
                    <Stamp tone="ready">Published</Stamp>
                  ) : (
                    <Stamp tone="pending">Draft</Stamp>
                  )}
                </td>
                <td className="py-3.5 text-right align-top">
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-3">
                      {(() => {
                        const gate = previewGates.get(assessment.id);
                        if (gate?.ok) {
                          return (
                            <Link
                              className="row-action"
                              href={assessmentPreviewHref(assessment.id)}
                              title={`Preview ${assessment.name}`}
                            >
                              Preview
                            </Link>
                          );
                        }
                        const reason = gate?.reason ?? "Preview is not available for this Assessment.";
                        return (
                          <span
                            className="row-action text-faint"
                            title={reason}
                            aria-disabled="true"
                          >
                            Preview
                          </span>
                        );
                      })()}
                      <AssessmentDeleteButton
                        assessmentId={assessment.id}
                        assessmentName={assessment.name}
                        className="row-action text-signal"
                      />
                      <Link
                        className="inline-flex h-8 w-8 items-center justify-center border border-transparent text-muted hover:border-rule hover:text-ink"
                        href={`/admin/assessments/${assessment.id}`}
                        aria-label={`Edit ${assessment.name}`}
                        title={`Edit ${assessment.name}`}
                      >
                        <EditIcon aria-hidden="true" />
                      </Link>
                    </div>
                    {(() => {
                      const gate = previewGates.get(assessment.id);
                      if (gate?.ok) return null;
                      return (
                        <span className="max-w-[240px] text-[11px] leading-snug text-faint">
                          {gate?.reason ?? "Preview is not available for this Assessment."}
                        </span>
                      );
                    })()}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
