/**
 * SSE framing shared by the Session Event route and its contract test.
 *
 * The 55-second proxy-timeout rotation is a planned close, not a failure: the
 * route writes a `stream_end` sentinel first so a client can resume silently
 * instead of reporting a dropped connection (ADR-0020 addendum).
 */

const encoder = new TextEncoder();

export type StreamEndReason = "rotation" | "terminal";

/** The sentinel frame that tells a client why a stream ended and from where to resume. */
export function streamEndFrame(reason: StreamEndReason, lastSeq: number): Uint8Array {
  return encoder.encode(`event: stream_end\ndata: ${JSON.stringify({ reason, lastSeq })}\n\n`);
}
