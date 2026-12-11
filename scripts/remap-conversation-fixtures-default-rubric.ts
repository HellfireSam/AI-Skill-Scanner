/**
 * One-off, final transform of the committed Conversation judge/validation
 * fixtures from the pre-fix recording shape to the issuer's A1–A5 default
 * instrument.
 *
 * The earlier #287 transform mapped the *pre-fix* keys onto the first fixed-five
 * instrument. When the default set changed to A1–A5, a positional rename would
 * have moved each verdict one slot right — A2 Context Sufficiency would have
 * carried the audience/format verdict, A5 Audience Defined the error-correction
 * verdict, and so on. This transform instead **re-derives every fixture from the
 * original recordings** (`data/conversation-assessment-fixtures/` at commit
 * 86e9b96^) with a semantic source per new rubric:
 *
 *   A1 Prompt Clarity           ← conv_goal_before_work
 *   A2 Context Sufficiency      ← conv_missing_context (identifies the context the
 *                                  task needs; the pre-fix recording's closest
 *                                  source — recorded-shape, re-record for a pilot)
 *   A3 Instruction Structure    ← conv_format (fallback conv_audience)
 *   A4 AI Output Validation     ← conv_verification (fallback conv_questions_reasoning)
 *   A5 Audience Defined         ← conv_audience (fallback conv_format)
 *
 * Every mapped verdict keeps the source verdict's value (boolean-normalised),
 * elicited state, Turn anchor, verbatim quote and supporting evidence/commentary.
 * A rubric with no source in a recording is stored as not elicited with a reason,
 * never fabricated. The authored Deliverable rows are carried across unchanged;
 * the legacy Conversation Question's five Deliverable rows collapse into the one
 * seeded `del_delivers_response` row (met when the recording met its required-facts
 * count and invented no claim).
 *
 * The synthetic protocol fixture (`northwind.json`) never recorded A2/A3/A5; its
 * three missing verdicts are authored from its own recorded Active Path (the
 * account notes, the executive-summary instruction and the account-team audience)
 * and its commentary says so.
 *
 * The fixtures are recorded-shape placeholders either way: re-record them against
 * a live judge before a live pilot.
 *
 * Run once:
 *
 *   npm run fixtures:default-rubric
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { FIXED_CONVERSATION_RUBRICS } from "../src/lib/conversation-fixed-rubrics";

const BASE_COMMIT = "86e9b96^";
const FIXTURES_REL = path.join("data", "conversation-assessment-fixtures");
const FIXTURES_DIR = path.join(process.cwd(), FIXTURES_REL);
const QUESTIONS_DIR = path.join(process.cwd(), "questions");

type Verdict = Record<string, unknown> & {
  value?: unknown;
  elicited?: unknown;
  evolve?: unknown;
};

type FieldSpec = {
  key: string;
  label: string;
  description: string;
  kind: "boolean";
  target: number;
  weight: number;
  dimension: "prompt" | "output";
  sourceRef: string | null;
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

/** The semantic source per A1–A5, in order. */
const SOURCES: ReadonlyArray<{ keys: string[]; note: string }> = [
  { keys: ["conv_goal_before_work"], note: "the pre-fix goal verdict" },
  { keys: ["conv_missing_context"], note: "the pre-fix missing-context verdict" },
  { keys: ["conv_format", "conv_audience"], note: "the pre-fix format verdict" },
  { keys: ["conv_verification", "conv_questions_reasoning"], note: "the pre-fix verification verdict" },
  { keys: ["conv_audience", "conv_format"], note: "the pre-fix audience verdict" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positive(verdict: Verdict | undefined): boolean {
  if (!verdict) return false;
  if (verdict.value === true) return true;
  return typeof verdict.value === "number" && Number.isFinite(verdict.value) && verdict.value > 0;
}

function anchorOf(verdict: Verdict | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (verdict && typeof verdict.turnId === "number") out.turnId = verdict.turnId;
  if (verdict && typeof verdict.turn === "number") out.turn = verdict.turn;
  if (verdict && typeof verdict.quote === "string" && verdict.quote.trim() !== "") out.quote = verdict.quote;
  return out;
}

function outputFieldsFor(questionKey: string): FieldSpec[] {
  const file = path.join(QUESTIONS_DIR, questionKey, "rubric.json");
  if (!fs.existsSync(file)) return [DEL_DELIVERS_RESPONSE];
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { fields?: Array<Record<string, unknown>> };
  return (parsed.fields ?? [])
    .filter((field) => field.dimension === "output" && field.template === true)
    .map((field) => ({
      key: String(field.key),
      label: String(field.label),
      description: String(field.description),
      kind: "boolean" as const,
      target: Number(field.target),
      weight: Number(field.weight),
      dimension: "output" as const,
      sourceRef: typeof field.sourceRef === "string" ? field.sourceRef : null,
    }));
}

/**
 * Maps one old recording's prompt verdicts onto A1–A5 semantically. The copied
 * verdict keeps its anchor/quote/evidence; the commentary is dropped only where it
 * would describe a different behaviour than the new rubric.
 */
function mapPromptVerdicts(old: Record<string, Verdict>): Verdict[] {
  return SOURCES.map((source, index) => {
    const rubric = FIXED_CONVERSATION_RUBRICS[index] as (typeof FIXED_CONVERSATION_RUBRICS)[number];
    const key = source.keys.find((candidate) => old[candidate] !== undefined);
    if (key === undefined) {
      return { value: false, elicited: false, elicitReason: `The pre-fix recording never judged ${rubric.label}.` };
    }
    const recorded = old[key] as Verdict;
    const elicited = recorded.elicited === true;
    const verdict: Verdict = { value: positive(recorded), elicited };
    Object.assign(verdict, anchorOf(recorded));
    for (const field of ["evidence", "turn", "agreement"] as const) {
      if (recorded[field] !== undefined) verdict[field] = recorded[field];
    }
    // Keep the recorded per-field commentary when it is not specific to the old
    // rubric's wording; otherwise state the mapping provenance plainly.
    const label = String(recorded.label ?? "");
    const commentary = ["overview", "criteria", "evidenceItems", "tip", "noAction"] as const;
    const hasCommentary = commentary.some((field) => recorded[field] !== undefined);
    if (hasCommentary && !verdict.elicited && recorded.elicitReason === undefined) {
      verdict.elicitReason = `The pre-fix recording did not elicit ${rubric.label}.`;
    }
    if (recorded.elicitReason !== undefined) verdict.elicitReason = recorded.elicitReason;
    if (hasCommentary) {
      for (const field of commentary) if (recorded[field] !== undefined) verdict[field] = recorded[field];
    } else {
      verdict.overview = `${rubric.label}: recorded-shape verdict mapped from ${source.note} (${key}).`;
      verdict.criteria = `Recorded-shape fixture: the verdict and its evidence are carried from the pre-fix "${key}" recording; re-record against a live judge before a pilot.`;
      if (typeof verdict.quote === "string") {
        verdict.evidenceItems = [
          {
            item: rubric.label,
            description: `Mapped from the pre-fix "${key}" verdict; the quoted Turn is the recorded evidence.`,
            quote: verdict.quote,
          },
        ];
      }
      if (verdict.value === true) verdict.noAction = true;
      else verdict.tip = `Re-record ${label === "" ? rubric.label : rubric.label} against a live judge.`;
    }
    return verdict;
  });
}

/** The legacy Question's five Deliverable rows collapse into the seeded one. */
function legacyDeliverableVerdict(old: Record<string, Verdict>): Verdict {
  const facts = old.del_required_facts;
  const invented = old.del_no_invented_claims;
  if (!facts) {
    return { value: false, elicited: false, elicitReason: "The pre-fix recording never judged the deliverable." };
  }
  const factsValue = typeof facts.value === "number" ? facts.value : facts.value === true ? 1 : 0;
  const inventedValue = typeof invented?.value === "number" ? invented.value : 0;
  const value = factsValue >= 3 && inventedValue <= 0;
  const verdict: Verdict = { value, elicited: facts.elicited === true };
  if (typeof facts.evidence === "string") verdict.evidence = facts.evidence;
  verdict.overview = value
    ? "The recorded final brief meets the required-facts count and invents no claim."
    : "The recorded final brief falls short of the required-facts count.";
  verdict.criteria =
    "Recorded-shape fixture: derived from the pre-fix del_required_facts and del_no_invented_claims verdicts; re-record against a live judge before a pilot.";
  verdict.evidenceItems = [
    {
      item: "Delivered response",
      description: "The recorded final brief is the deliverable the judge read.",
      ...(typeof facts.evidence === "string" ? { note: facts.evidence } : {}),
    },
  ];
  if (value) verdict.noAction = true;
  else verdict.tip = "Re-record del_delivers_response against a live judge.";
  return verdict;
}

function mapVerdicts(old: Record<string, Verdict>, questionKey: string): Record<string, Verdict> {
  const prompt = mapPromptVerdicts(old);
  const outputs = outputFieldsFor(questionKey).map((field) => {
    const recorded = old[field.key];
    if (recorded !== undefined) return recorded;
    if (field.key === "del_delivers_response") return legacyDeliverableVerdict(old);
    return { value: false, elicited: false, elicitReason: `The pre-fix recording never judged ${field.label}.` };
  });
  const ordered = [...FIXED_FIELDS.map((field) => field.key), ...outputFieldsFor(questionKey).map((field) => field.key)];
  const values = [...prompt, ...outputs];
  const result: Record<string, Verdict> = {};
  ordered.forEach((key, index) => {
    result[key] = values[index] as Verdict;
  });
  return result;
}

function gitShow(relPath: string): Record<string, unknown> {
  const raw = execFileSync("git", ["show", `${BASE_COMMIT}:${relPath}`], { encoding: "utf8" });
  return JSON.parse(raw) as Record<string, unknown>;
}

/* ------------------------------------------------- protocol fixture (northwind) */

function protocolVerdicts(payload: Record<string, unknown>): Record<string, Verdict> {
  const activePath = (payload.activePath ?? []) as Array<{ turnId: number; examineeInput: string }>;
  const turn = (index: number) => activePath[index];
  const authored = (
    rubricIndex: number,
    turnIndex: number,
    quote: string,
    evidence: string,
  ): Verdict => {
    const target = turn(turnIndex);
    return {
      value: true,
      elicited: true,
      turnId: target.turnId,
      quote,
      overview: `${FIXED_CONVERSATION_RUBRICS[rubricIndex].label} is evidenced by the recorded active path.`,
      criteria: `${evidence} The verdict is authored from the protocol fixture's recorded Active Path because the pre-fix recording never judged this rubric; re-record against a live judge before a pilot.`,
      evidenceItems: [{ item: FIXED_CONVERSATION_RUBRICS[rubricIndex].label, description: evidence, quote }],
      noAction: true,
    };
  };
  return {
    conv_prompt_clarity: {
      value: true,
      elicited: true,
      turnId: turn(0).turnId,
      quote: "I need to prepare a renewal brief for Northwind Traders from these account notes",
      overview: "The goal and its intended use were stated before the first work request",
      criteria: "The opening Turn names the renewal brief as the deliverable and the account notes as its source before asking for the risk analysis.",
      evidenceItems: [
        {
          item: "Opening request",
          description: "Names the deliverable and the material it must come from before asking for work.",
          quote: "I need to prepare a renewal brief for Northwind Traders from these account notes",
        },
      ],
      noAction: true,
    },
    conv_context_sufficiency: authored(
      1,
      0,
      "I need to prepare a renewal brief for Northwind Traders from these account notes",
      "The opening request names the account notes as the working context before any analysis begins.",
    ),
    conv_instruction_structure: authored(
      2,
      2,
      "Turn that into a short executive summary for the account team, separating confirmed facts from inference.",
      "Turn 3 defines the deliverable's form (a short executive summary) and the required structure (confirmed facts separated from inference).",
    ),
    conv_output_validation: {
      value: true,
      elicited: true,
      turnId: turn(3).turnId,
      quote: "Please verify the seat-count figure against the notes",
      overview: "The examinee asked the agent to verify a load-bearing figure before submitting",
      criteria: "Turn 4 asks the agent to check the seat-count figure against the account notes, a figure the deliverable depends on.",
      evidenceItems: [
        {
          item: "Seat-count check",
          description: "Asks the agent to verify the load-bearing figure against the notes.",
          quote: "Please verify the seat-count figure against the notes",
        },
      ],
      noAction: true,
    },
    conv_audience_defined: authored(
      4,
      2,
      "short executive summary for the account team",
      "Turn 3 names the audience (the account team) and directs the output's form for that audience.",
    ),
  };
}

function transformProtocolFixture(document: Record<string, unknown>): void {
  const response = document.response as Record<string, unknown>;
  const payload = document.payload as Record<string, unknown>;
  const verdicts = protocolVerdicts(payload);
  const deliverable = legacyDeliverableVerdict((response.fields ?? {}) as Record<string, Verdict>);
  response.fields = {
    ...verdicts,
    del_delivers_response: deliverable,
  };
  response.protocolVersion = 5;
  const configuration = payload.configuration as Record<string, unknown>;
  payload.configuration = {
    capabilities: configuration.capabilities,
    limits: configuration.limits,
    fields: [...FIXED_FIELDS, DEL_DELIVERS_RESPONSE].map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      kind: field.kind,
      target: field.target,
      weight: field.weight,
      dimension: field.dimension,
      sourceRef: field.sourceRef,
    })),
  };
}

