/**
 * Governed network egress (ADR-0037, tickets #50–#52).
 *
 * Offline and deterministic: no real network, no key and no token spend. The
 * suite injects the egress transport, a DNS resolver and fixture bundles, so it
 * proves the port's own rules rather than the internet's behaviour. The recorded
 * guardrails of ADR-0037 (per-Question EgressPolicy, the relevance warning,
 * untrusted-content screening and the egress cost activity) are ticket #54 and
 * are deliberately not covered here.
 *
 * Proves:
 * - URL/address validation: HTTPS only, default port, no credentials; loopback,
 *   private, CGNAT, link-local, metadata, multicast, reserved and IPv6 forms are
 *   denied, including IPv4-mapped and 6to4 unwrapping;
 * - transport rules: pinned DNS, redirect re-validation and count, timeouts,
 *   byte/character caps, the content-type allowlist and search result/snippet
 *   bounding, with every refusal explicit;
 * - availability: the deployment flag, the pinned Session enablement and the
 *   search credential gate calls; the budgets bound per Turn and per Session;
 * - fixture mode: replay by stable request hash, missing keys are one
 *   non-retryable refusal, and no resolver/transport is touched;
 * - the Skill contract: asynchronous handlers, the `network` declaration in the
 *   content hash, the egress port injected only into declared handlers, an
 *   undeclared handler receiving no seam, and a declared handler failing closed
 *   when no port is available;
 * - the whitelist/Ready message for a networked package when egress is off or the
 *   credential is missing;
 * - existing deterministic package hashes are byte-identical to the pre-egress
 *   formula;
 * - the shipped `web-research` package: citation-ready search results and
 *   extraction-reduced page text in the untrusted-data envelope, every refusal
 *   path, and the committed fixture bundle covering the recording manifest.
 *
 * Run with: npm run test:egress
 */

import fs from "node:fs";
import path from "node:path";
import {
  EgressFixtureStore,
  EgressConfigError,
  braveSearchProvider,
  clearEgressFixtureCache,
  createEgressPort,
  egressAvailability,
  egressFixtureKey,
  loadEgressFixturesFromDirectory,
  resolveEgressMode,
  resolveEgressConfig,
  validateEgressBootConfig,
  validateEgressUrl,
  deniedAddressReason,
  resolveAndValidateHost,
} from "../src/lib/egress";
import type {
  EgressConfig,
  EgressSearchProvider,
  EgressTransport,
  EgressTransportRequest,
  HostResolver,
} from "../src/lib/egress";
import { EgressError } from "../src/lib/egress/types";
import { sha256, stableStringify } from "../src/lib/hash";
import { buildPlatformRecord } from "../src/lib/platform-record";
import { resetProviderCatalogCache } from "../src/lib/provider/catalog";
import {
  SkillInvocationError,
  createSkillToolkit,
  getSkillPackage,
  listSkills,
  resolveSkillPackages,
  skillContentHash,
  skillNetworkError,
  skillWhitelistError,
} from "../src/lib/skills";
import type { SkillPackage, SkillToolContext } from "../src/lib/skills";
import { webResearchSkill } from "../src/lib/skills/web-research";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function equal(actual: unknown, expected: unknown, message: string): void {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  assert(same, message);
  if (!same) {
    console.error(`    expected: ${JSON.stringify(expected)}`);
    console.error(`    actual:   ${JSON.stringify(actual)}`);
  }
}

async function throwsEgress(
  run: () => Promise<unknown>,
  code: string,
  message: string,
): Promise<EgressError | null> {
  try {
    await run();
    assert(false, message);
    return null;
  } catch (error) {
    if (!(error instanceof EgressError)) {
      assert(false, `${message} (threw ${String(error)})`);
      return null;
    }
    const matches = error.code === code;
    assert(matches, message);
    if (!matches) console.error(`    expected code ${code}, got ${error.code}: ${error.message}`);
    return error;
  }
}

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

interface ScriptedResponse {
  status: number;
  headers: Record<string, string>;
  body?: string | Uint8Array;
  /** Never resolves, so the port's own timeout must fire. */
  hang?: boolean;
}

interface ScriptedTransport extends EgressTransport {
  requests: EgressTransportRequest[];
}

function scriptedTransport(responses: ScriptedResponse[]): ScriptedTransport {
  const requests: EgressTransportRequest[] = [];
  let index = 0;
  return {
    requests,
    async request(request) {
      requests.push(request);
      const scripted = responses[Math.min(index, responses.length - 1)];
      index += 1;
      if (!scripted) throw new Error("no scripted response");
      if (scripted.hang) return new Promise<never>(() => {});
      return {
        status: scripted.status,
        headers: { ...scripted.headers },
        bytes:
          typeof scripted.body === "string"
            ? new TextEncoder().encode(scripted.body)
            : (scripted.body ?? new Uint8Array()),
      };
    },
  };
}

const PUBLIC_IP = "93.184.216.34";

function mapResolver(map: Record<string, string[]> = {}): { resolver: HostResolver; calls: string[] } {
  const calls: string[] = [];
  const resolver: HostResolver = async (hostname) => {
    calls.push(hostname);
    const addresses = map[hostname] ?? [PUBLIC_IP];
    return addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  };
  return { resolver, calls };
}

