import crypto from "node:crypto";
import { stableStringify } from "./canonical";

export { stableStringify };

export function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

/** SHA-256 of raw bytes (uploads, generated documents); hex, matching {@link sha256}. */
export function sha256Bytes(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export function shortHash(input: string, length = 10): string {
  return sha256(input).slice(0, length);
}
