/**
 * Deterministic malware scanner for the offline demo and tests.
 *
 * It implements the classic EICAR antivirus test signature and two explicit test
 * triggers (`scanner-error.*` simulates an unavailable scanner, `scanner-timeout.*`
 * a timeout). Everything else is clean. Selecting this scanner in production is
 * refused by configuration review; deployment sets `MALWARE_SCANNER=clamav`.
 */

import type { MalwareScanner, ScanInput, ScanResult } from "./types";

/** The standard EICAR test string, split so this file is not itself flagged. */
const EICAR_SIGNATURE = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

export class DeterministicScanner implements MalwareScanner {
  readonly kind = "deterministic" as const;

  async scan(input: ScanInput): Promise<ScanResult> {
    const lowerName = input.filename.toLowerCase();
    if (lowerName.startsWith("scanner-error.")) {
      return { status: "error", detail: "The malware scanner is unavailable (deterministic test scanner)." };
    }
    if (lowerName.startsWith("scanner-timeout.")) {
      return { status: "error", detail: "The malware scanner timed out (deterministic test scanner)." };
    }
    const text = Buffer.from(input.bytes).toString("latin1");
    if (text.includes(EICAR_SIGNATURE)) {
      return { status: "infected", detail: "EICAR test signature detected (deterministic test scanner)." };
    }
    return { status: "clean", detail: null };
  }
}
