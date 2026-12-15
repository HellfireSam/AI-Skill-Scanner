/**
 * Turn commit (#354).
 *
 * Prepares and records the Turn write plan through the Session commit kernel:
 * a completed Turn (Turn row, Artifacts, usage rows, Events, projections), a
 * pre-call or post-call refusal, or an interrupted attempt. It decides replay,
 * the active-leaf conflict, the post-call guardrail chain and the token/output
 * caps from the locked Session, hands the plan to the kernel as the single
 * writer, and never creates a Session record (`attempts` row) or enqueues a judge
 * job — those belong to Session finish.
 */

import {
  addUsageTotals,
  computeCostSnapshot,
  computeEgressCostSnapshot,
  ZERO_USAGE_TOTALS,
  type UsageTotals,
} from "../cost";
import type { EgressCallRecord } from "../egress/types";
import {
  agentOutputAdvisory,
  screeningVerdictPayload,
  type EgressCallEvidence,
  type ScreeningVerdict,
} from "../screening";
import {
  activePathTurns,
  totalSessionTokens,
} from "./conversation";
import {
  guardrailChainFor,
  firstBlockingVerdict,
  outputCapVerdict,
  runGuardrailChain,
  sessionTokenOverflowVerdict,
  sessionTokenWarning,
} from "./guardrails";
import {
  runSessionCommit,
  type EventInput,
  type RefusalWritePlan,
  type SessionCommitDecision,
  type TurnInsertInput,
  type UsageRowWrite,
} from "./session-commit";
import {
  findInterruptedAttemptEventByClientRequestId,
  findRefusedAttemptEventByClientRequestId,
} from "./event-store";
import {
  resolveOptions,
  screeningUsageEvents,
  uniqueViolation,
  usageRows,
  type CostedUsageEntry,
} from "./runtime";
import type { EngineOptions } from "./ports";
import type { AgentRunEvidence, AgentRunOutcome } from "./agent-run";
import type { TurnPlan } from "./turn-intake";
import {
  SessionEngineError,
  type TurnSnapshot,
} from "./types";

/** One pre-call refusal recorded through the kernel's one refusal path. */
export interface TurnRefusalRecord {
  organizationId: number;
  sessionId: number;
  now: string;
  /** A pre-flight/main refusal throws on an inactive Session; screening/Tool-block skips. */
  inactive: "throw" | "skip";
  clientRequestId: string | null;
  usage: UsageRowWrite[];
  events: EventInput[];
  refused: { input: string; clientRequestId: string | null; verdicts: Array<Record<string, unknown>> };
}

/** One interruption recorded through the kernel's one interruption path. */
interface TurnInterruptionRecord {
  organizationId: number;
  sessionId: number;
  now: string;
  inactive: "throw" | "skip";
  clientRequestId: string | null;
  usage: UsageRowWrite[];
  interrupted: { input: string; clientRequestId: string | null; elapsedMs: number };
  createdAt: string;
}

export interface CommitTurnRequest {
  plan: TurnPlan;
  outcome: AgentRunOutcome;
  now: string;
  options: EngineOptions;
}

export type TurnCommitResult =
  | { kind: "committed" }
  | { kind: "replayed" }
  | { kind: "blocked"; error: SessionEngineError }
  | { kind: "interrupted"; error: SessionEngineError };

/** Records a pre-call refusal (pre-flight or screening) through the kernel. */
export async function recordTurnRefusal(record: TurnRefusalRecord): Promise<void> {
  await runSessionCommit<void>({
    organizationId: record.organizationId,
    sessionId: record.sessionId,
    now: record.now,
    inactive: record.inactive === "throw" ? "throw" : "skip",
    prepare: async (locked) => {
      if (
        record.clientRequestId &&
        (await findRefusedAttemptEventByClientRequestId(
          locked.tx,
          record.organizationId,
          record.sessionId,
          record.clientRequestId,
        ))
      ) {
        return { kind: "skip", result: undefined };
      }
      const plan: RefusalWritePlan = {
        kind: "refusal",
        usage: record.usage,
        events: record.events,
        refused: record.refused,
        createdAt: record.now,
      };
      return { kind: "write", plan, result: undefined };
    },
  });
}

