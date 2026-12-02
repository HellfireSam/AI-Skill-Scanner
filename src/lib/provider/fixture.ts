/**
 * Offline provider fixture mode: record a real run, then replay it with no
 * network and no provider key.
 *
 * A fixture bundle is keyed by a stable hash of the provider-neutral request, so
 * the same request shape always resolves to the same recorded exchange. This is
 * what the offline demo and contract tests use.
 */

import fs from "node:fs";
import path from "node:path";
import { sha256, stableStringify } from "../hash";
import type { Provider, ProviderEvent, ProviderRequest } from "./types";

export interface RecordedExchange {
  key: string;
  request: ProviderRequest;
  events: ProviderEvent[];
}

export interface FixtureBundle {
  version: 1;
  exchanges: RecordedExchange[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Stable cache key for a request. Model, sampling settings, system prompt,
 * messages, tools and step cap are canonicalised (object keys sorted, absent
 * optional values normalised to `null`) before hashing, so two requests that
 * mean the same thing always share a key.
 */
export function requestKey(request: ProviderRequest): string {
  return sha256(
    stableStringify({
      model: request.model ?? null,
      temperature: request.temperature ?? null,
      topP: request.topP ?? null,
      maxTokens: request.maxTokens ?? null,
      systemPrompt: request.systemPrompt,
      messages: request.messages,
      tools: request.tools ?? [],
      maxSteps: request.maxSteps ?? null,
    }),
  );
}

/**
 * Replays a recorded bundle. Known requests yield their recorded events in
 * order (each behind an `await` so the stream is genuinely asynchronous); an
 * unknown request yields one non-retryable `fixture_missing` error naming the
 * key, so a missing recording is diagnosable rather than silent.
 */
export function createFixtureProvider(bundle: FixtureBundle): Provider {
  const byKey = new Map<string, ProviderEvent[]>();
  for (const exchange of bundle.exchanges) {
    if (!byKey.has(exchange.key)) byKey.set(exchange.key, exchange.events);
  }

  return {
    async *stream(request: ProviderRequest): AsyncGenerator<ProviderEvent> {
      const key = requestKey(request);
      const events = byKey.get(key);
      if (!events) {
        yield {
          type: "error",
          message: `No recorded provider fixture for request key ${key}.`,
          code: "fixture_missing",
          retryable: false,
        };
        return;
      }
      for (const event of events) {
        await Promise.resolve();
        yield event;
      }
    },
  };
}

/**
 * Loads and merges every `*.json` bundle in a directory (sorted by filename).
 *
 * Throws a clear error when the directory is missing or unreadable, or when a
 * file is not a version 1 bundle. An empty directory yields an empty bundle; the
 * caller decides whether that is usable.
 */
export function loadFixtureBundle(dir: string): FixtureBundle {
  let names: string[];
  try {
    names = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch (error) {
    throw new Error(`Provider fixture directory "${dir}" could not be read: ${errorMessage(error)}.`);
  }

  const exchanges: RecordedExchange[] = [];
  for (const name of names) {
    const fullPath = path.join(dir, name);
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    } catch (error) {
      throw new Error(`Provider fixture file "${fullPath}" is not valid JSON: ${errorMessage(error)}.`);
    }
    if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.exchanges)) {
      throw new Error(`Provider fixture file "${fullPath}" is not a version 1 fixture bundle.`);
    }
    for (const exchange of parsed.exchanges) {
      if (
        !isRecord(exchange) ||
        typeof exchange.key !== "string" ||
        !isRecord(exchange.request) ||
        !Array.isArray(exchange.events)
      ) {
        throw new Error(`Provider fixture file "${fullPath}" contains a malformed exchange.`);
      }
      exchanges.push({
        key: exchange.key,
        request: exchange.request as unknown as ProviderRequest,
        events: exchange.events as ProviderEvent[],
      });
    }
  }

  return { version: 1, exchanges };
}

/**
 * Wraps a provider and records each request plus the events it relayed, so a
 * fixture bundle can be written after a real run. A stream that throws is not
 * recorded; only completed (including error-event) exchanges are kept.
 */
export function recordProvider(inner: Provider): {
  provider: Provider;
  bundle: () => FixtureBundle;
} {
  const exchanges: RecordedExchange[] = [];

  const provider: Provider = {
    async *stream(request: ProviderRequest): AsyncGenerator<ProviderEvent> {
      const key = requestKey(request);
      const recordedRequest = structuredClone(request);
      const events: ProviderEvent[] = [];
      for await (const event of inner.stream(request)) {
        events.push(event);
        yield event;
      }
      exchanges.push({ key, request: recordedRequest, events });
    },
  };

  return {
    provider,
    bundle: () => ({
      version: 1,
      exchanges: exchanges.map((exchange) => ({
        key: exchange.key,
        request: structuredClone(exchange.request),
        events: structuredClone(exchange.events),
      })),
    }),
  };
}
