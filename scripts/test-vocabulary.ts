/**
 * Central state vocabulary (spec #63, Wave 2b).
 *
 * Proves the one enum→copy mapping every surface now uses: each frozen database
 * value maps to interface copy, no raw snake/lower-case token is printed as
 * interface copy, and the marker policy keeps static metadata out of the marker
 * vocabulary. The stored `expired` Session token reads Finished and the stored
 * `unscored` Attempt token reads No score, the latter as plain text (a neutral
 * tone rendered through `Stamp`, never the idle marker). Pure module, no database
 * or browser.
 *
 * Run with: npm run test:vocabulary
 */

import * as vocabulary from "../src/lib/vocabulary";
import {
  ARCHIVED_STATE,
  ARTIFACT_KIND_COPY,
  ARTIFACT_SCAN_STATUS_COPY,
  ATTEMPT_STATUS_COPY,
  GUARDRAIL_OUTCOME_COPY,
  SESSION_STATUS_COPY,
  VALIDATION_STATUS_COPY,
  statusMarkerClass,
  type StateCopy,
  type StateTone,
} from "../src/lib/vocabulary";
import type { ArtifactKind, ArtifactScanStatus, AttemptStatus, GuardrailOutcome, SessionStatus } from "../src/lib/engine/types";
import type { ValidationStatus } from "../src/lib/types";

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

const TONES: StateTone[] = ["ready", "pending", "danger", "neutral"];

function assertCopy(map: Record<string, StateCopy>, keys: readonly string[], name: string): void {
  assert(
    keys.every((key) => map[key] !== undefined),
    `${name} covers every stored value (${keys.join(", ")})`,
  );
  for (const key of keys) {
    const copy = map[key];
    assert(copy.label.trim().length > 0, `${name}.${key} prints a word`);
    assert(copy.label !== key, `${name}.${key} is not the raw token "${key}"`);
    assert(!copy.label.includes("_"), `${name}.${key} prints no snake_case token`);
    assert(TONES.includes(copy.tone), `${name}.${key} carries a marker tone`);
  }
}

