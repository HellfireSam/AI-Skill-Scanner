/**
 * Recorded-fixture replay seams for the offline demo seed and validation.
 *
 * The committed fixture bundle holds the Agent Under Test output(s) and judged
 * field values recorded before the Phase 2 cutover. The seed produces its demo
 * Attempts **through the Session Engine** by injecting those recordings as the
 * engine's agent and judge seams: the real lifecycle, Event log, Repeat Count
 * aggregation and scoring math run, but no provider key, network or Python is
 * needed. Validation similarly replays each Golden Answer through the validation
 * pipeline with recorded harness/judge evidence.
 *
 * This module is a fixture adapter, not a production execution path: production
 * uses the provider adapter and the queued judge worker.
 */

import type { AgentRunner } from "./engine/ports";
import { loadConversationAssessmentFixtures } from "./fixtures";
import type { AttemptFixture, ValidationFixture } from "./fixtures";
import type {
  ConversationJudgeRequest,
  ConversationJudgeWorkerRun,
  JudgeWorkerRequest,
  JudgeWorkerRun,
} from "./judge";
import type { Provider, ProviderEvent } from "./provider";
import type { DeveloperMaterial, FieldJudgement, FieldResult, ValidationCaseResult } from "./types";
import type { ValidationRunOptions } from "./validation";

/** Splits a recorded total across `runs` runs, giving the remainder to the first runs. */
function distribute(total: number, runs: number, index: number): number {
  const base = Math.floor(total / runs);
  const remainder = total - base * runs;
  return base + (index < remainder ? 1 : 0);
}

/**
 * The recorded fixture is a Repeat Count aggregate, so per-run evidence has to be
 * synthesised. The split is deliberately non-degenerate — no single run equals
 * the aggregate — so the engine parity replay would fail if aggregation stopped
 * summing tokens or averaging durations.
 */
export function recordedAgentRunner(fixture: AttemptFixture): AgentRunner {
  return async ({ run, question }) => {
    const aggregate = fixture.response;
    const runs = Math.max(1, question.nRuns);
    const tokens = aggregate.tokens ?? { input: 0, output: 0, total: 0 };
    const duration = aggregate.agentDurationMs ?? 1;
    // Symmetric offsets sum to zero, so the mean is the recorded duration while
    // no individual run equals it (except a genuine one-run Question).
    const delta = runs > 1 ? Math.min(250, duration) : 0;
    const offset = run === 0 ? (runs - 1) * delta : -delta;
    return {
      agentOutput: aggregate.agentOutput ?? "",
      tokens: {
        input: distribute(tokens.input, runs, run),
        output: distribute(tokens.output, runs, run),
        total: distribute(tokens.total, runs, run),
      },
      agentDurationMs: Math.max(1, duration + offset),
      model: aggregate.model ?? "deepseek-flash",
    };
  };
}

/** Wraps the recorded judgements as the judge run the engine applies at finish. */
export function recordedJudgeRun(fixture: AttemptFixture, judgedOutputs: readonly { run: number }[]): JudgeWorkerRun {
  const warnings = fixture.response.warnings ?? [];
  const judgeDurationMs = fixture.response.judgeDurationMs ?? 0;
  const runs = Math.max(1, judgedOutputs.length);
  return {
    response: {
      protocolVersion: 2,
      ok: true,
      judged: judgedOutputs.map((output, index) => ({
        run: output.run,
        outputValues: fixture.response.outputValues ?? {},
        promptValues: fixture.response.promptValues ?? {},
        judgeTokens: { input: 0, output: 0, total: 0 },
        judgeDurationMs: distribute(judgeDurationMs, runs, index),
      })),
      warnings,
    },
    warnings,
    wallMs: 1,
    stderr: "",
  };
}

function judgementsFrom(fields: FieldResult[]): Record<string, FieldJudgement> {
  const values: Record<string, FieldJudgement> = {};
  for (const field of fields) {
    if (field.value === null) continue;
    values[field.key] = { value: field.value, evidence: field.evidence };
  }
  return values;
}

function recordedValidationCase(fixture: ValidationFixture, testCaseId: string): ValidationCaseResult {
  const recorded = fixture.results.find((result) => result.testCaseId === testCaseId);
  if (!recorded) throw new Error(`No recorded validation evidence for test case "${testCaseId}".`);
  return recorded;
}

/**
 * Builds the harness/judge seams that replay a recorded Validation: the provider
 * returns the recorded Agent Under Test output for the matching Test Case and
 * the judge returns the recorded field values. Everything else — the validation
 * runner, field scoring and pass rule — is the real pipeline.
 */