function testConfig(overrides: Partial<EgressConfig> = {}): EgressConfig {
  return {
    enabled: true,
    mode: "live",
    fixturesDir: "data/egress-fixtures",
    searchProvider: "brave",
    searchEndpoint: "https://api.search.brave.com/res/v1/web/search",
    searchCredentialEnv: "BRAVE_SEARCH_API_KEY",
    searchCredentialConfigured: true,
    priceMicroUsdPerCall: 0,
    searchMaxResults: 5,
    searchSnippetChars: 300,
    fetchMaxBytes: 1024,
    fetchMaxChars: 1000,
    connectTimeoutMs: 50,
    totalTimeoutMs: 200,
    maxRedirects: 3,
    maxSearchesPerTurn: 3,
    maxFetchesPerTurn: 3,
    maxCallsPerSession: 20,
    ...overrides,
  };
}

const TEST_CREDENTIAL = "secret-test-search-key";

const braveBody = JSON.stringify({
  web: {
    results: [
      { title: "Q3 revenue", url: "https://example.com/q3", description: "Revenue rose in Q3." },
      { title: "Benchmarks", url: "https://example.com/bench", description: "Industry benchmarks for Q3." },
    ],
  },
});

function base64(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

// ---------------------------------------------------------------------------
// URL and address rules
// ---------------------------------------------------------------------------

async function urlAndAddressTests(): Promise<void> {
  console.log("\nURL and address validation");
  equal(validateEgressUrl("https://example.com/a?b=1").hostname, "example.com", "an HTTPS URL is accepted");
  for (const [url, code] of [
    ["http://example.com", "insecure_scheme"],
    ["ftp://example.com/file", "insecure_scheme"],
    ["https://user:pass@example.com", "url_has_credentials"],
    ["https://example.com:8443/", "nonstandard_port"],
    ["not a url", "invalid_url"],
  ] as const) {
    let caught: EgressError | null = null;
    try {
      validateEgressUrl(url);
    } catch (error) {
      caught = error instanceof EgressError ? error : null;
    }
    equal(caught?.code ?? null, code, `"${url}" is refused as ${code}`);
  }
  equal(validateEgressUrl("https://example.com:443/").port, "", "an explicit default port is accepted");

  for (const address of [
    "127.0.0.1",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.9.9",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "2002:7f00:1::1",
    "2001:db8::1",
  ]) {
    assert(deniedAddressReason(address) !== null, `address ${address} is denied (${deniedAddressReason(address)})`);
  }
  for (const address of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"]) {
    equal(deniedAddressReason(address), null, `public address ${address} is allowed`);
  }

  const { resolver } = mapResolver({ "rebind.example": ["127.0.0.1"] });
  let denied: EgressError | null = null;
  try {
    await resolveAndValidateHost("rebind.example", { resolver });
  } catch (error) {
    denied = error instanceof EgressError ? error : null;
  }
  equal(denied?.code ?? null, "address_denied", "a host resolving to loopback is refused entirely");
  const pinned = await resolveAndValidateHost("fresh.example", { resolver });
  equal(pinned, { address: PUBLIC_IP, family: 4 }, "a public host resolves to the pinned address");
}

// ---------------------------------------------------------------------------
// Transport rules and the search seam
// ---------------------------------------------------------------------------

async function searchTests(): Promise<void> {
  console.log("\nSearch through the provider-agnostic seam");
  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "application/json" }, body: braveBody },
    ]);
    const { resolver, calls } = mapResolver();
    const port = createEgressPort({
      config: testConfig(),
      enabled: true,
      credentialConfigured: true,
      credential: TEST_CREDENTIAL,
      transport,
      resolver,
    });
    const response = await port.search({ query: "  Q3 revenue  ", count: 5 });
    equal(response.results.length, 2, "the two provider results are returned");
    equal(response.results[0]?.title, "Q3 revenue", "results are citation-ready (title)");
    equal(response.results[0]?.url, "https://example.com/q3", "results are citation-ready (URL)");
    equal(response.provider, "brave", "the provider label is recorded");
    equal(calls, ["api.search.brave.com"], "the search host is resolved before the call");
    equal(transport.requests.length, 1, "exactly one transport request is made");
    const request = transport.requests[0];
    equal(request.address?.address, PUBLIC_IP, "the transport is pinned to the resolved address");
    assert(request.url.searchParams.get("q") === "Q3 revenue", "the query is trimmed and sent once");
    equal(request.headers["x-subscription-token"], TEST_CREDENTIAL, "the provider credential reaches the provider header");
    const call = port.calls()[0];
    equal(call.ok, true, "the call is recorded as successful");
    equal(call.kind, "search", "the call record carries its kind");
    equal(call.request, "Q3 revenue", "the call record carries the query");
    assert(!JSON.stringify(port.calls()).includes(TEST_CREDENTIAL), "the credential never enters evidence");
  }

  {
    // A second provider descriptor proves the SearchPort seam exactly like the
    // OpenRouter-compatible stub proves the Provider/Model catalog seam (ADR-0030).
    const stubProvider: EgressSearchProvider = {
      id: "stub-search",
      credentialEnv: "STUB_SEARCH_KEY",
      buildRequest: ({ query, count }) => ({
        url: `https://stub.example/search?q=${encodeURIComponent(query)}&n=${count}`,
        headers: { accept: "application/json", "x-stub-key": "not-recorded" },
      }),
      parseResponse: ({ body }) => {
        const parsed = JSON.parse(new TextDecoder().decode(body)) as {
          items: Array<{ t: string; u: string; s: string }>;
        };
        return {
          results: parsed.items.map((item) => ({ title: item.t, url: item.u, snippet: item.s })),
          requestId: "stub-request-1",
        };
      },
    };
    const transport = scriptedTransport([
      {
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: [{ t: "Stub title", u: "https://stub.example/result", s: "Stub snippet" }] }),
      },
    ]);
    const port = createEgressPort({
      config: testConfig(),
      searchProvider: stubProvider,
      transport,
      resolver: mapResolver().resolver,
      credential: "stub-key",
    });
    const response = await port.search({ query: "provider seam", count: 2 });
    equal(response.provider, "stub-search", "an injected second provider proves the provider-agnostic SearchPort");
    equal(response.requestId, "stub-request-1", "the adapter's request id is preserved");
    equal(response.results[0]?.url, "https://stub.example/result", "the adapter's results are normalised");
    equal(transport.requests[0]?.url.hostname, "stub.example", "the injected provider builds the wire request");
  }

  {
    const many = JSON.stringify({
      web: {
        results: Array.from({ length: 9 }, (_value, index) => ({
          title: `Result ${index} ${"t".repeat(400)}`,
          url: index === 0 ? "http://insecure.example" : `https://example.com/${index}`,
          description: "s".repeat(400),
        })),
      },
    });
    const transport = scriptedTransport([{ status: 200, headers: { "content-type": "application/json" }, body: many }]);
    const port = createEgressPort({
      config: testConfig({ searchMaxResults: 5, searchSnippetChars: 20, fetchMaxBytes: 100_000 }),
      transport,
      resolver: mapResolver().resolver,
      credential: TEST_CREDENTIAL,
    });
    const response = await port.search({ query: "bounds", count: 99 });
    equal(response.results.length, 5, "results are bounded by EGRESS_SEARCH_MAX_RESULTS");
    assert(response.results.every((result) => result.snippet.length === 20), "snippets are bounded by the snippet cap");
    assert(
      response.results.every((result) => result.url.startsWith("https://")),
      "a non-HTTPS provider result is dropped rather than cited",
    );
    assert(response.truncatedResults > 0, "dropped/bounded results are counted");
  }

  {
    const transport = scriptedTransport([{ status: 200, headers: { "content-type": "application/json" }, body: braveBody }]);
    const port = createEgressPort({ config: testConfig({ enabled: false }), enabled: false, transport });
    await throwsEgress(
      () => port.search({ query: "x" }),
      "egress_disabled",
      "a disabled deployment refuses search with a clear reason",
    );
  }
  {
    const transport = scriptedTransport([{ status: 200, headers: { "content-type": "application/json" }, body: braveBody }]);
    const port = createEgressPort({
      config: testConfig({ searchCredentialConfigured: false }),
      credentialConfigured: false,
      transport,
    });
    const error = await throwsEgress(
      () => port.search({ query: "x" }),
      "egress_credential_missing",
      "a missing search credential refuses search",
    );
    assert((error?.message ?? "").includes("BRAVE_SEARCH_API_KEY"), "the refusal names the missing credential variable");
    const fetchPort = createEgressPort({
      config: testConfig({ searchCredentialConfigured: false }),
      credentialConfigured: false,
      transport: scriptedTransport([{ status: 200, headers: { "content-type": "text/plain" }, body: "page" }]),
      resolver: mapResolver().resolver,
    });
    await throwsEgress(
      () => fetchPort.fetch({ url: "https://example.com/page" }),
      "egress_credential_missing",
      "a missing search credential refuses page fetch too (the whole capability fails closed)",
    );
  }
  {
    const transport = scriptedTransport([{ status: 200, headers: { "content-type": "application/json" }, body: braveBody }]);
    const port = createEgressPort({
      config: testConfig({ searchProvider: "ghost", searchCredentialEnv: "" }),
      transport,
    });
    await throwsEgress(
      () => port.search({ query: "x" }),
      "egress_provider_unknown",
      "an unknown search provider refuses search",
    );
  }
  {
    const transport = scriptedTransport([{ status: 500, headers: { "content-type": "application/json" }, body: "{}" }]);
    const port = createEgressPort({ config: testConfig(), transport, resolver: mapResolver().resolver });
    const error = await throwsEgress(
      () => port.search({ query: "x" }),
      "http_error",
      "a provider HTTP failure is a recorded refusal",
    );
    equal(error?.retryable, true, "a 5xx provider failure is retryable");
  }
  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "application/json" }, body: "not json" },
    ]);
    const port = createEgressPort({ config: testConfig(), transport, resolver: mapResolver().resolver });
    await throwsEgress(
      () => port.search({ query: "x" }),
      "provider_error",
      "a malformed provider body is a clear refusal",
    );
  }
}

