/**
 * G2 parity oracle faithfulness check.
 *
 * Regenerates the oracle from the current legacy scoring path and asserts it is
 * byte-for-byte identical to the committed snapshot. Runs with no network, no
 * provider key, no database and no Python; the script actively blocks the
 * network, points the database path at a scratch file it then asserts is absent,
 * and empties PATH before importing the scorer so nothing can shell out.
 *
 * Usage: npm run test:parity
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ORACLE_RELATIVE_PATH, repoPath } from "./paths";

function firstDifference(expected: string, actual: string): string {
  const expectedLines = expected.split("\n");
  const actualLines = actual.split("\n");
  const length = Math.max(expectedLines.length, actualLines.length);
  for (let index = 0; index < length; index += 1) {
    if (expectedLines[index] === actualLines[index]) continue;
    const start = Math.max(0, index - 3);
    const end = Math.min(length, index + 3);
    const context: string[] = [];
    for (let line = start; line < end; line += 1) {
      const marker = line === index ? "!" : " ";
      context.push(`${marker} committed ${line + 1}: ${expectedLines[line] ?? "<missing>"}`);
      context.push(`${marker} rebuilt   ${line + 1}: ${actualLines[line] ?? "<missing>"}`);
    }
    return context.join("\n");
  }
  return "(files differ only in trailing line endings)";
}

async function main(): Promise<void> {
  const scratchDb = path.join(os.tmpdir(), `pfe-parity-check-${process.pid}.db`);
  fs.rmSync(scratchDb, { force: true });
  process.env.PFE_DB = scratchDb;
  delete process.env.LLM_API_KEY;

  const emptyPath = fs.mkdtempSync(path.join(os.tmpdir(), "pfe-parity-empty-path-"));
  process.env.PATH = emptyPath;
  const blockedFetch = (() => {
    throw new Error("The parity check must not use the network.");
  }) as unknown as typeof fetch;
  globalThis.fetch = blockedFetch;

  const committedPath = repoPath(ORACLE_RELATIVE_PATH);
  if (!fs.existsSync(committedPath)) {
    throw new Error(
      `Missing ${ORACLE_RELATIVE_PATH}. Capture it with \`npm run parity:generate\` while the legacy scoring path still exists.`,
    );
  }
  const committed = fs.readFileSync(committedPath, "utf8");

  const { buildOracle, serializeOracle } = await import("./oracle");
  const { aggregateRuns, RepeatCountAggregationError } = await import("./legacy-runs");

  const rebuilt = serializeOracle(buildOracle());
  if (rebuilt !== committed) {
    console.error("✗ G2 parity oracle is stale: the legacy scoring path no longer reproduces the committed snapshot.");
    console.error(firstDifference(committed, rebuilt));
    console.error(
      "\nIf the scoring behaviour changed deliberately, regenerate the oracle and update the parity documentation.",
    );
    process.exitCode = 1;
    return;
  }

  let emptyRunRejected = false;
  try {
    aggregateRuns([]);
  } catch (error) {
    emptyRunRejected = error instanceof RepeatCountAggregationError;
  }
  if (!emptyRunRejected) {
    throw new Error("Repeat Count aggregation must reject an empty run list.");
  }
  if (fs.existsSync(scratchDb)) {
    throw new Error("The parity check opened the SQLite database; it must be database-free.");
  }

  const oracle = JSON.parse(committed) as {
    coverage: {
      attemptFixtures: number;
      validationFixtures: number;
      scoringEdgeCases: number;
      repeatCountCases: number;
    };
    attempts: unknown[];
    validations: unknown[];
    scoringEdges: { id: string; warnings: string[] }[];
    repeatCount: { cases: unknown[] };
  };
  if (oracle.scoringEdges.length !== oracle.coverage.scoringEdgeCases) {
    throw new Error("The scoring-edge coverage count does not match the committed cases.");
  }
  for (const edge of oracle.scoringEdges) {
    if (edge.warnings.length === 0) {
      throw new Error(`Scoring edge case "${edge.id}" does not freeze a non-empty warning list.`);
    }
  }
  console.log(
    `✓ G2 parity oracle reproduced byte-for-byte (${oracle.coverage.attemptFixtures} attempt fixtures, ` +
      `${oracle.coverage.validationFixtures} validation fixtures, ${oracle.coverage.scoringEdgeCases} warning cases, ` +
      `${oracle.coverage.repeatCountCases} Repeat Count cases).`,
  );
  console.log("✓ Offline guarantees hold: no database, no network, no provider key, no Python.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
