/**
 * Pure mapping and query helpers for the Admin Assessments list (#415).
 *
 * The list consumes the shared List controls (#414): keyword over the
 * Assessment name, Status (All / Published / Draft), Assessment type (All types
 * plus the three taxonomy types) and `Sort by` (Updated newest default, Name
 * A–Z, Status). The state lives in the URL through the pure helpers in
 * `list-controls.ts`; this module owns the list-specific spec, row sort/filter
 * application, the row view model (Submission `N of M`, Assessment type and the
 * eye/bin/pen actions) and the disabled Preview reason fallback.
 *
 * No React, database, repository or server imports: the page and the fast test
 * suite share this one seam.
 */

import { ASSESSMENT_TYPES, type AssessmentType } from "./classification-taxonomy";
import {
  filterListRows,
  parseListControls,
  sortListItems,
  type ListControlsSpec,
  type ListControlsState,
  type ListSearchParams,
} from "./list-controls";
import type { AssessmentStatus, AssessmentSummary } from "./types";

/** The route the URL-held List controls toolbar navigates to. */
export const ADMIN_ASSESSMENTS_LIST_PATH = "/admin/assessments";

export type AdminAssessmentsSort = "updated" | "name" | "status";

/** The list's declared List controls; serialisable and shared by page and tests. */
export const ADMIN_ASSESSMENTS_LIST_SPEC: ListControlsSpec<AdminAssessmentsSort> = {
  facets: [
    {
      name: "status",
      label: "Status",
      allLabel: "All",
      options: [
        { value: "published", label: "Published" },
        { value: "draft", label: "Draft" },
      ],
    },
    {
      name: "type",
      label: "Assessment type",
      allLabel: "All types",
      options: ASSESSMENT_TYPES.map((type) => ({ value: type, label: type })),
    },
  ],
  sortOptions: [
    { value: "updated", label: "Updated newest" },
    { value: "name", label: "Name A–Z" },
    { value: "status", label: "Status" },
  ],
  defaultSort: "updated",
  keywordLabel: "Keyword",
  keywordPlaceholder: "Search assessments",
  controlLabel: "Assessment list controls",
};

/** Parses the URL (Next `searchParams` or a browser `URLSearchParams`). */
export function parseAdminAssessmentsListState(
  source: ListSearchParams,
): ListControlsState<AdminAssessmentsSort> {
  return parseListControls(source, ADMIN_ASSESSMENTS_LIST_SPEC);
}

/**
 * Filters by keyword (name), Status and Assessment type, then applies the sort.
 * Invalid URL values were already degraded by `parseAdminAssessmentsListState`.
 */
export function applyAdminAssessmentsListControls(
  assessments: readonly AssessmentSummary[],
  state: ListControlsState<AdminAssessmentsSort>,
): AssessmentSummary[] {
  const filtered = filterListRows(assessments, state, {
    keyword: (assessment) => assessment.name,
    facets: (assessment) => ({ status: assessment.status, type: assessment.type }),
  });
  switch (state.sort) {
    case "name":
      return sortListItems(filtered, (assessment) => assessment.name, "asc");
    case "status":
      return sortListItems(filtered, (assessment) => assessment.status, "asc");
    case "updated":
    default:
      return sortListItems(filtered, (assessment) => assessment.updatedAt, "desc");
  }
}

/** The Submission column: distinct submitter employees out of the named Examinees. */
export function adminAssessmentSubmissionLabel(
  row: Pick<AssessmentSummary, "submittedEmployeeCount" | "examineeCount">,
): string {
  return `${row.submittedEmployeeCount} of ${row.examineeCount}`;
}

/** The quoted fallback when a Preview gate carries no reason. */
export const ADMIN_ASSESSMENT_PREVIEW_FALLBACK_REASON =
  "Preview is not available for this Assessment.";

export interface AdminAssessmentPreviewAction {
  /** Whether the eye action is disabled (the material-valid gate is closed). */
  disabled: boolean;
  /** The preview href when enabled; `null` when disabled. */
  href: string | null;
  /** The first blocker's reason when disabled; `""` when enabled. */
  reason: string;
}

export interface AdminAssessmentListRow {
  id: number;
  name: string;
  type: AssessmentType;
  status: AssessmentStatus;
  examineeCount: number;
  questionCount: number;
  /** `N of M` from distinct submitted employees and named Examinees. */
  submission: string;
  /** `/admin/assessments/<id>` — the name link and the pen Edit action. */
  editHref: string;
  /** The eye Preview action: link when open, disabled eye with reason when blocked. */
  preview: AdminAssessmentPreviewAction;
  /** `/admin/assessments/<id>/preview` when the gate is open. */
  previewHref: string;
}

/** The minimal gate shape the row mapping needs (an `AssessmentPreviewGate` fits). */
export type AdminAssessmentPreviewGateLike =
  | { ok: boolean; reason?: string | null }
  | null
  | undefined;

/** The eye Preview action for one row given its material-valid gate. */
export function adminAssessmentPreviewAction(
  assessmentId: number,
  gate: AdminAssessmentPreviewGateLike,
): AdminAssessmentPreviewAction {
  const previewHref = `/admin/assessments/${assessmentId}/preview`;
  if (gate?.ok) {
    return { disabled: false, href: previewHref, reason: "" };
  }
  const reason = gate?.reason?.trim();
  return {
    disabled: true,
    href: null,
    reason: reason ? reason : ADMIN_ASSESSMENT_PREVIEW_FALLBACK_REASON,
  };
}

/** Maps one list summary and its preview gate into the row the page renders. */
export function adminAssessmentListRow(
  assessment: AssessmentSummary,
  gate: AdminAssessmentPreviewGateLike,
): AdminAssessmentListRow {
  const editHref = `/admin/assessments/${assessment.id}`;
  const preview = adminAssessmentPreviewAction(assessment.id, gate);
  return {
    id: assessment.id,
    name: assessment.name,
    type: assessment.type,
    status: assessment.status,
    examineeCount: assessment.examineeCount,
    questionCount: assessment.questionCount,
    submission: adminAssessmentSubmissionLabel(assessment),
    editHref,
    preview,
    previewHref: preview.href ?? editHref,
  };
}
