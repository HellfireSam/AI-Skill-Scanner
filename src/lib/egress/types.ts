/**
 * Governed network egress port (ADR-0037, ticket #50).
 *
 * The open web sits behind exactly one module. A Tool declared `network: true`
 * receives this port and nothing else; the port — never the handler — decides
 * whether network access is enabled, whether the credential is present, whether
 * the call fits a budget and whether a URL is allowed. It owns HTTPS-only
 * transport, DNS/IP validation with pinned resolution, redirect re-validation,
 * timeouts, byte/character caps, the content-type allowlist and offline fixture
 * replay.
 *
 * The port is provider-agnostic: `SearchPort` is the normalised search contract
 * and a `SearchProvider` descriptor supplies the wire details, so a second
 * provider (or a test stub) is configuration plus a small adapter, exactly like
 * the Provider/Model catalog seam (ADR-0030).
 */

/** `live` calls the network; `fixture` replays committed bundles with no network. */
export type EgressMode = "live" | "fixture";

export type EgressCallKind = "search" | "fetch";

/** Machine-readable refusals. A refusal is always a recorded failed Tool result. */
export type EgressErrorCode =
  | "egress_disabled"
  | "egress_credential_missing"
  | "egress_provider_unknown"
  | "budget_exhausted"
  | "invalid_url"
  | "insecure_scheme"
  | "url_has_credentials"
  | "nonstandard_port"
  | "dns_failed"
  | "address_denied"
  | "redirect_limit"
  | "redirect_invalid"
  | "timeout"
  | "too_large"
  | "content_type_refused"
  | "http_error"
  | "provider_error"
  | "transport_error"
  | "egress_fixture_missing"
  | "egress_fixture_invalid"
  | "invalid_request"
  | "reduction_failed"
  /** A fetched page (or search batch) was refused by untrusted-content screening. */
  | "egress_untrusted_content"
  /** Untrusted-content screening could not run, so the source is refused, not allowed. */
  | "egress_untrusted_content_unavailable";

