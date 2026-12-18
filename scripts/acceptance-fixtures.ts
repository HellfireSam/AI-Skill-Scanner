/**
 * The G5 acceptance journey's provider-fixture contract (#170).
 *
 * The Playwright run drives the **retained pilot Conversation Question**
 * (`operations-fix-prioritisation-evidence`) through the compose stack with
 * `PFE_PROVIDER_MODE=fixture`: no provider key, network or token spend. The
 * provider adapter replays committed exchanges keyed by a hash of the exact
 * provider-neutral request, so every Turn the browser sends must be recorded.
 *
 * The exchanges are **derived offline from the Question's already-recorded
 * Reference Conversation replay** (`data/fixtures/conversation-replays.json`):
 * each journey Turn replays the recorded Agent reply for the same Turn, streamed
 * in chunks, so the committed bundle carries real recorded model output instead
 * of a synthetic stub. Re-recording with a live model is only the fallback.
 *
 * This module owns:
 * - the Turn flows (with their parent links, so branch edits replay the same
 *   active-path history the engine builds);
 * - `driveFlow`, which runs each Turn through the **production**
 *   `defaultConversationAgentRunner` — the same call the Conversation strategy
 *   makes — with the recorded provider injected;
 * - `recordAcceptanceFixtures` (offline, deterministic -> committed bundle);
 * - `verifyAcceptanceFixtures` (offline contract: every journey Turn resolves to
 *   its recorded reply).
 *
 * `npm run fixtures:acceptance` records; `npm run test:acceptance-fixtures`
 * verifies. Re-record whenever the journey inputs, the recorded Reference
 * Conversation or the retained Question's Harness Profile change.
 */

import fs from "node:fs";
import path from "node:path";
import { configurationFromDeveloperMaterial } from "../src/lib/configuration-service";
import { defaultConversationAgentRunner } from "../src/lib/engine/defaults";
import { composeConversationSubmission } from "../src/lib/engine/submission";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import { buildDeveloperMaterial } from "../src/lib/question-configuration";
import { createFixtureProvider, loadFixtureBundle, recordProvider } from "../src/lib/provider";
import type { FixtureBundle, Provider, ProviderEvent, RecordedExchange } from "../src/lib/provider";
import { SEED_FUNCTIONS } from "../src/lib/seed-content";
import { seedQuestionsForProfile } from "../src/lib/legacy-seed-content";
import { DEFAULT_WEIGHTS } from "../src/lib/types";
import type { DeveloperMaterial, QuestionAssetRecord, QuestionRecord } from "../src/lib/types";
import {
  ADMIN_PREVIEW_TURNS,
  CONVERSATION_KEY,
  EMPLOYEE_TURNS,
  RECORDED_AGENT_REPLIES,
} from "../e2e/acceptance-inputs";

/** One provider request in a journey flow; `parent` links it into the active path. */
export interface AcceptanceTurn {
  input: string;
  /** Index of the Turn this one replies under (like `parentTurnId`), or `null` for a new root. */
  parent: number | null;
}

/** The fixture bundle every journey Turn must resolve against. */
export const ACCEPTANCE_FIXTURES_PATH = path.join("data", "provider-fixtures", "acceptance.json");

/** Admin Preview Run flow: the first two Reference Conversation Turns; the Session is never an Attempt. */
export const ADMIN_PREVIEW_FLOW: AcceptanceTurn[] = [
  { input: ADMIN_PREVIEW_TURNS[0], parent: null },
  { input: ADMIN_PREVIEW_TURNS[1], parent: 0 },
];

/**
 * Employee Conversation flow: Turns 1 and 2, then an edit of Turn 1 (a new
 * sibling root, parent `null`) and Turns 3 and 4 continuing from the edited path.
 * This is exactly the branching sequence the Playwright journey performs.
 */
export const EMPLOYEE_FLOW: AcceptanceTurn[] = [
  { input: EMPLOYEE_TURNS.first, parent: null },
  { input: EMPLOYEE_TURNS.second, parent: 0 },
  { input: EMPLOYEE_TURNS.editedFirst, parent: null },
  { input: EMPLOYEE_TURNS.third, parent: 2 },
  { input: EMPLOYEE_TURNS.fourth, parent: 3 },
];

