/**
 * Malware scanning port.
 *
 * A file is scanned before it is stored and recorded. `clean` may be attached to
 * a Submission; `infected` is rejected and never recorded; `error` (scanner
 * unavailable, timeout, unexpected reply) also rejects — the pilot never records
 * or attaches an unscanned file.
 */

export type ScanStatus = "clean" | "infected" | "error";

export interface ScanInput {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface ScanResult {
  status: ScanStatus;
  detail: string | null;
}

export interface MalwareScanner {
  readonly kind: "deterministic" | "clamav";
  scan(input: ScanInput): Promise<ScanResult>;
}
