import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminIdentity } from "@/lib/auth/server";
import { getLatestValidation, getQuestionByKey, listTerminalSessions } from "@/lib/repository";
import { checkReadiness, previewMaterialValid } from "@/lib/readiness";
import { formatScore, formatUtcTimestamp } from "@/lib/format";
import { IconActionLink, PageHeader, Stamp, StatusStamp, TypeMark } from "@/components/ui";
import { DocumentIcon, EditIcon, EyeIcon } from "@/components/icons";
import { ListControls } from "@/components/ListControls";
import { ATTEMPT_STATUS_COPY } from "@/lib/vocabulary";
import {
  filterRegisterRows,
  hasRegisterFilters,
  parseRegisterFilters,
  previewRunOrdinals,
  registerControlsState,
  registerListSpec,
  registerOutcome,
  sortRegisterRows,
  type RegisterOutcome,
} from "@/lib/question-log";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sessions" };

/** One Score cell (#184): the score alone, or the plain, unmarked status word. */
function ScoreValue({ outcome }: { outcome: RegisterOutcome }) {
  if (outcome.kind === "score") {
    return <span className="num font-bold text-ink">{formatScore(outcome.score)}</span>;
  }
  return <span className="text-muted">{outcome.label}</span>;
}

/**
 * The Session register (#184): Employee Attempts and Preview Sessions as two flat
 * tables on one fixed column grid. The Preview table labels runs by their stable
 * finish-order number. No status legend links or routes: the words speak for
 * themselves.
 */