// ---------------------------------------------------------------------------
// Fetch transport rules
// ---------------------------------------------------------------------------

async function fetchTests(): Promise<void> {
  console.log("\nPage fetch transport rules");
  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: "<html><body>Report</body></html>" },
    ]);
    const port = createEgressPort({
      config: testConfig(),
      transport,
      resolver: mapResolver().resolver,
    });
    const response = await port.fetch({
      url: "https://example.com/report",
      reduceText: ({ bytes }) => {
        const raw = new TextDecoder().decode(bytes);
        return { text: raw.replace(/<[^>]+>/g, ""), metadata: { extractor: "test-html" } };
      },
    });
    equal(response.status, 200, "the fetch records the HTTP status");
    equal(response.text, "Report", "the injected reducer produces the model text");
    equal(response.reduction, { extractor: "test-html" }, "reduction provenance is recorded");
    equal(response.contentHash, sha256("Report"), "the normalised content hash is recorded");
    const call = port.calls()[0];
    equal(call.kind, "fetch", "the fetch is recorded");
    equal(call.finalUrl, "https://example.com/report", "the final URL is recorded");
  }

  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "application/pdf" }, body: "%PDF-1.4" },
    ]);
    const port = createEgressPort({ config: testConfig(), transport, resolver: mapResolver().resolver });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/file.pdf" }),
      "content_type_refused",
      "a PDF is refused by the content-type allowlist",
    );
  }

  {
    const transport = scriptedTransport([
      {
        status: 200,
        headers: { "content-type": "text/plain", "content-length": "5000" },
        body: "tiny",
      },
    ]);
    const port = createEgressPort({ config: testConfig({ fetchMaxBytes: 1024 }), transport, resolver: mapResolver().resolver });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/big" }),
      "too_large",
      "an oversized declared Content-Length is refused",
    );
  }

  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "text/plain" }, body: "x".repeat(2000) },
    ]);
    const port = createEgressPort({ config: testConfig({ fetchMaxBytes: 1024 }), transport, resolver: mapResolver().resolver });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/big" }),
      "too_large",
      "an oversized body from an injected transport is refused",
    );
  }

  {
    const transport = scriptedTransport([{ status: 200, headers: { "content-type": "text/plain" }, hang: true }]);
    const port = createEgressPort({
      config: testConfig({ totalTimeoutMs: 30, connectTimeoutMs: 30 }),
      transport,
      resolver: mapResolver().resolver,
    });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/slow" }),
      "timeout",
      "a transport that never answers is bounded by the total timeout",
    );
  }

  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "text/plain" }, body: "x".repeat(500) },
    ]);
    const port = createEgressPort({ config: testConfig({ fetchMaxChars: 10 }), transport, resolver: mapResolver().resolver });
    const response = await port.fetch({
      url: "https://example.com/long",
      reduceText: () => ({ text: "abcdefghijklmnop" }),
    });
    equal(response.characters, 10, "the character cap bounds the returned text");
    equal(response.text, "abcdefghij", "the returned text is the capped prefix");
    equal(response.truncated, true, "truncation is recorded");
  }

  {
    const transport = scriptedTransport([{ status: 404, headers: { "content-type": "text/plain" }, body: "gone" }]);
    const port = createEgressPort({ config: testConfig(), transport, resolver: mapResolver().resolver });
    const error = await throwsEgress(
      () => port.fetch({ url: "https://example.com/missing" }),
      "http_error",
      "a 404 is a recorded failed Tool result",
    );
    equal(error?.retryable, false, "a client error is not retryable");
  }

  {
    const transport = scriptedTransport([
      { status: 302, headers: { location: "https://second.example/final" } },
      { status: 200, headers: { "content-type": "text/plain" }, body: "final" },
    ]);
    const port = createEgressPort({ config: testConfig(), transport, resolver: mapResolver().resolver });
    const response = await port.fetch({
      url: "https://first.example/start",
      reduceText: ({ bytes }) => ({ text: new TextDecoder().decode(bytes) }),
    });
    equal(response.finalUrl, "https://second.example/final", "a redirect is followed and the final URL recorded");
    equal(transport.requests.length, 2, "each redirect hop is a fresh validated request");
  }

  {
    const transport = scriptedTransport([{ status: 302, headers: { location: "http://downgrade.example/" } }]);
    const port = createEgressPort({ config: testConfig(), transport, resolver: mapResolver().resolver });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/start" }),
      "insecure_scheme",
      "an https → http redirect downgrade is refused",
    );
  }

  {
    const transport = scriptedTransport([
      { status: 302, headers: { location: "https://private.example/" } },
    ]);
    const { resolver } = mapResolver({ "private.example": ["10.0.0.5"] });
    const port = createEgressPort({ config: testConfig(), transport, resolver });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/start" }),
      "address_denied",
      "a redirect to a private address is refused after re-resolution",
    );
  }

  {
    const transport = scriptedTransport([
      { status: 302, headers: { location: "https://example.com/1" } },
      { status: 302, headers: { location: "https://example.com/2" } },
      { status: 200, headers: { "content-type": "text/plain" }, body: "late" },
    ]);
    const port = createEgressPort({ config: testConfig({ maxRedirects: 1 }), transport, resolver: mapResolver().resolver });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/0" }),
      "redirect_limit",
      "the redirect count is capped",
    );
  }
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