/** A typed egress refusal; the Tool loop records it as a failed `tool_result`. */
export class EgressError extends Error {
  readonly code: EgressErrorCode;
  /**
   * True when retrying the same call could plausibly succeed. A disabled port, a
   * missing credential, a denied URL or a missing fixture is never retried.
   */
  readonly retryable: boolean;
  readonly details: Record<string, unknown>;
  constructor(
    code: EgressErrorCode,
    message: string,
    options: { retryable?: boolean; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = "EgressError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.details = options.details ?? {};
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface EgressSearchRequest {
  /** The model-authored query; bounded by the port before it reaches a provider. */
  query: string;
  /** Optional requested result count; always clamped to the deployment maximum. */
  count?: number;
}

export interface EgressSearchResult {
  title: string;
  url: string;
  /** A bounded plain-text excerpt, framed as untrusted external data later. */
  snippet: string;
}

export interface EgressSearchResponse {
  provider: string;
  results: EgressSearchResult[];
  /** Provider request id when the provider exposes one; never the credential. */
  requestId: string | null;
  latencyMs: number;
  /** Bytes the provider response occupied, for the cost/evidence record. */
  bytesRead: number;
  /** Results the port dropped because the provider returned more than the cap. */
  truncatedResults: number;
}

/** The normalised search seam a Tool handler consumes. */
export interface SearchPort {
  readonly provider: string;
  search(request: EgressSearchRequest): Promise<EgressSearchResponse>;
}

/**
 * The wire description of one search provider. `buildRequest` is pure (no
 * network) and `parseResponse` maps the provider's body onto the normalised
 * shape; both are bounded by the port afterwards.
 */
export interface EgressSearchProvider {
  readonly id: string;
  /** Environment variable holding this provider's credential. */
  readonly credentialEnv: string;
  buildRequest(input: {
    query: string;
    count: number;
    endpoint: string;
    /** The credential value, supplied by the port so evidence never sees it. */
    credential: string;
  }): {
    url: string;
    headers: Record<string, string>;
  };
  parseResponse(input: { body: Uint8Array; requestId: string | null }): {
    results: EgressSearchResult[];
    requestId?: string | null;
  };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

/** The result of reducing fetched bytes to text (extraction port, ticket #52). */
export interface EgressTextReduction {
  text: string;
  /** Non-secret provenance recorded with the call (e.g. extraction metadata). */
  metadata?: Record<string, unknown>;
}

/**
 * Reduces fetched bytes to text. Ticket #52 supplies the extraction port's
 * `html` adapter; without one the port decodes UTF-8 text.
 */
export type EgressTextReducer = (input: {
  bytes: Uint8Array;
  contentType: string;
  url: string;
}) => EgressTextReduction | Promise<EgressTextReduction>;

export interface EgressFetchRequest {
  url: string;
  /** Optional reducer; the port still enforces the byte and character caps. */
  reduceText?: EgressTextReducer;
}

export interface EgressFetchResponse {
  requestedUrl: string;
  /** The URL after any redirects; recorded in evidence. */
  finalUrl: string;
  status: number;
  contentType: string;
  bytesRead: number;
  /** Characters returned after reduction and the character cap. */
  characters: number;
  text: string;
  /** True when the character cap clipped the reduced text. */
  truncated: boolean;
  /** Non-secret reduction provenance, when a reducer supplied it. */
  reduction: Record<string, unknown> | null;
  /** SHA-256 of the whitespace-normalised returned text. */
  contentHash: string;
  requestId: string | null;
  latencyMs: number;
}

/** The fetch operation a Tool handler consumes. */
export interface FetchPort {
  fetch(request: EgressFetchRequest): Promise<EgressFetchResponse>;
}

// ---------------------------------------------------------------------------
// Evidence and the port
// ---------------------------------------------------------------------------

/** One external call, recorded for the Event evidence and the cost report. */
export interface EgressCallRecord {
  kind: EgressCallKind;
  provider: string;
  /** The query for a search, the requested URL for a fetch. */
  request: string;
  finalUrl: string | null;
  status: number | null;
  bytesRead: number;
  characters: number;
  latencyMs: number;
  contentHash: string | null;
  requestId: string | null;
  ok: boolean;
  error: { code: EgressErrorCode; message: string } | null;
  truncated: boolean;
  reduction: Record<string, unknown> | null;
}

export interface EgressPort extends SearchPort, FetchPort {
  readonly mode: EgressMode;
  readonly enabled: boolean;
  /** Every call attempted by this port, in order; includes failures, never refusals. */
  calls(): EgressCallRecord[];
}

// ---------------------------------------------------------------------------
// Transport (the only network seam)
// ---------------------------------------------------------------------------

/** One validated DNS answer the connection is pinned to. */
export interface EgressResolvedAddress {
  address: string;
  family: number;
}

/**
 * The injectable network transport. The port resolves and validates DNS and
 * hands the pinned address down; the live implementation connects to exactly
 * that address so a name that re-resolves between check and connect cannot
 * rebind it. Tests and fixture replay inject a different transport.
 */
export interface EgressTransportRequest {
  kind: EgressCallKind;
  provider: string;
  method: "GET";
  url: URL;
  headers: Record<string, string>;
  /** The validated address to connect to; null only when replaying a fixture. */
  address: EgressResolvedAddress | null;
  connectTimeoutMs: number;
  totalTimeoutMs: number;
  maxBytes: number;
  signal: AbortSignal;
}

export interface EgressTransportResponse {
  status: number;
  /** Lower-cased header names. */
  headers: Record<string, string>;
  bytes: Uint8Array;
}

export interface EgressTransport {
  request(request: EgressTransportRequest): Promise<EgressTransportResponse>;
}

/** Resolves a hostname to its A/AAAA answers; injectable so tests stay offline. */
export type HostResolver = (hostname: string) => Promise<EgressResolvedAddress[]>;
