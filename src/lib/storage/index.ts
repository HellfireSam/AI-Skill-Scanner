/**
 * Object storage selection from environment configuration.
 *
 * `OBJECT_STORAGE=memory` (the default) keeps bytes in the process: the offline
 * demo and test suites need no S3 endpoint or credentials. `OBJECT_STORAGE=s3`
 * uses the S3-compatible adapter; deployment sets the bucket and credentials via
 * the platform secret store. `OBJECT_STORAGE=filesystem` writes to a shared local
 * directory so the seed, web and worker processes of one developer/demo machine
 * see the same Question Asset and Artifact bytes (a per-process memory store would
 * otherwise 404 a file another process seeded). The singleton is reset explicitly
 * by tests so each suite starts from a clean store.
 */

import path from "node:path";
import { loadEnv } from "../env";
import { FileSystemObjectStorage } from "./filesystem";
import { InMemoryObjectStorage } from "./memory";
import { S3ObjectStorage } from "./s3";
import type { ObjectStorage } from "./types";

export type ObjectStorageMode = "memory" | "s3" | "filesystem";

export interface ObjectStorageConfig {
  mode: ObjectStorageMode;
  /** Absolute directory when `mode === "filesystem"`; null otherwise. */
  directory: string | null;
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
  if (raw !== "memory" && raw !== "s3" && raw !== "filesystem") {
    throw new Error(
      `OBJECT_STORAGE must be "memory", "filesystem" or "s3" (got "${process.env.OBJECT_STORAGE}").`,
    );
  }
  if (raw === "memory") return { mode: "memory", directory: null, s3: null };
  if (raw === "filesystem") {
    const directory = (process.env.OBJECT_STORAGE_DIR ?? "data/object-store").trim() || "data/object-store";
    return { mode: "filesystem", directory: path.resolve(directory), s3: null };
  }
  return {
    mode: "s3",
    directory: null,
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
  if (config.mode === "filesystem") {
    if (!config.directory) throw new Error("Filesystem object storage configuration is missing a directory.");
    return new FileSystemObjectStorage(config.directory);
  }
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
