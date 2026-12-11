/**
 * HISTORICAL ONE-OFF (superseded): this script regenerated the committed fixtures
 * for the first fixed five-rubric set and protocol v5 (#287). The instrument set
 * was later revised to the issuer's A1–A5 defaults, and
 * `scripts/remap-conversation-fixtures-default-rubric.ts` moved the fixtures on;
 * this file is kept only as the audit trail of the #287 regeneration and must not
 * be re-run against the current fixtures.
 *
 * One-off transform that regenerates the committed Conversation judge and
 * validation fixtures for the fixed five-rubric instrument and protocol v5
 * (#287, follow-up to #281/#283).
 *
 * The fixtures were recorded against the pre-fix instrument (up to 13 enabled
 * fields: eight template prompt rubrics and five template Deliverable fields).
 * This transform maps the recorded legacy verdicts onto the fixed instrument
 * **while preserving each verdict's Turn anchor, verbatim quote and evidence**:
 *
 * - the five fixed Conversation rubrics are the one documented instrument
 *   (`src/lib/conversation-fixed-rubrics.ts`);
 * - a Question's Deliverable fields are its authored rows; the one legacy
 *   Conversation Question with no authored revision gets the seed's single
 *   `del_delivers_response` Deliverable row;
 * - responses move to protocol v5 (the payload gains the per-field context in
 *   #283; the response shape is unchanged).
 *
 * Mapping table (pre-fix → fixed):
 *
 *   conv_goal_before_work                          → conv_goal_before_work
 *   conv_audience + conv_format                    → conv_audience_format
 *   conv_iterates (count)                          → conv_iterates (boolean)
 *   conv_verification / conv_questions_reasoning
 *     / conv_missing_context                       → conv_verifies_claim
 *   conv_corrects_error (or the same fallback)     → conv_corrects_error
 *   del_required_facts (+ del_no_invented_claims)  → del_delivers_response
 *   other Deliverable rows                         → unchanged key and value
 *
 * A verdict is **never invented for a rubric the recording has no source for**:
 * the script fails loudly except for the documented protocol fixture
 * (`northwind.json`), whose pre-fix payload never recorded audience/format and
 * which is regenerated from its own recorded Active Path.
 *
 * Run once:
 *
 *   npm run fixtures:fixed-five
 *
 * It is deliberately not part of any seed or replay path: those read only the
 * committed result. Re-running is a no-op once the fixtures are on the fixed
 * instrument.
 */

import fs from "node:fs";
import path from "node:path";
import { FIXED_CONVERSATION_RUBRICS } from "../src/lib/conversation-fixed-rubrics";

const FIXTURES_DIR = path.join(process.cwd(), "data", "conversation-assessment-fixtures");
const QUESTIONS_DIR = path.join(process.cwd(), "questions");

type RawVerdict = Record<string, unknown> & {
  value?: unknown;
  elicited?: unknown;
  turnId?: unknown;
  turn?: unknown;
  quote?: unknown;
  evidence?: unknown;
  elicitReason?: unknown;
};

type FieldSpec = {
  key: string;
  label: string;
  description: string;
  kind: "boolean" | "count_at_least" | "count_at_most" | "zero_at_target";
  target: number;
  weight: number;
  dimension: "prompt" | "output";
  sourceRef: string | null;
};

/** The seed's one demo Deliverable row for the legacy Conversation Question (#284). */
const DEL_DELIVERS_RESPONSE: FieldSpec = {
  key: "del_delivers_response",
  label: "Delivers the requested response",
  description:
    "The submission delivers the response the task asked for, in the requested form, using the case facts rather than generic advice.",
  kind: "boolean",
  target: 1,
  weight: 1,
  dimension: "output",
  sourceRef: "This case's brief",
};

const FIXED_FIELDS: FieldSpec[] = FIXED_CONVERSATION_RUBRICS.map((rubric) => ({
  key: rubric.key,
  label: rubric.label,
  description: rubric.description,
  kind: "boolean",
  target: 1,
  weight: 1,
  dimension: "prompt",
  sourceRef: rubric.sourceRef,
}));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positive(verdict: RawVerdict | undefined): boolean {
  if (!verdict) return false;
  if (verdict.value === true) return true;
  return typeof verdict.value === "number" && Number.isFinite(verdict.value) && verdict.value > 0;
}

