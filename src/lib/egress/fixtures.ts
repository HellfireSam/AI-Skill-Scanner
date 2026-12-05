/**
 * Offline fixture replay for governed egress (ADR-0037, ticket #50).
 *
 * The egress transport is the one injectable seam, so `PFE_EGRESS_MODE=fixture`
 * swaps the live transport for a bundle lookup: the port's URL validation,
 * redirect handling, content-type allowlist, size/character caps, text reduction
 * and guardrails all still run over the replayed bytes. That keeps tests, the
 * offline demo and the acceptance stack free of network, key and token spend
 * without a second code path.
 *
 * A bundle entry is keyed by a stable SHA-256 of the normalised request (kind,
 * provider, method and URL, which carries the query and result count). The raw
 * provider response — status, lower-cased headers and base64 body — is recorded,
 * and the bytes are never retained anywhere else: replay comes from the bundle.
 */

import fs from "node:fs";
import path from "node:path";
import { sha256, stableStringify } from "../hash";
import { EgressError } from "./types";
import type { EgressCallKind, EgressTransport, EgressTransportRequest } from "./types";

/** The provider id recorded for a page fetch (there is no fetch provider). */
export const FETCH_PROVIDER = "fetch";

export interface EgressFixtureRequest {
  kind: EgressCallKind;
  provider: string;
  method: "GET";
  url: string;
}

export interface EgressFixtureResponse {
  status: number;
  headers: Record<string, string>;
  bodyBase64: string;
}

export interface EgressFixtureEntry {
  kind: EgressCallKind;
  provider: string;
  request: { method: "GET"; url: string };
  response: EgressFixtureResponse;
}

export interface EgressFixtureBundle {
  version: 1;
  /** Map from the normalised-request hash to its recorded response. */
  entries: Record<string, EgressFixtureEntry>;
}

/** The stable request hash that keys a fixture (never includes the credential). */
export function egressFixtureKey(input: EgressFixtureRequest): string {
  return sha256(
    stableStringify({
      kind: input.kind,
      provider: input.provider,
      method: input.method,
      url: input.url,
    }),
  );
}

function entryKey(entry: EgressFixtureEntry): string {
  return egressFixtureKey({
    kind: entry.kind,
    provider: entry.provider,
    method: entry.request.method,
    url: entry.request.url,
  });
}

function assertFixtureEntry(value: unknown, where: string): asserts value is EgressFixtureEntry {
  const entry = value as Partial<EgressFixtureEntry> | null;
  if (
    typeof entry !== "object" ||
    entry === null ||
    (entry.kind !== "search" && entry.kind !== "fetch") ||
    typeof entry.provider !== "string" ||
    typeof entry.request !== "object" ||
    entry.request === null ||
    entry.request.method !== "GET" ||
    typeof entry.request.url !== "string" ||
    typeof entry.response !== "object" ||
    entry.response === null ||
    typeof entry.response.status !== "number" ||
    typeof entry.response.headers !== "object" ||
    entry.response.headers === null ||
    typeof entry.response.bodyBase64 !== "string"
  ) {
    throw new EgressError("egress_fixture_invalid", `The egress fixture "${where}" is malformed.`);
  }
}

/** A read-only in-memory index over recorded fixture entries. */
export class EgressFixtureStore {
  private readonly entries: Map<string, EgressFixtureEntry>;

  constructor(entries: Iterable<EgressFixtureEntry> = []) {
    this.entries = new Map();
    for (const entry of entries) {
      this.entries.set(entryKey(entry), entry);
    }
  }

  lookup(kind: EgressCallKind, provider: string, url: string): EgressFixtureEntry | null {
    return this.entries.get(egressFixtureKey({ kind, provider, method: "GET", url })) ?? null;
  }

  get size(): number {
    return this.entries.size;
  }
}

/**
 * Creates a transport that replays a recorded bundle. A request with no recorded
 * entry is a single non-retryable `egress_fixture_missing` naming the key, so a
 * missing recording surfaces immediately instead of silently reaching the network.
 */
export function createFixtureTransport(store: EgressFixtureStore): EgressTransport {
  return {
    async request(request: EgressTransportRequest) {
      if (request.signal.aborted) {
        throw new EgressError("timeout", "The replayed call exceeded its time limit.", { retryable: true });
      }
      const url = request.url.toString();
      const entry = store.lookup(request.kind, request.provider, url);
      if (entry === null) {
        throw new EgressError(
          "egress_fixture_missing",
          `No recorded egress fixture matches ${request.kind} request ${url}. Record it with \`npm run fixtures:egress\`.`,
          {
            details: {
              key: egressFixtureKey({ kind: request.kind, provider: request.provider, method: "GET", url }),
            },
          },
        );
      }
      return {
        status: entry.response.status,
        headers: { ...entry.response.headers },
        bytes: new Uint8Array(Buffer.from(entry.response.bodyBase64, "base64")),
      };
    },
  };
}

let cachedFixtures: { dir: string; store: EgressFixtureStore } | null = null;

/** Clears the per-process fixture cache (tests and the recording script). */
export function clearEgressFixtureCache(): void {
  cachedFixtures = null;
}

/**
 * Loads every committed bundle in a directory, merging their entries. A file
 * without an `entries` object (e.g. the recording request manifest) is skipped so
 * `data/egress-fixtures/requests.json` can live beside the bundles.
 */
export function loadEgressFixturesFromDirectory(dir: string): EgressFixtureStore {
  const absolute = path.isAbsolute(dir) ? dir : path.join(process.cwd(), dir);
  if (!fs.existsSync(absolute)) {
    return new EgressFixtureStore();
  }
  const entries: EgressFixtureEntry[] = [];
  for (const name of fs.readdirSync(absolute).sort()) {
    if (!name.endsWith(".json")) continue;
    const full = path.join(absolute, name);
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(full, "utf8"));
    } catch (error) {
      throw new EgressError(
        "egress_fixture_invalid",
        `The egress fixture file "${name}" is not valid JSON (${(error as Error).message}).`,
      );
    }
    const bundle = parsed as Partial<EgressFixtureBundle> | null;
    if (typeof bundle !== "object" || bundle === null || typeof bundle.entries !== "object" || bundle.entries === null) {
      continue;
    }
    for (const [key, value] of Object.entries(bundle.entries)) {
      assertFixtureEntry(value, `${name}#${key}`);
      entries.push(value);
    }
  }
  return new EgressFixtureStore(entries);
}

/** The fixture store for a deployment directory, cached per process. */
export function loadEgressFixtures(dir: string): EgressFixtureStore {
  if (cachedFixtures !== null && cachedFixtures.dir === dir) return cachedFixtures.store;
  const store = loadEgressFixturesFromDirectory(dir);
  cachedFixtures = { dir, store };
  return store;
}

/** Writes entries to `fixtures.json`, sorted by key so recording is reproducible. */
export function writeEgressFixtureBundle(dir: string, entries: Iterable<EgressFixtureEntry>): string {
  const absolute = path.isAbsolute(dir) ? dir : path.join(process.cwd(), dir);
  fs.mkdirSync(absolute, { recursive: true });
  const byKey: Record<string, EgressFixtureEntry> = {};
  for (const entry of entries) byKey[entryKey(entry)] = entry;
  const sorted: Record<string, EgressFixtureEntry> = {};
  for (const key of Object.keys(byKey).sort()) sorted[key] = byKey[key];
  const bundle: EgressFixtureBundle = { version: 1, entries: sorted };
  const full = path.join(absolute, "fixtures.json");
  fs.writeFileSync(full, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
  return full;
}
