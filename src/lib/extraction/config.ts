/**
 * Extraction limits (ADR-0029).
 *
 * Extraction bounds CPU and output size before an Asset records anything: the
 * bytes cap is checked before parsing, the character cap truncates with a
 * recorded flag, and the timeout bounds the caller. The adapters cannot be
 * force-killed in-process (the no-sandbox stance is deliberate), so the byte and
 * character caps are the real resource bounds.
 */

import type { ExtractionConfig } from "./types";

export const DEFAULT_EXTRACTION_MAX_CHARACTERS = 120_000;
export const DEFAULT_EXTRACTION_TIMEOUT_MS = 10_000;
export const DEFAULT_EXTRACTION_MAX_BYTES = 10 * 1024 * 1024;

export class ExtractionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionConfigError";
  }
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ExtractionConfigError(`${name} must be a positive whole number (got "${value}").`);
  }
  return parsed;
}

/** Resolves the deployment's extraction limits, validating them like boot config. */
export function resolveExtractionConfig(env: NodeJS.ProcessEnv = process.env): ExtractionConfig {
  return {
    maxCharacters: positiveInteger(
      env.EXTRACTION_MAX_CHARACTERS,
      DEFAULT_EXTRACTION_MAX_CHARACTERS,
      "EXTRACTION_MAX_CHARACTERS",
    ),
    timeoutMs: positiveInteger(env.EXTRACTION_TIMEOUT_MS, DEFAULT_EXTRACTION_TIMEOUT_MS, "EXTRACTION_TIMEOUT_MS"),
    maxBytes: positiveInteger(env.EXTRACTION_MAX_BYTES, DEFAULT_EXTRACTION_MAX_BYTES, "EXTRACTION_MAX_BYTES"),
  };
}
