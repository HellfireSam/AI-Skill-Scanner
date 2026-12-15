/**
 * Agent run (#354).
 *
 * The deep module that owns one Turn's external work. `prepareAgentTools` wires
 * the Files Out and Skill Tools (including the guarded egress port) before input
 * planning and screening, preserving the established error precedence;
 * `runAgentTurn` rebuilds the earlier-Turn file context and image Materials and
 * runs the Question strategy's Agent Under Test outside any database transaction
 * with an in-process Stop signal.
 *
 * It writes nothing: it collects the evidence the Turn commit records. A Stop
 * produces an `interrupted` outcome, a strategy-side Tool-step refusal produces a
 * `blocked` outcome, and a normal reply produces `completed`; everything else
 * propagates.
 */

import { catalogCostCurrency } from "../cost";
import { getDb } from "../db/client";
import { createEgressPort, resolveEgressConfig } from "../egress";
import type { EgressConfig } from "../egress/config";
import type { EgressPort } from "../egress/types";
import { createLocalExtractionPort } from "../extraction";
import type { ExtractionPort } from "../extraction/types";
import { inAgentContextImageMaterials } from "../material-images";
import { findCatalogModel, resolveProviderCatalog } from "../provider/catalog";
import type { ProviderMessageContent, ProviderTool } from "../provider/types";
import { deriveTaskScope } from "../question-configuration";
import {
  createGuardedEgressPort,
  defaultRelevanceClassifier,
  defaultScreeningClassifier,
  screenToolArguments,
} from "../screening";
import type {
  EgressCallEvidence,
  GuardedEgressPort,
  ScreeningVerdict,
} from "../screening";
import { createSkillToolkit, resolveSkillPackages } from "../skills";
import type { SkillPackage, SkillToolkit } from "../skills";
import type { RecordedSkillInvocation } from "../skills/types";
import { getObjectStorage } from "../storage";
import { createDocumentToolkit } from "../tools/create-document";
import type {
  DocumentToolkit,
  PendingGeneratedArtifact,
} from "../tools/create-document";
import type { DocumentFormat } from "../tools/builders";
import {
  isWeightedQuestionType,
  type DeveloperMaterial,
  type FileCreationFormat,
  type QuestionRecord,
} from "../types";
import { finishActiveTurnRun, registerActiveTurnRun } from "./active-runs";
import { decodeTurnInputs } from "./turn-evidence";
import {
  resolveRecordedTurnInputs,
  turnUserMessageContent,
} from "./turn-inputs";
import type { StrategyTurnResult } from "./strategies/types";
import { countSessionEgressCalls, artifactRowToSnapshot, listArtifacts } from "./repository";
import { loadMaterialImages } from "./material-images";
import {
  modelDeclaresVision,
  resolveOptions,
  screeningUsageEntry,
  type SessionInteractionRules,
  type ScreeningUsageEntry,
} from "./runtime";
import type { EngineOptions } from "./ports";
import type { TurnPlan } from "./turn-intake";
import {
  SessionEngineError,
  type AgentRunEvidence as RunEvidence,
  type RecordedToolCall,
  type TurnInputEvidence,
} from "./types";

/** The evidence one Agent run collected (committed by Turn commit, never written here). */
export interface AgentRunEvidence {
  examineeInput: string | null;
  selectedOptionIds: number[] | null;
  steps: number | null;
  runs: RunEvidence[];
  toolCalls: RecordedToolCall[];
  inputs: TurnInputEvidence[];
  skillInvocations: RecordedSkillInvocation[];
  pendingArtifacts: PendingGeneratedArtifact[];
  toolScreeningVerdicts: ScreeningVerdict[];
  screeningUsage: ScreeningUsageEntry[];
  egressCallEvidence: EgressCallEvidence[];
  egressGuardVerdicts: ScreeningVerdict[];
  egressClassifierUsage: ScreeningUsageEntry[];
  egressPriceMicroUsdPerCall: number;
  egressCostCurrency: string;
  /** The in-process Stop signal; an abort after a reply still records an interruption. */
  signal: AbortSignal;
  /** Set when the strategy threw after Stop; the Turn commit records with this instant. */
  interruptedAt: string | null;
  /** How long the interrupted attempt ran before Stop, in milliseconds. */
  elapsedMs: number;
}

export type AgentRunOutcome =
  | { kind: "completed"; evidence: AgentRunEvidence }
  | { kind: "blocked"; error: SessionEngineError; evidence: AgentRunEvidence }
  | { kind: "interrupted"; error: SessionEngineError; evidence: AgentRunEvidence };

