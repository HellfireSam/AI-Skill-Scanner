/**
 * Object storage selection from environment configuration.
 *
 * `OBJECT_STORAGE=memory` (the default) keeps bytes in the process: the offline
 * demo and test suites need no S3 endpoint or credentials. `OBJECT_STORAGE=s3`
 * uses the S3-compatible adapter; deployment sets the bucket and credentials via
 * the platform secret store. The singleton is reset explicitly by tests so each
 * suite starts from a clean in-memory store.
 */

import { loadEnv } from "../env";
import { InMemoryObjectStorage } from "./memory";
import { S3ObjectStorage } from "./s3";
import type { ObjectStorage } from "./types";

export type ObjectStorageMode = "memory" | "s3";

export interface ObjectStorageConfig {
  mode: ObjectStorageMode;
  s3: {
    endpoint: string;
    bucket: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
  } | null;
}

function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  return !["0", "false", "no", "off"].includes(value.trim().toLowerCase());
}

export function getObjectStorageConfig(): ObjectStorageConfig {
  loadEnv();
  const raw = (process.env.OBJECT_STORAGE ?? "memory").trim().toLowerCase();
  if (raw !== "memory" && raw !== "s3") {
    throw new Error(`OBJECT_STORAGE must be "memory" or "s3" (got "${process.env.OBJECT_STORAGE}").`);
  }
  if (raw === "memory") return { mode: "memory", s3: null };
  return {
    mode: "s3",
    s3: {
      endpoint: (process.env.S3_ENDPOINT ?? "").trim(),
      bucket: (process.env.S3_BUCKET ?? "").trim(),
      region: (process.env.S3_REGION ?? "us-east-1").trim() || "us-east-1",
      accessKeyId: (process.env.S3_ACCESS_KEY_ID ?? "").trim(),
      secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY ?? "").trim(),
      forcePathStyle: flag(process.env.S3_FORCE_PATH_STYLE, true),
    },
  };
}

const globalForStorage = globalThis as unknown as { __pfeObjectStorage?: ObjectStorage };

export function createObjectStorage(config: ObjectStorageConfig = getObjectStorageConfig()): ObjectStorage {
  if (config.mode === "memory") return new InMemoryObjectStorage();
  if (!config.s3) throw new Error("S3 object storage configuration is missing.");
  return new S3ObjectStorage({ ...config.s3, fetchImpl: fetch });
}

/** The process-wide storage adapter (lazily created from the environment). */
export function getObjectStorage(): ObjectStorage {
  globalForStorage.__pfeObjectStorage ??= createObjectStorage();
  return globalForStorage.__pfeObjectStorage;
}

/** Test/demo hook: drop the singleton so the next call re-reads the environment. */
export function resetObjectStorageForTests(): void {
  globalForStorage.__pfeObjectStorage = undefined;
}
