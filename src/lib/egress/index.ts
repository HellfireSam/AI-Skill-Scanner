/**
 * The governed egress port (ADR-0037, ticket #50).
 *
 * `createEgressPort` is the single seam a declared networked Skill handler
 * receives. It composes the pieces below one contract: availability (pinned flag
 * and credential), per-Turn and per-Session budgets, HTTPS-only URL validation,
 * DNS/IP denial with pinned resolution, at most three re-validated redirects, a
 * total timeout, byte and character caps, a content-type allowlist, search-result
 * and snippet bounding, text reduction, fixture replay and a per-call evidence
 * record. No Skill handler can reach the network any other way.
 */

import { sha256, stableStringify } from "../hash";
import { resolveAndValidateHost, systemHostResolver, validateEgressUrl } from "./address";
import { resolveEgressConfig } from "./config";
import type { EgressConfig } from "./config";
import { createFixtureTransport, FETCH_PROVIDER, loadEgressFixtures } from "./fixtures";
import type { EgressFixtureStore } from "./fixtures";
import { searchProviderFor } from "./search";
import { createLiveEgressTransport } from "./transport";
import { EgressError } from "./types";
import type {
  EgressCallKind,
  EgressCallRecord,
  EgressFetchRequest,
  EgressFetchResponse,
  EgressMode,
  EgressPort,
  EgressSearchProvider,
  EgressSearchRequest,
  EgressSearchResponse,
  EgressSearchResult,
  EgressTransport,
  EgressTransportResponse,
  FetchPort,
  HostResolver,
  SearchPort,
} from "./types";

/** Only these content types are ever reduced and returned to the model. */
export const EGRESS_ALLOWED_CONTENT_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "application/json",
] as const;

const ALLOWED_CONTENT_TYPES = new Set<string>(EGRESS_ALLOWED_CONTENT_TYPES);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_QUERY_CHARS = 512;
const MAX_TITLE_CHARS = 300;

export interface CreateEgressPortOptions {
  /** Deployment limits; defaults to `resolveEgressConfig()`. */
  config?: EgressConfig;
  /** Enablement pinned at Session start; defaults to the resolved deployment flag. */
  enabled?: boolean;
  /** Credential presence pinned at Session start. */
  credentialConfigured?: boolean;
  /** The credential value; defaults to the environment variable, never recorded. */
  credential?: string;
  /** Calls already made in this Session (the per-Session budget baseline). */
  sessionCallsUsed?: number;
  /** Calls already made in this Turn (the per-Turn budget baseline). */
  turnCalls?: { search?: number; fetch?: number };
  /** Test/fixture seams. */
  transport?: EgressTransport;
  resolver?: HostResolver;
  searchProvider?: EgressSearchProvider;
  fixtures?: EgressFixtureStore;
  now?: () => number;
}

function normaliseContentType(raw: string | undefined): string {
  return (raw ?? "").split(";")[0].trim().toLowerCase();
}

/** Collapses insignificant whitespace before hashing so replay can be compared. */
export function normaliseEgressText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t\f\v]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function asEgressError(error: unknown): EgressError {
  if (error instanceof EgressError) return error;
  return new EgressError(
    "provider_error",
    `The governed network call failed (${error instanceof Error ? error.message : String(error)}).`,
    { retryable: true },
  );
}

interface FetchedBytes {
  finalUrl: string;
  status: number;
  contentType: string;
  bytes: Uint8Array;
  requestId: string | null;
  latencyMs: number;
}

/**
 * Creates the port for one Turn. The caller supplies the Session-wide call count
 * and the Turn counters; the port never reads them from a Session row, so it has
 * no tenancy or persistence dependency of its own.
 */