function main(): void {
  console.log("Stored values map to interface copy");
  assertCopy(SESSION_STATUS_COPY as Record<string, StateCopy>, ["active", "finished", "expired", "abandoned"], "Session status");
  assertCopy(ATTEMPT_STATUS_COPY as Record<string, StateCopy>, ["unscored", "scoring", "scored", "failed"], "Attempt status");
  assertCopy(GUARDRAIL_OUTCOME_COPY as Record<string, StateCopy>, ["allow", "warn", "throttle", "block"], "Guardrail outcome");
  assertCopy(VALIDATION_STATUS_COPY as Record<string, StateCopy>, ["queued", "running", "passed", "failed"], "Validation status");
  assertCopy(
    ARTIFACT_SCAN_STATUS_COPY as Record<string, StateCopy>,
    ["clean", "infected", "error"],
    "Artifact scan status",
  );

  console.log("Product vocabulary replaces the stored words");
  assert(SESSION_STATUS_COPY.finished.label === "Finished", "an explicitly finished Session reads Finished");
  assert(SESSION_STATUS_COPY.expired.label === "Finished", "a Session that reached its time limit reads Finished");
  assert(ATTEMPT_STATUS_COPY.unscored.label === "No score", "a no-instrument Conversation Attempt reads No score");
  assert(ATTEMPT_STATUS_COPY.scoring.label === "Awaiting assessment", "a scoring Attempt is Awaiting assessment");
  assert(GUARDRAIL_OUTCOME_COPY.allow.label === "Allowed", "an allow verdict reads Allowed, not allow");
  assert(GUARDRAIL_OUTCOME_COPY.block.label === "Blocked", "a block verdict reads Blocked, not block");
  assert(VALIDATION_STATUS_COPY.passed.label === "Executed", "a passed validation is an Executed certificate, not a pass line");
  assert(SESSION_STATUS_COPY.active.label === "In progress", "an active Session reads In progress");

  console.log("Retired words stay out of interface copy");
  const stateLabels = [
    ...Object.values(SESSION_STATUS_COPY),
    ...Object.values(ATTEMPT_STATUS_COPY),
  ].map((copy) => copy.label);
  assert(!stateLabels.includes("Expired"), "Expired is retired as a Session state word");
  assert(!stateLabels.includes("Not assessed"), "Not assessed is retired as an Attempt state word");
  assert(
    Object.prototype.hasOwnProperty.call(SESSION_STATUS_COPY, "expired"),
    "the stored expired token keeps its mapping (tokens stay frozen)",
  );
  assert(
    Object.prototype.hasOwnProperty.call(ATTEMPT_STATUS_COPY, "unscored"),
    "the stored unscored token keeps its mapping (tokens stay frozen)",
  );
  // #194 retires the Preview-not-an-Attempt status marker, and the constant that
  // owned its copy: a stale export or a renamed restatement would reopen it.
  const retiredPreviewCopy = [
    "Preview, not an Attempt",
    "Preview Session · not an Attempt",
    "Preview session — not recorded as an attempt",
  ];
  assert(
    !("PREVIEW_NOT_ATTEMPT_LABEL" in vocabulary),
    "the Preview, not an Attempt disclosure constant is retired",
  );
  // The module exports no bare strings today, so widen the values first: the
  // guard must also catch a re-added string export, not just the old identifier.
  const vocabularyStrings = (Object.values(vocabulary) as unknown[]).filter(
    (value): value is string => typeof value === "string",
  );
  assert(
    !vocabularyStrings.some((copy) => retiredPreviewCopy.some((retired) => copy.includes(retired))),
    "no vocabulary copy restates a retired Preview-not-an-Attempt marker",
  );

  console.log("Tone policy");
  assert(SESSION_STATUS_COPY.finished.tone === "ready", "a finished Session is a passed/ready tone");
  assert(SESSION_STATUS_COPY.expired.tone === "ready", "a time-limit Session carries the finished ready tone, not pending");
  assert(SESSION_STATUS_COPY.abandoned.tone === "neutral", "an abandoned Session is neutral, not pending");
  assert(ATTEMPT_STATUS_COPY.scoring.tone === "pending", "awaiting assessment is a pending tone");
  assert(ATTEMPT_STATUS_COPY.unscored.tone === "neutral", "a no-score Attempt is neutral, never an error tone");
  assert(ATTEMPT_STATUS_COPY.failed.tone === "danger", "a failed assessment is an error tone");
  assert(GUARDRAIL_OUTCOME_COPY.warn.tone === "pending" && GUARDRAIL_OUTCOME_COPY.block.tone === "danger", "warn/block tones differ");
  assert(ARCHIVED_STATE.tone === "pending", "Archived keeps the one pending tone #63 normalises it to");

  console.log("Static metadata stays plain text");
  const artifactKinds: ArtifactKind[] = ["submission", "generated", "turn_input"];
  assert(
    artifactKinds.every((kind) => ARTIFACT_KIND_COPY[kind] !== undefined && !ARTIFACT_KIND_COPY[kind].includes("_")),
    "every Artifact kind prints a readable phrase",
  );
  const scans: ArtifactScanStatus[] = ["clean", "infected", "error"];
  assert(scans.every((status) => ARTIFACT_SCAN_STATUS_COPY[status] !== undefined), "every scan status prints a word");
  assert(statusMarkerClass("ready") === "status status-ready", "ready maps to the ready marker class");
  assert(statusMarkerClass("pending") === "status status-pending", "pending maps to the pending marker class");
  assert(statusMarkerClass("danger") === "status status-blocked", "danger maps to the shipped blocked class, not a missing status-danger");
  assert(statusMarkerClass("neutral") === "status status-idle", "neutral maps to the idle marker class");

  // A guard so the raw stored words can never be rendered by accident.
  const rawTokens = [
    ...Object.keys(SESSION_STATUS_COPY),
    ...Object.keys(ATTEMPT_STATUS_COPY),
    ...Object.keys(GUARDRAIL_OUTCOME_COPY),
    ...Object.keys(VALIDATION_STATUS_COPY),
    ...scans,
    ...artifactKinds,
  ];
  const copies = [
    ...Object.values(SESSION_STATUS_COPY),
    ...Object.values(ATTEMPT_STATUS_COPY),
    ...Object.values(GUARDRAIL_OUTCOME_COPY),
    ...Object.values(VALIDATION_STATUS_COPY),
    ...Object.values(ARTIFACT_SCAN_STATUS_COPY),
    ARCHIVED_STATE,
  ].map((copy) => copy.label);
  assert(
    copies.every((label) => !rawTokens.some((token) => label === token)),
    "no copy label is itself a raw stored token",
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