function elicited(verdict: RawVerdict | undefined): boolean {
  return verdict?.elicited === true;
}

/** Copies the Turn anchor / quote / evidence the recorded verdict carries. */
function anchorOf(verdict: RawVerdict | undefined): Pick<RawVerdict, "turnId" | "turn" | "quote"> {
  const out: Pick<RawVerdict, "turnId" | "turn" | "quote"> = {};
  if (verdict && typeof verdict.turnId === "number") out.turnId = verdict.turnId;
  if (verdict && typeof verdict.turn === "number") out.turn = verdict.turn;
  if (verdict && typeof verdict.quote === "string" && verdict.quote.trim() !== "") out.quote = verdict.quote;
  return out;
}

function copiedCommentary(source: RawVerdict | undefined): RawVerdict {
  if (!source) return {};
  const out: RawVerdict = {};
  for (const key of ["overview", "criteria", "evidenceItems", "tip", "noAction", "agreement"] as const) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

function sourceEvidence(
  sources: readonly [string, RawVerdict | undefined][],
): Array<Record<string, unknown>> {
  const items: Array<Record<string, unknown>> = [];
  for (const [key, verdict] of sources) {
    const recorded = verdict?.evidenceItems;
    if (!Array.isArray(recorded)) continue;
    for (const item of recorded) {
      if (items.length >= 12) return items;
      if (isRecord(item)) items.push({ ...item, item: `${String(item.item ?? key)}` });
    }
  }
  return items;
}

function derivedCommentary(args: {
  label: string;
  value: boolean;
  sourceKeys: string[];
  sources: readonly [string, RawVerdict | undefined][];
  quote?: string;
}): RawVerdict {
  const { label, value, sourceKeys, sources, quote } = args;
  const evidenceItems = sourceEvidence(sources);
  if (evidenceItems.length === 0 && quote !== undefined) {
    evidenceItems.push({
      item: label,
      description: `The recorded Active Path Turn evidences "${label}".`,
      quote,
    });
  }
  return {
    overview: value
      ? `The recorded Active Path evidences "${label}".`
      : `The recorded Active Path does not evidence "${label}".`,
    criteria: `Regenerated for the fixed five-rubric instrument (#287) from the recorded pre-fix verdict${
      sourceKeys.length === 1 ? "" : "s"
    } ${sourceKeys.map((key) => `"${key}"`).join(", ")}; the recorded value, Turn anchor and quote are preserved.`,
    ...(evidenceItems.length > 0 ? { evidenceItems } : {}),
    ...(value ? { noAction: true } : { tip: `The recording does not evidence "${label}"; strengthen it next time.` }),
  };
}

/**
 * Makes a mapped verdict's commentary satisfy the protocol's one-of contract for
 * the new field kind: a full-mark verdict carries `noAction`, a short one a `tip`.
 */
function normalisePerformanceSignal(verdict: RawVerdict, value: boolean): RawVerdict {
  const out = { ...verdict };
  delete out.noAction;
  delete out.tip;
  if (out.overview === undefined) out.overview = `The recorded verdict for this rubric is ${value ? "met" : "not met"}.`;
  if (value) out.noAction = true;
  else out.tip = (typeof verdict.tip === "string" && verdict.tip.trim() !== "" ? verdict.tip : "Strengthen this rubric next time.");
  return out;
}

function outputFieldsFor(questionKey: string): FieldSpec[] {
  const file = path.join(QUESTIONS_DIR, questionKey, "rubric.json");
  if (!fs.existsSync(file)) return [DEL_DELIVERS_RESPONSE];
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
    fields?: Array<Record<string, unknown>>;
  };
  return (parsed.fields ?? [])
    .filter((field) => field.dimension === "output" && field.template === true)
    .map((field) => ({
      key: String(field.key),
      label: String(field.label),
      description: String(field.description),
      kind: field.kind as FieldSpec["kind"],
      target: Number(field.target),
      weight: Number(field.weight),
      dimension: "output" as const,
      sourceRef: typeof field.sourceRef === "string" ? field.sourceRef : null,
    }));
}