/** The Golden Script validation replay, as a linear chain of parent-linked Turns. */
export function validationFlow(material: DeveloperMaterial): AcceptanceTurn[] {
  const turns = material.goldenScript?.turns ?? [];
  return turns.map((turn, index) => ({
    input: turn.input,
    parent: index === 0 ? null : index - 1,
  }));
}

/** The developer-owned material the acceptance Question runs with, or a clear error. */
function acceptanceDeveloperMaterial(): DeveloperMaterial {
  const { material, error } = loadDeveloperMaterial(CONVERSATION_KEY);
  if (!material) throw new Error(`The acceptance Question has no developer material: ${error ?? "missing"}`);
  return material;
}

/**
 * The retained pilot Question as the production runner sees it.
 *
 * The runtime never reads the repository manifest directly: the seed migrates the
 * developer material into the database configuration document, and the repository
 * builds the runtime material from that document. In particular a Conversation's
 * admin-authored Material Items become a synthetic live-case whose input is the
 * combined in-Agent-context text (the `{{materials}}` value), which is **not**
 * the manifest's test-case label. Building the same configuration + material here
 * keeps every recorded provider request byte-identical to the live one.
 */
function acceptanceScenario(): { question: QuestionRecord; material: DeveloperMaterial } {
  const seed = seedQuestionsForProfile("pilot").find((question) => question.key === CONVERSATION_KEY);
  if (!seed) {
    throw new Error(`The acceptance Question ${CONVERSATION_KEY} is not in the pilot seed profile.`);
  }
  const developerMaterial = acceptanceDeveloperMaterial();
  // File Materials are uploaded as Question Assets before configuration. The
  // offline scenario only needs their extracted text for the Agent's
  // `{{materials}}` value, so stand in deterministic ids and decode the
  // committed text files the same way the extraction adapter does.
  const fileMaterials = (developerMaterial.manifest.materials ?? []).filter((item) => item.bytes !== undefined);
  const materialAssetIds = new Map<string, number>();
  const assets: QuestionAssetRecord[] = [];
  for (const [index, item] of fileMaterials.entries()) {
    const id = index + 1;
    materialAssetIds.set(item.id, id);
    const bytes = item.bytes ?? new Uint8Array();
    assets.push({
      id,
      organizationId: 0,
      questionId: 0,
      storageKey: `acceptance/${item.id}`,
      filename: path.basename(item.file),
      mimeType: item.mimeType ?? "text/plain",
      sizeBytes: bytes.byteLength,
      contentHash: `acceptance-${item.id}`,
      scanStatus: "clean",
      extractedText: new TextDecoder().decode(bytes),
      extraction: null,
      createdByUserId: null,
      createdByName: null,
      createdAt: "",
    });
  }
  const configuration = configurationFromDeveloperMaterial(
    { type: "conversation", materials: "" },
    developerMaterial,
    { materialAssetIds },
  );
  // Only the Agent Under Test inputs matter for the provider request: the
  // Validation judging is the seed's recorded replay, not part of this bundle.
  const material = buildDeveloperMaterial({
    questionKey: CONVERSATION_KEY,
    type: "conversation",
    fields: [],
    configuration,
    version: 1,
    customJudge: null,
    assets,
    assetHashes: Object.fromEntries(assets.map((asset) => [asset.id, asset.contentHash])),
  });
  const fn = SEED_FUNCTIONS.find((entry) => entry.slug === seed.functionSlug);
  const question: QuestionRecord = {
    id: 0,
    key: seed.key,
    functionId: 0,
    functionSlug: seed.functionSlug,
    functionName: fn?.name ?? seed.functionSlug,
    title: seed.title,
    type: "conversation",
    statement: seed.statement,
    // The pinned Material Items the Session carries; the runner reads their
    // combined Agent-context text through the material's live case.
    materials: configuration.materials,
    materialAssets: assets,
    desiredAnswer: seed.desiredAnswer,
    timeLimitSeconds: seed.timeLimitSeconds,
    nRuns: seed.nRuns ?? 1,
    dimensionWeights: seed.dimensionWeights ?? { ...DEFAULT_WEIGHTS.conversation },
    capabilities: seed.capabilities ?? {
      filesIn: false,
      imagesIn: false,
      filesOut: false,
      skills: [],
      branching: false,
    },
    maxAttempts: 1,
    attemptAggregation: "highest",
    configHash: "",
    archived: false,
    createdAt: "",
    updatedAt: "",
    fields: [],
    options: [],
    configuration,
    configurationVersion: 1,
    allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
    material,
  };
  return { question, material };
}

