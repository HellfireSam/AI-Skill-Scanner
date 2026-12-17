/**
 * The Assessment report **presentation context** (#358).
 *
 * The Report body renders one Assessment report model for every surface. What
 * differs between the employee's Assessment report and the Assessment report in
 * preview mode is presentation only: the subject wording (Attempt versus
 * Preview Run), the copy of the two pending-state cards, the preview's
 * learner-label caveat, the context-sensitive note wording and the actions the
 * cards offer. Page frames build this context and pass it to the Report body;
 * the body never guesses which surface it is rendering.
 *
 * The report computation stays read-only: it supplies the Attempt's model with
 * its Attempt note wording. The preview context supplies its own Preview Run
 * note wording directly — notes come from the model or the presentation context,
 * never from rewriting a model string.
 */

import type { ReactNode } from "react";
import {
  INCOMPLETE_COPY,
  SCORING_COPY,
  coursesEmptyNote,
  coursesEmptyTitle,
  feedbackCoverageNote,
  feedbackEmptyNote,
  gapsEmptyNote,
  strengthsEmptyNote,
  type AssessmentReportModel,
  type AssessmentReportNotes,
  type AssessmentReportSubject,
  type PendingPanelCopy,
} from "@/lib/employee-assessment-report";

export type { AssessmentReportSubject };

export interface ReportPresentation {
  /** The subject the report describes; names the result card and score plate. */
  subject: AssessmentReportSubject;
  /** Pending-panel copy for the scoring state. */
  scoringCopy: PendingPanelCopy;
  /** Pending-panel copy for the incomplete state. */
  incompleteCopy: PendingPanelCopy;
  /** Actions rendered in the scoring panel (the page frame owns the links). */
  scoringActions: ReactNode;
  /** Actions rendered in the incomplete panel. */
  incompleteActions: ReactNode;
  /** A preview-only caveat under a learner label; the employee report omits it. */
  learnerLabelCaveat?: string | null;
  /** Context note wording for this surface; omitted keys keep the model's notes. */
  notes?: Partial<AssessmentReportNotes>;
}

/** The employee **Assessment report** context: the Attempt report and its actions. */
export function attemptReportPresentation(args: {
  scoringActions: ReactNode;
  incompleteActions: ReactNode;
}): ReportPresentation {
  return {
    subject: "Attempt",
    scoringCopy: SCORING_COPY,
    incompleteCopy: INCOMPLETE_COPY,
    scoringActions: args.scoringActions,
    incompleteActions: args.incompleteActions,
  };
}

/** "Scoring in progress" for an admin **Preview Run**: no attempt, no Final Score. */
export const PREVIEW_SCORING_COPY: PendingPanelCopy = {
  pill: "Scoring in progress",
  title: "The preview report is nearly ready",
  copy: "One or more Questions are still being scored. No figure is shown until the judge result lands.",
  rowLabel: "Questions scored",
  doneLabel: "Scored",
  waitLabel: "Still scoring",
  ringSuffix: "scored",
  help: "Refresh this preview report after the judge result lands.",
};

/** "Preview not finished": an admin **Preview Run** still has an unfinished Question. */
export const PREVIEW_INCOMPLETE_COPY: PendingPanelCopy = {
  pill: "Preview not finished",
  title: "Preview not finished",
  copy: "Finish every Question in this Assessment preview to see the result, learner label and feedback.",
  rowLabel: "Questions finished",
  doneLabel: "Finished",
  waitLabel: "Not finished",
  ringSuffix: "finished",
  help: "Continue this preview at the next unfinished Question.",
};

const PREVIEW_LEARNER_LABEL_CAVEAT =
  "This is the preview's own result. It is not an Attempt and does not change any employee's figure.";

function plural(count: number, singular: string): string {
  return count === 1 ? singular : `${singular}s`;
}

/**
 * The Preview Run wording for the context-sensitive notes the model phrases for
 * an Attempt. A note the model suppressed stays suppressed; every other note is
 * either the model's own context-neutral copy or Preview Run wording supplied
 * here, never a rewritten model string.
 */
function previewReportNotes(report: AssessmentReportModel): Partial<AssessmentReportNotes> {
  // In a completed report, Questions without a scored Session are exactly the
  // Questions the model's zero note counted as unscored zeros.
  const unscoredZeros = Math.max(0, report.questionsTotal - report.questionsScored);
  // An answer-key-only Attempt is Multiple choice only, Ordering only or a mix of
  // the two (#403/#404).
  const answerKeyOnly =
    report.composition.total > 0 &&
    report.composition.multipleChoice + report.composition.ordering === report.composition.total;
  return {
    zero:
      report.notes.zero === null
        ? null
        : `Includes ${unscoredZeros} ${plural(unscoredZeros, "Question")} that counted as 0 in this Preview Run's result. The Session keeps its own state (No score / Assessment failed / Scoring in progress); the result simply includes the 0.`,
    feedbackCoverage:
      report.notes.feedbackCoverage === null
        ? null
        : feedbackCoverageNote(
            report.coverage,
            "Preview Run",
            report.composition.multipleChoice + report.composition.ordering,
          ),
    feedbackEmpty:
      report.notes.feedbackEmpty === null ? null : feedbackEmptyNote("Preview Run", answerKeyOnly),
    strengthsEmpty:
      report.notes.strengthsEmpty === null
        ? null
        : strengthsEmptyNote("Preview Run", report.coverage.complete),
    gapsEmpty:
      report.notes.gapsEmpty === null
        ? null
        : gapsEmptyNote("Preview Run", report.coverage.complete),
    coursesEmpty:
      report.notes.coursesEmpty === null ? null : coursesEmptyTitle("Preview Run"),
    coursesEmptyNote:
      report.notes.coursesEmptyNote === null
        ? null
        : coursesEmptyNote("Preview Run", report.gaps.length > 0),
  };
}

/** The **Assessment report in preview mode** context: Preview Run wording and actions. */
export function previewReportPresentation(args: {
  report: AssessmentReportModel;
  scoringActions: ReactNode;
  incompleteActions: ReactNode;
}): ReportPresentation {
  return {
    subject: "Preview Run",
    scoringCopy: PREVIEW_SCORING_COPY,
    incompleteCopy: PREVIEW_INCOMPLETE_COPY,
    scoringActions: args.scoringActions,
    incompleteActions: args.incompleteActions,
    learnerLabelCaveat: PREVIEW_LEARNER_LABEL_CAVEAT,
    notes: previewReportNotes(args.report),
  };
}
