/**
 * Offline test for the deterministic half of the ship gate (#290).
 *
 * `test:ship-gate` needs no live stack: it proves the argv parser and the
 * worker/web protocol-order decisions that `ship:preflight` / `ship:verify` rely
 * on. The live half (migration journal, health, drained queue, reseeded bank) runs
 * against a deployed stack in CI's e2e job and in the documented deploy.
 *
 * Run with: npm run test:ship-gate
 */

import { CONVERSATION_JUDGE_PROTOCOL_VERSION } from "../src/lib/judge/protocol-v4";
import {
  DEFAULT_SHIP_WEB_URL,
  DEFAULT_SHIP_WORKER_URL,
  parseShipGateArgs,
  protocolOrderingProblem,
  shippedWebVersionProblem,
} from "./ship-gate-helpers";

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
  assert(same, same ? message : `${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

function throws(fn: () => void, message: string): void {
  try {
    fn();
    assert(false, message);
  } catch {
    assert(true, message);
  }
}

function main(): void {
  console.log("ship gate — argument parsing");
  const defaults = parseShipGateArgs([], {});
  equal(defaults.phase, "all", "no phase runs both halves of the gate");
  equal(defaults.webUrl, DEFAULT_SHIP_WEB_URL, "the web default is the local health endpoint");
  equal(defaults.workerUrl, DEFAULT_SHIP_WORKER_URL, "the worker default is the local health endpoint");
  equal(defaults.organizationSlug, null, "no organization slug means the demo Organization");
  equal(defaults.applyMigrations, true, "preflight applies the migration journal by default");
  equal(defaults.requireDrained, true, "preflight refuses a non-drained judge queue by default");

  const envDefaults = parseShipGateArgs([], {
    APP_BASE_URL: "http://example.test:8080",
    SHIP_WORKER_URL: "http://worker.test:9090",
    SHIP_ORGANIZATION: "pwc-demo",
  });
  equal(envDefaults.webUrl, "http://example.test:8080", "APP_BASE_URL supplies the web URL");
  equal(envDefaults.workerUrl, "http://worker.test:9090", "SHIP_WORKER_URL supplies the worker URL");
  equal(envDefaults.organizationSlug, "pwc-demo", "SHIP_ORGANIZATION supplies the target Organization");

  const explicit = parseShipGateArgs([
    "--phase=verify",
    "--web-url=http://web:3100",
    "--worker-url=http://worker:3101",
    "--organization=acme",
    "--no-migrate",
    "--allow-queued",
  ], {});
  equal(explicit.phase, "verify", "--phase selects the post-roll half");
  equal(explicit.webUrl, "http://web:3100", "--web-url overrides the web endpoint");
  equal(explicit.workerUrl, "http://worker:3101", "--worker-url overrides the worker endpoint");
  equal(explicit.organizationSlug, "acme", "--organization overrides the target Organization");
  equal(explicit.applyMigrations, false, "--no-migrate skips applying the journal");
  equal(explicit.requireDrained, false, "--allow-queued tolerates pending jobs for a dry run");
  throws(() => parseShipGateArgs(["--phase=deploy"], {}), "an unknown phase is rejected");

  console.log("\nship gate — worker/web protocol order");
  equal(protocolOrderingProblem(5, 5), null, "a v5 worker behind a v5 web is safe");
  equal(protocolOrderingProblem(4, 5), null, "a v5 worker accepting the old v4 payload is safe");
  assert(
    protocolOrderingProblem(5, 4) !== null,
    "a v4 worker behind a v5 web is refused (the new payload would reach an old worker)",
  );
  assert(protocolOrderingProblem(null, 5) !== null, "a web version that cannot be read is refused");
  assert(protocolOrderingProblem(5, null) !== null, "a worker version that cannot be read is refused");
  assert(protocolOrderingProblem(null, null) !== null, "both unreadable versions are refused");

  console.log("\nship gate — the shipped protocol version");
  equal(
    shippedWebVersionProblem(CONVERSATION_JUDGE_PROTOCOL_VERSION),
    null,
    `a web image sending v${CONVERSATION_JUDGE_PROTOCOL_VERSION} is the shipped contract`,
  );
  assert(
    shippedWebVersionProblem(CONVERSATION_JUDGE_PROTOCOL_VERSION - 1) !== null,
    "a web image still sending the previous protocol version is refused after the roll",
  );
  assert(shippedWebVersionProblem(null) !== null, "a web image that reports no version is refused");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main();
