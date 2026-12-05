/**
 * Calibration arithmetic for the Conversation instrument (ADR-0036, #62).
 *
 * Pure and dependency-free: the re-judge/agreement script and the two-rater
 * worksheet use these functions so the operator tooling and the documented study
 * agree on the arithmetic. **κ is a claim-level gate, never a readiness gate**
 * (ADR-0036 decision 6): the starting bar is per-field Cohen's κ ≥ 0.6 between two
 * independent human raters, and fields below it are rewritten or dropped.
 */

import type { FieldDimension, FieldKind } from "./types";

/** One judge pass's per-field verdict, the unit agreement is computed over. */
export interface AgreementVerdict {
  value: number | boolean;
  elicited: boolean;
}

export interface FieldAgreement {
  fieldKey: string;
  /** The final value across passes (majority for booleans, rounded mean for counts). */
  finalValue: number | boolean;
  /** Final elicitation state (majority). */
  finalElicited: boolean;
  /** Share of passes that matched the final value, 0–1 (rounded to two decimals). */
  agreement: number;
  /** How many passes returned a verdict for this field. */
  passes: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Per-field judge self-agreement across repeated passes: majority/mean decides the
 * final value, and the reported agreement is the share of passes that matched it.
 */
export function fieldAgreementAcrossPasses(
  passes: Array<Record<string, AgreementVerdict>>,
): FieldAgreement[] {
  if (passes.length === 0) return [];
  const keys = new Set<string>();
  for (const pass of passes) for (const key of Object.keys(pass)) keys.add(key);
  const result: FieldAgreement[] = [];
  for (const fieldKey of keys) {
    const verdicts = passes
      .map((pass) => pass[fieldKey])
      .filter((verdict): verdict is AgreementVerdict => verdict !== undefined);
    if (verdicts.length === 0) continue;
    const first = verdicts[0];
    let finalValue: number | boolean;
    if (typeof first.value === "boolean") {
      const trueVotes = verdicts.filter((verdict) => verdict.value === true).length;
      finalValue = trueVotes * 2 > verdicts.length;
    } else {
      const ordered = verdicts.map((verdict) => Number(verdict.value)).sort((a, b) => a - b);
      finalValue = ordered[Math.floor(ordered.length / 2)];
    }
    const finalElicited = verdicts.filter((verdict) => verdict.elicited).length * 2 > verdicts.length;
    const agreeing = verdicts.filter((verdict) => verdict.value === finalValue).length;
    result.push({
      fieldKey,
      finalValue,
      finalElicited,
      agreement: round2(agreeing / verdicts.length),
      passes: verdicts.length,
    });
  }
  return result.sort((a, b) => (a.fieldKey < b.fieldKey ? -1 : 1));
}

/**
 * Cohen's κ for two raters' binary labels (1 = behaviour present, 0 = absent).
 * Returns null when the sample cannot support κ (fewer than two rows or no
 * variance in either rater's labels), so a tiny pilot is never over-read.
 */
export function cohensKappa(raterA: number[], raterB: number[]): number | null {
  if (raterA.length !== raterB.length || raterA.length < 2) return null;
  if (raterA.some((value) => value !== 0 && value !== 1) || raterB.some((value) => value !== 0 && value !== 1)) {
    return null;
  }
  const total = raterA.length;
  let observed = 0;
  let aOnes = 0;
  let bOnes = 0;
  for (let index = 0; index < total; index += 1) {
    if (raterA[index] === raterB[index]) observed += 1;
    if (raterA[index] === 1) aOnes += 1;
    if (raterB[index] === 1) bOnes += 1;
  }
  if (aOnes === 0 || aOnes === total) return null;
  if (bOnes === 0 || bOnes === total) return null;
  const pObserved = observed / total;
  const pA = aOnes / total;
  const pB = bOnes / total;
  const pExpected = pA * pB + (1 - pA) * (1 - pB);
  if (pExpected >= 1) return null;
  return round2((pObserved - pExpected) / (1 - pExpected));
}

/** The documented starting bar for a field to stay in the instrument (ADR-0036). */
export const KAPPA_THRESHOLD = 0.6;

export type CalibrationDecision = "keep" | "rewrite" | "drop";

/**
 * The documented consequence of a field's κ: at or above the bar keep the field,
 * between 0.4 and 0.6 rewrite it (the behaviour may be real but the wording is
 * ambiguous), below 0.4 drop it. A missing κ (no variance/tiny sample) is a
 * rewrite: the study must run on more Attempts before the field is trusted.
 */
export function calibrationDecision(kappa: number | null): CalibrationDecision {
  if (kappa === null) return "rewrite";
  if (kappa >= KAPPA_THRESHOLD) return "keep";
  if (kappa >= 0.4) return "rewrite";
  return "drop";
}

/** One printable row of the two-rater worksheet. */
export interface RaterWorksheetRow {
  attemptId: number;
  employeeName: string | null;
  questionKey: string;
  fieldKey: string;
  fieldLabel: string;
  dimension: FieldDimension;
  kind: FieldKind;
  /** The judge's value/elicitation, printed for reference but never a rater label. */
  judgeValue: string;
  judgeElicited: boolean;
  /** Rater columns start blank; the study fills them by hand or the κ command reads them. */
  rater1: "" | number;
  rater2: "" | number;
  kappa: number | null;
  decision: CalibrationDecision | null;
}

/** A CSV cell that never breaks the column layout. */
export function csvCell(value: string | number | null | boolean): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function worksheetCsv(rows: RaterWorksheetRow[]): string {
  const header = [
    "attemptId",
    "employee",
    "questionKey",
    "fieldKey",
    "fieldLabel",
    "dimension",
    "kind",
    "judgeValue",
    "judgeElicited",
    "rater1",
    "rater2",
    "kappa",
    "decision",
  ];
  const lines = rows.map((row) =>
    [
      row.attemptId,
      row.employeeName ?? "",
      row.questionKey,
      row.fieldKey,
      row.fieldLabel,
      row.dimension,
      row.kind,
      row.judgeValue,
      row.judgeElicited ? 1 : 0,
      row.rater1,
      row.rater2,
      row.kappa,
      row.decision,
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n") + "\n";
}

/** The agreement report's per-field CSV. */
export function agreementCsv(agreements: FieldAgreement[]): string {
  const header = ["fieldKey", "finalValue", "finalElicited", "agreement", "passes"];
  const lines = agreements.map((entry) =>
    [entry.fieldKey, entry.finalValue, entry.finalElicited ? 1 : 0, entry.agreement, entry.passes]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n") + "\n";
}
