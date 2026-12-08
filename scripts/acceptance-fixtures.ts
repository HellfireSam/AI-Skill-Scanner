/**
 * The G5 acceptance journey's provider-fixture contract.
 *
 * The Playwright run drives a real Conversation through the compose stack with
 * `PFE_PROVIDER_MODE=fixture`: no provider key, no network and no token spend. The
 * provider adapter replays committed exchanges keyed by a hash of the exact
 * provider-neutral request, so every Turn the browser sends must be recorded.
 *
 * This module owns:
 * - the Turn flows (with their parent links, so branch edits replay the same
 *   active-path history the engine builds);
 * - `driveFlow`, which runs each Turn through the **production**
 *   `defaultConversationAgentRunner` — the same call the Conversation strategy
 *   makes — with the recorded provider injected;
 * - `recordAcceptanceFixtures` (offline, deterministic stub -> committed bundle);
 * - `verifyAcceptanceFixtures` (offline contract: every journey Turn resolves).
 *
 * `npm run fixtures:acceptance` records; `npm run test:acceptance-fixtures`
 * verifies. Re-record whenever the journey inputs or the Conversation Question's
 * Harness Profile change.
 */

import fs from "node:fs";
import path from "node:path";
import { DEFAULT_MATERIAL_DISCLOSURE } from "../src/lib/material-items";
import { deriveTemplateVariables } from "../src/lib/conversation-template";
import { defaultConversationAgentRunner } from "../src/lib/engine/defaults";
import { composeConversationSubmission } from "../src/lib/engine/submission";
import { loadDeveloperMaterial } from "../src/lib/developer-material";
import {
  buildDeveloperMaterial,
  defaultQuestionConfiguration,
} from "../src/lib/question-configuration";
import { createFixtureProvider, loadFixtureBundle, recordProvider } from "../src/lib/provider";
import type { FixtureBundle, Provider, ProviderEvent } from "../src/lib/provider";
import { SEED_FUNCTIONS, SEED_QUESTIONS } from "../src/lib/seed-content";
import { DEFAULT_WEIGHTS } from "../src/lib/types";
import type { DeveloperMaterial, QuestionRecord } from "../src/lib/types";
import {
  ADMIN_PREVIEW_TURNS,
  CONVERSATION_KEY,
  CREATED_QUESTION,
  EMPLOYEE_TURNS,
  FIXTURE_REPLY_MARKER,
} from "../e2e/acceptance-inputs";

/** One provider request in a journey flow; `parent` links it into the active path. */
export interface AcceptanceTurn {
  input: string;
  /** Index of the Turn this one replies under (like `parentTurnId`), or `null` for a new root. */
  parent: number | null;
}

/** The fixture bundle every journey Turn must resolve against. */
export const ACCEPTANCE_FIXTURES_PATH = path.join("data", "provider-fixtures", "acceptance.json");

/** Admin Preview Run flow: two linear Turns; the Session is never an Attempt. */
export const ADMIN_PREVIEW_FLOW: AcceptanceTurn[] = [
  { input: ADMIN_PREVIEW_TURNS[0], parent: null },
  { input: ADMIN_PREVIEW_TURNS[1], parent: 0 },
];

/**
 * Employee Conversation flow: Turn 1 -> Turn 2, then an edit of Turn 1 (a new
 * sibling root, parent `null`) and Turn 3 continuing from the edited path. This is
 * exactly the branching sequence the Playwright journey performs.
 */
export const EMPLOYEE_FLOW: AcceptanceTurn[] = [
  { input: EMPLOYEE_TURNS.first, parent: null },
  { input: EMPLOYEE_TURNS.second, parent: 0 },
  { input: EMPLOYEE_TURNS.editedFirst, parent: null },
  { input: EMPLOYEE_TURNS.third, parent: 2 },
];

/** The Golden Script validation replay, as a linear chain of parent-linked Turns. */
export function validationFlow(material: DeveloperMaterial): AcceptanceTurn[] {
  const turns = material.goldenScript?.turns ?? [];
  return turns.map((turn, index) => ({
    input: turn.input,
    parent: index === 0 ? null : index - 1,
  }));
}

/**
 * The Question the journey creates through the Admin UI, resolved with the same
 * defaults the workbench save uses. The browser types exactly these values, so the
 * provider request it makes during validation matches the recorded exchange.
 */
