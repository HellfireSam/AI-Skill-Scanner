/**
 * The live network transport for governed egress (ADR-0037, ticket #50).
 *
 * This is the only module in the platform that opens a network connection from a
 * Tool path. It is deliberately tiny: it makes **one** HTTPS request to an address
 * the port has already validated and pinned, enforces the byte cap while reading,
 * and returns the raw status/headers/bytes. Redirects, URL/DNS validation,
 * timeouts, content types and text reduction all live above it in the port, so
 * every one of those rules also applies to fixture replay and to injected test
 * transports.
 */

import https from "node:https";
import type { IncomingHttpHeaders } from "node:http";
import type { LookupFunction } from "node:net";
import { EgressError } from "./types";
import type { EgressTransport, EgressTransportRequest, EgressTransportResponse } from "./types";

/** One fixed User-Agent; no model-controlled headers ever reach a third party. */
export const EGRESS_USER_AGENT = "PromptingFluency-Egress/1.0";

function normaliseHeaders(raw: IncomingHttpHeaders): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined || value === null) continue;
    headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
  }
  return headers;
}

function toEgressError(error: unknown, signal: AbortSignal): EgressError {
  if (error instanceof EgressError) return error;
  if (signal.aborted) {
    return new EgressError("timeout", "The network call exceeded its time limit.", { retryable: true });
  }
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT") {
    return new EgressError("timeout", "The network call timed out.", { retryable: true });
  }
  return new EgressError(
    "transport_error",
    `The network call failed (${error instanceof Error ? error.message : String(error)}).`,
    { retryable: true },
  );
}

/**
 * Creates the live transport. `request` makes exactly one request (no redirect
 * follow) and throws a typed refusal rather than returning a partial response.
 */
export function createLiveEgressTransport(): EgressTransport {
  return {
    request(request: EgressTransportRequest): Promise<EgressTransportResponse> {
      return new Promise<EgressTransportResponse>((resolve, reject) => {
        const { url, address, headers, maxBytes, signal } = request;
        let settled = false;
        const fail = (error: unknown) => {
          if (settled) return;
          settled = true;
          reject(toEgressError(error, signal));
        };

        // Pin resolution: the socket connects to the already-validated address.
        const lookup = ((_hostname: string, options: unknown, callback: unknown) => {
          const respond = typeof options === "function" ? options : callback;
          const lookupOptions = typeof options === "object" && options !== null ? (options as { all?: boolean }) : {};
          const cb = respond as (...args: unknown[]) => void;
          if (address === null) {
            cb(new Error("The governed egress transport requires a pinned address."));
            return;
          }
          if (lookupOptions.all === true) {
            cb(null, [{ address: address.address, family: address.family }]);
          } else {
            cb(null, address.address, address.family);
          }
        }) as unknown as LookupFunction;

        const requestHandle = https.request(
          {
            protocol: url.protocol,
            hostname: url.hostname.replace(/^\[|\]$/g, ""),
            port: url.port === "" ? 443 : Number(url.port),
            path: `${url.pathname}${url.search}`,
            method: "GET",
            headers: { ...headers, "user-agent": EGRESS_USER_AGENT },
            servername: url.hostname.replace(/^\[|\]$/g, ""),
            lookup,
            // No connection pooling across calls: each request is auditable and a
            // stale socket cannot outlive the Session's pinned configuration.
            agent: false,
          },
          (response) => {
            const status = response.statusCode ?? 0;
            const responseHeaders = normaliseHeaders(response.headers);
            const declared = Number(responseHeaders["content-length"] ?? "0");
            if (Number.isFinite(declared) && declared > maxBytes) {
              response.destroy();
              fail(
                new EgressError(
                  "too_large",
                  `The response is ${declared} bytes, over the ${maxBytes}-byte egress limit.`,
                  { details: { maxBytes, declared } },
                ),
              );
              return;
            }
            const chunks: Buffer[] = [];
            let total = 0;
            response.on("data", (chunk: Buffer) => {
              total += chunk.byteLength;
              if (total > maxBytes) {
                response.destroy();
                fail(
                  new EgressError("too_large", `The response exceeded the ${maxBytes}-byte egress limit.`, {
                    details: { maxBytes },
                  }),
                );
                return;
              }
              chunks.push(chunk);
            });
            response.on("end", () => {
              if (settled) return;
              settled = true;
              resolve({
                status,
                headers: responseHeaders,
                bytes: new Uint8Array(Buffer.concat(chunks)),
              });
            });
            response.on("error", fail);
          },
        );

        requestHandle.setTimeout(request.connectTimeoutMs, () => {
          requestHandle.destroy();
          fail(new EgressError("timeout", "The connection timed out.", { retryable: true }));
        });
        requestHandle.on("error", fail);
        signal.addEventListener(
          "abort",
          () => {
            requestHandle.destroy();
            fail(new EgressError("timeout", "The network call exceeded its time limit.", { retryable: true }));
          },
          { once: true },
        );
        requestHandle.end();
      });
    },
  };
}
