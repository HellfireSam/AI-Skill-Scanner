/**
 * Admin Assessments list mapping (#415).
 *
 * Pure coverage for the list-specific seam over the shared List controls (#414):
 * the declared toolbar (keyword, Status, Assessment type, Sort by), URL state
 * parsing and canonical hrefs, filtering/sorting, the Submission `N of M` label
 * from distinct submitted employees, and the eye Preview action's open/disabled
 * contract (first blocker reason and fallback).
 *
 * No database, browser or network.
 *
 * Run with: npm run test:admin-assessments-list
 */

import {
  ADMIN_ASSESSMENTS_LIST_PATH,
  ADMIN_ASSESSMENTS_LIST_SPEC,
  ADMIN_ASSESSMENT_PREVIEW_FALLBACK_REASON,
  adminAssessmentListRow,
  adminAssessmentPreviewAction,
  adminAssessmentSubmissionLabel,
  applyAdminAssessmentsListControls,
  parseAdminAssessmentsListState,
} from "../src/lib/admin-assessments-list";
import { listControlsHref } from "../src/lib/list-controls";
import type { AssessmentSummary } from "../src/lib/types";
import { assert, equal, suite } from "../tests/harness/index";

function summary(overrides: Partial<AssessmentSummary> = {}): AssessmentSummary {
  return {
    id: 1,
    name: "Prompt foundations",
    description: "Prompt foundations",
    status: "published",
    type: "Foundational AI Skills",
    questionCount: 2,
    examineeCount: 46,
    startedCount: 12,
    inProgressAttempts: 1,
    submittedAttempts: 5,
    submittedEmployeeCount: 5,
    previewRunCount: 0,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-03T10:00:00.000Z",
    ...overrides,
  };
}

const ROWS: AssessmentSummary[] = [
  summary({
    id: 1,
    name: "Prompt foundations",
    type: "Foundational AI Skills",
    status: "published",
    updatedAt: "2026-12-03T10:00:00.000Z",
  }),
  summary({
    id: 2,
    name: "Vendor spend audit",
    type: "Using AI Skills",
    status: "published",
    updatedAt: "2026-12-04T10:00:00.000Z",
  }),
  summary({
    id: 3,
    name: "Q3 customer insight",
    type: "Building AI Skills",
    status: "draft",
    updatedAt: "2026-12-02T10:00:00.000Z",
  }),
];