export function createEgressPort(options: CreateEgressPortOptions = {}): EgressPort {
  const config = options.config ?? resolveEgressConfig();
  const mode: EgressMode = config.mode;
  const fixtureMode = mode === "fixture";
  const enabled = options.enabled ?? config.enabled;
  const credentialConfigured = options.credentialConfigured ?? config.searchCredentialConfigured;
  const credential = options.credential ?? (config.searchCredentialEnv ? (process.env[config.searchCredentialEnv] ?? "") : "");
  const provider: EgressSearchProvider | null =
    options.searchProvider ?? searchProviderFor(config.searchProvider);
  const resolver = options.resolver ?? systemHostResolver;
  const now = options.now ?? Date.now;
  const fixtures = options.fixtures ?? (fixtureMode ? loadEgressFixtures(config.fixturesDir) : null);
  const transport: EgressTransport =
    options.transport ?? (fixtures !== null ? createFixtureTransport(fixtures) : createLiveEgressTransport());
  const calls: EgressCallRecord[] = [];
  const turnCounts = {
    search: options.turnCalls?.search ?? 0,
    fetch: options.turnCalls?.fetch ?? 0,
  };
  const sessionCallsUsed = options.sessionCallsUsed ?? 0;

  /**
   * Availability gate for every governed call. ADR-0037 decision 6 refuses the
   * whole capability — search and fetch alike — when network access is off or the
   * search credential is missing, so a partially configured deployment can never
   * fetch pages while its search half is unavailable. Fixture replay needs no key.
   */
  function ensureEnabled(): void {
    if (!enabled) {
      throw new EgressError(
        "egress_disabled",
        "Network access is not enabled on this deployment (NETWORK_EGRESS_ENABLED), so this Tool cannot reach the internet.",
      );
    }
    if (!fixtureMode && !credentialConfigured) {
      throw new EgressError(
        "egress_credential_missing",
        `Network access is enabled but ${config.searchCredentialEnv || "the search credential"} is not configured, so governed network access is unavailable.`,
      );
    }
  }

  function ensureSearchProvider(): EgressSearchProvider {
    if (provider === null) {
      throw new EgressError(
        "egress_provider_unknown",
        `The configured search provider "${config.searchProvider}" has no adapter in this build.`,
      );
    }
    return provider;
  }

  function ensureBudget(kind: EgressCallKind): void {
    const attempted = sessionCallsUsed + calls.length;
    if (attempted >= config.maxCallsPerSession) {
      throw new EgressError(
        "budget_exhausted",
        `This Session has reached its governed network-call budget (${config.maxCallsPerSession}).`,
      );
    }
    if (kind === "search" && turnCounts.search >= config.maxSearchesPerTurn) {
      throw new EgressError(
        "budget_exhausted",
        `This Turn has reached its search budget (${config.maxSearchesPerTurn}); explain the result from the sources you already have.`,
      );
    }
    if (kind === "fetch" && turnCounts.fetch >= config.maxFetchesPerTurn) {
      throw new EgressError(
        "budget_exhausted",
        `This Turn has reached its page-fetch budget (${config.maxFetchesPerTurn}); cite the sources you already have.`,
      );
    }
  }

  /** One transport request with a hard timeout the transport cannot ignore. */
  async function requestOnce(args: {
    url: URL;
    kind: EgressCallKind;
    provider: string;
    headers: Record<string, string>;
    address: { address: string; family: number } | null;
    timeoutMs: number;
  }): Promise<EgressTransportResponse> {
    const controller = new AbortController();
    const timeoutMs = Math.max(1, Math.floor(args.timeoutMs));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new EgressError("timeout", "The network call exceeded its time limit.", { retryable: true }));
      }, timeoutMs);
    });
    try {
      return await Promise.race([
        transport.request({
          kind: args.kind,
          provider: args.provider,
          method: "GET",
          url: args.url,
          headers: args.headers,
          address: args.address,
          connectTimeoutMs: config.connectTimeoutMs,
          totalTimeoutMs: timeoutMs,
          maxBytes: config.fetchMaxBytes,
          signal: controller.signal,
        }),
        timeout,
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /** Follows and re-validates redirects, then applies the content-type allowlist. */
  async function getBytes(args: {
    url: string;
    kind: EgressCallKind;
    provider: string;
    headers: Record<string, string>;
  }): Promise<FetchedBytes> {
    const started = now();
    const deadline = started + config.totalTimeoutMs;
    let currentUrl = validateEgressUrl(args.url);
    let hops = 0;
    for (;;) {
      const remaining = deadline - now();
      if (remaining <= 0) {
        throw new EgressError("timeout", "The network call exceeded its time limit.", { retryable: true });
      }
      const address = fixtureMode ? null : await resolveAndValidateHost(currentUrl.hostname, { resolver });
      const response = await requestOnce({
        url: currentUrl,
        kind: args.kind,
        provider: args.provider,
        headers: args.headers,
        address,
        timeoutMs: remaining,
      });
      // The live transport enforces the byte cap while reading; re-check here so
      // an injected/replayed transport can never return an oversized body, and a
      // declared Content-Length is refused before any parsing.
      const declared = Number(response.headers["content-length"] ?? "0");
      if (Number.isFinite(declared) && declared > config.fetchMaxBytes) {
        throw new EgressError(
          "too_large",
          `The response is ${declared} bytes, over the ${config.fetchMaxBytes}-byte egress limit.`,
        );
      }
      if (response.bytes.byteLength > config.fetchMaxBytes) {
        throw new EgressError(
          "too_large",
          `The response exceeded the ${config.fetchMaxBytes}-byte egress limit.`,
        );
      }
      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.location;
        if (location === undefined || location.trim() === "") {
          throw new EgressError("redirect_invalid", `The server returned HTTP ${response.status} without a location.`);
        }
        hops += 1;
        if (hops > config.maxRedirects) {
          throw new EgressError("redirect_limit", `The call exceeded the ${config.maxRedirects}-redirect limit.`);
        }
        let next: URL;
        try {
          next = new URL(location, currentUrl);
        } catch {
          throw new EgressError("redirect_invalid", `The redirect location "${location}" is not a URL.`);
        }
        // A fresh `validateEgressUrl` re-checks scheme, port and credentials; an
        // https → http downgrade is refused here as an insecure scheme.
        currentUrl = validateEgressUrl(next.toString());
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        throw new EgressError("http_error", `The server returned HTTP ${response.status}.`, {
          retryable: response.status >= 500,
          details: { status: response.status },
        });
      }
      const contentType = normaliseContentType(response.headers["content-type"]);
      if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
        throw new EgressError(
          "content_type_refused",
          `The response content type "${contentType || "unknown"}" is not allowed; the governed port accepts ${EGRESS_ALLOWED_CONTENT_TYPES.join(", ")}.`,
          { details: { contentType } },
        );
      }
      return {
        finalUrl: currentUrl.toString(),
        status: response.status,
        contentType,
        bytes: response.bytes,
        requestId: response.headers["x-request-id"] ?? null,
        latencyMs: Math.max(1, now() - started),
      };
    }
  }

  function record(record: EgressCallRecord): void {
    calls.push(record);
  }

  function recordFailure(args: {
    kind: EgressCallKind;
    provider: string;
    request: string;
    started: number;
    error: EgressError;
  }): void {
    record({
      kind: args.kind,
      provider: args.provider,
      request: args.request,
      finalUrl: null,
      status: null,
      bytesRead: 0,
      characters: 0,
      latencyMs: Math.max(1, now() - args.started),
      contentHash: null,
      requestId: null,
      ok: false,
      error: { code: args.error.code, message: args.error.message },
      truncated: false,
      reduction: null,
    });
  }

  function boundResults(results: EgressSearchResult[]): {
    results: EgressSearchResult[];
    truncatedResults: number;
  } {
    const bounded: EgressSearchResult[] = [];
    for (const result of results) {
      if (bounded.length >= config.searchMaxResults) break;
      let url: URL;
      try {
        url = validateEgressUrl(result.url);
      } catch {
        // A provider result with a non-HTTPS or malformed URL is not citation-ready.
        continue;
      }
      bounded.push({
        title: result.title.slice(0, MAX_TITLE_CHARS),
        url: url.toString(),
        snippet: result.snippet.slice(0, config.searchSnippetChars),
      });
    }
    return { results: bounded, truncatedResults: Math.max(0, results.length - bounded.length) };
  }

  const search: SearchPort = {
    provider: provider?.id ?? config.searchProvider,
    async search(request: EgressSearchRequest): Promise<EgressSearchResponse> {
      ensureEnabled();
      const searchProvider = ensureSearchProvider();
      const query = typeof request.query === "string" ? request.query.trim() : "";
      if (query === "") {
        throw new EgressError("invalid_request", "A search needs a non-empty query.");
      }
      if (query.length > MAX_QUERY_CHARS) {
        throw new EgressError("invalid_request", `A search query may be at most ${MAX_QUERY_CHARS} characters.`);
      }
      ensureBudget("search");
      turnCounts.search += 1;
      const started = now();
      try {
        const count = Math.min(
          Math.max(Math.round(typeof request.count === "number" ? request.count : config.searchMaxResults), 1),
          config.searchMaxResults,
        );
        const built = searchProvider.buildRequest({
          query,
          count,
          endpoint: config.searchEndpoint,
          credential,
        });
        const fetched = await getBytes({
          url: built.url,
          kind: "search",
          provider: searchProvider.id,
          headers: { ...built.headers },
        });
        let parsed;
        try {
          parsed = searchProvider.parseResponse({ body: fetched.bytes, requestId: fetched.requestId });
        } catch (error) {
          throw error instanceof EgressError
            ? error
            : new EgressError("provider_error", "The search provider response could not be read.", {
                retryable: true,
              });
        }
        const bounded = boundResults(parsed.results);
        const response: EgressSearchResponse = {
          provider: searchProvider.id,
          results: bounded.results,
          requestId: parsed.requestId ?? fetched.requestId,
          latencyMs: fetched.latencyMs,
          bytesRead: fetched.bytes.byteLength,
          truncatedResults: bounded.truncatedResults,
        };
        record({
          kind: "search",
          provider: searchProvider.id,
          request: query,
          finalUrl: fetched.finalUrl,
          status: fetched.status,
          bytesRead: fetched.bytes.byteLength,
          characters: bounded.results.reduce((total, result) => total + result.snippet.length, 0),
          latencyMs: fetched.latencyMs,
          contentHash: sha256(stableStringify(bounded.results)),
          requestId: response.requestId,
          ok: true,
          error: null,
          truncated: bounded.truncatedResults > 0,
          reduction: null,
        });
        return response;
      } catch (error) {
        const egressError = asEgressError(error);
        recordFailure({ kind: "search", provider: searchProvider.id, request: query, started, error: egressError });
        throw egressError;
      }
    },
  };

  const fetch: FetchPort = {
    async fetch(request: EgressFetchRequest): Promise<EgressFetchResponse> {
      ensureEnabled();
      const requestedUrl = validateEgressUrl(request.url);
      ensureBudget("fetch");
      turnCounts.fetch += 1;
      const started = now();
      const requestDescription = requestedUrl.toString();
      try {
        const fetched = await getBytes({
          url: requestDescription,
          kind: "fetch",
          provider: FETCH_PROVIDER,
          headers: { accept: EGRESS_ALLOWED_CONTENT_TYPES.join(", ") },
        });
        let reduction;
        try {
          reduction = request.reduceText
            ? await request.reduceText({
                bytes: fetched.bytes,
                contentType: fetched.contentType,
                url: fetched.finalUrl,
              })
            : { text: new TextDecoder().decode(fetched.bytes) };
        } catch (error) {
          throw error instanceof EgressError
            ? error
            : new EgressError(
                "reduction_failed",
                `The fetched content could not be reduced to text (${error instanceof Error ? error.message : String(error)}).`,
              );
        }
        const rawText = typeof reduction.text === "string" ? reduction.text : "";
        const truncated = rawText.length > config.fetchMaxChars;
        const text = truncated ? rawText.slice(0, config.fetchMaxChars) : rawText;
        const contentHash = sha256(normaliseEgressText(text));
        const response: EgressFetchResponse = {
          requestedUrl: requestDescription,
          finalUrl: fetched.finalUrl,
          status: fetched.status,
          contentType: fetched.contentType,
          bytesRead: fetched.bytes.byteLength,
          characters: text.length,
          text,
          truncated,
          reduction: reduction.metadata ?? null,
          contentHash,
          requestId: fetched.requestId,
          latencyMs: fetched.latencyMs,
        };
        record({
          kind: "fetch",
          provider: FETCH_PROVIDER,
          request: requestDescription,
          finalUrl: fetched.finalUrl,
          status: fetched.status,
          bytesRead: fetched.bytes.byteLength,
          characters: text.length,
          latencyMs: fetched.latencyMs,
          contentHash,
          requestId: fetched.requestId,
          ok: true,
          error: null,
          truncated,
          reduction: response.reduction,
        });
        return response;
      } catch (error) {
        const egressError = asEgressError(error);
        recordFailure({
          kind: "fetch",
          provider: FETCH_PROVIDER,
          request: requestDescription,
          started,
          error: egressError,
        });
        throw egressError;
      }
    },
  };

  return {
    mode,
    enabled,
    provider: provider?.id ?? config.searchProvider,
    search: (request: EgressSearchRequest) => search.search(request),
    fetch: (request: EgressFetchRequest) => fetch.fetch(request),
    calls: () => calls.map((call) => ({ ...call })),
  };
}