export interface AgentRunRequest {
  plan: TurnPlan;
  options: EngineOptions;
  now: string;
}

/** The authoring format ids map onto the deterministic document builders (#324). */
const FILE_CREATION_TO_DOCUMENT: Record<FileCreationFormat, DocumentFormat> = {
  csv: "csv",
  txt: "txt",
  md: "markdown",
  xlsx: "xlsx",
};

/**
 * The Files Out Tool set for one Turn (ADR-0032): offered only when the Question
 * enables the Capability and the selected catalog Model declares tools. The
 * Harness Profile's `maxSteps` bounds the adapter's existing Tool loop, and the
 * toolkit stages generated documents for the Turn transaction to record.
 */
function filesOutTools(
  organizationId: number,
  question: QuestionRecord,
  material: DeveloperMaterial | null,
  sessionId: number,
  storage: ReturnType<typeof getObjectStorage>,
  extraction: ExtractionPort,
): DocumentToolkit | null {
  const fileCreation = question.configuration?.fileCreation;
  const newCapability = fileCreation?.enabled === true && isWeightedQuestionType(question.type);
  // The shipped Files Out Capability still drives Conversation generation; the
  // new "Files in the deliverable" capability (#324) can bound the same Tool to
  // the authored formats on either weighted type.
  const legacyFilesOut = question.type === "conversation" && question.capabilities.filesOut;
  if (!material || (!newCapability && !legacyFilesOut)) return null;
  const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
  if (!model?.capabilities.tools) return null;
  return createDocumentToolkit({
    organizationId,
    questionId: question.id,
    sessionId,
    storage,
    extraction,
    ...(newCapability
      ? {
          allowedFormats: (fileCreation?.formats ?? []).map(
            (format) => FILE_CREATION_TO_DOCUMENT[format],
          ),
          maxBytes: material.harness.limits.maxFileBytes,
          maxDocumentsPerTurn: material.harness.limits.maxFilesPerTurn,
        }
      : {}),
  });
}

/**
 * The Skill Tool set for one Turn (ADR-0035): offered only when the Question is a
 * Conversation, the Session pinned Skill execution enabled, the pinned
 * capabilities whitelist registered packages, and the catalog Model declares
 * tools. A package that disappeared after the Session pinned it fails closed: no
 * Tools are offered rather than an unrelated capability leaking.
 *
 * A package declaring `network: true` also needs the governed egress port
 * (ADR-0037). The port is built per Turn from the pinned enablement and credential
 * presence, with the Session's already-used call count from the Event log. When
 * network access is unavailable the port is still created and refuses with a
 * clear recorded reason, so a networked Tool is never a silent empty success.
 */
interface SkillToolSet {
  toolkit: SkillToolkit;
  /**
   * Present only when a networked package is whitelisted: the guarded port's
   * collected verdicts/usage and the configured per-call price the engine records
   * in the Turn transaction (ADR-0037 decision 8, #54).
   */
  egress: { guard: GuardedEgressPort; priceMicroUsdPerCall: number } | null;
}