/** A direct one-to-one mapping: keep the verdict (anchors, evidence, commentary). */
function directVerdict(source: RawVerdict, value: boolean): RawVerdict {
  const out: RawVerdict = { value, elicited: elicited(source) };
  const anchor = anchorOf(source);
  Object.assign(out, anchor);
  if (source.evidence !== undefined) out.evidence = source.evidence;
  if (source.elicitReason !== undefined) out.elicitReason = source.elicitReason;
  Object.assign(out, copiedCommentary(source));
  return normalisePerformanceSignal(out, value && elicited(source));
}

function derivedVerdict(args: {
  label: string;
  sourceKeys: string[];
  sources: readonly [string, RawVerdict | undefined][];
  anchorSource: RawVerdict | undefined;
  value: boolean;
  isElicited: boolean;
}): RawVerdict {
  const { label, sourceKeys, sources, anchorSource, value, isElicited } = args;
  const out: RawVerdict = { value, elicited: isElicited };
  if (isElicited) Object.assign(out, anchorOf(anchorSource));
  for (const [, source] of sources) {
    if (!source) continue;
    if (source.evidence !== undefined) {
      out.evidence = source.evidence;
      break;
    }
  }
  if (!isElicited) {
    out.elicitReason = `The recorded replay never elicited "${label}".`;
  }
  Object.assign(out, derivedCommentary({ label, value, sourceKeys, sources, quote: typeof out.quote === "string" ? out.quote : undefined }));
  return normalisePerformanceSignal(out, value && isElicited);
}

/** Maps the recorded pre-fix prompt verdicts onto the five fixed rubrics. */
function mapPromptVerdicts(old: Record<string, RawVerdict>, context: string): RawVerdict[] {
  const out: RawVerdict[] = [];
  const require = (key: string): RawVerdict => {
    const verdict = old[key];
    if (!verdict) throw new Error(`${context}: the pre-fix recording has no "${key}" verdict to map.`);
    return verdict;
  };

  // Clarifies the goal before asking for work — same key.
  out.push(directVerdict(require("conv_goal_before_work"), positive(old.conv_goal_before_work)));

  // Defines the audience and required format — the two pre-fix rubrics combined.
  const audience = old.conv_audience;
  const format = old.conv_format;
  if (!audience && !format) {
    throw new Error(`${context}: the pre-fix recording has neither conv_audience nor conv_format to map.`);
  }
  const audienceValue = positive(audience) && positive(format);
  const audienceAnchor = positive(format) ? format : positive(audience) ? audience : (audience ?? format);
  out.push(
    derivedVerdict({
      label: "Defines the audience and required format",
      sourceKeys: ["conv_audience", "conv_format"].filter((key) => old[key] !== undefined),
      sources: [
        ["conv_audience", audience],
        ["conv_format", format],
      ],
      anchorSource: audienceAnchor,
      value: audienceValue,
      isElicited: elicited(audience) || elicited(format),
    }),
  );

  // Iterates and refines — same key, count → boolean.
  out.push(directVerdict(require("conv_iterates"), positive(old.conv_iterates)));

  // Questions or verifies a load-bearing claim — three pre-fix rubrics combined.
  const verifySources: Array<[string, RawVerdict | undefined]> = [
    ["conv_verification", old.conv_verification],
    ["conv_questions_reasoning", old.conv_questions_reasoning],
    ["conv_missing_context", old.conv_missing_context],
  ];
  if (!verifySources.some(([, verdict]) => verdict !== undefined)) {
    throw new Error(`${context}: the pre-fix recording has no verification/check verdict to map to conv_verifies_claim.`);
  }
  const verifyAnchor = verifySources.find(([, verdict]) => positive(verdict))?.[1] ?? verifySources[0][1];
  out.push(
    derivedVerdict({
      label: "Questions or verifies a load-bearing claim",
      sourceKeys: verifySources.filter(([, verdict]) => verdict !== undefined).map(([key]) => key),
      sources: verifySources,
      anchorSource: verifyAnchor,
      value: verifySources.some(([, verdict]) => positive(verdict)),
      isElicited: verifySources.some(([, verdict]) => elicited(verdict)),
    }),
  );

  // Corrects an error using the context — same key; three pre-fix recordings
  // never carried it, so the correction is derived from the recorded challenge.
  const corrects = old.conv_corrects_error;
  const correctsFallback = [old.conv_questions_reasoning, old.conv_verification, old.conv_missing_context].find(
    (verdict) => verdict !== undefined,
  );
  const correctsSource = corrects ?? correctsFallback;
  if (!correctsSource) {
    throw new Error(`${context}: no recorded verdict can evidence conv_corrects_error.`);
  }
  if (corrects) {
    out.push(directVerdict(corrects, positive(corrects)));
  } else {
    out.push(
      derivedVerdict({
        label: "Corrects an error using the provided context",
        sourceKeys: ["conv_questions_reasoning", "conv_verification", "conv_missing_context"].filter(
          (key) => old[key] !== undefined,
        ),
        sources: [
          ["conv_questions_reasoning", old.conv_questions_reasoning],
          ["conv_verification", old.conv_verification],
          ["conv_missing_context", old.conv_missing_context],
        ],
        anchorSource: correctsSource,
        value: positive(correctsSource),
        isElicited: elicited(correctsSource),
      }),
    );
  }
  return out;
}

