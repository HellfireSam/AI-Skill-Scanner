/**
 * Shared attachment-response conventions (ADR-0021/ADR-0028, #208).
 *
 * Stored files and generated bodies (a downloaded Question configuration file)
 * share one response contract: a safe content disposition built from the filename
 * — ASCII fallback plus an encoded UTF-8 name, so a hostile filename cannot break
 * the header — and the `nosniff` anti-sniffing header. Artifacts and Question
 * Assets add the signed-link verification and storage read around it.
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

/**
 * One download response for an already-authorised body. The filename's ASCII
 * fallback drops quotes, backslashes and line breaks, and the `filename*` name is
 * percent-encoded, so any Question key stays a valid header value.
 */
export function attachmentResponse(args: {
  body: BodyInit;
  filename: string;
  contentType: string;
  contentLength?: number;
  cacheControl?: string;
  /** `artifact` keeps the historical stored-download disposition (#202-era code). */
  disposition?: "attachment" | "artifact";
}): Response {
  const headers: Record<string, string> = {
    "content-type": args.contentType,
    "content-disposition": contentDisposition(args.filename, args.disposition ?? "attachment"),
    "cache-control": args.cacheControl ?? "private, max-age=300, no-transform",
    "x-content-type-options": "nosniff",
  };
  if (args.contentLength !== undefined) headers["content-length"] = String(args.contentLength);
  return new Response(args.body, { status: 200, headers });
}

function contentDisposition(filename: string, disposition: "attachment" | "artifact"): string {
  // The plain `filename=` part must be a valid latin-1 header value: keep it to
  // printable ASCII and drop quotes/backslashes, so a non-ASCII Question key can
  // never make the Response constructor throw. The encoded `filename*` carries the
  // real UTF-8 name.
  const fallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_").slice(0, 200);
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
  return attachmentResponse({
    body: new Uint8Array(object.body) as unknown as BodyInit,
    filename: args.filename,
    contentType: args.mimeType,
    contentLength: object.body.byteLength,
    disposition: args.disposition,
  });
}