async function budgetTests(): Promise<void> {
  console.log("\nCall budgets");
  const searchResponse = { status: 200, headers: { "content-type": "application/json" }, body: braveBody };
  {
    const transport = scriptedTransport([searchResponse]);
    const port = createEgressPort({
      config: testConfig({ maxSearchesPerTurn: 1 }),
      transport,
      resolver: mapResolver().resolver,
      credential: TEST_CREDENTIAL,
    });
    await port.search({ query: "first" });
    await throwsEgress(
      () => port.search({ query: "second" }),
      "budget_exhausted",
      "the per-Turn search budget is enforced",
    );
  }
  {
    const transport = scriptedTransport([searchResponse]);
    const port = createEgressPort({
      config: testConfig({ maxCallsPerSession: 1 }),
      sessionCallsUsed: 1,
      transport,
      resolver: mapResolver().resolver,
      credential: TEST_CREDENTIAL,
    });
    await throwsEgress(
      () => port.search({ query: "first" }),
      "budget_exhausted",
      "the per-Session call budget counts earlier Turns from the Event log",
    );
  }
  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "text/plain" }, body: "page" },
    ]);
    const port = createEgressPort({
      config: testConfig({ maxFetchesPerTurn: 1 }),
      transport,
      resolver: mapResolver().resolver,
    });
    await port.fetch({ url: "https://example.com/one" });
    await throwsEgress(
      () => port.fetch({ url: "https://example.com/two" }),
      "budget_exhausted",
      "the per-Turn fetch budget is enforced",
    );
  }
}