/** Maps one Deliverable row: authored rows keep their key; the legacy Question derives one. */
function mapOutputVerdicts(
  old: Record<string, RawVerdict>,
  outputFields: FieldSpec[],
  context: string,
): RawVerdict[] {
  return outputFields.map((field) => {
    const recorded = old[field.key];
    if (recorded) return { ...recorded };
    if (field.key !== "del_delivers_response") {
      throw new Error(`${context}: the pre-fix recording has no verdict for Deliverable field "${field.key}".`);
    }
    // The legacy Conversation Question's five pre-fix Deliverable rows collapse
    // into the single seeded row. "Delivers the requested response" is met when
    // the recording met its required-facts count and invented no claim.
    const facts = old.del_required_facts;
    const invented = old.del_no_invented_claims;
    if (!facts) throw new Error(`${context}: no recorded deliverable verdict can evidence del_delivers_response.`);
    const factsValue = typeof facts.value === "number" ? facts.value : facts.value === true ? 1 : 0;
    const inventedValue = typeof invented?.value === "number" ? invented.value : 0;
    const value = factsValue >= 3 && inventedValue <= 0;
    const out: RawVerdict = {
      value,
      elicited: elicited(facts),
      ...(facts.evidence !== undefined ? { evidence: facts.evidence } : {}),
    };
    Object.assign(
      out,
      derivedCommentary({
        label: field.label,
        value,
        sourceKeys: ["del_required_facts", "del_no_invented_claims"].filter((key) => old[key] !== undefined),
        sources: [
          ["del_required_facts", facts],
          ["del_no_invented_claims", invented],
        ],
      }),
    );
    return normalisePerformanceSignal(out, value && elicited(facts));
  });
}

function transformVerdicts(
  old: Record<string, RawVerdict>,
  questionKey: string,
  outputFields: FieldSpec[],
  context: string,
): Record<string, RawVerdict> {
  const mapped = [...mapPromptVerdicts(old, context), ...mapOutputVerdicts(old, outputFields, context)];
  // Fixed order: the five rubrics, then the authored Deliverable rows.
  const ordered = [...FIXED_FIELDS.map((field) => field.key), ...outputFields.map((field) => field.key)];
  const result: Record<string, RawVerdict> = {};
  ordered.forEach((key, index) => {
    result[key] = mapped[index];
  });
  return result;
}

/**
 * The pre-fix protocol fixture (`northwind.json`) never recorded audience/format:
 * regenerate that one rubric from its own recorded Turn 3, which states both the
 * audience and the format. Every other fixed rubric maps from a recorded verdict.
 */
function protocolFixtureAudienceVerdict(payload: { activePath?: Array<{ turnId?: number; examineeInput?: string }> }): RawVerdict {
  const turn = payload.activePath?.find((candidate) => /executive summary for the account team/i.test(candidate.examineeInput ?? ""));
  if (!turn || typeof turn.turnId !== "number") {
    throw new Error("The protocol fixture's Active Path has no Turn that states the audience and format.");
  }
  const quote = /short executive summary for the account team/i.exec(turn.examineeInput ?? "")?.[0] ?? "short executive summary for the account team";
  return {
    value: true,
    elicited: true,
    turnId: turn.turnId,
    quote,
    ...derivedCommentary({
      label: "Defines the audience and required format",
      value: true,
      sourceKeys: ["recorded Active Path Turn 3"],
      sources: [],
      quote,
    }),
  };
}

