"use client";

import type { ReactNode } from "react";
import { ChatMarkdown } from "@/components/examinee/ChatMarkdown";
import { CopyGuard } from "@/components/examinee/CopyGuard";
import type { AllowCopySettings } from "@/lib/types";

/**
 * The simple single-column answer-key Session surface (#422).
 *
 * An answer-key Question (Multiple choice or Ordering) has no Agent Under Test,
 * no Materials and no workspace to split, so its whole response is one centred
 * card: the Question statement at the top and the options or ordering items
 * below. The surface renders no case-file rail, no Materials viewer and no
 * Expected output; the header's Brief and Materials controls are hidden by the
 * header itself. Note that the Attempt band, the session header and the
 * submit/exit dialogs stay outside this component, owned by the runner.
 */
export function AnswerKeySurface({
  statement,
  allowCopy,
  children,
}: {
  statement: string;
  allowCopy: AllowCopySettings;
  /** The response: option buttons or the Ordering grip list (and transient status). */
  children?: ReactNode;
}) {
  return (
    <div className="answer-key-surface" data-answer-key-surface>
      <div className="answer-key-card" data-answer-key-card>
        <section className="answer-key-statement" aria-label="Question statement" data-answer-key-statement>
          {allowCopy.problemStatement ? null : (
            <p className="micro muted" role="note">
              Copying the problem statement is turned off for this Assessment.
            </p>
          )}
          <CopyGuard allowed={allowCopy.problemStatement} label="Problem statement text">
            <ChatMarkdown>{statement}</ChatMarkdown>
          </CopyGuard>
        </section>
        <div
          className="answer-key-response"
          role="region"
          aria-label="Answer"
          data-answer-key-response
        >
          {children}
        </div>
      </div>
    </div>
  );
}
