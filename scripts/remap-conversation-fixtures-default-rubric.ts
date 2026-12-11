/**
 * One-off remap of the committed Conversation judge/validation fixtures from the
 * first fixed five-rubric set to the issuer's A1–A5 default instrument.
 *
 * The fixtures are recorded-shape offline demo/test material (not live model
 * output). The five prompt verdicts are moved to the new keys **positionally**,
 * preserving each verdict's Turn anchor, verbatim quote and evidence; the
 * Question's authored Deliverable rows are untouched. The protocol stays v5
 * (the response shape does not move). The script is deliberately narrow and
 * idempotent: once a fixture carries the new keys it is skipped.
 *
 * Run once:
 *
 *   npm run fixtures:default-rubric
 */

import fs from "node:fs";
import path from "node:path";
import { FIXED_CONVERSATION_RUBRICS } from "../src/lib/conversation-fixed-rubrics";

const FIXTURES_DIR = path.join(process.cwd(), "data", "conversation-assessment-fixtures");

/** The previous fixed-five prompt keys, in the order the committed fixtures use. */
const PREVIOUS_KEYS = [
  "conv_goal_before_work",
  "conv_audience_format",
  "conv_iterates",
  "conv_verifies_claim",
  "conv_corrects_error",
];

const NEW_KEYS = FIXED_CONVERSATION_RUBRICS.map((rubric) => rubric.key);

type Verdict = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Renames the five prompt verdicts positionally and preserves the rest. */
function remapVerdicts(verdicts: Record<string, Verdict>): Record<string, Verdict> {
  if (!PREVIOUS_KEYS.some((key) => verdicts[key] !== undefined)) return verdicts;
  const out: Record<string, Verdict> = {};
  NEW_KEYS.forEach((key, index) => {
    const recorded = verdicts[PREVIOUS_KEYS[index] as string];
    if (recorded !== undefined) out[key] = recorded;
  });
  for (const [key, verdict] of Object.entries(verdicts)) {
    if (PREVIOUS_KEYS.includes(key)) continue;
    out[key] = verdict;
  }
  return out;
}

function remapPayloadFields(payload: Record<string, unknown>): void {
  const fields = payload.configuration;
  if (!isRecord(fields) || !Array.isArray(fields.fields)) return;
  const promptSpecs = (fields.fields as Array<Record<string, unknown>>).filter(
    (field) => field.dimension === "prompt",
  );
  if (!PREVIOUS_KEYS.some((key) => promptSpecs.some((field) => field.key === key))) return;
  const byKey = new Map(promptSpecs.map((field) => [String(field.key), field]));
  const remappedPrompt = FIXED_CONVERSATION_RUBRICS.map((rubric, index) => {
    const previous = byKey.get(PREVIOUS_KEYS[index] as string) ?? promptSpecs[index] ?? {};
    return {
      ...previous,
      key: rubric.key,
      label: rubric.label,
      description: rubric.description,
      kind: "boolean",
      target: 1,
      weight: 1,
      dimension: "prompt",
      sourceRef: rubric.sourceRef,
    };
  });
  const outputs = (fields.fields as Array<Record<string, unknown>>).filter((field) => field.dimension === "output");
  fields.fields = [...remappedPrompt, ...outputs];
}

function main(): void {
  const files = fs.readdirSync(FIXTURES_DIR).filter((entry) => entry.endsWith(".json")).sort();
  let remapped = 0;
  for (const file of files) {
    const fullPath = path.join(FIXTURES_DIR, file);
    const document = JSON.parse(fs.readFileSync(fullPath, "utf8")) as Record<string, unknown>;
    let changed = false;
    if (isRecord(document.response) && isRecord(document.response.fields)) {
      const next = remapVerdicts(document.response.fields as Record<string, Verdict>);
      if (next !== document.response.fields) {
        document.response.fields = next;
        changed = true;
      }
    }
    if (Array.isArray(document.attempts)) {
      for (const attempt of document.attempts as Array<Record<string, unknown>>) {
        if (!isRecord(attempt.verdicts)) continue;
        const next = remapVerdicts(attempt.verdicts as Record<string, Verdict>);
        if (next !== attempt.verdicts) {
          attempt.verdicts = next;
          changed = true;
        }
      }
    }
    if (isRecord(document.payload)) {
      const before = JSON.stringify(document.payload.configuration);
      remapPayloadFields(document.payload);
      if (JSON.stringify(document.payload.configuration) !== before) changed = true;
    }
    if (!changed) continue;
    fs.writeFileSync(fullPath, `${JSON.stringify(document, null, 2)}\n`);
    remapped += 1;
    console.log(`  remapped ${file}`);
  }
  console.log(
    remapped === 0
      ? "Every committed Conversation fixture already carries the A1–A5 rubric keys."
      : `Remapped ${remapped} fixture file(s) to the A1–A5 default rubric set.`,
  );
}

main();
