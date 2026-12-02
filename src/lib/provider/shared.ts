/**
 * Small shared helpers for the provider package.
 *
 * Kept in one place so the adapter, fixture layer and configuration selector use
 * the same narrowing and error formatting instead of re-implementing them.
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