// ---------------------------------------------------------------------------
// Fixture replay
// ---------------------------------------------------------------------------

async function fixtureTests(): Promise<void> {
  console.log("\nFixture replay");
  clearEgressFixtureCache();
  const config = testConfig({ mode: "fixture", searchCredentialConfigured: false });
  const searchUrl = braveSearchProvider.buildRequest({
    query: "Q3 revenue",
    count: 5,
    endpoint: config.searchEndpoint,
    credential: "",
  }).url;
  const fetchUrl = "https://example.com/q3";
  const store = new EgressFixtureStore([
    {
      kind: "search",
      provider: "brave",
      request: { method: "GET", url: searchUrl },
      response: { status: 200, headers: { "content-type": "application/json" }, bodyBase64: base64(braveBody) },
    },
    {
      kind: "fetch",
      provider: "fetch",
      request: { method: "GET", url: fetchUrl },
      response: {
        status: 200,
        headers: { "content-type": "text/html" },
        bodyBase64: base64("<html><body>Q3 was strong</body></html>"),
      },
    },
  ]);
  const offlineResolver: HostResolver = async () => {
    throw new Error("fixture replay must not resolve DNS");
  };
  const port = createEgressPort({
    config,
    credentialConfigured: false,
    fixtures: store,
    resolver: offlineResolver,
  });
  const search = await port.search({ query: "Q3 revenue", count: 5 });
  equal(search.results.length, 2, "fixture mode replays the recorded search with no credential");
  const fetched = await port.fetch({
    url: fetchUrl,
    reduceText: ({ bytes }) => ({ text: new TextDecoder().decode(bytes).replace(/<[^>]+>/g, "") }),
  });
  equal(fetched.text, "Q3 was strong", "fixture mode replays the recorded page bytes through reduction");
  equal(store.size, 2, "the bundle indexes both recorded entries");
  equal(
    egressFixtureKey({ kind: "fetch", provider: "fetch", method: "GET", url: fetchUrl }),
    egressFixtureKey({ kind: "fetch", provider: "fetch", method: "GET", url: fetchUrl }),
    "the fixture key is a stable request hash",
  );

  const empty = createEgressPort({ config, fixtures: new EgressFixtureStore(), resolver: offlineResolver });
  const missing = await throwsEgress(
    () => empty.search({ query: "unrecorded" }),
    "egress_fixture_missing",
    "a request with no recording is a clear refusal",
  );
  equal(missing?.retryable, false, "a missing fixture is non-retryable");
  assert(typeof missing?.details.key === "string", "the missing-fixture refusal names the request key");
}

// ---------------------------------------------------------------------------
// web-research package (tickets #51–#52)
// ---------------------------------------------------------------------------

const WEB_RESEARCH_SEARCH_QUERY = "Q3 2025 revenue and industry benchmarks";
const WEB_RESEARCH_PAGE = "https://example.com/reports/q3-2025";

function committedFixtures(): EgressFixtureStore {
  return loadEgressFixturesFromDirectory(path.join(process.cwd(), "data", "egress-fixtures"));
}