export * from "./types";
export {
  DEFAULT_EGRESS_CONNECT_TIMEOUT_MS,
  DEFAULT_EGRESS_FETCH_MAX_BYTES,
  DEFAULT_EGRESS_FETCH_MAX_CHARS,
  DEFAULT_EGRESS_MAX_CALLS_PER_SESSION,
  DEFAULT_EGRESS_MAX_FETCHES_PER_TURN,
  DEFAULT_EGRESS_MAX_REDIRECTS,
  DEFAULT_EGRESS_MAX_SEARCHES_PER_TURN,
  DEFAULT_EGRESS_SEARCH_ENDPOINT,
  DEFAULT_EGRESS_SEARCH_MAX_RESULTS,
  DEFAULT_EGRESS_SEARCH_SNIPPET_CHARS,
  DEFAULT_EGRESS_TOTAL_TIMEOUT_MS,
  EgressConfigError,
  SEARCH_CREDENTIAL_ENV,
  egressAvailability,
  isNetworkEgressEnabled,
  isSearchCredentialConfigured,
  resolveEgressConfig,
  resolveEgressMode,
  searchCredentialEnvName,
  validateEgressBootConfig,
} from "./config";
export type { EgressAvailability, EgressConfig } from "./config";
export {
  deniedAddressReason,
  resolveAndValidateHost,
  systemHostResolver,
  validateEgressUrl,
} from "./address";
export { createLiveEgressTransport, EGRESS_USER_AGENT } from "./transport";
export {
  EgressFixtureStore,
  FETCH_PROVIDER,
  clearEgressFixtureCache,
  createFixtureTransport,
  egressFixtureKey,
  loadEgressFixtures,
  loadEgressFixturesFromDirectory,
  writeEgressFixtureBundle,
} from "./fixtures";
export type {
  EgressFixtureBundle,
  EgressFixtureEntry,
  EgressFixtureRequest,
  EgressFixtureResponse,
} from "./fixtures";
export { SEARCH_PROVIDERS, braveSearchProvider, searchProviderFor } from "./search";
