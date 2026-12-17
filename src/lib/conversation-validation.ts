/**
 * Conversation Ready: replay the configured Reference Conversation through the
 * Harness Profile and check its declared expectations.
 *
 * The replay is deliberately about behaviour within limits, never exact model
 * output: it drives each scripted Turn through the same Agent Under Test call the
 * Conversation strategy makes and enforces the Harness Profile's one Session token
 * limit and output cap. There is no Turn cap (ADR-0043).
 *
 * Validation mirrors the live path (#145): the judged deliverable is the replay's
 * own **confirmed final response**, composed from its Active Path by the same one
 * composition a finished Session uses (`composeConversationSubmission`) — the final
 * Agent reply plus every Agent-generated Artifact on the path — with the generated
 * documents extracted so the judge reads their content. There is no authored
 * reference submission. The settled outcome is stored as a Validation certificate
 * with the config hash, material hash, Harness Profile version and model string, so
 * any change to those returns the Question to Not Ready (ADR-0004, ADR-0011).
 */

import type { ConversationAgentRunner } from "./engine/ports";
import { composeConversationSubmission, type ComposableArtifact, type ComposableTurn } from "./engine/submission";
import type { SubmissionSnapshot } from "./engine/types";
import { createLocalExtractionPort } from "./extraction";
import { getObjectStorage } from "./storage";
import { findCatalogModel, resolveProviderCatalog } from "./provider/catalog";
import type { ProviderContentPart } from "./provider/types";
import { InMemoryObjectStorage } from "./storage/memory";
import { createDocumentToolkit } from "./tools/create-document";
import type { DocumentToolkit } from "./tools/create-document";
import { buildConversationFieldResults } from "./engine/conversation-scoring";
import { isFixedConversationRubric } from "./conversation-fixed-rubrics";
import { planReferenceTurnAttachments } from "./reference-attachments-replay";
import { turnUserMessageContent } from "./engine/turn-inputs";
import type { ObjectStorage } from "./storage/types";
import type { ConversationMessage } from "./provider/types";
import type { ValidationReplayInputEvidence } from "./types";
import {
  buildConversationJudgeRequest,
  conversationFieldSpecs,
  prepareConversationJudgePayload,
  runConversationJudgeWorker,
  unelicitedFields,
  validateConversationJudgeResponse,
  type ConversationJudgeRequest,
  type ConversationJudgeWorkerRun,
} from "./judge";
import { CONVERSATION_ASSESSMENT_CASE_ID } from "./types";
import { referenceScoreOf, tokenEfficiencyTarget } from "./scoring";
import { resolveTokenGoals } from "./session-limits";
import { conversationJudgeIdentity } from "./question-configuration";
import { buildValidationDimensionRollup } from "./validation-report";
import { resolveValidationEffectiveWeights } from "./validation-resolve";
import type {
  ConversationJudgeIdentity,
  DeveloperMaterial,
  QuestionRecord,
  SettledValidationResult,
  ValidationCaseResult,
  ValidationEffectiveWeights,
  ValidationReplayTurn,
} from "./types";

export class ConversationValidationError extends Error {}

/**
 * One Artifact the replay generated on its Active Path: the composition's structural
 * shape (id, kind, producing Turn) plus the document identity and extracted text the
 * protocol-v4 judge payload needs. One shape, used by the composition and the payload.
 */
interface ReplayArtifact extends ComposableArtifact {
  filename: string;
  mimeType: string;
  extractedText: string | null;
}

export interface ConversationReplayOptions {
  /** The Agent Under Test seam; production uses the provider, the seed a recorded seam. */
  conversationRunner: ConversationAgentRunner;
  /**
   * In-Agent-context image Materials as native parts (ticket #44). The live
   * validation replay sends the same disclosed images a real Session would; a
   * recorded seam ignores them.
   */
  materialImages?: ProviderContentPart[];
  /**
   * The protocol v4 judge seam (ADR-0036, #60). Production spawns the judge-only
   * Python worker; the seed and tests inject a recorded seam so no provider key,
   * network or token spend is needed.
   */
  conversationJudgeRunner?: (request: ConversationJudgeRequest) => Promise<ConversationJudgeWorkerRun>;
  /** Object storage for reference-only attachment bytes; defaults to the process adapter. */
  objectStorage?: ObjectStorage;
  /** The Organization scoping the owning-Assessment weight lookup (#428). */
  organizationId?: number | null;
  /** The already-resolved effective weights; absent means resolve at replay time (#428). */
  effectiveWeights?: ValidationEffectiveWeights | null;
  /** The replay-time resolution timestamp; defaults to now. */
  resolvedAt?: string;
}

