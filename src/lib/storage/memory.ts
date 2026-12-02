/**
 * In-memory object storage.
 *
 * The offline demo and the test suites have no S3 endpoint, so object bytes live
 * in this process. It is deliberately not durable: production selects the
 * S3-compatible adapter (`OBJECT_STORAGE=s3`).
 */

import type { ObjectStorage, StoredObject } from "./types";

export class InMemoryObjectStorage implements ObjectStorage {
  readonly kind = "memory" as const;
  private readonly objects = new Map<string, StoredObject>();

  async putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
    this.objects.set(key, { body: Uint8Array.from(body), contentType });
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const object = this.objects.get(key);
    return object ? { body: Uint8Array.from(object.body), contentType: object.contentType } : null;
  }

  async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }

  /** Test helper: current object count. */
  size(): number {
    return this.objects.size;
  }
}
