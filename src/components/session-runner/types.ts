/**
 * The shared Session runner's React interface types (#353).
 *
 * The four take pages normalise their stored Question into one
 * `SessionRunnerQuestion` and pass it with a serializable `SessionDelivery`;
 * the runner owns every delivery and presentation decision after that.
 */

import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import { orderingPresentationItems } from "@/lib/ordering";
import type { SessionDelivery } from "@/lib/session-runner";
import type { AllowCopySettings, QuestionType } from "@/lib/types";

/** The take surface's context facts above the workspace. */
export interface ContextBanner {
  /** What the facts are about: Assessment, Question, Preview… */
  label: string;
  /** The facts in reading order; each renders as its own part, never one sentence. */
  parts: string[];
}

/** The Question facts both Session surfaces take. */
export interface SessionRunnerQuestion {
  key: string;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  /**
   * Answer options for Multiple choice, or the **scrambled** Ordering items the
   * examinee arranges; empty for Conversation and Single prompt. An Ordering item
   * keeps only its id, text and scrambled position label — never the answer-key
   * order (#402).
   */
  options: { id: number; label: string; text: string }[];
  /** The three Allow copying settings the Examinee View enforces (#389). */
  allowCopy: AllowCopySettings;
}

/**
 * Normalises a stored Question into the tight shape the Session runner takes.
 * An Ordering Question's stored options are its answer key, so its take payload
 * is the stable server-side scramble — the key never reaches the browser before
 * submission (#402).
 */
export function toSessionRunnerQuestion(question: SessionRunnerQuestion): SessionRunnerQuestion {
  return {
    key: question.key,
    title: question.title,
    type: question.type,
    statement: question.statement,
    desiredAnswer: question.desiredAnswer,
    timeLimitSeconds: question.timeLimitSeconds,
    options:
      question.type === "ordering"
        ? orderingPresentationItems(question.key, question.options)
        : question.options.map((option) => ({
            id: option.id,
            label: option.label,
            text: option.text,
          })),
    allowCopy: { ...question.allowCopy },
  };
}

/** The props every take mount passes to the shared Session runner. */
export interface SessionRunnerProps {
  question: SessionRunnerQuestion;
  materialItems: ExamineeMaterialItem[];
  multiSelect: boolean;
  /** The serializable delivery the page mounted. */
  delivery: SessionDelivery;
  /** Optional facts line above the workspace; the Attempt band and preview shell carry their own. */
  contextBanner?: ContextBanner | null;
}
