/**
 * The admin Session report CSV export (#418).
 *
 * Built from the same Session report read model the page renders — never a
 * second query — and one row per Rubric Field, with the report and Session
 * metadata repeated on every row so a single downloaded file is self-describing.
 * The export carries assessment evidence only: no transcript, full Submission /
 * Deliverable body, Material body or Artifact content enters a cell. The short
 * Evidence column is the stored judge evidence note (which may quote a brief
 * excerpt of the deliverable, as the on-page field evidence does).
 *
 * Escaping is RFC 4180: a cell containing a comma, quote or line break is quoted
 * and its quotes are doubled; an authored newline stays inside its quoted cell.
 */

import { formatScore } from "./format";
import { normaliseFieldTarget, scoringRuleLabel } from "./scoring-rules";
import { NO_EVIDENCE_TEXT, displayWeightedTotal } from "./scoring";
import { ATTEMPT_STATUS_COPY, SESSION_STATUS_COPY } from "./vocabulary";
import {
  ATTEMPT_AGGREGATION_LABELS,
  DIMENSION_LABELS,
  QUESTION_TYPE_LABELS,
  type FieldResult,
  type RubricField,
} from "./types";
import type { SessionReport } from "./engine/session-report";

/** The CSV header, in column order. */
export const SESSION_REPORT_CSV_COLUMNS = [
  "Session id",
  "Question title",
  "Question type",
  "Assessment",
  "Assessment version",
  "Assessment attempt",
  "Examinee",
  "Department",
  "Session origin",
  "Session status",
  "Attempt status",
  "Attempt policy",
  "Session score",
  "Dimension weights",
  "Dimension scores",
  "Dimension",
  "Field",
  "Scoring rule",
  "Target",
  "Weight",
  "Outcome / value",
  "Score",
  "Assessment criteria",
  "Question-specific guidance",
  "Assessor scoring criteria",
  "Evidence",
] as const;

/** Escapes one cell for CSV (RFC 4180). */
export function csvEscape(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Joins columns into one CSV line. */
export function csvRow(values: readonly (string | number | boolean | null | undefined)[]): string {
  return values.map(csvEscape).join(",");
}

/** Joins a header and rows into a complete CSV document with a trailing newline. */
export function serialiseCsv(
  columns: readonly string[],
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
): string {
  return `${[csvRow(columns), ...rows.map(csvRow)].join("\n")}\n`;
}

function attemptPolicyText(report: SessionReport): string {
  const attempt = report.attempt;
  if (!attempt) return report.preview ? "Preview Run — no Attempt" : "";
  const limit = attempt.unlimitedAttempts
    ? "Unlimited attempts"
    : `${attempt.maxAttempts} attempt${attempt.maxAttempts === 1 ? "" : "s"}`;
  return `${limit} · ${ATTEMPT_AGGREGATION_LABELS[attempt.attemptAggregation]}`;
}

function dimensionWeightsText(report: SessionReport): string {
  if (!report.result) return "";
  return report.result.dimensions.map((dimension) => `${dimension.label}: ${dimension.weight}`).join("; ");
}

function dimensionScoresText(report: SessionReport): string {
  if (!report.result) return "";
  return report.result.dimensions
    .map((dimension) => `${dimension.label}: ${dimension.score === null ? "" : formatScore(dimension.score)}`)
    .join("; ");
}

function sessionScoreText(report: SessionReport): string {
  const score =
    (report.result ? displayWeightedTotal(report.result) : null) ?? report.attempt?.weightedTotal ?? null;
  return score === null ? "" : formatScore(score);
}

function outcomeValue(field: Pick<FieldResult, "value" | "elicited">): string {
  if (field.elicited === false) return "Not elicited";
  if (field.value === null || field.value === undefined) return "";
  if (typeof field.value === "boolean") return field.value ? "true" : "false";
  return String(field.value);
}

function shortEvidence(field: FieldResult): string {
  const evidence = (field.evidence ?? "").trim();
  if (evidence !== "" && evidence !== NO_EVIDENCE_TEXT) return field.evidence;
  if (field.elicited === false && field.elicitReason) return field.elicitReason;
  return "";
}

function targetText(field: Pick<FieldResult, "kind" | "target">): string {
  return field.kind === "boolean" ? "" : String(normaliseFieldTarget(field.kind, field.target));
}

function resultRowCells(
  report: SessionReport,
  field: FieldResult,
): (string | number | boolean | null | undefined)[] {
  return [
    DIMENSION_LABELS[field.dimension],
    field.label,
    scoringRuleLabel(field.kind),
    targetText(field),
    field.weight,
    outcomeValue(field),
    field.score === null ? "" : formatScore(field.score),
    field.description,
    report.fieldGuidance[field.key] ?? "",
    field.criteria ?? "",
    shortEvidence(field),
  ];
}

function unscoredFieldRowCells(
  report: SessionReport,
  field: RubricField,
): (string | number | boolean | null | undefined)[] {
  return [
    DIMENSION_LABELS[field.dimension],
    field.label,
    scoringRuleLabel(field.kind),
    targetText(field),
    field.weight,
    "",
    "",
    field.description,
    report.fieldGuidance[field.key] ?? (field.guidance ?? ""),
    "",
    "",
  ];
}

/**
 * Builds the Session report CSV from its one read model. A scored record lists
 * the stored Rubric Field results; an unscored record lists the pinned Rubric
 * Fields with blank outcomes, so no evidence is fabricated.
 */
export function buildSessionReportCsv(
  report: SessionReport,
  pinnedFields: readonly RubricField[] = [],
): string {
  const metadata: (string | number | boolean | null | undefined)[] = [
    report.sessionId,
    report.questionTitle,
    QUESTION_TYPE_LABELS[report.questionType],
    report.assessmentName ?? "",
    report.assessmentVersion ?? "",
    report.assessmentAttemptNumber ?? "",
    report.employee ? report.employee.name : "Not attributed — Preview Session",
    report.departmentName,
    report.preview ? "Preview Run" : "Employee Session",
    SESSION_STATUS_COPY[report.status]?.label ?? report.status,
    report.attempt ? (ATTEMPT_STATUS_COPY[report.attempt.status]?.label ?? report.attempt.status) : "",
    attemptPolicyText(report),
    sessionScoreText(report),
    dimensionWeightsText(report),
    dimensionScoresText(report),
  ];
  const rows: (string | number | boolean | null | undefined)[][] = [];
  if (report.result) {
    for (const field of report.result.fieldResults) rows.push([...metadata, ...resultRowCells(report, field)]);
    for (const field of report.result.promptFieldResults) rows.push([...metadata, ...resultRowCells(report, field)]);
  } else {
    for (const field of pinnedFields) rows.push([...metadata, ...unscoredFieldRowCells(report, field)]);
  }
  return serialiseCsv(SESSION_REPORT_CSV_COLUMNS, rows);
}