suite("admin-assessments-list", async () => {
  console.log("List controls spec");
  equal(
    ADMIN_ASSESSMENTS_LIST_SPEC.facets.map((facet) => facet.name),
    ["status", "type"],
    "the toolbar has Status and Assessment type facets",
  );
  const status = ADMIN_ASSESSMENTS_LIST_SPEC.facets[0]!;
  equal(status.label, "Status", "the Status facet is labelled Status");
  equal(status.allLabel, "All", "the Status facet has the All option");
  equal(
    status.options.map((option) => option.label),
    ["Published", "Draft"],
    "the Status facet options are Published and Draft",
  );
  const type = ADMIN_ASSESSMENTS_LIST_SPEC.facets[1]!;
  equal(type.label, "Assessment type", "the second facet is labelled Assessment type");
  equal(type.allLabel, "All types", "the Assessment type facet has the All types option");
  equal(
    type.options.map((option) => option.value),
    ["Foundational AI Skills", "Using AI Skills", "Building AI Skills"],
    "the Assessment type facet lists the three taxonomy types",
  );
  equal(
    ADMIN_ASSESSMENTS_LIST_SPEC.sortOptions.map((option) => option.label),
    ["Updated newest", "Name A–Z", "Status"],
    "Sort by offers Updated newest, Name A–Z and Status",
  );
  equal(ADMIN_ASSESSMENTS_LIST_SPEC.defaultSort, "updated", "Updated newest is the default sort");
  assert(ADMIN_ASSESSMENTS_LIST_SPEC.keywordPlaceholder === "Search assessments", "the keyword searches the Assessment name");

  console.log("URL-held state");
  equal(
    parseAdminAssessmentsListState({}),
    { keyword: "", filters: { status: "", type: "" }, sort: "updated" },
    "an empty URL is the unfiltered Updated newest view",
  );
  equal(
    parseAdminAssessmentsListState({
      q: "  vendor ",
      status: "draft",
      type: "Using AI Skills",
      sort: "name",
    }),
    {
      keyword: "vendor",
      filters: { status: "draft", type: "Using AI Skills" },
      sort: "name",
    },
    "keyword, Status, Assessment type and Sort by parse from the URL",
  );
  equal(
    parseAdminAssessmentsListState({ status: "archived", type: "Unknown", sort: "bogus" }),
    {
      keyword: "",
      filters: { status: "", type: "" },
      sort: "updated",
    },
    "unknown facet and sort values degrade to All / the default sort",
  );
  equal(
    listControlsHref(
      ADMIN_ASSESSMENTS_LIST_PATH,
      parseAdminAssessmentsListState({
        q: "audit",
        status: "published",
        type: "Using AI Skills",
        sort: "status",
      }),
      ADMIN_ASSESSMENTS_LIST_SPEC,
    ),
    "/admin/assessments?q=audit&status=published&type=Using+AI+Skills&sort=status",
    "the canonical URL holds every active control",
  );
  equal(
    listControlsHref(
      ADMIN_ASSESSMENTS_LIST_PATH,
      parseAdminAssessmentsListState({}),
      ADMIN_ASSESSMENTS_LIST_SPEC,
    ),
    "/admin/assessments",
    "the default state serialises to the bare list route",
  );

  console.log("Filtering and sorting");
  equal(
    applyAdminAssessmentsListControls(ROWS, parseAdminAssessmentsListState({})).map((row) => row.id),
    [2, 1, 3],
    "the default sort is Updated newest (descending updatedAt)",
  );
  equal(
    applyAdminAssessmentsListControls(ROWS, parseAdminAssessmentsListState({ sort: "name" })).map(
      (row) => row.name,
    ),
    ["Prompt foundations", "Q3 customer insight", "Vendor spend audit"],
    "Name A–Z sorts by name",
  );
  equal(
    applyAdminAssessmentsListControls(ROWS, parseAdminAssessmentsListState({ sort: "status" })).map(
      (row) => row.status,
    ),
    ["draft", "published", "published"],
    "Status sorts Draft before Published",
  );
  equal(
    applyAdminAssessmentsListControls(
      ROWS,
      parseAdminAssessmentsListState({ q: "vendor" }),
    ).map((row) => row.name),
    ["Vendor spend audit"],
    "the keyword matches the Assessment name only",
  );
  equal(
    applyAdminAssessmentsListControls(
      ROWS,
      parseAdminAssessmentsListState({ q: "PrompT" }),
    ).map((row) => row.name),
    ["Prompt foundations"],
    "name matching is case-insensitive",
  );
  equal(
    applyAdminAssessmentsListControls(
      ROWS,
      parseAdminAssessmentsListState({ status: "draft" }),
    ).map((row) => row.name),
    ["Q3 customer insight"],
    "Status filters to Draft",
  );
  equal(
    applyAdminAssessmentsListControls(
      ROWS,
      parseAdminAssessmentsListState({ type: "Using AI Skills" }),
    ).map((row) => row.name),
    ["Vendor spend audit"],
    "Assessment type filters to the selected type",
  );
  equal(
    applyAdminAssessmentsListControls(
      ROWS,
      parseAdminAssessmentsListState({ q: "audit", status: "draft", type: "Using AI Skills" }),
    ),
    [],
    "keyword and facets compose to an honest no-match result",
  );

  console.log("Submission label");
  equal(
    adminAssessmentSubmissionLabel({ submittedEmployeeCount: 0, examineeCount: 46 }),
    "0 of 46",
    "no submitted Attempt reads 0 of the named Examinees",
  );
  equal(
    adminAssessmentSubmissionLabel({ submittedEmployeeCount: 5, examineeCount: 46 }),
    "5 of 46",
    "distinct submitters read N of M",
  );
  equal(
    adminAssessmentSubmissionLabel({ submittedEmployeeCount: 2, examineeCount: 0 }),
    "2 of 0",
    "the label does not hide a count behind a dash",
  );

  console.log("Icon row actions and Preview gate");
  const open = adminAssessmentPreviewAction(7, { ok: true, reason: "" });
  equal(open.disabled, false, "an open gate enables the eye Preview");
  equal(open.href, "/admin/assessments/7/preview", "the open Preview links to the preview route");
  equal(open.reason, "", "an open gate has no reason");
  const blocked = adminAssessmentPreviewAction(7, {
    ok: false,
    reason: "No output rubric fields configured.",
  });
  equal(blocked.disabled, true, "a closed gate disables the eye Preview");
  equal(blocked.href, null, "a disabled Preview has no href");
  equal(blocked.reason, "No output rubric fields configured.", "the first blocker reason is kept word for word");
  equal(
    adminAssessmentPreviewAction(7, { ok: false, reason: "" }).reason,
    ADMIN_ASSESSMENT_PREVIEW_FALLBACK_REASON,
    "an empty gate reason falls back to the honest unavailable sentence",
  );
  equal(
    adminAssessmentPreviewAction(7, undefined).reason,
    ADMIN_ASSESSMENT_PREVIEW_FALLBACK_REASON,
    "a missing gate uses the same fallback",
  );

  const row = adminAssessmentListRow(
    summary({
      id: 9,
      name: "Vendor spend audit",
      type: "Using AI Skills",
      submittedEmployeeCount: 3,
      examineeCount: 8,
    }),
    { ok: false, reason: "No output rubric fields configured." },
  );
  equal(row.name, "Vendor spend audit", "the row carries the name link text");
  equal(row.editHref, "/admin/assessments/9", "the name link and Edit action open the builder");
  equal(row.type, "Using AI Skills", "the row carries the Assessment type for its own column");
  equal(row.submission, "3 of 8", "the row's Submission column reads N of M");
  equal(row.preview.disabled, true, "the row preview follows the gate");
  equal(row.preview.reason, "No output rubric fields configured.", "the row exposes the blocker reason");
  const openRow = adminAssessmentListRow(summary({ id: 10 }), { ok: true, reason: "" });
  equal(openRow.previewHref, "/admin/assessments/10/preview", "an open row previews the Assessment");
});
