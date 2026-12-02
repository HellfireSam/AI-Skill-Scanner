/**
 * Malware scanner selection from environment configuration.
 *
 * `MALWARE_SCANNER=deterministic` (the default) keeps the offline demo and tests
 * dependency-free; deployment sets `MALWARE_SCANNER=clamav` with
 * `CLAMAV_HOST`/`CLAMAV_PORT`, so an unscanned upload is rejected whenever clamd
 * is unreachable.
 */

import { loadEnv } from "../env";
import { ClamAvScanner } from "./clamav";
import { DeterministicScanner } from "./deterministic";
import type { MalwareScanner } from "./types";

export type MalwareScannerMode = "deterministic" | "clamav";

export function getMalwareScannerMode(): MalwareScannerMode {
  loadEnv();
  const raw = (process.env.MALWARE_SCANNER ?? "deterministic").trim().toLowerCase();
  if (raw !== "deterministic" && raw !== "clamav") {
    throw new Error(`MALWARE_SCANNER must be "deterministic" or "clamav" (got "${process.env.MALWARE_SCANNER}").`);
  }
  return raw;
}

const globalForScanner = globalThis as unknown as { __pfeMalwareScanner?: MalwareScanner };

export function createMalwareScanner(mode: MalwareScannerMode = getMalwareScannerMode()): MalwareScanner {
  if (mode === "deterministic") return new DeterministicScanner();
  loadEnv();
  const host = (process.env.CLAMAV_HOST ?? "").trim();
  const port = Number(process.env.CLAMAV_PORT ?? "3310");
  if (!host) throw new Error("MALWARE_SCANNER=clamav requires CLAMAV_HOST.");
  if (!Number.isInteger(port) || port <= 0) throw new Error("CLAMAV_PORT must be a positive integer.");
  return new ClamAvScanner({
    host,
    port,
    timeoutMs: Number(process.env.CLAMAV_TIMEOUT_MS ?? "10000"),
  });
}

export function getMalwareScanner(): MalwareScanner {
  globalForScanner.__pfeMalwareScanner ??= createMalwareScanner();
  return globalForScanner.__pfeMalwareScanner;
}

/** Test hook: drop the singleton so the next call re-reads the environment. */
export function resetMalwareScannerForTests(): void {
  globalForScanner.__pfeMalwareScanner = undefined;
}

export type { MalwareScanner, ScanInput, ScanResult, ScanStatus } from "./types";
