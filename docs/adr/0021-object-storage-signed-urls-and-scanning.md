# ADR-0021: Object storage port, app-signed Artifact URLs and scan-before-record

**Status:** accepted (Phase 3, ticket #18)
**Complements:** ADR-0009 (Postgres + object storage containers), ADR-0016 (no code execution), ADR-0018 (retention deferred), ADR-0019 (hand-written fetch adapters).

## Context

The Conversation Submission accepts files, so the pilot must store employee bytes defensibly: validate what is accepted, scan it for malware before it can be attached, address it by content, and serve it back without exposing bucket credentials. The deployment target is an S3-compatible bucket (MinIO locally, any S3-compatible service in production), and the offline demo/test path must work with no bucket, no network and no provider key. ADR-0018 keeps the pilot internal and defers retention, which raises the bar for what is stored rather than lowering it.

## Decision

**One storage port, two adapters.** `ObjectStorage` (`putObject`/`getObject`/`deleteObject`) is implemented by an in-memory adapter (offline demo/tests) and an S3-compatible adapter. Selection is `OBJECT_STORAGE=memory|s3`; the default is `memory` so `npm run dev`, the seed and CI need no bucket. The S3 adapter is hand-written on `fetch` with SigV4 request signing (PUT/GET/DELETE), mirroring ADR-0019 rather than adding the AWS SDK. Bucket credentials come from the environment/secret store and are used only to sign server-side requests.

**Upload through the app server.** The browser posts `multipart/form-data` to `POST /api/sessions/<id>/artifacts`. The app server validates (accepted kind by extension + declared MIME + magic bytes; `maxFileBytes` and `maxFilesPerSubmission` from the Harness Profile), scans, stores and records. A direct-to-bucket upload would have to trust the browser's metadata and complicate malware scanning; routing through the app keeps one validation point.

**Scan before record.** A `MalwareScanner` port is implemented by a deterministic scanner (EICAR signature for the offline demo/tests) and a ClamAV INSTREAM client (production). The scan happens before the Artifact row or the `artifact_added` Event is written. `infected` and `error` both reject the upload: the pilot never records or attaches an unscanned file, and an unreachable scanner fails closed.

**Content-addressed storage, per-Session metadata.** The object key is `org/<organizationId>/artifacts/<sha256>`, so identical bytes share one object. The `artifacts` row is the per-Session reference; uniqueness is `(session_id, content_hash)`, so a re-upload in the same Session deduplicates while the same bytes attached to another Session get their own row. Artifacts are never deleted when removed from a Submission: they remain Session evidence (retention is ADR-0018).

**App-signed short-lived download URLs.** Downloads go through `GET /api/artifacts/<id>/download?org=…&expires=…&sig=…`. The signature is an HMAC over Artifact id, Organization and expiry (`ARTIFACT_URL_SECRET`, falling back to `AUTH_SECRET`), with a 300-second default TTL. The app verifies the token and streams the object itself. This deliberately avoids S3 presigned URLs: a presigned URL exposes the bucket endpoint (and, for some providers, request details) to the browser, whereas the app-signed URL exposes only an opaque capability. The URL is not a login: it grants exactly one Artifact for a short window, which is the standard share-link model the Submission panel needs. Artifact to a Submission remains authenticated and is validated against the Session's clean Artifacts.

**Accepted kinds** are PDF, DOCX, XLSX, CSV, TXT, MD, JSON, PNG and JPEG. DOCX/XLSX are validated as zip containers plus extension; text kinds must be valid UTF-8 (JSON must parse). A browser-declared type must either be the accepted type for the extension or a generic binary type (`application/octet-stream`), in which case the extension and magic bytes decide; a declared type that disagrees with the extension is rejected. Extraction, images passed natively as model input and files-out documents stay Phase 4.

## Consequences

- The compose stack works offline with `memory` storage and the deterministic scanner; a deployment must set `OBJECT_STORAGE=s3` and `MALWARE_SCANNER=clamav` to be durable and production-scanned, and the deployment doc calls that out. Memory storage loses uploads on restart — acceptable for the offline demo only.
- An S3 outage yields `502 STORAGE_FAILED`; a scanner outage yields `422 ARTIFACT_SCAN_FAILED`. A retry is safe: bytes are content-addressed and the Artifact/Event write is transactional.
- Because the download URL is a capability, anyone holding it can fetch the file until it expires; the TTL (300 s) and the fact that the app streams the object bound the exposure. Rotation of the signing secret invalidates outstanding links.
- Artifacts are in the G3 projection graph: `artifact_added` carries the full snapshot and a projection rebuild recreates the rows, while the bytes stay in object storage.
- Retention/deletion remains deferred (ADR-0018); there is no delete endpoint and removing an artifact only edits the Submission.