async function skillTools(
  organizationId: number,
  sessionId: number,
  question: QuestionRecord,
  material: DeveloperMaterial | null,
  rules: SessionInteractionRules,
  options: EngineOptions,
): Promise<SkillToolSet | null> {
  if (!material || question.type !== "conversation") return null;
  if (!rules.skillExecutionEnabled || rules.capabilities.skills.length === 0) return null;
  const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
  if (!model?.capabilities.tools) return null;
  let packages: SkillPackage[];
  try {
    packages = resolveSkillPackages(rules.capabilities.skills);
  } catch (error) {
    // Fail closed and visibly: a Session pinned to a package the deployment no
    // longer contains must not silently run without the Tools it was certified
    // with. The Turn is refused and the Session stays resumable.
    throw new SessionEngineError(
      "NOT_READY",
      `A whitelisted Skill is no longer registered in this deployment: ${(error as Error).message}`,
    );
  }
  const networkSkillNames = packages.filter((pack) => pack.network === true).map((pack) => pack.name);
  if (networkSkillNames.length === 0) return { toolkit: createSkillToolkit(packages), egress: null };
  let egress: EgressPort;
  let egressConfig: EgressConfig;
  try {
    egressConfig = options.egress?.config ?? resolveEgressConfig();
    const sessionCallsUsed = await countSessionEgressCalls(
      getDb(),
      organizationId,
      sessionId,
      networkSkillNames,
    );
    egress = createEgressPort({
      config: egressConfig,
      enabled: rules.networkEgress.enabled,
      credentialConfigured: rules.networkEgress.credentialConfigured,
      sessionCallsUsed,
      ...(options.egress?.transport ? { transport: options.egress.transport } : {}),
      ...(options.egress?.resolver ? { resolver: options.egress.resolver } : {}),
      ...(options.egress?.fixtures ? { fixtures: options.egress.fixtures } : {}),
      ...(options.egress?.searchProvider ? { searchProvider: options.egress.searchProvider } : {}),
    });
  } catch (error) {
    throw new SessionEngineError(
      "NOT_READY",
      `Governed network egress is not configured for this deployment: ${(error as Error).message}`,
    );
  }
  // The recorded guardrail layer (ADR-0037 decisions 4–5, #54) wraps the port:
  // deterministic untrusted-content screening always, the Question's screening
  // classifier when enabled, and the advisory relevance judgement.
  // An enabled policy with an empty scope still judges against the task's
  // source material: derive it from the pinned Question when the Admin left it
  // blank, so the guardrail can never silently do nothing (ADR-0037 decision 4).
  const egressPolicy =
    rules.egress.enabled && rules.egress.scope.trim() === ""
      ? {
          ...rules.egress,
          scope: deriveTaskScope(question.statement, question.materials, question.materialAssets),
        }
      : rules.egress;
  const guard = createGuardedEgressPort({
    port: egress,
    egressPolicy,
    guardrails: rules.guardrails,
    harnessModelId: material.harness.model.id,
    relevanceClassifier: options.relevanceClassifier ?? defaultRelevanceClassifier(),
    screeningClassifier: options.screeningClassifier ?? defaultScreeningClassifier(),
  });
  return {
    toolkit: createSkillToolkit(packages, { egress: guard.port }),
    egress: { guard, priceMicroUsdPerCall: egressConfig.priceMicroUsdPerCall },
  };
}

/** The Tool/Skill/egress setup a Turn intake performs before input planning and screening. */
export interface PreparedAgentTools {
  documentToolkit: DocumentToolkit | null;
  skillToolkit: SkillToolkit | null;
  offeredTools: ProviderTool[];
  executeTool?: (call: { id: string; name: string; arguments: string }) => Promise<string>;
  toolScreeningVerdicts: ScreeningVerdict[];
  egressGuard: GuardedEgressPort | null;
  egressPriceMicroUsdPerCall: number;
  egressCostCurrency: string;
}

export interface PrepareAgentToolsRequest {
  organizationId: number;
  sessionId: number;
  question: QuestionRecord;
  material: DeveloperMaterial | null;
  rules: SessionInteractionRules;
  options: EngineOptions;
}

/**
 * Builds the Turn's Tool/Skill/egress setup. Turn intake calls this before input
 * planning and screening, preserving the established error precedence (a missing
 * whitelisted Skill or invalid egress configuration throws NOT_READY before a
 * blockable input is screened, ADR-0032/ADR-0035/ADR-0037); the Agent run then
 * executes the prepared Tools. This performs reads only and writes nothing.
 */
export async function prepareAgentTools(request: PrepareAgentToolsRequest): Promise<PreparedAgentTools> {
  const { organizationId, sessionId, question, material, rules, options } = request;
  const guardrails = rules.guardrails;
  const toolScreeningVerdicts: ScreeningVerdict[] = [];

  // Files Out: the built-in Tool set for this Turn. The toolkit stages the bytes
  // and metadata; the Turn commit records the Artifact rows and Events.
  const documentToolkit = filesOutTools(
    organizationId,
    question,
    material,
    sessionId,
    options.objectStorage ?? getObjectStorage(),
    options.extraction ?? createLocalExtractionPort(),
  );

  // Skills: whitelisted developer-defined Tools share the adapter's bounded Tool
  // loop with the Files Out builder. One flat Tool list is offered per Turn.
  const skillToolSet = await skillTools(organizationId, sessionId, question, material, rules, options);
  const skillToolkit = skillToolSet?.toolkit ?? null;
  const offeredTools: ProviderTool[] = [
    ...(documentToolkit ? [documentToolkit.tool] : []),
    ...(skillToolkit?.tools ?? []),
  ];
  const executeTool =
    offeredTools.length === 0
      ? undefined
      : async (call: { id: string; name: string; arguments: string }): Promise<string> => {
          // Tool arguments can carry forwarded material text the model is echoing,
          // so they are screened before the handler runs. A block is fed back to
          // the model as a failed Tool result and never executes (ADR-0033).
          const argumentVerdict = screenToolArguments({
            guardrails,
            toolName: call.name,
            arguments: call.arguments,
          });
          if (argumentVerdict !== null) {
            toolScreeningVerdicts.push(argumentVerdict);
            throw new Error("This Tool call was blocked by screening: its arguments matched a prompt-injection rule.");
          }
          if (documentToolkit && call.name === documentToolkit.tool.name) return documentToolkit.execute(call);
          if (skillToolkit) return skillToolkit.execute(call);
          throw new Error(`Unknown Tool "${call.name}".`);
        };

  // Governed-egress guardrails (ADR-0037 decisions 4–5, #54): the guarded port
  // collects every actionable verdict and classifier usage during the Tool loop.
  // Nothing blocks a Turn: a refused page is a failed Tool result the model can
  // work around, and the Session stays resumable.
  const egressGuard = skillToolSet?.egress?.guard ?? null;
  const egressPriceMicroUsdPerCall = skillToolSet?.egress?.priceMicroUsdPerCall ?? 0;
  const egressCostCurrency = catalogCostCurrency();

  return {
    documentToolkit,
    skillToolkit,
    offeredTools,
    ...(executeTool !== undefined ? { executeTool } : {}),
    toolScreeningVerdicts,
    egressGuard,
    egressPriceMicroUsdPerCall,
    egressCostCurrency,
  };
}

