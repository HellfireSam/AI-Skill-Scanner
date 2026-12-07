/**
 * Shared-directory object storage for a single-machine dev/demo stack.
 *
 * The offline demo runs the seed, the web server and the worker as separate
 * processes. `OBJECT_STORAGE=memory` keeps bytes inside one process, so a
 * Question Asset or Artifact seeded by one process is invisible (404) to the
 * others. This adapter stores content-addressed objects under a shared directory
 * instead, so every local process sees the same immutable bytes.
 *
 * It is a local-development/demo adapter only: production keeps the S3 adapter
 * (ADR-0009/ADR-0021). Keys are content-addressed paths such as
 * `org/<org>/sessions/<session>/generated/<sha>`, so writes are idempotent and a
 * key can never be a traversal: every resolved path must stay under the root.
 */

import fs from "node:fs/promises";
import path from "node:path";
import type { ObjectStorage, StoredObject } from "./types";

/** Sidecar suffix holding the object's content type (bytes stay untouched). */
const CONTENT_TYPE_SUFFIX = ".content-type";

export class FileSystemObjectStorage implements ObjectStorage {
  readonly kind = "filesystem" as const;
  private readonly root: string;
  private tempCounter = 0;

  constructor(root: string) {
    const trimmed = root.trim();
    if (trimmed === "") {
      throw new Error("A filesystem object store needs a directory (OBJECT_STORAGE_DIR).");
    }
    this.root = path.resolve(trimmed);
  }

  /** The absolute path of one key, refusing anything outside the root. */
  private resolveKey(key: string): string {
    const normalised = key.replace(/\\/g, "/").replace(/^\/+/, "");
    const file = path.resolve(this.root, normalised);
    const relative = path.relative(this.root, file);
    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`Invalid object key "${key}": it resolves outside the storage directory.`);
    }
    return file;
  }

  async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    const file = this.resolveKey(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Write-then-rename so a reader never observes a partial object.
    const temp = `${file}.tmp-${process.pid}-${this.tempCounter++}`;
    await fs.writeFile(temp, body);
    await fs.rename(temp, file);
    await fs.writeFile(`${file}${CONTENT_TYPE_SUFFIX}`, contentType, "utf8");
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const file = this.resolveKey(key);
    let body: Buffer;
    try {
      body = await fs.readFile(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    const contentType = await fs
      .readFile(`${file}${CONTENT_TYPE_SUFFIX}`, "utf8")
      .then((value) => value.trim())
      .catch(() => null);
    return { body: new Uint8Array(body), contentType: contentType === "" ? null : contentType };
  }

  async deleteObject(key: string): Promise<void> {
    const file = this.resolveKey(key);
    await fs.rm(file, { force: true });
    await fs.rm(`${file}${CONTENT_TYPE_SUFFIX}`, { force: true });
  }
}