/** The active-path chat history that precedes a Turn, from its parent links. */
function historyFor(turns: AcceptanceTurn[], index: number, outputs: Map<number, string>) {
  const chain: number[] = [];
  let cursor = turns[index].parent;
  while (cursor !== null) {
    chain.unshift(cursor);
    cursor = turns[cursor].parent;
  }
  const history: { role: "user" | "assistant"; content: string }[] = [];
  for (const turnIndex of chain) {
    const output = outputs.get(turnIndex);
    if (output === undefined) throw new Error(`Turn ${turnIndex} has no recorded output.`);
    history.push({ role: "user", content: turns[turnIndex].input });
    history.push({ role: "assistant", content: output });
  }
  return history;
}

/**
 * Runs every Turn in a flow through the production Conversation runner (with the
 * injected provider), building the same messages and Session-budget arguments the
 * Conversation strategy sends. Used both to record the fixtures and to prove they
 * replay.
 */
export async function driveFlow(provider: Provider, turns: AcceptanceTurn[]): Promise<Map<number, string>> {
  const { question, material } = acceptanceScenario();
  const sessionTokenLimit = material.harness.limits.maxSessionTokens;
  const outputs = new Map<number, string>();
  let sessionTokensUsed = 0;
  for (const [index, turn] of turns.entries()) {
    const run = await defaultConversationAgentRunner({
      question,
      material,
      messages: [...historyFor(turns, index, outputs), { role: "user", content: turn.input }],
      turnIndex: index,
      sessionTokenLimit,
      sessionTokensUsed,
      provider,
    });
    outputs.set(index, run.agentOutput);
    sessionTokensUsed += run.tokens.total;
  }
  return outputs;
}

function approximateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * The recorded provider the acceptance fixtures are derived from (#170): each
 * Turn replays the retained Question's recorded Reference Conversation Agent
 * reply, streamed in chunks so the fixture exercises the streaming path rather
 * than a single `done` event. Deterministic and offline — no model call happens
 * while recording or replaying.
 *
 * One instance is used per flow, so reply index equals Turn index within that
 * flow: the Reference Conversation's own Validation replay is therefore exactly
 * its recording.
 */
export function createRecordedReplayProvider(replies: readonly string[]): Provider {
  let cursor = 0;
  return {
    async *stream(request): AsyncGenerator<ProviderEvent> {
      const output = replies[cursor];
      if (output === undefined) {
        throw new Error(
          `The acceptance flow made more Turns than the recorded Reference Conversation has replies ` +
            `(${replies.length}). Re-record the Reference Conversation replay or restore the flow.`,
        );
      }
      cursor += 1;
      const promptText = [
        request.systemPrompt,
        ...request.messages.map((message) =>
          typeof message.content === "string" ? message.content : JSON.stringify(message.content),
        ),
      ].join("\n");
      // Stream in a few chunks so the fixture exercises the streaming path rather
      // than a single done event.
      const chunkSize = Math.max(1, Math.ceil(output.length / 3));
      for (let offset = 0; offset < output.length; offset += chunkSize) {
        yield { type: "token", text: output.slice(offset, offset + chunkSize) };
      }
      yield {
        type: "done",
        output,
        usage: {
          input: approximateTokens(promptText),
          output: approximateTokens(output),
          total: approximateTokens(promptText) + approximateTokens(output),
        },
        model: request.model ?? "deepseek-flash",
        steps: 1,
        finishReason: "stop",
      };
    },
  };
}

function allFlows(material: DeveloperMaterial): AcceptanceTurn[][] {
  return [ADMIN_PREVIEW_FLOW, EMPLOYEE_FLOW, validationFlow(material)];
}

/** Records one flow with a fresh recorded-replay provider and returns its exchanges. */
async function recordFlow(flow: AcceptanceTurn[]): Promise<RecordedExchange[]> {
  const recorder = recordProvider(createRecordedReplayProvider(RECORDED_AGENT_REPLIES));
  await driveFlow(recorder.provider, flow);
  return recorder.bundle().exchanges;
}

/**
 * Records the committed provider fixtures. Deterministic and offline: the replies
 * are the committed recorded Reference Conversation replies, and the bundle order
 * is the flow order with duplicate request keys collapsed to their first
 * recording (the flows share Turns, so the bundle is the set of distinct
 * requests).
 */
export async function recordAcceptanceFixtures(
  targetPath: string = path.resolve(process.cwd(), ACCEPTANCE_FIXTURES_PATH),
): Promise<{ exchanges: number; path: string }> {
  const material = acceptanceDeveloperMaterial();
  const recorded: RecordedExchange[] = [];
  for (const flow of allFlows(material)) {
    recorded.push(...(await recordFlow(flow)));
  }
  const exchanges: RecordedExchange[] = [];
  const seen = new Set<string>();
  for (const exchange of recorded) {
    if (seen.has(exchange.key)) continue;
    seen.add(exchange.key);
    exchanges.push(exchange);
  }
  // Preserve the hand-written synthetic replay the mixed-quiz journey relies on
  // (it is not derived from the Reference Conversation); re-recording the
  // Conversation flows must not drop it.
  if (fs.existsSync(targetPath)) {
    const existing = JSON.parse(fs.readFileSync(targetPath, "utf8")) as FixtureBundle;
    for (const exchange of existing.exchanges ?? []) {
      const note = (exchange.request as { note?: unknown } | undefined)?.note;
      if (typeof note === "string" && note.includes("mixed Assessment") && !seen.has(exchange.key)) {
        seen.add(exchange.key);
        exchanges.push(exchange);
      }
    }
  }
  const bundle: FixtureBundle = { version: 1, exchanges };
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
  return { exchanges: exchanges.length, path: targetPath };
}

/**
 * Verifies the committed fixtures against the current journey and Harness Profile.
 * Offline: no network, provider key, database or Python. Every replayed Turn must
 * come back as the recorded Reference Conversation reply for that Turn, or the
 * check throws naming the flow and the missing/stale Turn.
 */
export async function verifyAcceptanceFixtures(
  targetPath: string = path.resolve(process.cwd(), ACCEPTANCE_FIXTURES_PATH),
): Promise<{ exchanges: number; turns: number; validationTurns: number; composedValidationDeliverable: string | null }> {
  const bundle = loadFixtureBundle(path.dirname(targetPath));
  const material = acceptanceDeveloperMaterial();
  const provider = createFixtureProvider(bundle);
  let turns = 0;

  /** Drives one flow through the recorded provider and asserts every Turn replayed. */
  async function replayFlow(flow: AcceptanceTurn[], label: string): Promise<Map<number, string>> {
    let outputs: Map<number, string>;
    try {
      outputs = await driveFlow(provider, flow);
    } catch (error) {
      throw new Error(
        `The committed acceptance fixtures do not cover the current ${label} ` +
          `(re-record with \`npm run fixtures:acceptance\`): ${(error as Error).message}`,
      );
    }
    for (const [index, output] of outputs) {
      const recorded = RECORDED_AGENT_REPLIES[index];
      if (recorded === undefined || output !== recorded) {
        throw new Error(
          `Replayed Turn ${index + 1} of the ${label} is not the recorded Reference Conversation reply ` +
            `(re-record with \`npm run fixtures:acceptance\`).`,
        );
      }
      turns += 1;
    }
    return outputs;
  }

  await replayFlow(ADMIN_PREVIEW_FLOW, "admin Preview Run");
  await replayFlow(EMPLOYEE_FLOW, "employee Conversation");
  const validationTurns = validationFlow(material);
  const validationOutputs = await replayFlow(validationTurns, "Reference Conversation validation replay");

  // #145: Validation judges the replay's own Active Path, composed by the same
  // function a finished Session uses. This proves the acceptance path carries the
  // replayed final reply as the deliverable, not an authored submission.
  const composedValidationDeliverable =
    composeConversationSubmission({
      activePath: [...validationOutputs.keys()]
        .sort((a, b) => a - b)
        .map((index) => ({ id: index + 1, agentOutput: validationOutputs.get(index) ?? null })),
      artifacts: [],
      updatedAt: new Date(0).toISOString(),
    })?.text ?? null;

  return {
    exchanges: bundle.exchanges.length,
    turns,
    validationTurns: validationTurns.length,
    composedValidationDeliverable,
  };
}