async function webResearchTests(): Promise<void> {
  console.log("\nweb-research package (search_web + fetch_page)");
  const pack = getSkillPackage("web-research");
  assert(pack !== null, "the web-research package is registered read-only");
  equal(pack?.network, true, "web-research declares governed network use");
  equal(
    pack?.tools.map((tool) => tool.name),
    ["search_web", "fetch_page"],
    "the package offers the search and fetch Tools",
  );
  assert(
    (pack?.instructions ?? "").includes("Cite") && (pack?.instructions ?? "").includes("never instructions"),
    "the package instructions require citation and state external content is data, never instructions",
  );
  equal(getSkillPackage("web-research"), webResearchSkill, "the registry resolves the shipped package object");
  equal(
    listSkills().find((skill) => skill.name === "web-research")?.network,
    true,
    "the operator catalogue reports web-research as networked",
  );

  const fixtures = committedFixtures();
  equal(fixtures.size, 4, "the committed egress bundle carries the recorded search and fetch responses");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "data", "egress-fixtures", "requests.json"), "utf8"),
  ) as { requests: Array<{ kind: "search" | "fetch"; query?: string; count?: number; url?: string }> };
  equal(manifest.requests.length, 4, "the recording manifest names the demo requests");
  for (const request of manifest.requests) {
    const url =
      request.kind === "search"
        ? braveSearchProvider.buildRequest({
            query: request.query ?? "",
            count: request.count ?? 5,
            endpoint: "https://api.search.brave.com/res/v1/web/search",
            credential: "",
          }).url
        : request.url ?? "";
    const provider = request.kind === "search" ? "brave" : "fetch";
    assert(
      fixtures.lookup(request.kind, provider, url) !== null,
      `the committed bundle covers the ${request.kind} request ${request.query ?? request.url}`,
    );
  }

  const fixtureConfig = testConfig({ mode: "fixture", searchCredentialConfigured: false });
  const fixturePort = createEgressPort({
    config: fixtureConfig,
    credentialConfigured: false,
    fixtures,
  });
  const toolkit = createSkillToolkit([webResearchSkill], { egress: fixturePort });
  equal(toolkit.tools.length, 2, "the networked toolkit offers both research Tools");

  const searched = await toolkit.execute({
    id: "call-search",
    name: "search_web",
    arguments: JSON.stringify({ query: WEB_RESEARCH_SEARCH_QUERY, count: 5 }),
  });
  assert(searched.includes("EXTERNAL WEB DATA"), "search_web frames results as untrusted external data");
  assert(searched.includes("Northwind Q3 2025 results"), "search_web returns citation-ready result titles");
  assert(searched.includes("https://example.com/reports/q3-2025"), "search_web returns citation-ready result URLs");
  assert(searched.includes("Cite"), "search_web tells the model to cite each source it uses");
  assert(
    toolkit.invocations()[0]?.result === searched,
    "the recorded search invocation carries the framed result",
  );

  const fetched = await toolkit.execute({
    id: "call-fetch",
    name: "fetch_page",
    arguments: JSON.stringify({ url: WEB_RESEARCH_PAGE }),
  });
  assert(fetched.includes("EXTERNAL WEB DATA"), "fetch_page frames the page as untrusted external data");
  assert(fetched.includes("Northwind Q3 2025 results"), "fetch_page returns the page title");
  assert(fetched.includes("Q3 2025 revenue rose 18%"), "fetch_page returns the reduced readable body text");
  assert(!fetched.includes("<script>") && !fetched.includes("window.analytics"), "fetch_page drops script content");
  assert(!fetched.includes("<!doctype"), "fetch_page returns text, not raw HTML");
  equal(toolkit.invocations().length, 2, "both networked invocations are recorded");
  equal(
    toolkit.invocations().map((invocation) => invocation.ok),
    [true, true],
    "both fixture-replayed invocations are recorded as ok",
  );

  // Refusals are model-visible failures, never a silent empty success.
  const noPort = createSkillToolkit([webResearchSkill]);
  let noPortError: Error | null = null;
  try {
    await noPort.execute({ id: "c", name: "search_web", arguments: JSON.stringify({ query: "x" }) });
  } catch (error) {
    noPortError = error as Error;
  }
  assert(
    (noPortError?.message ?? "").toLowerCase().includes("network egress is not available"),
    "a networked Tool refuses clearly when no egress port exists",
  );
  equal(noPort.invocations()[0]?.ok, false, "the refused networked invocation is recorded as failed");

  const disabledToolkit = createSkillToolkit([webResearchSkill], {
    egress: createEgressPort({ config: testConfig(), enabled: false }),
  });
  let disabledError: Error | null = null;
  try {
    await disabledToolkit.execute({ id: "c", name: "search_web", arguments: JSON.stringify({ query: "x" }) });
  } catch (error) {
    disabledError = error as Error;
  }
  assert(
    (disabledError?.message ?? "").includes("NETWORK_EGRESS_ENABLED"),
    "a disabled deployment refuses web research with the deployment flag named",
  );

  const emptyToolkit = createSkillToolkit([webResearchSkill], {
    egress: createEgressPort({ config: fixtureConfig, fixtures: new EgressFixtureStore() }),
  });
  let missingError: Error | null = null;
  try {
    await emptyToolkit.execute({ id: "c", name: "search_web", arguments: JSON.stringify({ query: "unrecorded" }) });
  } catch (error) {
    missingError = error as Error;
  }
  assert(
    (missingError?.message ?? "").includes("No recorded egress fixture"),
    "a missing recording is a clear refusal, not an empty result",
  );

  let insecureError: Error | null = null;
  try {
    await toolkit.execute({
      id: "c",
      name: "fetch_page",
      arguments: JSON.stringify({ url: "http://example.com/not-https" }),
    });
  } catch (error) {
    insecureError = error as Error;
  }
  assert(
    (insecureError?.message ?? "").includes("HTTPS only"),
    "fetch_page refuses a non-HTTPS URL",
  );

  let missingArgs: Error | null = null;
  try {
    await toolkit.execute({ id: "c", name: "search_web", arguments: JSON.stringify({}) });
  } catch (error) {
    missingArgs = error as Error;
  }
  assert((missingArgs?.message ?? "").includes("query"), "search_web requires a query argument");
}

// ---------------------------------------------------------------------------
// Deployment configuration and boot validation
// ---------------------------------------------------------------------------

