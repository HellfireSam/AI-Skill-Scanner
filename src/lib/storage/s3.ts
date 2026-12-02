/**
 * Minimal S3-compatible object storage on `fetch` with AWS Signature Version 4.
 *
 * ADR-0019 chose a thin hand-written adapter over a vendor SDK for the provider;
 * the same reasoning applies to object storage: the pilot needs PUT/GET/DELETE
 * against an S3-compatible endpoint (MinIO locally, any S3-compatible service in
 * production), not the whole AWS SDK. Credentials are used only to sign the
 * request; they never appear in a URL or in the browser.
 */

import crypto from "node:crypto";
import type { ObjectStorage, StoredObject } from "./types";

export interface S3StorageOptions {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Path-style (`endpoint/bucket/key`) works for MinIO and most S3 clones. */
  forcePathStyle: boolean;
  fetchImpl?: typeof fetch;
}

interface S3Config {
  endpoint: URL;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  fetchImpl: typeof fetch;
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeKeyPath(key: string): string {
  return key
    .split("/")
    .map((segment) => awsEncode(segment))
    .join("/");
}

/** Builds the signed request URL and headers for one S3 operation. */
export function signS3Request(
  config: Pick<
    S3StorageOptions,
    "endpoint" | "bucket" | "region" | "accessKeyId" | "secretAccessKey" | "forcePathStyle"
  >,
  method: "PUT" | "GET" | "DELETE",
  key: string,
  body: Uint8Array,
): { url: string; headers: Record<string, string> } {
  const endpoint = new URL(String(config.endpoint));
  const pathStyle = config.forcePathStyle;
  const host = pathStyle ? endpoint.host : `${config.bucket}.${endpoint.host}`;
  const objectPath = pathStyle ? `${awsEncode(config.bucket)}/${encodeKeyPath(key)}` : encodeKeyPath(key);
  const url = `${endpoint.protocol}//${host}/${objectPath}`;
  const canonicalUri = `/${objectPath}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);

  const canonicalHeaders =
    `host:${host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [method, canonicalUri, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");

  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, dateStamp), config.region), "s3"), "aws4_request");
  const signature = crypto.createHmac("sha256", signingKey).update(stringToSign).digest("hex");

  return {
    url,
    headers: {
      host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

export class S3ObjectStorage implements ObjectStorage {
  readonly kind = "s3" as const;
  private readonly config: S3Config;

  constructor(options: S3StorageOptions) {
    if (!options.endpoint || !options.bucket || !options.accessKeyId || !options.secretAccessKey) {
      throw new Error(
        "S3 object storage requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.",
      );
    }
    this.config = {
      endpoint: new URL(options.endpoint),
      bucket: options.bucket,
      region: options.region,
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      forcePathStyle: options.forcePathStyle,
      fetchImpl: options.fetchImpl ?? fetch,
    };
  }

  private signed(method: "PUT" | "GET" | "DELETE", key: string, body: Uint8Array) {
    const { url, headers } = signS3Request(
      { ...this.config, endpoint: this.config.endpoint.toString() },
      method,
      key,
      body,
    );
    return {
      url,
      init: {
        method,
        headers: {
          "x-amz-content-sha256": headers["x-amz-content-sha256"],
          "x-amz-date": headers["x-amz-date"],
          authorization: headers.authorization,
        },
        body: method === "PUT" ? (body as unknown as BodyInit) : undefined,
      } satisfies RequestInit,
    };
  }

  async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    const { url, init } = this.signed("PUT", key, body);
    const response = await this.config.fetchImpl(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), "content-type": contentType },
    });
    if (!response.ok) {
      throw new Error(`Object storage PUT failed with HTTP ${response.status}.`);
    }
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const { url, init } = this.signed("GET", key, new Uint8Array());
    const response = await this.config.fetchImpl(url, init);
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Object storage GET failed with HTTP ${response.status}.`);
    }
    return {
      body: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type"),
    };
  }

  async deleteObject(key: string): Promise<void> {
    const { url, init } = this.signed("DELETE", key, new Uint8Array());
    const response = await this.config.fetchImpl(url, init);
    if (!response.ok && response.status !== 404) {
      throw new Error(`Object storage DELETE failed with HTTP ${response.status}.`);
    }
  }
}
