import { ChatMarkdown } from "@/components/examinee/ChatMarkdown";
import { ChevronRightIcon } from "@/components/icons";
import { PeerComparisonTrack } from "@/components/report/PeerComparisonTrack";
import { SectionHeading } from "@/components/ui";
import { formatScore } from "@/lib/format";
import type { PeerTrackView } from "@/lib/peer-comparison";
import { fieldScoringRule } from "@/lib/rubric-display";
import { NO_EVIDENCE_TEXT } from "@/lib/scoring";
import { explainField } from "@/lib/score-explanation";
import type { FieldDimension, FieldResult, QuestionType } from "@/lib/types";

/**
 * The Session report's redesigned field evidence (#180).
 *
 * The Scoring section reads as assessment commentary, not raw judge output. Each
 * Rubric Field is one collapsed row carrying its title, the judge's one-line
 * overview, the scoring rule immediately left of the percentage; expanding it
 * follows the approved order: **Instructions given to the assessor** (the stored
 * Assessment criteria and, when authored, the stored Question-specific guidance,
 * both as sanitised markdown in a nested disclosure, #418) →
 * **Scoring Criteria** (the judge's explanation for this answer) → the counted or
 * found evidence (a # / Item / Description table with verbatim quotes for count
 * fields; one description for Yes/No) → **Feedback** with the tip or the
 * full-marks no-action line, the field's peer track and one Related course line.
 *
 * The retried presentation — state labels, progress bars, measurement lines,
 * weight-in-dimension text and the full-marks sentence — is never rendered here.
 * A historical Attempt stored only its flat evidence, so a field without the
 * protocol-v4 commentary shows exactly that: no overview, criteria or tip is
 * invented, and the sections that did not exist are omitted. The Open-Ended
 * Prompt judge (protocol v2) still stores only the flat evidence note, so its
 * fields render the same stored-only body until that judge contract grows the
 * #176 commentary. Peer values are never invented either: a track renders only
 * for a stored score with a real sample from the #179 seam.
 *
 * The Related course line derives from the field's Behaviour classification
 * through the canonical taxonomy's course mapping (`classification-taxonomy.ts`,
 * #387/#388).
 */

/** The one subtitle both breakdowns share (#180). */
export const REPORT_BREAKDOWN_SUBTITLE = "Each rubric field scores the final output submitted by the employee";

/**
 * Which surface a breakdown serves. The Session report renders the report aids
 * (Feedback and peer comparisons); the Validation replay log renders the same
 * stored evidence presentation without them (#192).
 */
export type ReportFieldBreakdownVariant = "report" | "replay";

/** The line a field without any stored evidence note shows, so the section is never empty. */
const NO_EVIDENCE_LINE = "The judge recorded no evidence text for this field";