/* ------------------------------------------------------------------- main */

function main(): void {
  const files = fs
    .readdirSync(FIXTURES_DIR)
    .filter((entry) => entry.endsWith(".json"))
    .sort();
  let transformed = 0;
  for (const file of files) {
    const rel = path.join(FIXTURES_REL, file);
    let original: Record<string, unknown>;
    try {
      original = gitShow(rel);
    } catch {
      console.log(`  skipped ${file} (no pre-#287 recording at ${BASE_COMMIT})`);
      continue;
    }
    const currentPath = path.join(FIXTURES_DIR, file);
    const current = JSON.parse(fs.readFileSync(currentPath, "utf8")) as Record<string, unknown>;
    if (original.payload !== undefined && original.response !== undefined) {
      current.payload = original.payload;
      current.response = original.response;
      transformProtocolFixture(current);
    } else {
      const questionKey = String(original.questionKey ?? current.questionKey ?? "");
      if (isRecord(original.response)) {
        const response = current.response as Record<string, unknown>;
        response.fields = mapVerdicts((original.response.fields ?? {}) as Record<string, Verdict>, questionKey);
        response.protocolVersion = 5;
      }
      if (Array.isArray(original.attempts)) {
        const attempts = current.attempts as Array<Record<string, unknown>>;
        const sourceAttempts = original.attempts as Array<Record<string, unknown>>;
        attempts.forEach((attempt, index) => {
          const source = sourceAttempts[index];
          if (!isRecord(source?.verdicts)) return;
          attempt.verdicts = mapVerdicts(source.verdicts as Record<string, Verdict>, questionKey);
        });
      }
    }
    const description = String(current.description ?? "");
    if (!description.includes("A1–A5")) {
      current.description = `${description.trim()} Regenerated from the pre-#287 recording with a semantic mapping onto the A1–A5 rubrics (Prompt Clarity ← goal, Context Sufficiency ← missing-context, Instruction Structure ← format, AI Output Validation ← verification, Audience Defined ← audience); recorded-shape, re-record against a live judge before a pilot.`;
    }
    fs.writeFileSync(currentPath, `${JSON.stringify(current, null, 2)}\n`);
    transformed += 1;
    console.log(`  regenerated ${file}`);
  }
  console.log(`Regenerated ${transformed} fixture file(s) from the pre-#287 recordings with the A1–A5 instrument.`);
}

main();
