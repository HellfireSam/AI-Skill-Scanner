/**
 * Browser-side helper for the queued Validation trigger.
 *
 * Both the Validation certificate and the read-only Harness Profile expose a
 * replay action, so the POST contract (202 queued, 409 in flight, other errors)
 * lives here once instead of being re-implemented by each client component.
 */

import type { ValidationRecord } from "./types";

export type TriggerValidationResult =
  | { kind: "queued"; validation: ValidationRecord }
  | { kind: "in-flight" }
  | { kind: "error"; message: string };

interface TriggerResponse {
  ok?: boolean;
  code?: string;
  error?: string;
  validation?: ValidationRecord;
}

export async function triggerValidation(questionKey: string): Promise<TriggerValidationResult> {
  const response = await fetch(`/api/questions/${encodeURIComponent(questionKey)}/validate`, {
    method: "POST",
    headers: { accept: "application/json" },
  });
  const data = (await response.json().catch(() => ({}))) as TriggerResponse;
  if (response.status === 202 && data.ok === true && data.validation) {
    return { kind: "queued", validation: data.validation };
  }
  if (response.status === 409 && data.code === "VALIDATION_IN_FLIGHT") {
    return { kind: "in-flight" };
  }
  return { kind: "error", message: data.error ?? "Validation could not be queued." };
}
