/**
 * Small shared helpers for the provider package.
 *
 * Kept in one place so the adapter, fixture layer and configuration selector use
 * the same narrowing and error formatting instead of re-implementing them.
 */

import type { ProviderEvent } from "./types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The one non-retryable event a cancelled model run yields (#108). The examinee's
 * Stop control aborts the run; the engine records the interrupted attempt instead
 * of storing a fabricated reply.
 */
export function cancelledError(): ProviderEvent {
  return {
    type: "error",
    message: "The Turn was interrupted before the model finished replying.",
    code: "cancelled",
    retryable: false,
  };
}