/** A stored commentary string, trimmed; absent and blank are the same gap. */
function trimmed(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/**
 * One field's report aids beyond the stored row itself: its real peer track (or
 * null) and the course names its Behaviour maps to. They travel together because
 * every field row needs both.
 */
export interface ReportFieldAids {
  peerTrack: PeerTrackView | null;
  relatedCourses: readonly string[];
}

/**
 * The short name one judged dimension reads as in the report (#325): Deliverable
 * (the submitted response) and Prompting (the examinee's input) for both weighted
 * Question types.
 */
export function reportDimensionName(questionType: QuestionType, dimension: FieldDimension): string {
  return dimension === "output" ? "Deliverable" : "Prompting";
}

/**
 * The breakdown's title for one judged dimension: "Breakdown of Deliverable score"
 * and "Breakdown of Prompting score".
 */
export function reportBreakdownTitle(questionType: QuestionType, dimension: FieldDimension): string {
  return `Breakdown of ${reportDimensionName(questionType, dimension)} score`;
}

/** The stored evidence note, unless the judge stored no evidence at all. */
function storedEvidence(field: FieldResult): string | null {
  const evidence = trimmed(field.evidence);
  return evidence === "" || evidence === NO_EVIDENCE_TEXT ? null : evidence;
}

/** "What the assessor counted" for a count field, "…found" for Yes/No. */
function evidenceHeading(field: FieldResult): string {
  return field.kind === "boolean" ? "What the assessor found" : "What the assessor counted";
}

/** The # / Item / Description rows a count field stored (#176). */
function EvidenceItemTable({ items }: { items: NonNullable<FieldResult["evidenceItems"]> }) {
  return (
    <div className="table-wrap">
      <table className="data report-field-table">
        <thead>
          <tr>
            <th className="report-field-table-number">#</th>
            <th>Item</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={`${item.item}:${index}`}>
              <td className="num report-field-table-number">{index + 1}</td>
              <td>
                <strong>{item.item}</strong>
              </td>
              <td>
                {item.description}
                {item.quote ? <span className="report-field-quote">“{item.quote}”</span> : null}
                {item.note ? <span className="report-field-item-note">{item.note}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The counted or found evidence: the structured item table with its evidence-note
 * hint for a count field, or one description for a Yes/No field. A field with no
 * structured rows (a historical Attempt) shows the flat evidence string it stored.
 */
function FieldEvidence({ field }: { field: FieldResult }) {
  // A not-elicited field has no counted or found evidence; it has a reason the
  // task gave no occasion (stored on the result), and it stays out of the score.
  if (field.elicited === false) {
    return (
      <div>
        <h3 className="sub-title">Why it was not elicited</h3>
        <p className="report-field-criteria">
          {field.elicitReason ?? "The task did not occasion this behaviour"}
        </p>
      </div>
    );
  }
  const note = storedEvidence(field);
  const quote = trimmed(field.quote);
  const items = field.evidenceItems ?? [];
  // A Yes/No field always reads as one description — never a counted table — even
  // when the judge also recorded a structured row for it.
  if (field.kind === "boolean") {
    const first = items[0];
    const description = note ?? trimmed(first?.description);
    const describeQuote = quote !== "" ? quote : trimmed(first?.quote);
    return (
      <div>
        <h3 className="sub-title">{evidenceHeading(field)}</h3>
        <div className="report-field-description">
          <p>{description === "" ? NO_EVIDENCE_LINE : description}</p>
          {describeQuote !== "" ? <p className="report-field-quote">“{describeQuote}”</p> : null}
        </div>
      </div>
    );
  }
  return (
    <div>
      <h3 className="sub-title">{evidenceHeading(field)}</h3>
      {items.length > 0 ? (
        <>
          <EvidenceItemTable items={items} />
          {note ? <p className="report-field-hint">{note}</p> : null}
        </>
      ) : (
        <div className="report-field-description">
          <p>{note ?? NO_EVIDENCE_LINE}</p>
          {quote ? <p className="report-field-quote">“{quote}”</p> : null}
        </div>
      )}
    </div>
  );
}

/** One Related course line, built from the field's Behaviour-mapped courses. */
function RelatedCourseLine({ courses }: { courses: readonly string[] }) {
  if (courses.length === 0) return null;
  return (
    <p className="report-course-line">
      Related course:{" "}
      {courses.map((title, index) => (
        <span key={title}>
          {index > 0 ? ", " : null}
          <span className="report-course-title">{title}</span>
        </span>
      ))}
    </p>
  );
}

/**
 * Feedback: the prompting tip when the field is short of its target, or the
 * full-marks no-action line; then the field's peer track and one Related course
 * line. The stored tip is general prompting guidance the employee can reuse in
 * any session (#193), so it is labelled **Prompting tips:** rather than as a
 * correction about this field. A historical field with none of the stored
 * commentary still gets the Related course line (it maps from the pinned
 * Behaviour, not from judge output), but no invented tip, no-action line or peer
 * comparison.
 */
function FieldFeedback({ field, aids }: { field: FieldResult; aids: ReportFieldAids }) {
  const tip = trimmed(field.tip);
  const noAction = field.noAction === true;
  const courses = aids.relatedCourses;
  if (!tip && !noAction && !aids.peerTrack && courses.length === 0) return null;
  return (
    <div className="report-field-feedback">
      <div className="report-field-feedback-title">Feedback</div>
      {tip ? (
        <p className="report-field-tips">
          <strong>Prompting tips:</strong> {tip}
        </p>
      ) : noAction ? (
        <p className="report-field-tips">
          <strong>No action needed:</strong> you met this field in full.
        </p>
      ) : null}
      {aids.peerTrack ? (
        <PeerComparisonTrack label="Peer comparison" view={aids.peerTrack} variant="field" />
      ) : null}
      <RelatedCourseLine courses={courses} />
    </div>
  );
}

/**
 * One collapsed Rubric Field row. The summary carries the title, the judge's
 * overview and the scoring rule immediately left of the percentage; the body is
 * the approved expanded order. Production defaults to collapsed and the report
 * offers no expand-all control.
 */
function ReportFieldRow({
  field,
  aids,
  variant,
  guidance,
}: {
  field: FieldResult;
  aids: ReportFieldAids;
  variant: ReportFieldBreakdownVariant;
  /** The pinned field's stored Question-specific guidance; absent on historical/legacy rows. */
  guidance?: string | null;
}) {
  const scoreLabel = explainField(field).scoreLabel;
  const overview = trimmed(field.overview);
  const description = trimmed(field.description);
  const guidanceText = guidance ?? "";
  const guidanceAuthored = trimmed(guidanceText) !== "";
  const criteria = trimmed(field.criteria);
  return (
    <details className="report-field">
      <summary className="report-field-summary">
        <ChevronRightIcon className="icon-sm report-field-chevron" />
        <span className="report-field-main">
          <span className="row-title report-field-name">{field.label}</span>
          {overview ? <span className="report-field-overview">{overview}</span> : null}
        </span>
        <span className="report-field-score">
          <span className="report-field-rule">
            <b>Scoring rule:</b> {fieldScoringRule(field.kind, field.target)}
          </span>
          <b className="report-field-percent num">{scoreLabel}</b>
        </span>
      </summary>
      <div className="report-field-body">
        {description || guidanceAuthored ? (
          <details className="report-field-instructions">
            <summary>
              <span>Instructions given to the assessor</span>
              <ChevronRightIcon className="icon-sm report-field-instructions-chevron" />
            </summary>
            <div className="report-field-instructions-body">
              {description ? (
                <div className="report-field-instruction-block">
                  <div className="report-field-instruction-label">Assessment criteria</div>
                  <ChatMarkdown className="report-field-md">{field.description}</ChatMarkdown>
                </div>
              ) : null}
              {guidanceAuthored ? (
                <div className="report-field-instruction-block">
                  <div className="report-field-instruction-label">Question-specific guidance</div>
                  <ChatMarkdown className="report-field-md">{guidanceText}</ChatMarkdown>
                </div>
              ) : null}
            </div>
          </details>
        ) : null}
        {criteria ? (
          <div>
            {/* The ticket names this section "Scoring Criteria" verbatim, so its
                capitalisation follows the approved copy rather than DESIGN §12. */}
            <div className="report-field-criteria-label">Scoring Criteria</div>
            <p className="report-field-criteria">{field.criteria}</p>
          </div>
        ) : null}
        <FieldEvidence field={field} />
        {variant === "report" ? <FieldFeedback field={field} aids={aids} /> : null}
      </div>
    </details>
  );
}

/**
 * One breakdown of a scored dimension: its title, the shared subtitle and the
 * percentage + field-count aside, the dimension-level peer track, then its
 * collapsed field rows. An answer-key dimension with no Rubric Fields renders no
 * breakdown at all. The `replay` variant keeps the title, subtitle, aside and
 * stored row body but renders no Feedback block and no peer comparison, because
 * the Validation replay log shows the report's evidence presentation without the
 * report-only aids (#192).
 */
export function ReportFieldBreakdown({
  title,
  dimensionName,
  subtitle,
  fields,
  dimensionScore,
  peerTrack = null,
  fieldAids = {},
  fieldGuidance = {},
  variant = "report",
}: {
  title: string;
  /** The dimension's short name, e.g. "Deliverable", for the peer track's label. */
  dimensionName: string;
  subtitle: string;
  fields: FieldResult[];
  dimensionScore: number | null;
  /** The dimension-level peer track; rendered only by the report variant. */
  peerTrack?: PeerTrackView | null;
  /** The peer track and source reference every row needs, keyed by field key. */
  fieldAids?: Record<string, ReportFieldAids | undefined>;
  /** Each stored field's pinned Question-specific guidance, keyed by field key (#418). */
  fieldGuidance?: Record<string, string | null | undefined>;
  /** The surface this breakdown serves; the replay variant omits Feedback and peer aids. */
  variant?: ReportFieldBreakdownVariant;
}) {
  if (fields.length === 0) return null;
  const count = `${fields.length.toLocaleString()} field${fields.length === 1 ? "" : "s"}`;
  return (
    <section className="plate report-breakdown" aria-label={title}>
      <div className="plate-head">
        <SectionHeading
          title={title}
          subtitle={subtitle}
          aside={
            <div className="report-breakdown-aside">
              <div className="report-breakdown-score num">
                {dimensionScore === null ? "—" : `${formatScore(dimensionScore)}%`}
              </div>
              <div className="report-breakdown-count">{count}</div>
            </div>
          }
        />
      </div>
      <div className="plate-body">
        {variant === "report" && peerTrack ? (
          <PeerComparisonTrack label={`Peer comparison — ${dimensionName}`} view={peerTrack} variant="section" />
        ) : null}
        <div className="report-fields">
          {fields.map((field) => (
            <ReportFieldRow
              key={field.key}
              field={field}
              aids={fieldAids[field.key] ?? { peerTrack: null, relatedCourses: [] }}
              guidance={fieldGuidance[field.key] ?? null}
              variant={variant}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
