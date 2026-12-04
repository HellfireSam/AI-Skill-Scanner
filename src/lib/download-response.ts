/**
 * Shared signed-download response helpers (ADR-0021/ADR-0028).
 *
 * Artifacts and Question Assets are two resource types with the same streaming
 * contract: verify a short-lived signed URL, look the row up Organization-scoped,
 * enforce the clean-scan rule, read the object through the storage port and stream
 * it with a safe content disposition and anti-sniffing headers. Only the resource
 * lookup and the disposition label differ, so the response shape lives here.
 */

import { NextResponse } from "next/server";
import { getObjectStorage } from "./storage";

/** The 403 returned when a signed link is malformed, expired or not trustworthy. */
export function invalidLinkResponse(code: string, message: string): NextResponse {
  return NextResponse.json({ ok: false, code, error: message }, { status: 403 });
}

/** A 404 for a stored file the signed link names but the Organization cannot see. */
export function downloadNotFoundResponse(code: string, message: string): NextResponse {
  return NextResponse.json({ ok: false, code, error: message }, { status: 404 });
}

/** A 502 when the object store cannot serve bytes the database says exist. */
export function downloadStorageFailureResponse(code: string, message: string): NextResponse {
  return NextResponse.json({ ok: false, code, error: message }, { status: 502 });
}

function contentDisposition(filename: string, disposition: "attachment" | "artifact"): string {
  const fallback = filename.replace(/["\\\r\n]/g, "_").slice(0, 200);
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** Streams one stored object through an already-authorised signed link. */
export async function streamStoredObject(args: {
  storageKey: string;
  mimeType: string;
  filename: string;
  disposition: "attachment" | "artifact";
  storageFailure: NextResponse;
  notFound: NextResponse;
}): Promise<Response> {
  let object;
  try {
    object = await getObjectStorage().getObject(args.storageKey);
  } catch {
    return args.storageFailure;
  }
  if (!object) return args.notFound;
  const body = new Uint8Array(object.body) as unknown as BodyInit;
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": args.mimeType,
      "content-length": String(object.body.byteLength),
      "content-disposition": contentDisposition(args.filename, args.disposition),
      "cache-control": "private, max-age=300, no-transform",
      "x-content-type-options": "nosniff",
    },
  });
}
