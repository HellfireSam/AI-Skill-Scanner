/**
 * Short-lived signed download URLs for Artifacts.
 *
 * A download URL carries the Artifact id, an expiry and an HMAC over both, signed
 * with a server-side secret. Storage credentials never reach the browser: the
 * app verifies the token and streams the object itself, so an S3 signed URL (and
 * therefore the bucket endpoint/credentials) is never exposed.
 */

import crypto from "node:crypto";
import { loadEnv } from "./env";

export const DEFAULT_ARTIFACT_URL_TTL_SECONDS = 300;

function signingSecret(): string {
  loadEnv();
  const secret = (process.env.ARTIFACT_URL_SECRET ?? process.env.AUTH_SECRET ?? "").trim();
  if (!secret) {
    throw new Error(
      "ARTIFACT_URL_SECRET (or AUTH_SECRET) must be configured before an Artifact download URL can be signed.",
    );
  }
  return secret;
}

function signature(artifactId: number, organizationId: number, expiresAt: number): string {
  return crypto
    .createHmac("sha256", signingSecret())
    .update(`${artifactId}:${organizationId}:${expiresAt}`)
    .digest("hex");
}

export interface SignedArtifactUrl {
  url: string;
  expiresAt: string;
}

/** Builds an app-relative download URL valid for `ttlSeconds`. */
export function createArtifactDownloadUrl(
  artifactId: number,
  organizationId: number,
  options: { ttlSeconds?: number; now?: number } = {},
): SignedArtifactUrl {
  const ttl = Math.max(1, Math.floor(options.ttlSeconds ?? DEFAULT_ARTIFACT_URL_TTL_SECONDS));
  const expiresAtSeconds = Math.floor((options.now ?? Date.now()) / 1000) + ttl;
  const sig = signature(artifactId, organizationId, expiresAtSeconds);
  return {
    url: `/api/artifacts/${artifactId}/download?org=${organizationId}&expires=${expiresAtSeconds}&sig=${sig}`,
    expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
  };
}

export type ArtifactUrlVerification =
  | { ok: true; artifactId: number; organizationId: number }
  | { ok: false; code: "MALFORMED" | "EXPIRED" | "BAD_SIGNATURE"; message: string };

/** Verifies a signed download token (constant-time signature comparison). */
export function verifyArtifactDownloadUrl(
  artifactIdRaw: string | number,
  organizationIdRaw: string | number,
  expiresRaw: string | null,
  signatureRaw: string | null,
  now: number = Date.now(),
): ArtifactUrlVerification {
  const artifactId = Number(artifactIdRaw);
  const organizationId = Number(organizationIdRaw);
  const expires = Number(expiresRaw);
  if (
    !Number.isInteger(artifactId) ||
    artifactId <= 0 ||
    !Number.isInteger(organizationId) ||
    organizationId <= 0 ||
    !Number.isFinite(expires) ||
    !signatureRaw
  ) {
    return { ok: false, code: "MALFORMED", message: "The download link is malformed." };
  }
  if (expires * 1000 <= now) {
    return { ok: false, code: "EXPIRED", message: "The download link has expired." };
  }
  const expected = signature(artifactId, organizationId, expires);
  const provided = signatureRaw.trim().toLowerCase();
  const valid =
    provided.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
  if (!valid) {
    return { ok: false, code: "BAD_SIGNATURE", message: "The download link signature is invalid." };
  }
  return { ok: true, artifactId, organizationId };
}