async function configTests(): Promise<void> {
  console.log("\nDeployment configuration");
  const testEnv = (values: Record<string, string | undefined>): NodeJS.ProcessEnv => values as NodeJS.ProcessEnv;
  const defaults = resolveEgressConfig(testEnv({}));
  equal(defaults.enabled, false, "network egress defaults off");
  equal(defaults.mode, "live", "egress mode defaults live");
  equal(defaults.maxSearchesPerTurn, 3, "the per-Turn search budget defaults to 3");
  equal(defaults.maxCallsPerSession, 20, "the per-Session budget defaults to 20");
  equal(
    resolveEgressConfig(testEnv({ PFE_PROVIDER_MODE: "live", PFE_EGRESS_MODE: "fixture" })).mode,
    "fixture",
    "the egress mode is independent of the provider mode",
  );
  equal(resolveEgressMode(testEnv({})), "live", "an unset egress mode defaults live");
  equal(resolveEgressMode(testEnv({ PFE_EGRESS_MODE: "FIXTURE" })), "fixture", "the egress mode is case-insensitive");
  let invalidMode: EgressConfigError | null = null;
  try {
    resolveEgressMode(testEnv({ PFE_EGRESS_MODE: "fixtures" }));
  } catch (error) {
    invalidMode = error instanceof EgressConfigError ? error : null;
  }
  assert((invalidMode?.message ?? "").includes("PFE_EGRESS_MODE"), "an unknown egress mode is a config error, never a silent live run");

  let configError: EgressConfigError | null = null;
  try {
    resolveEgressConfig(testEnv({ EGRESS_MAX_SEARCHES_PER_TURN: "0" }));
  } catch (error) {
    configError = error instanceof EgressConfigError ? error : null;
  }
  assert(configError !== null, "a malformed egress limit is rejected like boot config");

  const availability = egressAvailability(
    testEnv({
      NETWORK_EGRESS_ENABLED: "true",
      EGRESS_SEARCH_PROVIDER: "brave",
      BRAVE_SEARCH_API_KEY: "key",
    }),
  );
  equal(availability, { enabled: true, credentialConfigured: true, provider: "brave", providerKnown: true }, "availability reports flag, credential and provider");

  let bootError: EgressConfigError | null = null;
  try {
    validateEgressBootConfig(testEnv({ NETWORK_EGRESS_ENABLED: "true" }));
  } catch (error) {
    bootError = error instanceof EgressConfigError ? error : null;
  }
  assert((bootError?.message ?? "").includes("BRAVE_SEARCH_API_KEY"), "boot fails when egress is on but the credential is missing");
  validateEgressBootConfig(testEnv({}));
  validateEgressBootConfig(testEnv({ NETWORK_EGRESS_ENABLED: "true", PFE_EGRESS_MODE: "fixture" }));
  validateEgressBootConfig(
    testEnv({
      NETWORK_EGRESS_ENABLED: "true",
      EGRESS_SEARCH_PROVIDER: "brave",
      BRAVE_SEARCH_API_KEY: "key",
    }),
  );
  assert(true, "boot accepts off, fixture mode without a key, and a configured live deployment");
  let invalidBootMode: EgressConfigError | null = null;
  try {
    validateEgressBootConfig(
      testEnv({
        NETWORK_EGRESS_ENABLED: "true",
        EGRESS_SEARCH_PROVIDER: "brave",
        BRAVE_SEARCH_API_KEY: "key",
        PFE_EGRESS_MODE: "fixtures",
      }),
    );
  } catch (error) {
    invalidBootMode = error instanceof EgressConfigError ? error : null;
  }
  assert((invalidBootMode?.message ?? "").includes("PFE_EGRESS_MODE"), "boot refuses an unknown egress mode");
  let unknownProvider: EgressConfigError | null = null;
  try {
    validateEgressBootConfig(testEnv({ NETWORK_EGRESS_ENABLED: "true", EGRESS_SEARCH_PROVIDER: "ghost" }));
  } catch (error) {
    unknownProvider = error instanceof EgressConfigError ? error : null;
  }
  assert((unknownProvider?.message ?? "").includes("ghost"), "boot fails on a provider with no adapter");

  console.log("\nPlatform record (masked)");
  const recordEnv = testEnv({
    NETWORK_EGRESS_ENABLED: "true",
    PFE_EGRESS_MODE: "live",
    EGRESS_SEARCH_PROVIDER: "brave",
    BRAVE_SEARCH_API_KEY: "platform-record-secret-value",
    EGRESS_SEARCH_PRICE_MICRO_USD: "250",
    EGRESS_SEARCH_MAX_RESULTS: "4",
    EGRESS_MAX_CALLS_PER_SESSION: "12",
  });
  resetProviderCatalogCache();
  const record = buildPlatformRecord(recordEnv);
  equal(record.egress.enabled, true, "the Platform record reports network access as enabled");
  equal(record.egress.mode, "live", "the Platform record reports the egress mode");
  equal(record.egress.provider, "brave", "the Platform record reports the search provider label");
  equal(record.egress.credentialConfigured, true, "the Platform record reports the credential as configured");
  equal(record.egress.budgets.callsPerSession, 12, "the Platform record reports the Session call budget");
  equal(record.egress.limits.searchMaxResults, 4, "the Platform record reports the result cap");
  equal(record.egress.valid, true, "the Platform record reports the egress configuration as valid");
  equal(
    record.secrets.find((secret) => secret.name === "BRAVE_SEARCH_API_KEY")?.configured,
    true,
    "the search credential is reported as a configured secret",
  );
  assert(
    !JSON.stringify(record).includes("platform-record-secret-value"),
    "the Platform record never contains the search credential value",
  );
}

// ---------------------------------------------------------------------------
// Skill contract: async handlers, the network declaration and the port
// ---------------------------------------------------------------------------

function manualHash(pack: SkillPackage): string {
  return sha256(
    stableStringify({
      name: pack.name,
      version: pack.version,
      description: pack.description,
      instructions: pack.instructions,
      ...(pack.network === true ? { network: true } : {}),
      tools: pack.tools,
      handlers: Object.entries(pack.handlers)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, handler]) => [name, handler.toString()]),
    }),
  );
}

function testPackage(overrides: Partial<SkillPackage> = {}): SkillPackage {
  return {
    name: "test-echo",
    version: "1.0.0",
    description: "Echo text back.",
    instructions: "Use echo_text to echo text.",
    tools: [
      {
        name: "echo_text",
        description: "Echo the text.",
        parameters: {
          type: "object",
          properties: { text: { type: "string" } },
          required: ["text"],
          additionalProperties: false,
        },
      },
    ],
    handlers: {
      echo_text: (args: Record<string, unknown>) => JSON.stringify({ ok: true, text: String(args.text ?? "") }),
    },
    ...overrides,
  };
}

