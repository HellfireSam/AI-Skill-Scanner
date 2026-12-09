/**
 * Conversation judge payload assembly (ADR-0036, #57/#58).
 *
 * Builds the protocol v4 payload from the **pinned** configuration and the
 * frozen Session evidence: the Active Path with Turn ids, the **confirmed final
 * response** (the composed Submission) and its attachments' extracted text, the
 * branch counts and the computed evidence inputs. It is deliberately pure and takes
 * structural data so the engine, the validation replay and the committed fixtures
 * all assemble the same shape.
 *
 * What must never enter the payload: a displaced branch Turn as judged text, the
 * Reference Conversation, another examinee's data, or a live (unpinned) read of
 * the Question. The caller passes the pinned `question`, `turns` and
 * `activePathTurnIds`; this module only selects and renders.
 */

import { conversationFieldSpecs } from "./protocol-v4";
import { renderConversationTemplate } from "../conversation-template";
import { conversationTemplateValues } from "../material-items";
import type {
  ConversationJudgeAttachment,
  ConversationJudgeEvidence,
  ConversationJudgeMaterial,
  ConversationJudgeRequest,
  ConversationJudgeTurn,
} from "./protocol-v4";
import type { QuestionAssetRecord, QuestionRecord, TokenUsage } from "../types";
import { JUDGE_EXECUTION_TIMING_MS } from "../types";

export interface PinnedTurn {
  id: number;
  examineeInput: string | null;
  agentOutput: string | null;
  tokensTotal: number;
  agentDurationMs: number | null;
}

export interface PinnedArtifact {
  id: number;
  kind: string;
  turnId: number | null;
  filename: string;
  mimeType: string;
}

export interface PinnedSubmission {
  text: string;
  artifactIds: number[];
}

export interface BuildConversationJudgePayloadArgs {
  /** The Question resolved from the Session's **pinned** configuration version. */
  question: QuestionRecord;
  /** Every recorded Turn; the active path is selected by id, never by recency. */
  turns: PinnedTurn[];
  /** Root-to-active-leaf Turn ids, ordered. */
  activePathTurnIds: number[];
  submission: PinnedSubmission | null;
  artifacts: PinnedArtifact[];
  /** Extracted text of each Artifact (Submission attachments), by Artifact id. */
  attachmentTexts?: Readonly<Record<number, string>>;
  startedAt: string;
  endedAt: string;
  /** Client-measured writing time when recorded; else the wall clock is used. */
  timeSpentMs?: number | null;
  /** The Session's pinned Session token limit (Token Efficiency budget, ADR-0043). */
  tokenBudget?: number | null;
  /**
   * Operational timing fact for the judged evidence; Execution Time is retired
   * (ADR-0041), so this number is never scored.
   */
  executionBudgetMs?: number | null;
}

export type PreparedConversationJudgePayload = Omit<
  ConversationJudgeRequest,
  "protocolVersion" | "llm" | "passes"
>;

function materialTexts(
  question: QuestionRecord,
): ConversationJudgeMaterial[] {
  const assets = new Map(question.materialAssets.map((asset) => [asset.id, asset]));
  return question.configuration?.materials.map((item) => {
    const asset: QuestionAssetRecord | undefined =
      item.kind === "file" && typeof item.assetId === "number" ? assets.get(item.assetId) : undefined;
    let text = "";
    if (item.kind === "text") {
      text = item.text ?? "";
    } else if (asset) {
      text =
        asset.extractedText && asset.extractedText.trim() !== ""
          ? asset.extractedText
          : `[file "${asset.filename}" (${asset.mimeType}) — no extracted text]`;
    }
    return {
      id: item.id,
      kind: item.kind,
      title: item.title,
      text,
      deliveredToExaminee: item.disclosure.shownToExaminee,
      deliveredToAgent: item.disclosure.inAgentContext,
    };
  }) ?? [];
}

function attachmentLabel(artifact: PinnedArtifact): string {
  return `${artifact.filename} (${artifact.mimeType})`;
}