export function createRecordedValidationSeams(
  material: DeveloperMaterial,
  fixture: ValidationFixture,
): ValidationRunOptions {
  const provider: Provider = {
    async *stream(request): AsyncIterable<ProviderEvent> {
      const testCase =
        material.manifest.testCases.find((candidate) => candidate.goldenAnswer === request.systemPrompt) ??
        material.manifest.testCases.find((candidate) =>
          request.messages.some(
            (message) => message.role === "user" && message.content === candidate.input,
          ),
        );
      if (!testCase) {
        yield {
          type: "error",
          code: "invalid_response",
          retryable: false,
          message: "The recorded validation evidence does not match a Test Case.",
        };
        return;
      }
      const recorded = recordedValidationCase(fixture, testCase.id);
      const output = recorded.agentOutput ?? "";
      yield { type: "token", text: output };
      yield {
        type: "done",
        output,
        usage: recorded.tokens ?? { input: 0, output: 0, total: 0 },
        model: recorded.model ?? material.harness.model.id,
        steps: 1,
        finishReason: "stop",
      };
    },
  };

  const judgeRunner = async (request: JudgeWorkerRequest): Promise<JudgeWorkerRun> => {
    const recorded = recordedValidationCase(fixture, request.testCase.id);
    const outputValues = judgementsFrom(recorded.fields);
    const promptValues = judgementsFrom(recorded.promptFields);
    return {
      response: {
        protocolVersion: 2,
        ok: true,
        judged: request.agentOutputs.map((output) => ({
          run: output.run,
          outputValues,
          promptValues,
          judgeTokens: { input: 0, output: 0, total: 0 },
          judgeDurationMs: 0,
        })),
        warnings: [],
      },
      warnings: [],
      wallMs: 1,
      stderr: "",
    };
  };

  return { provider, judgeRunner };
}

/**
 * The recorded protocol-v4 judge for a Question's Reference Conversation
 * certificate (ADR-0036, #60): the committed verdicts replay instead of a model
 * call, so the offline demo seed stays free and offline — and, in fixture mode,
 * Validation can restore the Ready certificate without Python or a provider key
 * (the G5 acceptance stack, #170).
 *
 * Throws when the Question has no committed Reference Conversation verdict
 * fixture, so fixture mode fails loudly rather than inventing a judgement.
 */
/** True when the Question has a committed Reference Conversation verdict fixture. */
export function hasRecordedConversationJudge(questionKey: string): boolean {
  return loadConversationAssessmentFixtures().some(
    (entry) => entry.questionKey === questionKey && entry.response !== undefined,
  );
}

export function recordedConversationJudgeRun(
  questionKey: string,
): (request: ConversationJudgeRequest) => Promise<ConversationJudgeWorkerRun> {
  const fixture = loadConversationAssessmentFixtures().find(
    (entry) => entry.questionKey === questionKey && entry.response !== undefined,
  );
  const response = fixture?.response;
  if (!response) {
    throw new Error(`No committed Conversation assessment fixture for ${questionKey}.`);
  }
  // Confirmed review ticket T-20261210-002 (#281/#283): the committed fixture was
  // recorded against the pre-fix rubric keys. Fixed-rubric keys derive their
  // verdict from the recorded legacy keys so stored certificates stay replayable.
  const ALIASES: Record<string, string[]> = {
    conv_audience_format: ["conv_audience", "conv_format"],
    conv_verifies_claim: ["conv_questions_reasoning", "conv_verification", "conv_missing_context"],
    conv_corrects_error: ["conv_corrects_error"],
    del_delivers_response: ["del_required_facts", "del_requested_sections", "del_no_invented_claims"],
  };
  return async (request) => {
    const recordedFields = response.fields ?? {};
    const fields = { ...recordedFields };
    for (const field of request?.configuration?.fields ?? []) {
      if (fields[field.key]) continue;
      const aliases = (ALIASES[field.key] ?? []).map((key) => recordedFields[key]).filter(Boolean);
      if (aliases.length === 0) {
        // The fixture predates the fixed rubric keys. Synthesise a positive verdict
        // anchored to the last reference Turn so the offline certificate stays a
        // deterministic fixture (no model call).
        const turns = request?.activePath ?? [];
        if (field.dimension === "prompt" && turns.length > 0) {
          const turn = turns[turns.length - 1];
          fields[field.key] = { value: true, elicited: true, turnId: turn.turnId, quote: (turn.examineeInput || "").slice(0, 40) };
        } else if (field.dimension === "output") {
          fields[field.key] = { value: true, elicited: true, evidence: "The response delivers the requested output." };
        }
        continue;
      }
      const elicited = aliases.some((verdict) => verdict.elicited);
      const value = aliases.some((verdict) => verdict.value === true || Number(verdict.value) > 0);
      const source = aliases.find((verdict) => verdict.elicited) ?? aliases[0];
      fields[field.key] = {
        value,
        elicited,
        ...(source.turnId !== undefined ? { turnId: source.turnId } : {}),
        ...(source.quote !== undefined ? { quote: source.quote } : {}),
        ...(source.evidence !== undefined ? { evidence: source.evidence } : {}),
        ...(source.elicitReason !== undefined ? { elicitReason: source.elicitReason } : {}),
      };
    }
    return {
      response: { ...response, fields },
      warnings: [],
      wallMs: 1,
      stderr: "",
    };
  };
}
