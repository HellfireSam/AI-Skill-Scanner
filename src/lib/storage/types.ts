/**
 * Object storage port.
 *
 * Artifact bytes live in an S3-compatible bucket (or an in-memory store in
 * fixture mode). Nothing in the browser ever sees storage credentials: downloads
 * go through a short-lived signed URL to the app, and the app streams the object.
 */

export interface StoredObject {
  body: Uint8Array;
  contentType: string | null;
}

export interface ObjectStorage {
  readonly kind: "memory" | "s3" | "filesystem";
  /** Stores (idempotently) the object at a content-addressed key. */
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Returns the object, or null when the key does not exist. */
  getObject(key: string): Promise<StoredObject | null>;
  deleteObject(key: string): Promise<void>;
}
