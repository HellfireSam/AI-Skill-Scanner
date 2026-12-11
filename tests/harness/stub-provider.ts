/**
 * A local OpenAI-compatible provider stub.
 *
 * The Skills and Files Out suites drive the real provider adapter through a
 * scripted local server: each request is recorded, and the suite installs the
 * next scripted replies. The server only binds 127.0.0.1 on an ephemeral port and
 * never reaches the public network.
 *
 * The stub returns JSON completion payloads. Suites keep their own reply
 * builders; this module owns the server, the request log and the lifecycle.
 */

import http from "node:http";

/** One recorded model call: the parsed JSON body the provider sent. */
export interface StubProviderRequest {
  body: Record<string, unknown>;
}

/** A scripted reply: the parsed request body in, a JSON completion payload out. */
export type StubProviderReply = (body: Record<string, unknown>) => Record<string, unknown>;

export interface StubProvider {
  /** The base URL to point `LLM_BASE_URL` at. */
  baseUrl: string;
  /** Every request the provider sent, in order. */
  requests: StubProviderRequest[];
  /** Installs the next replies and clears the request log. */
  respond(replies: StubProviderReply[]): void;
  /** Replays the installed replies from the start without replacing them. */
  reset(): void;
  /** Stops the server and closes its connections. */
  close(): Promise<void>;
}

export interface StubProviderOptions {
  /** The reply served for calls beyond the installed script (default: an empty JSON object). */
  fallback?: StubProviderReply;
}

/**
 * Starts the stub on an ephemeral loopback port.
 *
 * The caller installs replies with {@link StubProvider.respond} before driving the
 * provider; a call without a scripted reply gets the fallback.
 */
export async function startStubProvider(options: StubProviderOptions = {}): Promise<StubProvider> {
  const fallback: StubProviderReply = options.fallback ?? (() => ({}));
  const requests: StubProviderRequest[] = [];
  let replies: StubProviderReply[] = [];
  let cursor = 0;
  const server = http.createServer((request, response) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      raw += chunk;
    });
    request.on("end", () => {
      let body: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed === "object" && parsed !== null) body = parsed as Record<string, unknown>;
      } catch {
        // leave the body empty; the suite asserts where it matters
      }
      requests.push({ body });
      const scripted = replies[Math.min(cursor, Math.max(0, replies.length - 1))];
      cursor += 1;
      const payload = scripted ? scripted(body) : fallback(body);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The provider stub did not bind a loopback port.");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    respond(next) {
      replies = next;
      cursor = 0;
      requests.length = 0;
    },
    reset() {
      cursor = 0;
      requests.length = 0;
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}