function createdQuestionScenario(): { question: QuestionRecord; material: DeveloperMaterial } {
  const configuration = defaultQuestionConfiguration({ type: "conversation" });
  if (!configuration) throw new Error("A Conversation must have a default configuration.");
  configuration.harness.systemPrompt = CREATED_QUESTION.systemPrompt;
  configuration.harness.templateVariables = deriveTemplateVariables(CREATED_QUESTION.systemPrompt);
  configuration.materials = [
    {
      id: "material-1",
      kind: "text",
      title: "Materials",
      text: CREATED_QUESTION.materials,
      disclosure: { ...DEFAULT_MATERIAL_DISCLOSURE },
    },
  ];
  // The Reference Conversation is Turn inputs only (#145): Validation judges the
  // replay's own final reply, so no authored submission is configured here.
  configuration.referenceConversation = {
    turns: [{ input: CREATED_QUESTION.referenceTurnInput }],
  };
  const material = buildDeveloperMaterial({
    questionKey: CREATED_QUESTION.key,
    type: "conversation",
    fields: [],
    configuration,
    version: 1,
    customJudge: null,
  });
  const question: QuestionRecord = {
    id: 0,
    key: CREATED_QUESTION.key,
    functionId: 0,
    functionSlug: "sales",
    functionName: "Sales",
    title: CREATED_QUESTION.title,
    type: "conversation",
    statement: CREATED_QUESTION.statement,
    materials: configuration.materials,
    materialAssets: [],
    desiredAnswer: "",
    timeLimitSeconds: 900,
    nRuns: 1,
    dimensionWeights: { ...DEFAULT_WEIGHTS.conversation },
    capabilities: { filesIn: false, imagesIn: false, filesOut: false, skills: [], branching: false },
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
    material,
  };
  return { question, material };
}

/** The created Question's Reference Conversation validation replay. */
async function driveCreatedQuestionFlow(provider: Provider): Promise<Map<number, string>> {
  const { question, material } = createdQuestionScenario();
  const run = await defaultConversationAgentRunner({
    question,
    material,
    messages: [{ role: "user", content: CREATED_QUESTION.referenceTurnInput }],
    turnIndex: 0,
    provider,
  });
  return new Map([[0, run.agentOutput]]);
}

/** The developer-owned material the acceptance Question runs with, or a clear error. */
function acceptanceMaterial(): DeveloperMaterial {
  const { material, error } = loadDeveloperMaterial(CONVERSATION_KEY);
  if (!material) throw new Error(`The acceptance Question has no developer material: ${error ?? "missing"}`);
  return material;
}

/**
 * The seeded Conversation Question as the production runner sees it. Only the
 * fields the Conversation harness reads are meaningful (statement, materials,
 * type); the rest mirror the seed record.
 *
 * The G5 acceptance stack still seeds the **full-bank** profile (#168), so this
 * journey Question resolves from `SEED_QUESTIONS`; #170 retargets the journey to
 * the pilot bank.
 */
function acceptanceQuestion(): QuestionRecord {
  const seed = SEED_QUESTIONS.find((question) => question.key === CONVERSATION_KEY);
  if (!seed) throw new Error(`The acceptance Question ${CONVERSATION_KEY} is not in the seed content.`);
  const fn = SEED_FUNCTIONS.find((entry) => entry.slug === seed.functionSlug);
  return {
    id: 0,
    key: seed.key,
    functionId: 0,
    functionSlug: seed.functionSlug,
    functionName: fn?.name ?? seed.functionSlug,
    title: seed.title,
    type: seed.type,
    statement: seed.statement,
    // The seed authors no materials, so the harness falls back to the developer
    // Test Case input — exactly the fallback `defaultConversationAgentRunner` uses.
    materials: [],
    materialAssets: [],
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
    configuration: null,
    configurationVersion: null,
    material: null,
  };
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
 * injected provider), building the same messages the Conversation strategy sends.
 * Used both to record the fixtures and to prove they replay.
 */
export async function driveFlow(provider: Provider, turns: AcceptanceTurn[]): Promise<Map<number, string>> {
  const question = acceptanceQuestion();
  const material = acceptanceMaterial();
  const outputs = new Map<number, string>();
  for (const [index, turn] of turns.entries()) {
    const run = await defaultConversationAgentRunner({
      question,
      material,
      messages: [...historyFor(turns, index, outputs), { role: "user", content: turn.input }],
      turnIndex: index,
      provider,
    });
    outputs.set(index, run.agentOutput);
  }
  return outputs;
}

function approximateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** A deterministic offline stand-in for the provider, used only while recording. */
export function createAcceptanceStub(): Provider {
  const replyFor = (request: { messages: { role: string; content: unknown }[] }): string => {
    const lastUser = [...request.messages].reverse().find((message) => message.role === "user");
    const text = typeof lastUser?.content === "string" ? lastUser.content : "";
    // GFM on purpose: the acceptance journey proves the chat renders markdown
    // (heading, table, list) rather than plain pre-wrapped text.
    return (
      `### ${FIXTURE_REPLY_MARKER}\n\n` +
      `${text}\n\n` +
      "The account notes are the only source here — I have kept confirmed facts separate from inference and " +
      "called out the 31 January renewal risk, the procurement-workflow gap and the ownership changes.\n\n" +
      "| Next step | Owner | When |\n" +
      "| --- | --- | --- |\n" +
      "| Register the contract | Account owner | This week |\n" +
      "| Schedule the pentest | Security | Before 31 Jan |\n\n" +
      "- Confirmed facts stay separate from inference.\n" +
      "- The nearest deadline is 31 January."
    );
  };
  return {
    async *stream(request): AsyncGenerator<ProviderEvent> {
      const output = replyFor(request);
      const promptText = [
        request.systemPrompt,
        ...request.messages.map((message) =>
          typeof message.content === "string" ? message.content : JSON.stringify(message.content),
        ),
      ].join("\n");
      // Stream in a few chunks so the fixture exercises the streaming path rather
      // than a single done event.
      const chunkSize = Math.ceil(output.length / 3);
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

/**
 * Records the committed provider fixtures. Deterministic and offline: the stub
 * replies are a pure function of the request, and the bundle order is fixed.
 */
export async function recordAcceptanceFixtures(
  targetPath: string = path.resolve(process.cwd(), ACCEPTANCE_FIXTURES_PATH),
): Promise<{ exchanges: number; path: string }> {
  const material = acceptanceMaterial();
  const recorder = recordProvider(createAcceptanceStub());
  for (const flow of allFlows(material)) {
    await driveFlow(recorder.provider, flow);
  }
  await driveCreatedQuestionFlow(recorder.provider);
  const bundle: FixtureBundle = recorder.bundle();
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
  return { exchanges: bundle.exchanges.length, path: targetPath };
}

/**
 * Verifies the committed fixtures against the current journey and Harness Profile.
 * Offline: no network, provider key, database or Python. Returns the Turn count
 * replayed and the deliverable the Reference Conversation replay composes, or
 * throws with the first Turn that no longer resolves.
 */
export async function verifyAcceptanceFixtures(
  targetPath: string = path.resolve(process.cwd(), ACCEPTANCE_FIXTURES_PATH),
): Promise<{ exchanges: number; turns: number; validationTurns: number; composedValidationDeliverable: string | null }> {
  const bundle = loadFixtureBundle(path.dirname(targetPath));
  const material = acceptanceMaterial();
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
      if (!output.includes(FIXTURE_REPLY_MARKER)) {
        throw new Error(`Replayed Turn ${index} of the ${label} did not come from a recorded acceptance exchange.`);
      }
      turns += 1;
    }
    return outputs;
  }

  await replayFlow(ADMIN_PREVIEW_FLOW, "admin Preview Run");
  await replayFlow(EMPLOYEE_FLOW, "employee Conversation");
  const validationTurns = validationFlow(material);
  const validationOutputs = await replayFlow(validationTurns, "Reference Conversation validation replay");

  const createdOutputs = await driveCreatedQuestionFlow(provider).catch((error: unknown) => {
    throw new Error(
      `The committed acceptance fixtures do not cover the created Question ` +
        `(re-record with \`npm run fixtures:acceptance\`): ${(error as Error).message}`,
    );
  });
  for (const output of createdOutputs.values()) {
    if (!output.includes(FIXTURE_REPLY_MARKER)) {
      throw new Error("The created Question replay did not come from a recorded acceptance exchange.");
    }
    turns += 1;
  }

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