/** Collects the evidence available at any outcome from the toolkits/egress guard. */
function collectEvidence(args: {
  plan: TurnPlan;
  signal: AbortSignal;
  documentToolkit: DocumentToolkit | null;
  skillToolkit: SkillToolkit | null;
  toolScreeningVerdicts: ScreeningVerdict[];
  egressGuard: GuardedEgressPort | null;
  egressPriceMicroUsdPerCall: number;
  egressCostCurrency: string;
  turnResult: StrategyTurnResult | null;
}): AgentRunEvidence {
  const { plan, signal, documentToolkit, skillToolkit, egressGuard, turnResult } = args;
  return {
    examineeInput: turnResult?.examineeInput ?? null,
    selectedOptionIds: turnResult?.selectedOptionIds ?? null,
    steps: turnResult?.steps ?? null,
    runs: turnResult?.runs ?? [],
    toolCalls: turnResult?.toolCalls ?? [],
    inputs: turnResult?.inputs ?? [],
    skillInvocations: skillToolkit?.invocations() ?? [],
    pendingArtifacts: documentToolkit?.pendingArtifacts() ?? [],
    toolScreeningVerdicts: args.toolScreeningVerdicts,
    screeningUsage: plan.screeningUsage,
    egressCallEvidence: egressGuard?.callEvidence() ?? [],
    egressGuardVerdicts: egressGuard?.verdicts() ?? [],
    egressClassifierUsage: (egressGuard?.usage() ?? []).map((entry) =>
      screeningUsageEntry({
        modelId: entry.modelId,
        tokens: entry.tokens,
        durationMs: entry.durationMs,
        providerReported: entry.providerReported ?? null,
      }),
    ),
    egressPriceMicroUsdPerCall: args.egressPriceMicroUsdPerCall,
    egressCostCurrency: args.egressCostCurrency,
    signal,
    interruptedAt: null,
    elapsedMs: 0,
  };
}

/**
 * Runs one Turn's Agent Under Test outside any transaction and returns the
 * outcome plus the evidence Turn commit records. A Stop during the call wins over
 * whatever the strategy threw; a strategy GUARDRAIL_BLOCKED refusal (for example
 * the Tool-step limit) becomes a blocked outcome; everything else propagates.
 */