function submissionAttachments(
  submission: PinnedSubmission | null,
  artifacts: PinnedArtifact[],
  texts: Readonly<Record<number, string>>,
): ConversationJudgeAttachment[] {
  if (!submission) return [];
  const byId = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
  const attachments: ConversationJudgeAttachment[] = [];
  for (const artifactId of submission.artifactIds) {
    const artifact = byId.get(artifactId);
    if (!artifact) continue;
    const text = texts[artifactId] ?? "";
    attachments.push({
      artifactId: artifact.id,
      filename: attachmentLabel(artifact),
      mimeType: artifact.mimeType,
      text: text.trim() !== "" ? text : `[attachment "${attachmentLabel(artifact)}" — no extracted text]`,
    });
  }
  return attachments;
}

/**
 * Assembles the v4 payload (without the protocol version, judge connection or
 * pass count — the builder adds those). Returns null when the pinned
 * configuration has no Conversation rubric fields: such a Question keeps the
 * pilot's unscored evidence behaviour and must never enqueue a judge job.
 */
export function prepareConversationJudgePayload(
  args: BuildConversationJudgePayloadArgs,
): PreparedConversationJudgePayload | null {
  const { question } = args;
  if (question.type !== "conversation" || question.fields.length === 0) return null;
  if (!question.configuration) return null;

  const turnsById = new Map(args.turns.map((turn) => [turn.id, turn]));
  const activePath: ConversationJudgeTurn[] = [];
  for (const turnId of args.activePathTurnIds) {
    const turn = turnsById.get(turnId);
    if (!turn) continue;
    activePath.push({
      turnId: turn.id,
      examineeInput: turn.examineeInput ?? "",
      agentOutput: turn.agentOutput ?? "",
    });
  }
  if (activePath.length === 0) return null;

  const tokens = args.turns.reduce<TokenUsage>(
    (sum, turn) => ({ input: 0, output: 0, total: sum.total + (turn.tokensTotal ?? 0) }),
    { input: 0, output: 0, total: 0 },
  );
  const startedMs = new Date(args.startedAt).getTime();
  const endedMs = new Date(args.endedAt).getTime();
  const wallClockMs = Number.isFinite(startedMs) && Number.isFinite(endedMs) ? Math.max(0, endedMs - startedMs) : 0;
  const configuration = question.configuration;
  // Assessment criteria may reference Material-title identifiers (#216): resolve
  // them to the same titled value the system prompt substitution produces, from
  // the **pinned** configuration, so the assessor reads the material the author
  // pointed at. Criteria with no reference render byte-identically; an unknown or
  // outdated token is left untouched rather than fabricated.
  const templateValues = conversationTemplateValues(
    question.statement,
    configuration.materials,
    question.materialAssets,
  );
  const judgedFields = question.fields.map((field) => ({
    ...field,
    description: renderConversationTemplate(field.description, templateValues),
  }));
  const evidence: ConversationJudgeEvidence = {
    tokens,
    timeSpentMs: args.timeSpentMs ?? wallClockMs,
    timeLimitSeconds: question.timeLimitSeconds,
    agentDurationMs: args.turns.reduce((sum, turn) => sum + (turn.agentDurationMs ?? 0), 0),
    executionBudgetMs: args.executionBudgetMs ?? JUDGE_EXECUTION_TIMING_MS,
  };

  return {
    questionKey: question.key,
    configuration: {
      statement: question.statement,
      materials: materialTexts(question),
      capabilities: question.capabilities,
      limits: configuration.harness.limits,
      fields: conversationFieldSpecs(judgedFields),
    },
    activePath,
    submission: {
      text: args.submission?.text ?? "",
      attachments: submissionAttachments(args.submission, args.artifacts, args.attachmentTexts ?? {}),
    },
    branchCounts: {
      recordedTurns: args.turns.length,
      activePathTurns: activePath.length,
      displacedTurns: Math.max(0, args.turns.length - activePath.length),
    },
    evidence,
  };
}