/**
 * The Files Out toolkit for the Validation replay: present only when the pinned
 * Question enables Files Out and the selected catalog Model declares tools, so a
 * files-out Question is validated against the same Tool surface a live Turn
 * offers. Bytes live in memory for the duration of the replay. The local
 * extraction port reads the generated document, so the deliverable the replay
 * produced is judged from its extracted text — exactly as a live Attempt's
 * generated Artifacts are (#145).
 */
function buildReplayToolkit(question: QuestionRecord, material: DeveloperMaterial): DocumentToolkit | null {
  if (question.type !== "conversation" || !question.capabilities.filesOut) return null;
  const model = findCatalogModel(resolveProviderCatalog(), material.harness.model.id);
  if (!model?.capabilities.tools) return null;
  // Replay-local ids: the storage key only needs to be unique within the
  // ephemeral in-memory store, and no Artifact row is written.
  return createDocumentToolkit({
    organizationId: 0,
    questionId: question.id,
    sessionId: 0,
    storage: new InMemoryObjectStorage(),
    extraction: createLocalExtractionPort(),
  });
}

/**
 * Replays the Golden Script and returns the settled Validation outcome. It does
 * not touch the database; the caller stores the certificate.
 */
export async function evaluateConversationGoldenScript(
  question: QuestionRecord,
  material: DeveloperMaterial,
  options: ConversationReplayOptions,
): Promise<SettledValidationResult> {
  const script = material.goldenScript;
  if (!script) throw new ConversationValidationError("The material has no Golden Script.");
  const limits = material.harness.limits;
  const expectations = script.expectations;
  // The replay input snapshotted into every stored case result (ticket #118): the
  // ordered Reference Conversation inputs. The deliverable is not snapshotted as a
  // declared value (#145); it is the replayed Active Path's own final reply, which
  // the turn cases and the stored replay log already record.
  const replayInput = {
    turns: script.turns.map((turn) => turn.input),
  };
  const results: ValidationCaseResult[] = [];
  const messages: ConversationMessage[] = [];
  // #428: resolve the owning Assessment's current dimension weights at replay
  // time unless the caller already resolved them for this certificate.
  const resolvedAt = options.resolvedAt ?? new Date().toISOString();
  const effectiveWeights =
    options.effectiveWeights !== undefined
      ? options.effectiveWeights
      : await resolveValidationEffectiveWeights({
          question,
          organizationId: options.organizationId,
          resolvedAt,
        });

  // Files Out: the replay offers the same built-in document Tool a live Turn
  // offers, so the certificate proves the Agent can produce the file deliverable
  // (ADR-0032). Generated bytes stay in an ephemeral in-memory store: Validation
  // records the Artifact names, never the bytes or an Artifact row.
  const toolkit: DocumentToolkit | null = buildReplayToolkit(question, material);
  const generatedArtifactNames: string[] = [];
  // The replay's Active Path, in the same structural shape a finished Session
  // composes from, so the one composition can build the judged Submission (#145).
  const replayActivePath: ComposableTurn[] = [];
  const replayArtifacts: ReplayArtifact[] = [];
  const usedToolNames = new Set<string>();

  let blockedReason: string | null = null;
  let totalTokens = 0;
  let reportedModel: string | null = null;

  for (const [index, turn] of script.turns.entries()) {
    if (blockedReason) break;
    const label = turn.label ?? `Turn ${index + 1}`;
    const generatedBefore = toolkit ? toolkit.pendingArtifacts().length : 0;
    let turnInputs: ValidationReplayInputEvidence[] = [];
    try {
      // Reference attachments (#391): build the same Turn-input plan an examinee
      // Turn builds (text blocks or native image parts) and freeze its evidence.
      const planned = await planReferenceTurnAttachments({
        question,
        turn,
        storage: options.objectStorage ?? getObjectStorage(),
      });
      turnInputs = planned.evidence;
      messages.push({
        role: "user",
        content: turnUserMessageContent(turn.input, planned.plan),
      });
      const run = await options.conversationRunner({
        question,
        material,
        messages: [...messages],
        turnIndex: index,
        // The one Session token limit bounds every model call; the replay's own
        // spend so far is passed so the harness derives the right internal cap.
        sessionTokenLimit: limits.maxSessionTokens,
        sessionTokensUsed: totalTokens,
        materialImages: options.materialImages,
        ...(toolkit
          ? { tools: [toolkit.tool], executeTool: toolkit.execute, maxSteps: limits.maxSteps }
          : {}),
      });
      reportedModel = run.model;
      totalTokens += run.tokens.total;
      let error: string | null = null;
      if (run.agentOutput.length > limits.maxOutputChars) {
        blockedReason = `Turn ${index + 1} returned ${run.agentOutput.length} characters, above the ${limits.maxOutputChars}-character output cap.`;
        error = blockedReason;
      } else if (totalTokens > limits.maxSessionTokens) {
        blockedReason = `The replay passed the ${limits.maxSessionTokens.toLocaleString()}-token Session token limit.`;
        error = blockedReason;
      }
      for (const call of run.toolCalls ?? []) usedToolNames.add(call.name);
      // The Artifacts this Turn's bounded Tool loop actually produced, with their
      // extracted text, so the composed deliverable is judged from the document the
      // replay generated rather than a filename (#145).
      const turnArtifacts = (toolkit ? toolkit.pendingArtifacts().slice(generatedBefore) : []).map(
        (artifact) => {
          const recorded: ReplayArtifact = {
            id: replayArtifacts.length + 1,
            kind: "generated",
            turnId: index + 1,
            filename: artifact.filename,
            mimeType: artifact.mimeType,
            extractedText: artifact.extractedText,
          };
          replayArtifacts.push(recorded);
          return recorded;
        },
      );
      generatedArtifactNames.push(...turnArtifacts.map((artifact) => artifact.filename));
      replayActivePath.push({ id: index + 1, agentOutput: run.agentOutput });
      messages.push({ role: "assistant", content: run.agentOutput });
      results.push({
        testCaseId: `turn-${index + 1}`,
        label,
        passed: error === null,
        replayInput: { ...replayInput, turns: replayInput.turns.slice(0, index + 1) },
        ...(turnInputs.length > 0 ? { inputs: turnInputs } : {}),
        agentOutput: run.agentOutput,
        fields: [],
        promptFields: [],
        tokens: run.tokens,
        model: run.model,
        error,
        ...(turnArtifacts.length > 0
          ? { artifacts: turnArtifacts.map((artifact) => artifact.filename) }
          : {}),
      });
    } catch (caught) {
      const error = `${label} failed: ${(caught as Error).message}`;
      replayActivePath.push({ id: index + 1, agentOutput: null });
      results.push({
        testCaseId: `turn-${index + 1}`,
        label,
        passed: false,
        replayInput: { ...replayInput, turns: replayInput.turns.slice(0, index + 1) },
        agentOutput: null,
        fields: [],
        promptFields: [],
        tokens: null,
        model: null,
        error,
      });
      blockedReason = error;
    }
  }

  // Declared Tool and Artifact expectations are checked against what the replay
  // actually did. A script that requires a document the Agent could not produce
  // fails with a clear reason instead of silently passing.
  if (!blockedReason && expectations.requiredToolCalls.length > 0) {
    const missing = expectations.requiredToolCalls.filter((name) => !usedToolNames.has(name));
    if (missing.length > 0) {
      const used = [...usedToolNames];
      blockedReason = `The Golden Script requires Tool call${missing.length === 1 ? "" : "s"} (${missing.join(", ")}); the replay made ${used.length > 0 ? used.join(", ") : "none"}.`;
    }
  }
  if (!blockedReason && expectations.requiredArtifacts.length > 0) {
    const produced = new Set(generatedArtifactNames.map((name) => name.toLowerCase()));
    const missing = expectations.requiredArtifacts.filter((name) => !produced.has(name.toLowerCase()));
    if (missing.length > 0) {
      blockedReason = `The Golden Script requires generated Artifact${missing.length === 1 ? "" : "s"} (${missing.join(", ")}); the replay produced ${generatedArtifactNames.length > 0 ? generatedArtifactNames.join(", ") : "none"}.`;
    }
  }
  if (!blockedReason && expectations.completeWithinLimits && results.length !== script.turns.length) {
    blockedReason = "The Golden Script did not complete within limits.";
  }
  if (!blockedReason && expectations.noGuardrailBlock && totalTokens > limits.maxSessionTokens) {
    blockedReason = "The Golden Script hit a guardrail block.";
  }

  // The judged deliverable is the replayed Conversation's own Active Path, composed
  // by the **same** function a finished Session uses (#145): the final Agent reply
  // as the text, plus every generated Artifact on the path. There is no authored
  // reference submission and no Submission-content gate; the replay mirrors live,
  // where finishing needs a Turn and nothing else.
  const composedSubmission = composeConversationSubmission({
    activePath: replayActivePath,
    artifacts: replayArtifacts,
    updatedAt: new Date().toISOString(),
  });

  // The execution certificate covers the instrument (ADR-0036, #60; #164): after
  // the replay completes, judge the replayed Active Path and its composed
  // deliverable with the same v4 path a live Attempt uses. Ready requires a
  // judgement for every field and **every configured field** to be elicited by
  // the reference; the Reference Score is recorded and drift-tracked, never gated
  // on.
  let assessmentPassed = true;
  let assessmentError: string | null = blockedReason;
  let judgeIdentity: ConversationJudgeIdentity | null = null;
  if (blockedReason === null && question.fields.length > 0) {
    const judged = await assessReferenceConversation(
      question,
      material,
      options,
      results,
      {
        submission: composedSubmission,
        artifacts: replayArtifacts,
      },
      effectiveWeights,
    );
    assessmentPassed = judged.passed;
    assessmentError = blockedReason ?? judged.error;
    judgeIdentity = judged.identity;
    results.push(judged.caseResult);
  } else if (blockedReason === null && question.fields.length === 0) {
    // A Question with no rubric fields keeps structural-validation-only behaviour.
    assessmentPassed = true;
    assessmentError = null;
  }

  const passed =
    blockedReason === null &&
    results.every((result) => result.passed) &&
    assessmentPassed;
  if (!passed && results.length === 0) {
    results.push({
      testCaseId: "golden-script",
      label: "Golden Script replay",
      passed: false,
      agentOutput: null,
      fields: [],
      promptFields: [],
      tokens: null,
      model: reportedModel,
      error: blockedReason ?? "The Golden Script replay failed.",
    });
  }
  return {
    passed,
    results,
    configHash: question.configHash,
    materialHash: material.materialHash,
    harnessVersion: material.harness.version,
    modelId: material.harness.model.id,
    configurationVersion: question.configurationVersion,
    harnessHash: material.harnessHash,
    error: blockedReason ?? (assessmentPassed ? null : assessmentError),
    expectations,
    effectiveWeights,
  };
}