/** Records an interruption (strategy-side Stop) through the kernel. */
async function recordTurnInterruption(record: TurnInterruptionRecord): Promise<void> {
  await runSessionCommit<void>({
    organizationId: record.organizationId,
    sessionId: record.sessionId,
    now: record.now,
    inactive: record.inactive === "throw" ? "throw" : "skip",
    prepare: async (locked) => {
      if (
        record.clientRequestId &&
        (await findInterruptedAttemptEventByClientRequestId(
          locked.tx,
          record.organizationId,
          record.sessionId,
          record.clientRequestId,
        ))
      ) {
        return { kind: "skip", result: undefined };
      }
      return {
        kind: "write",
        result: undefined,
        plan: {
          kind: "interruption",
          usage: record.usage,
          interrupted: record.interrupted,
          createdAt: record.createdAt,
        },
      };
    },
  });
}

type EgressUsageEntry = CostedUsageEntry & {
  activity: "egress";
  call: EgressCallRecord;
  verdicts: ScreeningVerdict[];
};

/** Builds the immutable egress usage rows for one Turn's external calls (#54). */
function egressUsageRows(
  evidence: readonly EgressCallEvidence[],
  priceMicroUsdPerCall: number,
  currency: string,
): EgressUsageEntry[] {
  return evidence.map((entry) => ({
    activity: "egress" as const,
    modelId: entry.call.provider,
    tokens: { input: 0, output: 0, total: 0 },
    durationMs: entry.call.latencyMs,
    cost: computeEgressCostSnapshot(priceMicroUsdPerCall, currency),
    call: entry.call,
    verdicts: entry.verdicts,
  }));
}

/** The `egress_call` Events for one Turn's (or refused attempt's) external calls. */
function egressCallEvents(
  entries: readonly EgressUsageEntry[],
  turnId: number | null,
): EventInput[] {
  return entries.map((entry) => ({
    kind: "egress_call" as const,
    payload: { turnId, ...entry.call, verdicts: egressVerdictSummary(entry.verdicts) },
  }));
}

/** The serialisable verdict summary stored on each `egress_call` Event. */
function egressVerdictSummary(
  verdicts: readonly ScreeningVerdict[],
): Array<Record<string, unknown>> {
  return verdicts.map((verdict) => ({
    rule: verdict.rule,
    outcome: verdict.outcome,
    layer: verdict.layer,
    source: { id: verdict.sourceId, label: verdict.sourceLabel },
    confidence: verdict.confidence,
    ...(verdict.unavailable ? { unavailable: true } : {}),
  }));
}

function toUsageRows(
  plan: TurnPlan,
  entries: readonly CostedUsageEntry[],
  args: { turnId: number | null; createdAt: string },
): UsageRowWrite[] {
  return usageRows(
    {
      organizationId: plan.organizationId,
      sessionId: plan.sessionId,
      questionId: plan.question.id,
      employeeId: plan.session.employeeId ?? null,
      turnId: args.turnId,
      createdAt: args.createdAt,
    },
    entries,
  );
}

interface TurnEvidenceUsage {
  agentUsage: CostedUsageEntry[];
  screeningUsage: CostedUsageEntry[];
  egressUsage: ReturnType<typeof egressUsageRows>;
  turnUsage: UsageTotals;
}

/** Prices the Agent, screening and egress entries for one outcome (ADR-0034). */
function evidenceUsage(plan: TurnPlan, evidence: AgentRunEvidence): TurnEvidenceUsage {
  const egressUsage = egressUsageRows(
    evidence.egressCallEvidence,
    evidence.egressPriceMicroUsdPerCall,
    evidence.egressCostCurrency,
  );
  const agentUsage: CostedUsageEntry[] = evidence.runs.map((run) => ({
    activity: "agent" as const,
    modelId: run.model,
    tokens: run.tokens,
    durationMs: run.agentDurationMs,
    cost: computeCostSnapshot({
      modelId: plan.material?.harness.model.id ?? run.model,
      tokens: run.tokens,
      providerReported: run.providerCost ?? null,
    }),
  }));
  // The relevance and untrusted-content classifiers are model calls, so their
  // tokens are attributed to the screening activity exactly like the Turn
  // screening classifier (ADR-0033/ADR-0034).
  const screeningUsage: CostedUsageEntry[] = [
    ...evidence.screeningUsage,
    ...evidence.egressClassifierUsage,
  ];
  let turnUsage: UsageTotals = { ...ZERO_USAGE_TOTALS };
  for (const entry of [...agentUsage, ...screeningUsage, ...egressUsage]) {
    turnUsage = addUsageTotals(turnUsage, entry.tokens, entry.cost);
  }
  return { agentUsage, screeningUsage, egressUsage, turnUsage };
}

