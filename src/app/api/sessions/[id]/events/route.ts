import { requireSession } from "@/lib/auth/session";
import { getSessionAccess, getSessionEventsAfter } from "@/lib/engine";
import { invalidInputResponse, requireSessionAccess } from "@/lib/engine/http";
import { streamEndFrame } from "@/lib/engine/sse";

export const dynamic = "force-dynamic";

const encoder = new TextEncoder();
const POLL_MS = 350;
const MAX_STREAM_MS = 55_000;
const HEARTBEAT_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function frame(event: {
  seq: number;
  kind: string;
  actor: string;
  payload: Record<string, unknown>;
  createdAt: string;
}): Uint8Array {
  const data = JSON.stringify({
    seq: event.seq,
    kind: event.kind,
    actor: event.actor,
    payload: event.payload,
    createdAt: event.createdAt,
  });
  return encoder.encode(`id: ${event.seq}\nevent: ${event.kind}\ndata: ${data}\n\n`);
}

/**
 * Streams Session Events as Server-Sent Events.
 *
 * Each frame's `id` is the Event sequence number and its `event` name is the
 * Event kind, so a client can reconnect with the standard `Last-Event-ID` header
 * (preferred, so a browser's own reconnect cannot replay a frozen `after`) or
 * the `?after=<seq>` query parameter and receive exactly the events it missed.
 * The stream tails the append-only Event log, emits a `stream_end` sentinel
 * before either a planned rotation or a terminal close, and reconnects cleanly
 * when the connection or server goes away.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const guarded = await requireSession(request);
  if (!guarded.ok) return guarded.response;
  const { id } = await context.params;
  const access = await requireSessionAccess(guarded.identity, id, "read");
  if (!access.ok) return access.response;

  const url = new URL(request.url);
  // The header wins: a browser's own reconnect carries Last-Event-ID, while a
  // stale `after` query parameter must not drag it back to an old sequence.
  const afterRaw = request.headers.get("last-event-id") ?? url.searchParams.get("after") ?? "0";
  const after = Number.parseInt(afterRaw, 10);
  if (!Number.isInteger(after) || after < 0) {
    return invalidInputResponse("after must be a non-negative Event sequence number.");
  }

  const organizationId = guarded.identity.organizationId;
  const sessionId = access.access.id;
  // The consumer going away (tab closed, test reader cancelled) must stop the
  // polling loop, otherwise an abandoned stream would poll until the max age.
  let consumerCancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let lastSeq = after;
      let heartbeatAt = Date.now() + HEARTBEAT_MS;
      const startedAt = Date.now();
      const close = (): void => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // The client may already have disconnected.
        }
      };
      const onAbort = (): void => close();
      request.signal.addEventListener("abort", onAbort);
      controller.enqueue(encoder.encode("retry: 2000\n\n"));
      try {
        while (!closed && !consumerCancelled) {
          const events = await getSessionEventsAfter(organizationId, sessionId, lastSeq);
          for (const event of events) {
            lastSeq = event.seq;
            controller.enqueue(frame(event));
          }
          const current = await getSessionAccess(organizationId, sessionId);
          if (current.status !== "active") {
            // The projection and its final Events commit in one transaction, so
            // one more read closes the race between the two queries.
            for (const event of await getSessionEventsAfter(organizationId, sessionId, lastSeq)) {
              lastSeq = event.seq;
              controller.enqueue(frame(event));
            }
            controller.enqueue(streamEndFrame("terminal", lastSeq));
            break;
          }
          if (Date.now() - startedAt >= MAX_STREAM_MS) {
            // The planned proxy-timeout rotation: a sentinel, not an error, so a
            // live chat does not report a dropped connection every 55 seconds.
            controller.enqueue(streamEndFrame("rotation", lastSeq));
            break;
          }
          if (Date.now() >= heartbeatAt) {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
            heartbeatAt = Date.now() + HEARTBEAT_MS;
          }
          await sleep(POLL_MS);
        }
      } catch (error) {
        // Headers are already sent, so surface the engine error as an SSE frame
        // and let the client retry from its last sequence number.
        try {
          const message = error instanceof Error && error.message ? error.message : "The event stream failed.";
          controller.enqueue(
            encoder.encode(`event: stream_error\ndata: ${JSON.stringify({ code: "STREAM_ERROR", error: message })}\n\n`),
          );
        } catch {
          // Client disconnected while the error frame was being written.
        }
      } finally {
        request.signal.removeEventListener("abort", onAbort);
        close();
      }
    },
    cancel() {
      consumerCancelled = true;
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