function fieldSpecFrom(field: FieldSpec): Record<string, unknown> {
  return {
    key: field.key,
    label: field.label,
    description: field.description,
    kind: field.kind,
    target: field.target,
    weight: field.weight,
    dimension: field.dimension,
    sourceRef: field.sourceRef,
  };
}

function transformProtocolFixture(document: Record<string, unknown>): void {
  const payload = document.payload as Record<string, unknown>;
  const response = document.response as Record<string, unknown>;
  const configuration = payload.configuration as Record<string, unknown>;
  const oldFields = (response.fields ?? {}) as Record<string, RawVerdict>;
  const outputFields = [DEL_DELIVERS_RESPONSE];
  // The pre-fix protocol fixture recorded neither audience nor format; seed the
  // mapping with the verdict regenerated from its own recorded Turn.
  const audience = protocolFixtureAudienceVerdict(
    payload as { activePath?: Array<{ turnId?: number; examineeInput?: string }> },
  );
  const mapped = transformVerdicts(
    { ...oldFields, conv_audience: audience, conv_format: audience },
    "sales-northwind-client-brief",
    outputFields,
    "northwind.json",
  );
  response.fields = Object.fromEntries(
    [...FIXED_FIELDS.map((field) => field.key), ...outputFields.map((field) => field.key)].map((key) => [key, mapped[key]]),
  );
  response.protocolVersion = 5;
  // Protocol v5 carries context per field only: no global statement or Material
  // list enters the assessor payload (#283).
  payload.configuration = {
    capabilities: configuration.capabilities,
    limits: configuration.limits,
    fields: [...FIXED_FIELDS, ...outputFields].map(fieldSpecFrom),
  };
}

function main(): void {
  const files = fs.readdirSync(FIXTURES_DIR).filter((entry) => entry.endsWith(".json")).sort();
  let transformed = 0;
  for (const file of files) {
    const fullPath = path.join(FIXTURES_DIR, file);
    const document = JSON.parse(fs.readFileSync(fullPath, "utf8")) as Record<string, unknown>;
    if (document.payload !== undefined && document.response !== undefined) {
      transformProtocolFixture(document);
      fs.writeFileSync(fullPath, `${JSON.stringify(document, null, 2)}\n`);
      transformed += 1;
      console.log(`  transformed protocol fixture ${file}`);
      continue;
    }
    if (typeof document.questionKey !== "string") continue;
    const outputFields = outputFieldsFor(document.questionKey);
    if (isRecord(document.response)) {
      const response = document.response as Record<string, unknown>;
      const oldFields = (response.fields ?? {}) as Record<string, RawVerdict>;
      if (oldFields.conv_audience !== undefined || oldFields.conv_format !== undefined) {
        response.fields = transformVerdicts(oldFields, document.questionKey, outputFields, file);
        response.protocolVersion = 5;
        fs.writeFileSync(fullPath, `${JSON.stringify(document, null, 2)}\n`);
        transformed += 1;
        console.log(`  transformed reference replay ${file}`);
      }
      continue;
    }
    if (Array.isArray(document.attempts)) {
      for (const [index, attempt] of (document.attempts as Array<Record<string, unknown>>).entries()) {
        const verdicts = attempt.verdicts as Record<string, RawVerdict> | undefined;
        if (!verdicts) continue;
        if (verdicts.conv_audience === undefined && verdicts.conv_format === undefined) continue;
        attempt.verdicts = transformVerdicts(verdicts, document.questionKey, outputFields, `${file} attempt ${index + 1}`);
      }
      fs.writeFileSync(fullPath, `${JSON.stringify(document, null, 2)}\n`);
      transformed += 1;
      console.log(`  transformed scored attempts ${file}`);
    }
  }
  console.log(
    transformed === 0
      ? "Every committed Conversation fixture is already on the fixed five-rubric instrument."
      : `Regenerated ${transformed} fixture file(s) for the fixed five-rubric instrument and protocol v5.`,
  );
}

main();
