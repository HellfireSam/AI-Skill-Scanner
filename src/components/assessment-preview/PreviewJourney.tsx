"use client";

import Link from "next/link";
import type { ExamineeMaterialItem } from "@/lib/examinee-view";
import type { QuestionType } from "@/lib/types";
import { PreviewConversationRunner } from "./PreviewConversationRunner";
import { PreviewSingleTurnRunner } from "./PreviewSingleTurnRunner";
import styles from "./PreviewJourney.module.css";

/**
 * The admin Assessment preview journey shell (#346, T-20261214-007).
 *
 * It walks the Assessment version's Questions in order through the Examinee
 * View runners (Multiple choice, Single prompt, Conversation) in a Preview
 * context: one persistent word-only shell line (`Preview Run — no Attempt
 * recorded`), the Assessment time limit shown for reference (never enforced),
 * and explicit Next question / Finish preview actions. No Attempt clock, no
 * Attempt shell, no per-Question report redirect.
 */
export interface PreviewJourneyQuestion {
  key: string;
  title: string;
  type: QuestionType;
  statement: string;
  desiredAnswer: string;
  timeLimitSeconds: number;
  options: { id: number; label: string; text: string }[];
}

export interface PreviewJourneyProps {
  assessmentName: string;
  sourceLabel: string;
  question: PreviewJourneyQuestion;
  materialItems: ExamineeMaterialItem[];
  multiSelect: boolean;
  questionNumber: number;
  questionTotal: number;
  timeLimitLabel: string;
  nextQuestionHref: string | null;
  reportHref: string;
  builderHref: string;
  listHref: string;
  /** Why employees are still gated (Not Ready), word for word; null when Ready. */
  notReadyReason: string | null;
}

export function PreviewJourney({
  assessmentName,
  sourceLabel,
  question,
  materialItems,
  multiSelect,
  questionNumber,
  questionTotal,
  timeLimitLabel,
  nextQuestionHref,
  reportHref,
  builderHref,
  listHref,
  notReadyReason,
}: PreviewJourneyProps) {
  return (
    <div className={styles.journey}>
      <div
        className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline bg-band px-4 py-2 text-[12px] text-muted"
        data-preview-shell
        aria-label="Assessment preview"
      >
        <Link href={listHref} className="btn btn-secondary btn-sm">
          Exit preview
        </Link>
        <span className="micro faint">Assessment</span>
        <span className="font-bold text-ink">{assessmentName}</span>
        <span className="faint">{sourceLabel}</span>
        <span>
          Question {questionNumber} of {questionTotal}
        </span>
        <span title="Shown for reference; the Attempt clock is not enforced.">
          Time limit {timeLimitLabel} · shown for reference, not enforced
        </span>
        <span data-preview-disclosure>
          <b>Preview Run</b> — no Attempt recorded
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Link href={builderHref} className="btn btn-secondary btn-sm">
            Open builder
          </Link>
          {nextQuestionHref === null ? (
            <Link href={reportHref} className="btn btn-primary btn-sm">
              Finish preview
            </Link>
          ) : (
            <Link href={nextQuestionHref} className="btn btn-primary btn-sm">
              Next question →
            </Link>
          )}
        </span>
      </div>
      {notReadyReason === null ? null : (
        <div
          className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline bg-band px-4 py-2 text-[12px] text-muted"
          role="status"
        >
          <span className="micro faint">Preview Run</span>
          <span>
            {notReadyReason} The preview still runs because the material is valid; employees cannot
            start this Question until it is Ready.
          </span>
        </div>
      )}
      <div className={styles.host}>
        {question.type === "conversation" ? (
          <PreviewConversationRunner
            key={question.key}
            question={{
              key: question.key,
              title: question.title,
              statement: question.statement,
              desiredAnswer: question.desiredAnswer,
              timeLimitSeconds: question.timeLimitSeconds,
            }}
            materialItems={materialItems}
            preview
            previewWarning={notReadyReason}
            backHref={builderHref}
            backLabel="Builder"
            exitHref={builderHref}
          />
        ) : (
          <PreviewSingleTurnRunner
            key={question.key}
            question={{
              key: question.key,
              title: question.title,
              type: question.type,
              statement: question.statement,
              desiredAnswer: question.desiredAnswer,
              timeLimitSeconds: question.timeLimitSeconds,
              options: question.options,
            }}
            materialItems={materialItems}
            multiSelect={multiSelect}
            backHref={builderHref}
            backLabel="Builder"
          />
        )}
      </div>
    </div>
  );
}
