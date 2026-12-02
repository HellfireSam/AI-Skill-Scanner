/**
 * Generates the G2 parity snapshots (the Open-Ended end-to-end oracle and the
 * frozen Multiple Choice answer-key cases) and cross-checks the Repeat Count
 * section against the legacy Python policy.
 *
 * Generation is a deliberate, occasional act. It needs Python 3 to prove the
 * frozen Repeat Count expected values really come from the frozen legacy policy
 * at `scripts/parity/legacy-runs-policy.py`; it still needs no database, no
 * network and no provider key.
 *
 * Usage: npm run parity:generate
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { aggregateRuns, RepeatCountAggregationError, type LegacyRun } from "./legacy-runs";
import { buildMultipleChoiceCases, serializeMultipleChoiceCases } from "./multiple-choice";
import { buildOracle, readRepeatCountCases, serializeOracle } from "./oracle";
import { MULTIPLE_CHOICE_CASES_RELATIVE_PATH, ORACLE_RELATIVE_PATH, repoPath } from "./paths";

function pythonCrossCheck(): void {
  const runsPath = path.join(process.cwd(), "scripts", "parity", "legacy-runs-policy.py");
  if (!fs.existsSync(runsPath)) {
    throw new Error(`Missing frozen Repeat Count policy at scripts/parity/legacy-runs-policy.py.`);
  }
  const caseFile = readRepeatCountCases();
  const script = `
import importlib.util, json, sys

spec = importlib.util.spec_from_file_location("legacy_runs", ${JSON.stringify(runsPath)})
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

cases = json.load(sys.stdin)
result = {}
for case in cases:
    result[case["id"]] = module.aggregate_runs(case["runs"])
json.dump(result, sys.stdout)
`;
  const python = spawnSync("python3", ["-c", script], {
    input: JSON.stringify(caseFile.cases),
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (python.error) {
    throw new Error(
      `The generator needs Python 3 to verify Repeat Count against the legacy policy: ${python.error.message}`,
    );
  }
  if (python.status !== 0) {
    throw new Error(`Legacy Repeat Count aggregation failed:\n${python.stderr.slice(-2000)}`);
  }

  const expected = JSON.parse(python.stdout) as Record<string, LegacyRun>;
  for (const item of caseFile.cases) {
    const legacy = JSON.stringify(expected[item.id]);
    const mirrored = JSON.stringify(aggregateRuns(item.runs));
    if (legacy !== mirrored) {
      throw new Error(
        `Repeat Count case "${item.id}" does not match the legacy policy.\n` +
          `legacy:   ${legacy}\n` +
          `mirrored: ${mirrored}\n` +
          "Update src/lib/repeat-count.ts to mirror scripts/parity/legacy-runs-policy.py exactly.",
      );
    }
  }
  console.log(`✓ Repeat Count mirror matches scripts/parity/legacy-runs-policy.py across ${caseFile.cases.length} cases.`);
}

function main(): void {
  console.log("Building G2 parity oracle from the legacy scoring path…");
  pythonCrossCheck();

  const oracle = buildOracle();
  const serialized = serializeOracle(oracle);
  const target = repoPath(ORACLE_RELATIVE_PATH);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, serialized, "utf8");

  console.log(
    `Wrote ${ORACLE_RELATIVE_PATH}: ${oracle.coverage.attemptFixtures} attempt fixtures, ` +
      `${oracle.coverage.validationFixtures} validation fixtures, ` +
      `${oracle.coverage.scoringEdgeCases} warning cases, ` +
      `${oracle.coverage.repeatCountCases} Repeat Count cases.`,
  );

  const multipleChoice = buildMultipleChoiceCases();
  const multipleChoiceTarget = repoPath(MULTIPLE_CHOICE_CASES_RELATIVE_PATH);
  fs.mkdirSync(path.dirname(multipleChoiceTarget), { recursive: true });
  fs.writeFileSync(multipleChoiceTarget, serializeMultipleChoiceCases(multipleChoice), "utf8");
  console.log(`Wrote ${MULTIPLE_CHOICE_CASES_RELATIVE_PATH}: ${multipleChoice.cases.length} Multiple Choice cases.`);

  console.log("Commit the snapshots; the offline check (npm run test:parity) must pass unchanged.");
}

try {
  main();
} catch (error) {
  console.error(error instanceof RepeatCountAggregationError ? error.message : error);
  process.exitCode = 1;
}
