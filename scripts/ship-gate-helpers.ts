/**
 * The deterministic half of the ship gate (#290): argument parsing and the
 * worker/web protocol-order decisions. Kept in its own module so
 * `npm run test:ship-gate` can prove them offline without a live stack.
 */

import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../src/lib/judge/protocol-v4";

export type ShipGatePhase = "preflight" | "verify" | "all";

export interface ShipGateArgs {
  phase: ShipGatePhase;
  webUrl: string;
  workerUrl: string;
  organizationSlug: string | null;
  applyMigrations: boolean;
  requireDrained: boolean;
}

export const DEFAULT_SHIP_WEB_URL = "http://127.0.0.1:3100";
export const DEFAULT_SHIP_WORKER_URL = "http://127.0.0.1:3101";

/** Pure argv parser: every flag the documented preflight/verify commands accept. */
export function parseShipGateArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): ShipGateArgs {
  const args: ShipGateArgs = {
    phase: "all",
    webUrl: env.SHIP_WEB_URL?.trim() || env.APP_BASE_URL?.trim() || DEFAULT_SHIP_WEB_URL,
    workerUrl: env.SHIP_WORKER_URL?.trim() || DEFAULT_SHIP_WORKER_URL,
    organizationSlug: env.SHIP_ORGANIZATION?.trim() || null,
    applyMigrations: true,
    requireDrained: true,
  };
  for (const arg of argv) {
    if (arg.startsWith("--phase=")) {
      const value = arg.slice("--phase=".length);
      if (value !== "preflight" && value !== "verify" && value !== "all") {
        throw new Error(`--phase must be preflight, verify or all (got "${value}").`);
      }
      args.phase = value;
    } else if (arg.startsWith("--web-url=")) args.webUrl = arg.slice("--web-url=".length);
    else if (arg.startsWith("--worker-url=")) args.workerUrl = arg.slice("--worker-url=".length);
    else if (arg.startsWith("--organization=")) args.organizationSlug = arg.slice("--organization=".length);
    else if (arg === "--no-migrate") args.applyMigrations = false;
    else if (arg === "--allow-queued") args.requireDrained = false;
  }
  return args;
}

/**
 * A worker must speak at least the payload version the web image sends; null means
 * the ordering is safe (or cannot be proven, which the message names).
 */
export function protocolOrderingProblem(
  webVersion: number | null,
  workerVersion: number | null,
): string | null {
  if (webVersion === null || workerVersion === null) {
    return "cannot prove the worker speaks the web payload version without both health checks";
  }
  if (workerVersion < webVersion) {
    return `the live worker (v${workerVersion}) is older than the payload version the live web app sends (v${webVersion})`;
  }
  return null;
}

/** The live web image must send the protocol version this release ships. */
export function shippedWebVersionProblem(webVersion: number | null): string | null {
  return webVersion === CONVERSATION_JUDGE_PROTOCOL_VERSION
    ? null
    : `the live web app sends protocol v${String(webVersion)}, but this release ships v${CONVERSATION_JUDGE_PROTOCOL_VERSION}`;
}

export { CONVERSATION_JUDGE_PROTOCOL_VERSION };
