/**
 * Records governed-egress fixture bundles (ADR-0037, ticket #50/#51/#52).
 *
 * Run with: npm run fixtures:egress
 *
 * Recording needs a live search provider credential and network access; replay
 * (tests, the offline demo and the acceptance stack) does not. The request list
 * lives in `data/egress-fixtures/requests.json`; every response the live transport
 * returns is recorded as a raw bundle entry keyed by the stable request hash, and
 * the bundles are written to `data/egress-fixtures/fixtures.json`.
 *
 * The suite never regenerates fixtures: CI reads the committed bytes.
 */

import { loadEnv } from "../src/lib/env";
import { createEgressPort, createLiveEgressTransport, resolveEgressConfig, writeEgressFixtureBundle } from "../src/lib/egress";
import type { EgressFixtureEntry, EgressTransport, EgressTransportRequest, EgressTransportResponse } from "../src/lib/egress";

import fs from "node:fs";
import path from "node:path";

interface RecordRequest {
  kind: "search" | "fetch";
  query?: string;
  count?: number;
  url?: string;
}

interface RequestManifest {
  version: 1;
  requests: RecordRequest[];
}

/** Wraps the live transport and captures every validated hop as a fixture entry. */
class RecordingTransport implements EgressTransport {
  readonly entries: EgressFixtureEntry[] = [];

  constructor(private readonly inner: EgressTransport) {}

  async request(request: EgressTransportRequest): Promise<EgressTransportResponse> {
    const response = await this.inner.request(request);
    this.entries.push({
      kind: request.kind,
      provider: request.provider,
      request: { method: "GET", url: request.url.toString() },
      response: {
        status: response.status,
        headers: { ...response.headers },
        bodyBase64: Buffer.from(response.bytes).toString("base64"),
      },
    });
    return response;
  }
}

async function main(): Promise<void> {
  loadEnv();
  const config = resolveEgressConfig();
  if (!config.enabled) {
    throw new Error("NETWORK_EGRESS_ENABLED must be true to record egress fixtures.");
  }
  if (config.mode !== "live") {
    throw new Error("PFE_EGRESS_MODE=live is required to record egress fixtures.");
  }
  const manifestPath = path.join(process.cwd(), config.fixturesDir, "requests.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`No recording manifest at ${manifestPath}.`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as RequestManifest;
  if (!Array.isArray(manifest.requests) || manifest.requests.length === 0) {
    throw new Error("The recording manifest has no requests.");
  }

  const recorder = new RecordingTransport(createLiveEgressTransport());
  const port = createEgressPort({ config, transport: recorder });
  for (const request of manifest.requests) {
    if (request.kind === "search") {
      if (typeof request.query !== "string" || request.query.trim() === "") {
        throw new Error("A search request in the manifest needs a non-empty query.");
      }
      const response = await port.search({
        query: request.query,
        ...(request.count === undefined ? {} : { count: request.count }),
      });
      console.log(`recorded search "${request.query}" (${response.results.length} result(s))`);
      continue;
    }
    if (request.kind === "fetch") {
      if (typeof request.url !== "string" || request.url.trim() === "") {
        throw new Error("A fetch request in the manifest needs a URL.");
      }
      const response = await port.fetch({ url: request.url });
      console.log(`recorded fetch ${response.finalUrl} (${response.characters} character(s))`);
      continue;
    }
    throw new Error(`Unknown request kind "${String((request as { kind?: unknown }).kind)}".`);
  }
  const file = writeEgressFixtureBundle(config.fixturesDir, recorder.entries);
  console.log(`\nWrote ${recorder.entries.length} entr${recorder.entries.length === 1 ? "y" : "ies"} to ${file}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
