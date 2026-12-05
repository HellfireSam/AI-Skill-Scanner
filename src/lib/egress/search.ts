/**
 * Search provider adapters behind the provider-agnostic `SearchPort` (ADR-0037).
 *
 * A provider descriptor is pure data plus two small functions: it builds the
 * request URL/headers from the model's query and maps the provider's JSON body
 * onto the normalised result shape. The governed port owns transport, DNS/IP
 * validation, timeouts, size caps, result/snippet bounding and fixture replay, so
 * a second provider is an adapter entry, not a second network path (the
 * OpenRouter-compatible stub precedent, ADR-0030).
 */

import { EgressError } from "./types";
import type { EgressSearchProvider, EgressSearchResult } from "./types";
import { SEARCH_CREDENTIAL_ENV } from "./config";

/** Brave Search's web endpoint: fixed host, one JSON response. */
export const braveSearchProvider: EgressSearchProvider = {
  id: "brave",
  credentialEnv: SEARCH_CREDENTIAL_ENV.brave,
  buildRequest({ query, count, endpoint, credential }) {
    const url = new URL(endpoint);
    url.searchParams.set("q", query);
    url.searchParams.set("count", String(count));
    url.searchParams.set("safesearch", "moderate");
    url.searchParams.set("textDecorations", "false");
    return {
      url: url.toString(),
      headers: { accept: "application/json", "x-subscription-token": credential },
    };
  },
  parseResponse({ body, requestId }) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(body));
    } catch {
      throw new EgressError("provider_error", "The search provider returned a non-JSON response.", {
        retryable: true,
      });
    }
    const web = (parsed as { web?: { results?: unknown } } | null)?.web;
    const raw = Array.isArray(web?.results) ? web.results : [];
    const results: EgressSearchResult[] = [];
    for (const entry of raw) {
      if (typeof entry !== "object" || entry === null) continue;
      const record = entry as Record<string, unknown>;
      const url = typeof record.url === "string" ? record.url : "";
      if (url === "") continue;
      results.push({
        title: typeof record.title === "string" ? record.title : url,
        url,
        snippet: typeof record.description === "string" ? record.description : "",
      });
    }
    return { results, requestId };
  },
};

/** The built-in providers this deployment can resolve by id. */
export const SEARCH_PROVIDERS: Record<string, EgressSearchProvider> = {
  brave: braveSearchProvider,
};

export function searchProviderFor(id: string): EgressSearchProvider | null {
  return SEARCH_PROVIDERS[id] ?? null;
}