export async function runAgentTurn(request: AgentRunRequest): Promise<AgentRunOutcome> {
  const { plan, options, now } = request;
  const { clock, agentRunner, conversationRunner } = resolveOptions(options);
  const {
    organizationId,
    sessionId,
    question,
    material,
    session,
    turns,
    input,
    history,
    timeSpentMs,
    turnInputPlan,
    strategy,
  } = plan;
  const db = getDb();
  const {
    documentToolkit,
    skillToolkit,
    offeredTools,
    executeTool,
    toolScreeningVerdicts,
    egressGuard,
    egressPriceMicroUsdPerCall,
    egressCostCurrency,
  } = plan.agentTools;

  // Prior Turns' file inputs (Files In / Images In, ADR-0031) live only in the
  // recorded Turn evidence; the provider is stateless, so rebuild each earlier
  // attachment/forwarded Material into the chat history or the Agent would lose
  // sight of it after the Turn that carried it.
  let historyInputContents: Map<number, ProviderMessageContent> | undefined;
  if (question.type === "conversation") {
    const historyTurnsWithInputs = history.filter((turn) => decodeTurnInputs(turn.inputsJson).length > 0);
    if (historyTurnsWithInputs.length > 0) {
      const sessionArtifacts = (await listArtifacts(db, organizationId, sessionId)).map(artifactRowToSnapshot);
      const storage = options.objectStorage ?? getObjectStorage();
      const inContextImageAssetIds = new Set(
        inAgentContextImageMaterials(question.materials, question.materialAssets).map(({ asset }) => asset.id),
      );
      historyInputContents = new Map();
      for (const turn of historyTurnsWithInputs) {
        const recorded = await resolveRecordedTurnInputs({
          question,
          artifacts: sessionArtifacts,
          inputs: decodeTurnInputs(turn.inputsJson),
          storage,
          extraction: options.extraction,
          excludeQuestionAssetIds: inContextImageAssetIds,
        });
        historyInputContents.set(turn.id, turnUserMessageContent(turn.examineeInput ?? "", recorded));
      }
    }
  }

  // In-Agent-context image Materials (ticket #44): the provider is stateless, so
  // every Turn rebuilds their native parts from the Session's pinned configuration.
  // An image this Turn forwards is sent once as a Turn input, not again as content.
  const forwardedImageAssetIds = new Set(
    (turnInputPlan?.inputs ?? [])
      .filter((entry) => entry.kind === "image" && entry.questionAssetId !== null)
      .map((entry) => entry.questionAssetId as number),
  );
  const materialImages =
    question.type === "conversation"
      ? await loadMaterialImages(
          question.materials,
          question.materialAssets,
          options.objectStorage ?? getObjectStorage(),
          forwardedImageAssetIds,
        )
      : [];
  // The catalog gate refuses at save/Ready/start, but a pinned Session whose
  // catalog entry stopped declaring vision must not post image bytes either:
  // re-check at the request boundary, exactly like the Images In Turn inputs.
  if (materialImages.length > 0 && !modelDeclaresVision(material)) {
    throw new SessionEngineError(
      "VISION_UNSUPPORTED",
      "Image Materials in the Agent context require a vision-capable Model; the Harness Profile's Model does not declare vision.",
    );
  }

  // Agent Under Test execution happens OUTSIDE the transaction: provider calls
  // can take seconds and must never hold a row lock or a transaction open.

  // The examinee's Stop control cancels this run through the in-process registry
  // (#108): the controller's signal reaches the provider adapter, which surfaces a
  // `cancelled` error instead of a reply.
  const activeRun = registerActiveTurnRun(sessionId, plan.clientRequestId);
  const signal = activeRun.controller.signal;

  let turnResult: StrategyTurnResult | null = null;
  let failure: unknown = null;
  try {
    turnResult = await strategy.handleUserTurn({
      question,
      material,
      session,
      turns,
      activePath: history,
      input,
      now,
      timeSpentMs,
      agentRunner,
      conversationRunner,
      signal,
      ...(offeredTools.length > 0
        ? {
            tools: offeredTools,
            executeTool: executeTool!,
            maxSteps: material?.harness.limits.maxSteps,
          }
        : {}),
      ...(turnInputPlan ? { turnInputs: turnInputPlan } : {}),
      ...(historyInputContents ? { historyInputContents } : {}),
      materialImages,
    });
  } catch (error) {
    failure = error;
  } finally {
    finishActiveTurnRun(activeRun);
  }

  const evidence = collectEvidence({
    plan,
    signal,
    documentToolkit,
    skillToolkit,
    toolScreeningVerdicts,
    egressGuard,
    egressPriceMicroUsdPerCall,
    egressCostCurrency,
    turnResult,
  });

  if (failure !== null) {
    // A Stop wins over whatever the strategy threw: record the interrupted attempt
    // (with any spend already made) and leave the Session active and resumable.
    if (signal.aborted) {
      const interruptedAt = clock();
      const elapsedMs = Math.max(0, new Date(interruptedAt).getTime() - new Date(now).getTime());
      evidence.interruptedAt = interruptedAt;
      evidence.elapsedMs = elapsedMs;
      return {
        kind: "interrupted",
        error: new SessionEngineError(
          "TURN_INTERRUPTED",
          "You stopped this reply. It was not counted as a Turn.",
          { clientRequestId: plan.clientRequestId },
        ),
        evidence,
      };
    }
    // A strategy-side GUARDRAIL_BLOCKED (the Tool-step limit) is a refusal the
    // Turn commit records and returns; any other failure propagates.
    if (failure instanceof SessionEngineError && failure.code === "GUARDRAIL_BLOCKED") {
      return { kind: "blocked", error: failure, evidence };
    }
    throw failure;
  }

  return { kind: "completed", evidence };
}