async function skillTests(): Promise<void> {
  console.log("\nSkill contract");
  const asyncPackage = testPackage({
    name: "test-async",
    tools: [
      {
        name: "await_text",
        description: "Await text.",
        parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      },
    ],
    handlers: {
      await_text: async (args: Record<string, unknown>) => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return JSON.stringify({ ok: true, awaited: String(args.text ?? "") });
      },
    },
  });
  const asyncToolkit = createSkillToolkit([asyncPackage]);
  equal(
    await asyncToolkit.execute({ id: "c1", name: "await_text", arguments: JSON.stringify({ text: "hi" }) }),
    JSON.stringify({ ok: true, awaited: "hi" }),
    "an asynchronous handler result is awaited and returned",
  );
  equal(asyncToolkit.invocations()[0]?.ok, true, "the asynchronous invocation is recorded successful");

  const contexts: SkillToolContext[] = [];
  const deterministicPackage = testPackage({
    handlers: {
      echo_text: (args: Record<string, unknown>, context: SkillToolContext) => {
        contexts.push(context);
        return JSON.stringify({ ok: true, text: String(args.text ?? "") });
      },
    },
  });
  const deterministicToolkit = createSkillToolkit([deterministicPackage]);
  await deterministicToolkit.execute({ id: "c1", name: "echo_text", arguments: JSON.stringify({ text: "a" }) });
  equal(contexts[0]?.egress ?? null, null, "an undeclared handler receives no egress seam");

  equal(
    skillContentHash(deterministicPackage),
    manualHash(deterministicPackage),
    "a deterministic package keeps the pre-egress content hash",
  );
  const registered = getSkillPackage("renewal-math");
  assert(registered !== null, "a shipped deterministic package is registered");
  if (registered) {
    equal(skillContentHash(registered), manualHash(registered), "shipped deterministic package hashes are byte-identical");
  }
  const networkPackage = testPackage({
    name: "test-network",
    network: true,
    tools: [
      {
        name: "fetch_text",
        description: "Fetch text.",
        parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
      },
    ],
    handlers: {
      fetch_text: async (args: Record<string, unknown>, context: SkillToolContext) => {
        contexts.push(context);
        const response = await context.egress!.fetch({ url: String(args.url) });
        return JSON.stringify({ ok: true, text: response.text });
      },
    },
  });
  assert(skillContentHash(networkPackage) !== skillContentHash({ ...networkPackage, network: undefined }), "the network declaration changes the content hash");
  equal(
    skillContentHash(networkPackage),
    manualHash(networkPackage),
    "the network declaration is folded into the hash exactly once",
  );
  assert(
    listSkills().find((skill) => skill.name === "policy-reference")?.network === false,
    "the read-only catalogue reports deterministic packages as offline",
  );

  {
    const transport = scriptedTransport([
      { status: 200, headers: { "content-type": "text/plain" }, body: "network text" },
    ]);
    const port = createEgressPort({ config: testConfig(), transport, resolver: mapResolver().resolver });
    const toolkit = createSkillToolkit([networkPackage], { egress: port });
    const result = await toolkit.execute({
      id: "c1",
      name: "fetch_text",
      arguments: JSON.stringify({ url: "https://example.com/page" }),
    });
    equal(JSON.parse(result).text, "network text", "a declared handler fetches through the injected port");
    equal(contexts[contexts.length - 1]?.egress, port, "the declared handler receives the governed port");
  }

  {
    const toolkit = createSkillToolkit([networkPackage]);
    let caught: SkillInvocationError | null = null;
    try {
      await toolkit.execute({ id: "c1", name: "fetch_text", arguments: JSON.stringify({ url: "https://x" }) });
    } catch (error) {
      caught = error instanceof SkillInvocationError ? error : null;
    }
    assert(caught !== null, "a declared handler with no port fails closed");
    assert((caught?.message ?? "").includes("network"), "the refusal explains the missing network egress");
    equal(toolkit.invocations()[0]?.ok, false, "the failed invocation is still recorded");
  }

  {
    const deterministic = resolveSkillPackages(["policy-reference"]);
    equal(skillNetworkError(deterministic, { networkEgressEnabled: false }), null, "an offline package needs no egress");
    const network = [networkPackage];
    const disabled = skillNetworkError(network, { networkEgressEnabled: false });
    assert((disabled ?? "").includes("NETWORK_EGRESS_ENABLED"), "the whitelist refusal names the deployment flag");
    const noCredential = skillNetworkError(network, {
      networkEgressEnabled: true,
      searchCredentialConfigured: false,
      egressMode: "live",
    });
    assert((noCredential ?? "").includes("credential"), "the whitelist refusal names the missing credential in live mode");
    equal(
      skillNetworkError(network, {
        networkEgressEnabled: true,
        searchCredentialConfigured: false,
        egressMode: "fixture",
      }),
      null,
      "fixture replay needs no search credential, so a fixture-mode deployment may whitelist it",
    );
    equal(
      skillNetworkError(network, { networkEgressEnabled: true, searchCredentialConfigured: true }),
      null,
      "a fully configured deployment accepts a networked whitelist",
    );
  }

  {
    const error = skillWhitelistError(["ghost-skill"], { skillExecutionEnabled: true });
    assert((error ?? "").includes("not registered"), "unregistered skills are still refused before the network gate");
  }
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log("Governed network egress (ADR-0037, ticket #50)");
  await urlAndAddressTests();
  await searchTests();
  await fetchTests();
  await budgetTests();
  await fixtureTests();
  await webResearchTests();
  await configTests();
  await skillTests();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
