/** Ordering: synchronous, deterministic exact-order answer-key scoring (#402). */

import { scoreOrdering } from "../ordering-scoring";
import { decodeSelectedOptionIds } from "../attempts";
import { SessionEngineError } from "../types";
import type { QuestionStrategy } from "./types";

export const orderingStrategy: QuestionStrategy = {
  type: "ordering",
  async start() {
    // Ordering has no Agent Under Test and no Harness Profile.
    return { harnessVersion: null, modelId: null };
  },
  async handleUserTurn({ question, input }) {
    const raw = input.selectedOptionIds;
    if (!Array.isArray(raw)) {
      throw new SessionEngineError("INVALID_INPUT", "selectedOptionIds is required.");
    }
    if (!raw.every((id) => typeof id === "number" && Number.isInteger(id))) {
      throw new SessionEngineError("INVALID_INPUT", "Ordering item ids must be integers.");
    }
    // An empty submission is a legitimate recorded answer (for example a timer
    // auto-submit): it is stored as the empty arrangement and scores 0.
    if (raw.length === 0) return { examineeInput: null, selectedOptionIds: [] };
    const known = new Set(question.options.map((option) => option.id));
    if (raw.some((id) => !known.has(id))) {
      throw new SessionEngineError(
        "INVALID_INPUT",
        "The arrangement contains an item that is not part of this Question.",
      );
    }
    if (new Set(raw).size !== raw.length) {
      throw new SessionEngineError("INVALID_INPUT", "The arrangement contains a duplicate item.");
    }
    if (raw.length !== question.options.length) {
      throw new SessionEngineError(
        "INVALID_INPUT",
        "The arrangement must include every item exactly once.",
      );
    }
    // The stored answer channel carries the ordered arrangement, never a set.
    return { examineeInput: null, selectedOptionIds: [...raw] };
  },
  async finalize({ question, session, turns, now }) {
    const turn = turns[0];
    if (!turn) throw new SessionEngineError("INVALID_INPUT", "Submit an answer before finishing.");
    const submitted = decodeSelectedOptionIds(turn.selectedOptions);
    const base = scoreOrdering(question, submitted, turn.timeSpentMs ?? 0);
    return { kind: "scored", result: { ...base, preview: session.origin === "preview", evaluatedAt: now } };
  },
};