/**
 * Judges the replayed Reference Conversation and returns the certificate's
 * assessment case result. The deliverable is the replayed Active Path's own
 * composed Submission (#145): the final Agent reply as the text plus the generated
 * Artifacts' extracted text as attachments. The Reference Score is recorded, never
 * a Ready threshold; the elicitation proof — every configured field elicited — is
 * the gate (ADR-0036, #164).
 */
async function assessReferenceConversation(
  question: QuestionRecord,
  material: DeveloperMaterial,
  options: ConversationReplayOptions,
  replayResults: ValidationCaseResult[],
  replay: {
    submission: SubmissionSnapshot | null;
    artifacts: readonly ReplayArtifact[];
  },
  effectiveWeights: ValidationEffectiveWeights | null,
): Promise<{
  passed: boolean;
  error: string | null;
  identity: ConversationJudgeIdentity | null;
  caseResult: ValidationCaseResult;
}> {
  const identity = { ...conversationJudgeIdentity(), passes: 1 };
  const base: ValidationCaseResult = {
    testCaseId: CONVERSATION_ASSESSMENT_CASE_ID,
    label: "Reference Conversation assessment",
    passed: false,
    agentOutput: null,
    fields: [],
    promptFields: [],
    tokens: null,
    model: null,
    error: null,
    referenceScore: null,
    judge: identity,
  };
  // The replay is linear: every scripted Turn is on the Active Path. The Turn ids
  // here are replay-local (1..N) and match the certificate's per-case Turn
  // results; they are not Session Turn ids, because Validation replays a reference
  // conversation rather than reading a stored Session.
  const replayTurns = replayResults
    .filter((result) => result.testCaseId.startsWith("turn-"))
    .map((result, index) => ({
      id: index + 1,
      examineeInput: material.goldenScript?.turns[index]?.input ?? "",
      agentOutput: result.agentOutput,
      tokensTotal: result.tokens?.total ?? 0,
      agentDurationMs: null,
    }));
  // The generated Artifacts the composed Submission attaches, with their extracted
  // text by replay-local Artifact id, so the judge reads the workbook's content
  // rather than the filename (#145; ADR-0040).
  const attachmentTexts: Record<number, string> = {};
  for (const artifact of replay.artifacts) {
    if (artifact.extractedText !== null && artifact.extractedText.trim() !== "") {
      attachmentTexts[artifact.id] = artifact.extractedText;
    }
  }
  const payload = prepareConversationJudgePayload({
    question,
    turns: replayTurns,
    activePathTurnIds: replayTurns.map((turn) => turn.id),
    submission: replay.submission
      ? { text: replay.submission.text, artifactIds: [...replay.submission.artifactIds] }
      : null,
    artifacts: replay.artifacts.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      turnId: artifact.turnId,
      filename: artifact.filename,
      mimeType: artifact.mimeType,
    })),
    attachmentTexts,
    startedAt: new Date().toISOString(),
    endedAt: new Date().toISOString(),
    timeSpentMs: 0,
    tokenBudget: material.harness.limits.maxSessionTokens,
    executionBudgetMs: material.manifest.executionBudgetMs,
  });
  if (!payload) {
    return {
      passed: false,
      error: "The Conversation instrument could not be assembled from the pinned configuration.",
      identity,
      caseResult: { ...base, error: "The Conversation instrument could not be assembled." },
    };
  }
  const request = buildConversationJudgeRequest({ ...payload, passes: 1 });
  let run: ConversationJudgeWorkerRun;
  try {
    const runner = options.conversationJudgeRunner ?? ((judgeRequest: ConversationJudgeRequest) => runConversationJudgeWorker(judgeRequest));
    run = await runner(request);
  } catch (error) {
    const message = `The Reference Conversation could not be judged: ${(error as Error).message}`;
    return {
      passed: false,
      error: message,
      identity,
      caseResult: { ...base, error: message },
    };
  }
  let verdicts: ReturnType<typeof validateConversationJudgeResponse>["verdicts"];
  try {
    verdicts = validateConversationJudgeResponse(request, run.response).verdicts;
  } catch (error) {
    const message = `The Reference Conversation judgement is invalid: ${(error as Error).message}`;
    return {
      passed: false,
      error: message,
      identity,
      caseResult: { ...base, error: message },
    };
  }
  // The five fixed Conversation rubrics always have an occasion in any
  // Conversation. An assessor that marks one "not elicited" has conflated an
  // unmet criterion with a missing occasion; the Reference Conversation scores
  // it 0 rather than failing Ready (ADR-0053 amendment). A genuinely missing
  // occasion on another configured field still fails the elicitation proof.
  const effectiveVerdicts = { ...verdicts };
  for (const field of question.fields) {
    const verdict = effectiveVerdicts[field.key];
    if (!verdict || verdict.elicited || !isFixedConversationRubric(field.key)) continue;
    const normalized = { ...verdict, elicited: true, value: false };
    delete normalized.elicitReason;
    effectiveVerdicts[field.key] = normalized;
  }
  const warnings: string[] = [...run.warnings];
  const fieldResults = buildConversationFieldResults(question, effectiveVerdicts, warnings);
  const missing = question.fields.filter((field) => effectiveVerdicts[field.key] === undefined);
  const unelicited = unelicitedFields(conversationFieldSpecs(question.fields), effectiveVerdicts);
  const agreements = fieldResults.prompt
    .concat(fieldResults.output)
    .filter((field) => field.agreement !== undefined);
  const identityWithModel: ConversationJudgeIdentity = {
    ...identity,
    model: run.response.judgeModel ?? null,
    passes: run.response.passes ?? request.passes,
    agreement:
      agreements.length === 0
        ? null
        : Math.round(
            (agreements.reduce((sum, field) => sum + (field.agreement ?? 0), 0) / agreements.length) * 100,
          ) / 100,
  };
  const referenceScore = referenceScoreOf(
    fieldResults.output,
    fieldResults.prompt,
    effectiveWeights?.weights ?? null,
  );
  // #129: store the interleaved replay and the dimension roll-up with the
  // certificate, so the replay-log dialog renders stored truth. The roll-up's
  // Token Efficiency measures the replay against the resolved Goal token usage
  // (ADR-0044), the same target a live Attempt is scored against; the Session
  // token limit still bounds the replay above. #428: both the Reference Score and
  // the roll-up use the owning Assessment's resolved dimension weights.
  const replayTokens = replayResults.reduce((sum, result) => sum + (result.tokens?.total ?? 0), 0);
  const tokenGoals = resolveTokenGoals(material.harness.limits);
  const rollup = buildValidationDimensionRollup({
    type: question.type,
    weights: effectiveWeights?.weights ?? question.dimensionWeights,
    fields: fieldResults.output,
    promptFields: fieldResults.prompt,
    tokens: { input: 0, output: 0, total: replayTokens },
    tokenBudget: tokenGoals.goalSessionTokens,
    tokenTarget: tokenEfficiencyTarget(tokenGoals),
  });
  const replayLog: ValidationReplayTurn[] = [];
  for (const [index, turn] of (material.goldenScript?.turns ?? []).entries()) {
    const turnResult = replayResults.find((result) => result.testCaseId === `turn-${index + 1}`);
    replayLog.push({
      role: "examinee",
      turn: index + 1,
      content: turn.input,
      ...(turnResult?.inputs !== undefined && turnResult.inputs.length > 0 ? { inputs: turnResult.inputs } : {}),
    });
    if (turnResult?.agentOutput) replayLog.push({ role: "agent", turn: index + 1, content: turnResult.agentOutput });
  }
  const missingLabels = missing.map((field) => `"${field.label}"`);
  const unelicitedLabels = unelicited.map((field) => `"${field.label}" (${field.key})`);
  const reasons: string[] = [];
  if (missingLabels.length > 0) {
    reasons.push(
      `No judgement returned for Conversation field${missingLabels.length === 1 ? "" : "s"} ${missingLabels.join(", ")}.`,
    );
  }
  if (unelicitedLabels.length > 0) {
    reasons.push(
      `The Reference Conversation does not elicit field${unelicitedLabels.length === 1 ? "" : "s"} ${unelicitedLabels.join(", ")}.`,
    );
  }
  const passed = reasons.length === 0;
  return {
    passed,
    error: passed ? null : reasons.join(" "),
    identity: identityWithModel,
    caseResult: {
      testCaseId: CONVERSATION_ASSESSMENT_CASE_ID,
      label: "Reference Conversation assessment",
      passed,
      // The certificate keeps the replayed Turn inputs and the composed deliverable
      // it judged (#145): the confirmed final reply is the Agent's output, and the
      // generated Artifacts are recorded on the per-Turn cases.
      replayInput: {
        turns: material.goldenScript?.turns.map((turn) => turn.input) ?? [],
      },
      replayTurns: replayLog,
      dimensionRollup: rollup.dimensions,
      weightedTotal: rollup.weightedTotal,
      agentOutput: replay.submission?.text ?? null,
      fields: fieldResults.output,
      promptFields: fieldResults.prompt,
      tokens: run.response.judgeTokens ?? null,
      model: run.response.judgeModel ?? null,
      error: passed ? null : reasons.join(" "),
      referenceScore,
      judge: identityWithModel,
    },
  };
}
