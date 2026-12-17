import Link from "next/link";
import { listAssessments } from "@/lib/assessment-repository";
import { requireAdminIdentity } from "@/lib/auth/server";
import { EmptyState, IconActionLink, PageHeader, Stamp } from "@/components/ui";
import { EditIcon, EyeIcon } from "@/components/icons";
import { AssessmentDeleteButton } from "@/components/assessments/AssessmentDeleteButton";
import { AssessmentImportButton } from "@/components/assessments/AssessmentImportButton";
import { ListControls } from "@/components/ListControls";
import {
  ADMIN_ASSESSMENTS_LIST_PATH,
  ADMIN_ASSESSMENTS_LIST_SPEC,
  adminAssessmentListRow,
  applyAdminAssessmentsListControls,
  parseAdminAssessmentsListState,
} from "@/lib/admin-assessments-list";
import { loadAssessmentPreviewGates } from "@/lib/assessment-preview-server";
import { createAssessmentAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * The Admin Assessments list (#415): the shared List controls toolbar (keyword
 * over the name, Status, Assessment type and Sort by, URL-held) over one table
 * of **Assessment · Assessment type · Examinees · Questions · Submission ·
 * Status** and the eye Preview / bin Delete / pen Edit row actions. The counts
 * come from the Organization-scoped Assessment repository; Submission is the
 * distinct submitted-employee count against the named Examinees.
 */
export default async function AssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const state = parseAdminAssessmentsListState(params);
  const { organizationId } = await requireAdminIdentity();

  const assessments = await listAssessments(organizationId);
  const filtered = applyAdminAssessmentsListControls(assessments, state);
  // The preview gate is material-valid (not Ready, not Published): the same
  // `previewMaterialValid` rule the Question log, Session register and Examinee
  // preview page use. A blocked row shows the first blocker's reason.
  const previewGates = await loadAssessmentPreviewGates(
    organizationId,
    filtered.map((assessment) => assessment.id),
  );
  const rows = filtered.map((assessment) =>
    adminAssessmentListRow(assessment, previewGates.get(assessment.id)),
  );

  return (
    <div>
      <PageHeader
        title="Assessments"
        subtitle="Assessments delivered to named Examinees, each with one required type and one shared Attempt policy."
        actions={
          <div className="flex items-start gap-2">
            <AssessmentImportButton />
            <form action={createAssessmentAction}>
              <button type="submit" className="btn btn-primary">
                New assessment
              </button>
            </form>
          </div>
        }
      />

      <div className="pt-7">
        <ListControls
          mode="url"
          action={ADMIN_ASSESSMENTS_LIST_PATH}
          spec={ADMIN_ASSESSMENTS_LIST_SPEC}
          value={state}
          resultCount={filtered.length}
          totalCount={assessments.length}
          resultNoun="assessment"
          resultNounPlural="assessments"
        />
      </div>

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
            <Link className="btn btn-secondary" href={ADMIN_ASSESSMENTS_LIST_PATH}>
              Clear filters
            </Link>
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data table-stack mt-5">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Assessment type</th>
                <th className="right">Examinees</th>
                <th className="right">Questions</th>
                <th>Submission</th>
                <th>Status</th>
                <th className="right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Assessment">
                    <Link
                      className="row-title text-ink underline-offset-2 hover:underline"
                      href={row.editHref}
                    >
                      {row.name}
                    </Link>
                  </td>
                  <td data-label="Assessment type" data-assessment-type={row.type}>
                    {row.type}
                  </td>
                  <td data-label="Examinees" className="right num">
                    {row.examineeCount}
                  </td>
                  <td data-label="Questions" className="right num">
                    {row.questionCount}
                  </td>
                  <td data-label="Submission" className="num">
                    {row.submission}
                  </td>
                  <td data-label="Status">
                    {row.status === "published" ? (
                      <Stamp tone="ready">Published</Stamp>
                    ) : (
                      <Stamp tone="pending">Draft</Stamp>
                    )}
                  </td>
                  <td data-label="" className="right">
                    <div className="flex flex-col items-end gap-1">
                      <div className="flex items-center gap-1">
                        {row.preview.disabled ? (
                          <span
                            className="icon-btn icon-btn-disabled"
                            role="link"
                            title={row.preview.reason}
                            aria-label={`Preview ${row.name}`}
                            aria-disabled="true"
                          >
                            <EyeIcon aria-hidden="true" />
                          </span>
                        ) : (
                          <IconActionLink
                            href={row.previewHref}
                            label={`Preview ${row.name}`}
                            icon={<EyeIcon aria-hidden="true" />}
                          />
                        )}
                        <AssessmentDeleteButton
                          assessmentId={row.id}
                          assessmentName={row.name}
                          className="text-signal"
                        />
                        <IconActionLink
                          href={row.editHref}
                          label={`Edit ${row.name}`}
                          icon={<EditIcon aria-hidden="true" />}
                        />
                      </div>
                      {row.preview.disabled ? (
                        <span className="max-w-[240px] text-[11px] leading-snug text-faint">
                          {row.preview.reason}
                        </span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
