/**
 * Canonical serialisation shared by client authoring drafts (#355) and the
 * server's fingerprint computation. Pure and dependency-free: no Node built-ins,
 * environment, database or React imports. SHA-256/fingerprint computation stays
 * server-side in `hash.ts` and `question-configuration.ts`.
 */

/** Stable JSON: object keys sorted recursively, arrays preserved in order. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) out[key] = sortValue(obj[key]);
    return out;
  }
  return value;
}