export default async function SessionRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { key } = await params;
  // The address bar is the source of truth (#225): a copied URL restores the
  // filtered register, and malformed values degrade to "no constraint".
  const filters = parseRegisterFilters(await searchParams);
  const { organizationId } = await requireAdminIdentity();
  const question = await getQuestionByKey(organizationId, key);
  if (!question) notFound();

  const [rows, validation] = await Promise.all([
    listTerminalSessions(organizationId, {
      questionId: question.id,
      // The employee search and finished bounds narrow the query itself (#225);
      // the derived outcome and origin facets are applied to the bounded result.
      employeeSearch: filters.employee === "" ? undefined : filters.employee,
      finishedFrom: filters.from ?? undefined,
      finishedTo: filters.to ?? undefined,
    }),
    getLatestValidation(organizationId, question.id),
  ]);
  const readiness = checkReadiness(question, validation);
  // One preview gate for every surface (#346): material-valid, not Ready.
  const previewGate = previewMaterialValid(question);
  const correctCount = question.options.filter((option) => option.isCorrect).length;
  // Number the Preview Runs over the Question's full terminal-Session list, then
  // split the tables: numbering a subset would renumber it.
  const registerRows = previewRunOrdinals(rows);
  // Filter after numbering: a subset must never renumber the Preview runs (#225).
  const attempts = sortRegisterRows(
    filterRegisterRows(
      registerRows.filter((row) => row.origin === "examinee"),
      filters,
    ),
    filters.sort,
  );
  const previewRuns = sortRegisterRows(
    filterRegisterRows(
      registerRows.filter((row) => row.origin === "preview"),
      filters,
    ),
    filters.sort,
  );
  const filtered = hasRegisterFilters(filters);
  const clearHref = `/admin/questions/${question.key}/sessions`;
  const controlsSpec = registerListSpec(filters);
  const controlsValue = registerControlsState(filters);

  return (
    <div>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/assessments">Assessments</Link>
        <span>/</span>
        <Link href={`/admin/questions/${question.key}/config`}>{question.title}</Link>
        <span>/</span>
        <span>Sessions</span>
      </nav>

      <PageHeader
        title={question.title}
        meta={
          <>
            <TypeMark type={question.type} multiSelect={correctCount > 1} />
            <StatusStamp status={readiness.status} reason={readiness.reason} />
            <Stamp tone="neutral">
              {attempts.length} Employee Session{attempts.length === 1 ? "" : "s"} ·{" "}
              {previewRuns.length} Preview Run{previewRuns.length === 1 ? "" : "s"}
            </Stamp>
            {question.archived ? <Stamp tone="pending">Archived</Stamp> : null}
          </>
        }
        actions={
          <>
            <IconActionLink
              href={`/admin/questions/${question.key}/config`}
              label="Config"
              icon={<EditIcon aria-hidden="true" />}
            />
            {previewGate.ok ? (
              <IconActionLink
                href={`/admin/questions/${question.key}/examinee`}
                label="Preview"
                icon={<EyeIcon aria-hidden="true" />}
              />
            ) : (
              <span
                className="icon-btn icon-btn-disabled"
                role="link"
                aria-disabled="true"
                title={previewGate.reason}
                aria-label="Preview"
              >
                <EyeIcon aria-hidden="true" />
              </span>
            )}
            {previewGate.ok ? null : (
              <span className="max-w-[320px] text-[11.5px] leading-snug text-faint" title={previewGate.reason}>
                {previewGate.reason}
              </span>
            )}
          </>
        }
      />

      <ListControls
        mode="url"
        action={clearHref}
        spec={controlsSpec}
        value={controlsValue}
        resultCount={attempts.length + previewRuns.length}
        totalCount={registerRows.length}
        resultNoun="Session"
        resultNounPlural="Sessions"
        clearHref={filtered ? clearHref : undefined}
        className="mt-4"
      />

      {/* The page's orange rule is the only line above the first table (#184). */}
      {filters.origin !== "preview" ? (
      <section aria-label="Employee Sessions" className="mt-4">
        <div className="plate register-flush">
          <div className="plate-head">
            <h2 className="section-title">Employee Sessions</h2>
          </div>
          <div className="table-wrap">
            <table className="data register-table table-stack">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Score</th>
                  <th>Submission Time</th>
                  <th>Report</th>
                </tr>
              </thead>
              <tbody>
                {attempts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-muted" data-label="">
                      {filtered
                        ? "No employee Sessions match these filters. Clear or widen the filters to see more"
                        : "No employee Sessions yet. A Session appears here when an employee finishes a Question"}
                    </td>
                  </tr>
                ) : (
                  attempts.map((row) => {
                    const outcome = registerOutcome(row);
                    return (
                      <tr key={row.sessionId}>
                        <td data-label="Employee">
                          <span className="row-title">{row.employeeName ?? "Unknown employee"}</span>
                        </td>
                        <td data-label="Score">
                          <ScoreValue outcome={outcome} />
                        </td>
                        <td data-label="Submission Time">
                          <span className="num text-faint">{formatUtcTimestamp(row.endedAt)}</span>
                        </td>
                        <td data-label="">
                          <IconActionLink
                            href={`/sessions/${row.sessionId}`}
                            label={`Open report for ${row.employeeName ?? "Unknown employee"}`}
                            icon={<DocumentIcon aria-hidden="true" />}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      ) : null}
      {filters.origin !== "examinee" ? (
      <section aria-label="Preview Runs" className="mt-10">
        <div className="plate">
          <div className="plate-head">
            <h2 className="section-title">Preview Runs</h2>
          </div>
          <div className="table-wrap">
            <table className="data register-table table-stack">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>Preview Run</th>
                  <th>Score</th>
                  <th>Submission Time</th>
                  <th>Report</th>
                </tr>
              </thead>
              <tbody>
                {previewRuns.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-muted" data-label="">
                      {filtered
                        ? "No Preview Runs match these filters. Clear or widen the filters to see more"
                        : "No Preview Runs stored. Open the Examinee View or an Assessment preview as an admin to create one"}
                    </td>
                  </tr>
                ) : (
                  previewRuns.map((row) => {
                    const outcome = registerOutcome(row);
                    return (
                      <tr key={row.sessionId}>
                        <td data-label="Preview Run">
                          <span className="row-title">
                            {row.previewOrdinal !== null ? `Preview ${row.previewOrdinal}` : "Preview"}
                          </span>
                        </td>
                        <td data-label="Score">
                          <ScoreValue outcome={outcome} />
                        </td>
                        <td data-label="Submission Time">
                          <span className="num text-faint">{formatUtcTimestamp(row.endedAt)}</span>
                        </td>
                        <td data-label="">
                          <IconActionLink
                            href={`/sessions/${row.sessionId}`}
                            label={`Open report for ${row.previewOrdinal !== null ? `Preview ${row.previewOrdinal}` : "Preview"}`}
                            icon={<DocumentIcon aria-hidden="true" />}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      ) : null}
    </div>
  );
}
