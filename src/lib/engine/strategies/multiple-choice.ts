/** Multiple Choice Selection: synchronous, deterministic answer-key scoring. */

import { scoreMultipleChoice } from "../multiple-choice-scoring";
import { decodeSelectedOptionIds } from "../attempts";
import { SessionEngineError } from "../types";
import type { QuestionStrategy } from "./types";

export const multipleChoiceStrategy: QuestionStrategy = {
  type: "multiple_choice",
  maxTurns() {
    return 1;
  },
  async start() {
    // Multiple Choice has no Agent Under Test and no Harness Profile.
    return { harnessVersion: null, modelId: null };
  },
  async handleUserTurn({ question, input }) {
    const raw = input.selectedOptionIds;
    if (!Array.isArray(raw)) {
      throw new SessionEngineError("INVALID_INPUT", "selectedOptionIds is required.");
    }
    // An empty selection is a legitimate recorded answer (for example a timer
    // auto-submit): it scores zero through the legacy negative-marking rule,
    // exactly as the legacy evaluate path did.
    const selected = [...new Set(raw)];
    if (!selected.every((id) => Number.isInteger(id))) {
      throw new SessionEngineError("INVALID_INPUT", "Answer option ids must be integers.");
    }
    const known = new Set(question.options.map((option) => option.id));
    if (!selected.every((id) => known.has(id))) {
      throw new SessionEngineError("INVALID_INPUT", "The selection contains an option that is not part of this Question.");
    }
    return { examineeInput: null, selectedOptionIds: selected };
  },
  async finalize({ question, session, turns, now }) {
    const turn = turns[0];
    if (!turn) throw new SessionEngineError("INVALID_INPUT", "Submit an answer before finishing.");
    const selected = decodeSelectedOptionIds(turn.selectedOptions);
    const base = scoreMultipleChoice(question, selected, turn.timeSpentMs ?? 0);
    // The legacy scorer hard-coded `preview: true`; the Session origin is the
    // real discriminator now (ADR-0014).
    return { kind: "scored", result: { ...base, preview: session.origin === "preview", evaluatedAt: now } };
  },
};
