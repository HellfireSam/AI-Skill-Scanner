"use client";

/**
 * The small `i` beside a field label whose hint appears on hover and focus.
 *
 * Shared by the workbench's Temperature, guardrail-confidence and rubric controls
 * so the shipped hint pattern (ticket T-20261214-001 round 5) is authored once.
 * The hint stays in the accessibility tree through `aria-describedby`, so it is
 * not a pointer-only affordance.
 */

import type { ReactNode } from "react";
import { InfoIcon } from "@/components/icons";

export function FieldInfo({
  hintId,
  label,
  hint,
}: {
  hintId: string;
  label: string;
  /** Plain text, or composed content such as the full rule-hint list (#222). */
  hint: ReactNode;
}) {
  return (
    <span className="field-info">
      <button type="button" className="field-info-btn" aria-label={`About ${label}`} aria-describedby={hintId}>
        <InfoIcon className="icon-sm" />
      </button>
      <span role="tooltip" id={hintId} className="field-info-tip">
        {hint}
      </span>
    </span>
  );
}
