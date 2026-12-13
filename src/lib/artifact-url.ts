/**
 * Short-lived signed download URLs for stored files (Artifacts and Question
 * Assets, ADR-0021/ADR-0028).
 *
 * A download URL carries the Artifact id, an expiry and an HMAC over both, signed
 * with a server-side secret. Storage credentials never reach the browser: the
 * app verifies the token and streams the object itself, so an S3 signed URL (and
 * therefore the bucket endpoint/credentials) is never exposed.
 */

import crypto from "node:crypto";
import { loadEnv } from "./env";

export const DEFAULT_ARTIFACT_URL_TTL_SECONDS = 300;

/**
 * What a signed link points at. The discriminator is part of the HMAC payload, so
 * an Artifact signature can never verify for a Question Asset with the same
 * numeric id (ADR-0028).
 */
export type DownloadResource = "artifact" | "question-asset";

function signingSecret(): string {
  loadEnv();
  // An empty value means "not configured", not "the secret is the empty string".
  // The compose stack interpolates `ARTIFACT_URL_SECRET: ${ARTIFACT_URL_SECRET:-}`,
  // so a deployment that sets only AUTH_SECRET still hands this process a blank
  // variable; before #301 that blank value shadowed the AUTH_SECRET fallback and
  // every Material upload answered 500 after recording its Asset.
  for (const candidate of [process.env.ARTIFACT_URL_SECRET, process.env.AUTH_SECRET]) {
    const secret = (candidate ?? "").trim();
    if (secret) return secret;
  }
  throw new Error(
    "ARTIFACT_URL_SECRET (or AUTH_SECRET) must be configured before an Artifact download URL can be signed.",
  );
}

function signature(resource: DownloadResource, resourceId: number, organizationId: number, expiresAt: number): string {
  return crypto
    .createHmac("sha256", signingSecret())
    .update(`${resource}:${resourceId}:${organizationId}:${expiresAt}`)
    .digest("hex");
}

export interface SignedArtifactUrl {
  url: string;
  expiresAt: string;
}

function createDownloadUrl(
  resource: DownloadResource,
  resourceId: number,
  organizationId: number,
  path: string,
  options: { ttlSeconds?: number; now?: number } = {},
): SignedArtifactUrl {
  const ttl = Math.max(1, Math.floor(options.ttlSeconds ?? DEFAULT_ARTIFACT_URL_TTL_SECONDS));
  const expiresAtSeconds = Math.floor((options.now ?? Date.now()) / 1000) + ttl;
  const sig = signature(resource, resourceId, organizationId, expiresAtSeconds);
  return {
    url: `${path}/${resourceId}/download?org=${organizationId}&expires=${expiresAtSeconds}&sig=${sig}`,
    expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
  };
}

/** Builds an app-relative Artifact download URL valid for `ttlSeconds`. */
export function createArtifactDownloadUrl(
  artifactId: number,
  organizationId: number,
  options: { ttlSeconds?: number; now?: number } = {},
): SignedArtifactUrl {
  return createDownloadUrl("artifact", artifactId, organizationId, "/api/artifacts", options);
}

/** Builds an app-relative Question Asset download URL valid for `ttlSeconds`. */
export function createQuestionAssetDownloadUrl(
  assetId: number,
  organizationId: number,
  options: { ttlSeconds?: number; now?: number } = {},
): SignedArtifactUrl {
  return createDownloadUrl("question-asset", assetId, organizationId, "/api/question-assets", options);
}

/**
 * A signed Question Asset URL, or null when the deployment has no signing secret
 * (a read model then renders metadata without a link rather than failing).
 */
export function safeQuestionAssetDownloadUrl(assetId: number, organizationId: number): string | null {
  try {
    return createQuestionAssetDownloadUrl(assetId, organizationId).url;
  } catch {
    return null;
  }
}

export type ArtifactUrlVerification =
  | { ok: true; artifactId: number; organizationId: number }
  | { ok: false; code: "MALFORMED" | "EXPIRED" | "BAD_SIGNATURE"; message: string };

export type DownloadUrlVerification =
  | { ok: true; resourceId: number; organizationId: number }
  | { ok: false; code: "MALFORMED" | "EXPIRED" | "BAD_SIGNATURE"; message: string };

/** Verifies a signed download token (constant-time signature comparison). */
export function verifyDownloadUrl(
  resource: DownloadResource,
  resourceIdRaw: string | number,
  organizationIdRaw: string | number,
  expiresRaw: string | null,
  signatureRaw: string | null,
  now: number = Date.now(),
): DownloadUrlVerification {
  const resourceId = Number(resourceIdRaw);
  const organizationId = Number(organizationIdRaw);
  const expires = Number(expiresRaw);
  if (
    !Number.isInteger(resourceId) ||
    resourceId <= 0 ||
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
  const expected = signature(resource, resourceId, organizationId, expires);
  const provided = signatureRaw.trim().toLowerCase();
  const valid =
    provided.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(provided, "utf8"), Buffer.from(expected, "utf8"));
  if (!valid) {
    return { ok: false, code: "BAD_SIGNATURE", message: "The download link signature is invalid." };
  }
  return { ok: true, resourceId, organizationId };
}

/** Verifies an Artifact download token. */
export function verifyArtifactDownloadUrl(
  artifactIdRaw: string | number,
  organizationIdRaw: string | number,
  expiresRaw: string | null,
  signatureRaw: string | null,
  now: number = Date.now(),
): ArtifactUrlVerification {
  const verified = verifyDownloadUrl("artifact", artifactIdRaw, organizationIdRaw, expiresRaw, signatureRaw, now);
  if (!verified.ok) return verified;
  return { ok: true, artifactId: verified.resourceId, organizationId: verified.organizationId };
}

/** Verifies a Question Asset download token. */
export function verifyQuestionAssetDownloadUrl(
  assetIdRaw: string | number,
  organizationIdRaw: string | number,
  expiresRaw: string | null,
  signatureRaw: string | null,
  now: number = Date.now(),
): DownloadUrlVerification {
  return verifyDownloadUrl("question-asset", assetIdRaw, organizationIdRaw, expiresRaw, signatureRaw, now);
}