/**
 * Commits the Agent run's outcome: records a strategy-side refusal or
 * interruption through the kernel, or runs the main Turn commit transaction
 * (dedupe, post-call Stop, guardrails/caps, active-leaf conflict, normal write).
 */
export async function commitTurn(request: CommitTurnRequest): Promise<TurnCommitResult> {
  const { plan, outcome, now, options } = request;
  const { clock } = resolveOptions(options);
  const evidence = outcome.evidence;
  const { agentUsage, screeningUsage, egressUsage, turnUsage } = evidenceUsage(plan, evidence);

  if (outcome.kind === "interrupted") {
    const interruptedAt = evidence.interruptedAt ?? clock();
    const elapsedMs = evidence.elapsedMs;
    await recordTurnInterruption({
      organizationId: plan.organizationId,
      sessionId: plan.sessionId,
      now,
      inactive: "skip",
      clientRequestId: plan.clientRequestId,
      usage: toUsageRows(plan, [...screeningUsage, ...agentUsage, ...egressUsage], {
        turnId: null,
        createdAt: interruptedAt,
      }),
      interrupted: {
        input: plan.input.examineeInput ?? "",
        clientRequestId: plan.clientRequestId,
        elapsedMs,
      },
      createdAt: interruptedAt,
    });
    return { kind: "interrupted", error: outcome.error };
  }

  if (outcome.kind === "blocked") {
    const error = outcome.error;
    const rule = typeof error.details.rule === "string" ? error.details.rule : "guardrail";
    await recordTurnRefusal({
      organizationId: plan.organizationId,
      sessionId: plan.sessionId,
      now,
      inactive: "skip",
      clientRequestId: plan.clientRequestId,
      usage: toUsageRows(plan, [...screeningUsage, ...agentUsage, ...egressUsage], {
        turnId: null,
        createdAt: now,
      }),
      events: [
        { kind: "guardrail_verdict", payload: { rule, outcome: "block", reason: error.message } },
        ...evidence.toolScreeningVerdicts.map((verdict) => ({
          kind: "guardrail_verdict" as const,
          payload: screeningVerdictPayload(verdict),
        })),
        ...evidence.egressGuardVerdicts.map((verdict) => ({
          kind: "guardrail_verdict" as const,
          payload: screeningVerdictPayload(verdict),
        })),
        ...egressCallEvents(egressUsage, null),
      ],
      refused: {
        input: plan.input.examineeInput ?? "",
        clientRequestId: plan.clientRequestId,
        verdicts: [{ rule, outcome: "block", reason: error.message }],
      },
    });
    return { kind: "blocked", error };
  }

  // Completed Agent run: the main Turn commit transaction.
  const runs = evidence.runs;
  const outputCapBlock =
    plan.question.type === "conversation" && plan.material && runs[0]
      ? outputCapVerdict(plan.material.harness.limits.maxOutputChars, runs[0].agentOutput)
      : null;

  try {
    const committed = await runSessionCommit<TurnCommitResult>({
      organizationId: plan.organizationId,
      sessionId: plan.sessionId,
      now,
      inactive: "throw",
      prepare: async (locked) => {
        const currentSession = locked.session;
        const currentTurns = locked.turns;
        if (
          plan.clientRequestId &&
          currentTurns.some((turn) => turn.clientRequestId === plan.clientRequestId)
        ) {
          return { kind: "skip", result: { kind: "replayed" } };
        }

        // A Stop can land after the provider finished but before this transaction
        // commits. The attempt is then interrupted, never stored as a success:
        // record the spend that really happened and keep the Session resumable.
        if (evidence.signal.aborted) {
          const interruptedAt = clock();
          const elapsedMs = Math.max(0, new Date(interruptedAt).getTime() - new Date(now).getTime());
          const error = new SessionEngineError(
            "TURN_INTERRUPTED",
            "You stopped this reply. It was not counted as a Turn.",
            { clientRequestId: plan.clientRequestId },
          );
          const decision: SessionCommitDecision<TurnCommitResult> = {
            kind: "write",
            result: { kind: "interrupted", error },
            plan: {
              kind: "interruption",
              usage: toUsageRows(plan, [...screeningUsage, ...agentUsage, ...egressUsage], {
                turnId: null,
                createdAt: interruptedAt,
              }),
              interrupted: {
                input: plan.input.examineeInput ?? "",
                clientRequestId: plan.clientRequestId,
                elapsedMs,
              },
              createdAt: interruptedAt,
            },
          };
          return decision;
        }

        const verdicts = runGuardrailChain(guardrailChainFor(plan.question), {
          question: plan.question,
          session: currentSession,
          turns: currentTurns,
          input: plan.input,
        });
        if (outputCapBlock?.outcome === "block") verdicts.push(outputCapBlock);
        // The one Session token limit applies to the whole Session, so a model call
        // that would carry it past the limit is refused; its usage is still
        // recorded below so cost never vanishes (ADR-0043).
        if (
          plan.question.type === "conversation" &&
          currentSession.tokenBudget !== null &&
          currentSession.tokenBudget > 0
        ) {
          const usedBefore = totalSessionTokens(currentTurns).total;
          const usedAfter = usedBefore + turnUsage.tokensTotal;
          if (usedAfter > currentSession.tokenBudget) {
            verdicts.push(sessionTokenOverflowVerdict(currentSession.tokenBudget, usedAfter));
          }
        }
        const verdictEvents: EventInput[] = verdicts.map((verdict) => ({
          kind: "guardrail_verdict",
          payload: { rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason },
        }));
        // A branch request names its parent explicitly; an append must hang under
        // the active leaf as it is *now*. If another request recorded a Turn while
        // this one was generating, the model context is stale: reject instead of
        // silently creating a branch, and let the client resend against the new leaf.
        if (plan.branch === null) {
          const currentActiveLeaf = activePathTurns(currentTurns).at(-1)?.id ?? null;
          if (currentActiveLeaf !== plan.parentTurnId) {
            throw new SessionEngineError(
              "TURN_CONFLICT",
              "Another Turn was recorded while this one was being generated; send this Turn again.",
            );
          }
        }

        const blocking = firstBlockingVerdict(verdicts);
        if (blocking) {
          const blockedError = new SessionEngineError("GUARDRAIL_BLOCKED", blocking.reason, {
            rule: blocking.rule,
          });
          // A concurrent retry with the same client request id already recorded
          // this refusal: skip the duplicate append but still tell the caller why
          // (#112).
          if (
            plan.clientRequestId &&
            (await findRefusedAttemptEventByClientRequestId(
              locked.tx,
              plan.organizationId,
              plan.sessionId,
              plan.clientRequestId,
            ))
          ) {
            return { kind: "skip", result: { kind: "blocked", error: blockedError } };
          }
          // The Tool loop may already have made external calls before a post-call
          // cap refused the Turn: their evidence and cost must not vanish
          // (ADR-0037 decision 8, ADR-0008). They are recorded against the Session
          // because no Turn row exists for a blocked Turn.
          const refusalPlan: RefusalWritePlan = {
            kind: "refusal",
            usage: toUsageRows(plan, [...agentUsage, ...screeningUsage, ...egressUsage], {
              turnId: null,
              createdAt: now,
            }),
            events: [
              ...verdictEvents,
              ...evidence.egressGuardVerdicts.map((verdict) => ({
                kind: "guardrail_verdict" as const,
                payload: screeningVerdictPayload(verdict),
              })),
              ...egressCallEvents(egressUsage, null),
            ],
            refused: {
              input: plan.input.examineeInput ?? "",
              clientRequestId: plan.clientRequestId,
              verdicts: verdicts
                .filter((verdict) => verdict.outcome === "block")
                .map((verdict) => ({ rule: verdict.rule, outcome: verdict.outcome, reason: verdict.reason })),
            },
            createdAt: now,
          };
          const decision: SessionCommitDecision<TurnCommitResult> = {
            kind: "write",
            result: { kind: "blocked", error: blockedError },
            plan: refusalPlan,
          };
          return decision;
        }

        // Materialise the generated Artifacts once: the same Tool arguments can
        // produce identical bytes, and content addressing keeps one Artifact.
        const pendingArtifacts: AgentRunEvidence["pendingArtifacts"] = [];
        const generatedContentHashes = new Set<string>();
        for (const pending of evidence.pendingArtifacts) {
          if (generatedContentHashes.has(pending.contentHash)) continue;
          generatedContentHashes.add(pending.contentHash);
          pendingArtifacts.push(pending);
        }
        const firstRun = runs[0];
        const turn: TurnInsertInput = {
          organizationId: plan.organizationId,
          sessionId: plan.sessionId,
          parentTurnId: plan.parentTurnId,
          seq: currentTurns.length,
          examineeInput: evidence.examineeInput,
          selectedOptions: evidence.selectedOptionIds ? JSON.stringify(evidence.selectedOptionIds) : null,
          status: "complete",
          timeSpentMs: plan.timeSpentMs,
          runsJson: runs.length > 0 ? JSON.stringify(runs) : null,
          aggregatedJson: null,
          agentOutput: firstRun?.agentOutput ?? null,
          tokensJson: firstRun ? JSON.stringify(firstRun.tokens) : null,
          agentDurationMs: firstRun?.agentDurationMs ?? null,
          modelId: firstRun?.model ?? null,
          judgeDurationMs: null,
          warningsJson: null,
          toolsJson: evidence.toolCalls.length > 0 ? JSON.stringify(evidence.toolCalls) : null,
          skillsJson: evidence.skillInvocations.length > 0 ? JSON.stringify(evidence.skillInvocations) : null,
          inputsJson: evidence.inputs.length > 0 ? JSON.stringify(evidence.inputs) : null,
          steps: evidence.steps,
          tokensTotal: turnUsage.tokensTotal,
          costAmount: turnUsage.costAmount,
          costCurrency: turnUsage.costCurrency,
          clientRequestId: plan.clientRequestId,
          createdAt: now,
          completedAt: now,
        };
        const agentOutputVerdict =
          plan.question.type === "conversation" && runs[0] ? agentOutputAdvisory(runs[0].agentOutput) : null;
        const screeningEvents = [
          ...(plan.screeningRun?.verdicts ?? []),
          ...evidence.toolScreeningVerdicts,
          ...evidence.egressGuardVerdicts,
          ...(agentOutputVerdict !== null ? [agentOutputVerdict] : []),
        ].map((verdict) => ({
          kind: "guardrail_verdict" as const,
          payload: screeningVerdictPayload(verdict),
        }));
        const screeningUsageEventBatch = screeningUsageEvents(screeningUsage);

        const decision: SessionCommitDecision<TurnCommitResult> = {
          kind: "write",
          result: { kind: "committed" },
          plan: {
            kind: "turn",
            turn,
            linkInputArtifacts: plan.turnInputPlan?.artifacts ?? [],
            generatedArtifacts: pendingArtifacts,
            usage: (turnId) =>
              toUsageRows(plan, [...agentUsage, ...screeningUsage, ...egressUsage], {
                turnId,
                createdAt: now,
              }),
            buildEvents: ({ turn: turnSnapshot, inputArtifacts, generatedArtifacts }) => {
              const skillEvents = evidence.skillInvocations.map((invocation) => ({
                kind: "skill_invoked" as const,
                payload: {
                  turnId: turnSnapshot.id,
                  skill: invocation.skill,
                  skillVersion: invocation.skillVersion,
                  skillHash: invocation.skillHash,
                  tool: invocation.tool,
                  callId: invocation.callId,
                  arguments: invocation.arguments,
                  ok: invocation.ok,
                  result: invocation.result,
                  error: invocation.error,
                },
              }));
              const toolEvents = evidence.toolCalls.flatMap((call) => [
                {
                  kind: "tool_call" as const,
                  payload: {
                    turnId: turnSnapshot.id,
                    call: { id: call.id ?? null, name: call.name, arguments: call.arguments ?? "" },
                  },
                },
                {
                  kind: "tool_result" as const,
                  payload: {
                    turnId: turnSnapshot.id,
                    call: {
                      id: call.id ?? null,
                      name: call.name,
                      ok: call.ok ?? true,
                      result: call.result ?? null,
                      error: call.error ?? null,
                    },
                  },
                },
              ]);
              const runEvents = runs.flatMap((run, index) => [
                {
                  kind: "model_request" as const,
                  payload: {
                    run: run.run,
                    model: run.model,
                    promptSource:
                      plan.question.type === "conversation" ? "harness_system_prompt" : "examinee_prompt",
                    harnessVersion: currentSession.harnessVersion,
                  },
                },
                {
                  kind: "model_response" as const,
                  payload: { run: run.run, agentOutput: run.agentOutput, model: run.model },
                },
                {
                  kind: "usage" as const,
                  payload: {
                    run: run.run,
                    tokens: run.tokens,
                    agentDurationMs: run.agentDurationMs,
                    activity: "agent",
                    model: run.model,
                    cost: {
                      amount: agentUsage[index]?.cost.amount ?? 0,
                      currency: agentUsage[index]?.cost.currency ?? "USD",
                      source: agentUsage[index]?.cost.source ?? "pricing",
                    },
                  },
                },
              ]);
              const artifactEvents = generatedArtifacts.map((artifact, index) => ({
                kind: "artifact_created" as const,
                payload: {
                  artifact,
                  turnId: turnSnapshot.id,
                  toolCallId: pendingArtifacts[index]?.toolCallId ?? null,
                  toolName: pendingArtifacts[index]?.toolName ?? "",
                },
              }));
              const branchEvents =
                plan.branch === null
                  ? []
                  : [
                      {
                        kind: "branch_created" as const,
                        payload: {
                          turn: turnSnapshot,
                          reason: plan.branch.reason,
                          displacedTurnId: plan.branch.displacedTurnId,
                          activePathTurnIds: activePathTurns([...currentTurns, turnSnapshot]).map(
                            (entry) => entry.id,
                          ),
                        },
                      },
                    ];
              // A Turn can push the Session across the 80% warning threshold; record
              // it so the surface can show the budget message before the hard cap
              // blocks.
              const afterTurns: TurnSnapshot[] = [...currentTurns, turnSnapshot];
              const tokenBudget = currentSession.tokenBudget ?? 0;
              const usedAfter = totalSessionTokens(afterTurns).total;
              const tokenWarning = sessionTokenWarning(usedAfter, tokenBudget);
              const budgetWarning = tokenWarning
                ? [
                    {
                      kind: "guardrail_verdict" as const,
                      payload: {
                        rule: tokenWarning.rule,
                        outcome: tokenWarning.outcome,
                        reason: tokenWarning.reason,
                      },
                    },
                  ]
                : [];
              return [
                ...verdictEvents,
                ...screeningEvents,
                ...screeningUsageEventBatch,
                ...branchEvents,
                {
                  kind: "user_prompt",
                  payload: {
                    turn: turnSnapshot,
                    ...(inputArtifacts.length > 0 ? { inputArtifacts } : {}),
                  },
                },
                ...runEvents,
                ...toolEvents,
                ...skillEvents,
                ...egressCallEvents(egressUsage, turnSnapshot.id),
                ...artifactEvents,
                ...budgetWarning,
              ];
            },
            createdAt: now,
          },
        };
        return decision;
      },
    });
    if (committed.kind === "skipped") return { kind: "replayed" };
    return committed.result;
  } catch (error) {
    // Two concurrent retries with the same client request id: the loser returns
    // the Session the winner recorded instead of surfacing a unique violation.
    if (plan.clientRequestId && uniqueViolation(error)) return { kind: "replayed" };
    throw error;
  }
}
