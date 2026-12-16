"use client";

/**
 * The Assessment builder (T-R1-242).
 *
 * The confirmed builder is a left Index of label-only section rows beside one
 * open section page, under a persistent builder bar. This one client component
 * owns the draft and the save/publish seams; the sections below it render a
 * single surface each. The whole draft saves in one PATCH (settings and
 * memberships), and Publish is the freeze point: it appends an immutable version
 * and can only run when every Question is Ready and the weights are valid.
 */

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  assessmentWeightTotal,
  ASSESSMENT_WEIGHT_DESCRIPTIONS,
  ASSESSMENT_WEIGHT_KEYS,
  ASSESSMENT_WEIGHT_LABELS,
  DEFAULT_ASSESSMENT_WEIGHTS,
  hasWeightedQuestions,
} from "@/lib/assessment-rules";
import {
  ASSESSMENT_TIME_LIMIT_MAX_MINUTES,
  ASSESSMENT_TIME_LIMIT_MIN_MINUTES,
  assessmentDraftExamineeCount,
  assessmentDraftFromRecord,
  assessmentDraftPreviewGate,
  assessmentDraftPublishBlocker,
  assessmentDraftSavePayload,
  assessmentDraftSignature,
  assessmentDraftWeightsValidation,
  assessmentTimeLimitError,
  type AssessmentDraft,
} from "@/lib/assessment-draft";
import {
  ASSESSMENT_TYPES,
  type AssessmentType,
} from "@/lib/classification-taxonomy";
import {
  ATTEMPT_AGGREGATIONS,
  ATTEMPT_AGGREGATION_LABELS,
  QUESTION_TYPE_LABELS,
  attemptLimitText,
  type AssessmentRecord,
  type AttemptPolicy,
  type DimensionWeights,
  type QuestionType,
} from "@/lib/types";
import { EmptyState, SectionHeading, Stamp, TypeMark } from "@/components/ui";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { AssessmentDeleteButton } from "@/components/assessments/AssessmentDeleteButton";
import { ReorderGrip } from "@/components/reorder/ReorderGrip";
import { useReorder } from "@/components/reorder/useReorder";

export interface AssessmentQuestionOption {
  id: number;
  key: string;
  title: string;
  type: QuestionType;
  functionName: string;
  functionSlug: string;
  ready: boolean;
  readyReason: string;
  /** The material-valid preview gate (not Ready): the same rule as the preview page. */
  materialValid: boolean;
  materialReason: string;
}

export interface AssessmentFunctionOption {
  id: number;
  name: string;
  slug: string;
  employeeCount: number;
}

export interface AssessmentEmployeeOption {
  id: number;
  name: string;
  email: string;
  functionId: number;
  /** The employee's Department (their Function), authored job title and Department name. */
  functionName: string;
  departmentName?: string;
  jobTitle: string;
}

interface Props {
  initialAssessment: AssessmentRecord;
  /** The `?section=` deep link from the server render, if any. */
  initialSection?: string;
  questionOptions: AssessmentQuestionOption[];
  functionOptions: AssessmentFunctionOption[];
  employeeOptions: AssessmentEmployeeOption[];
  /** The material-valid preview gate (same rule as the list, preview page and Question log). */
  previewGate: {
    ok: boolean;
    reason: string;
    source: "published" | "draft";
    questions: { questionKey: string; materialValid: boolean; materialReason: string }[];
  };
}

const SECTIONS = [
  { id: "publish", label: "Publish", group: "Overview" },
  { id: "details", label: "Details", group: "Setup" },
  { id: "questions", label: "Questions", group: "Setup" },
  { id: "scoring", label: "Scoring", group: "Setup" },
  { id: "examinees", label: "Examinees", group: "Delivery" },
  { id: "attempt-policy", label: "Attempt policy", group: "Delivery" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];
type Section = (typeof SECTIONS)[number];

const SECTION_LEDES: Record<SectionId, string> = {
  publish:
    "Publishing freezes the Questions and their order, the scoring weights, the time limit, the display-only due date, the Examinee snapshot and the Attempt policy. Review each section, then publish from here or from the bar above.",
  details:
    "The Assessment name, required type, description and optional due date. Questions, Scoring, Examinees and the Attempt policy are configured in the sections after this one.",
  questions:
    "The Examinee answers these in order. Add a Question inside this Assessment with New question or Import config; only Ready Questions can be published.",
  scoring:
    "One weighting for the whole Assessment. Every Single prompt and Conversation Question is scored with the same Deliverable, Prompting and Token Efficiency split; Multiple choice Questions are scored by their answer key.",
  examinees:
    "The selected named Examinees are the exact audience. Function and Department filters are only a convenience for bulk selection; only explicit Examinee ids are saved and snapshotted when the Assessment is published.",
  "attempt-policy":
    "One Attempt policy for the whole Assessment, plus the Attempt's time limit. Each Attempt snapshots the policy it ran under.",
};

type Message = { kind: "ok" | "error" | "info"; text: string } | null;

function sectionsFor(draft: AssessmentDraft, questionOptions: AssessmentQuestionOption[]): Section[] {
  const selected = draft.questionIds
    .map((id) => questionOptions.find((question) => question.id === id))
    .filter((question): question is AssessmentQuestionOption => question !== undefined);
  const weighted = hasWeightedQuestions(selected);
  return SECTIONS.filter((section) => section.id !== "scoring" || weighted);
}

function initialSectionFrom(input: string | undefined, sections: Section[]): SectionId {
  const candidate = input as SectionId;
  return sections.some((section) => section.id === candidate) ? candidate : "publish";
}

/**
 * The builder shell and its seven section pages.
 */
export function AssessmentBuilder({
  initialAssessment,
  initialSection,
  questionOptions,
  functionOptions,
  employeeOptions,
  previewGate,
}: Props) {
  const [assessment, setAssessment] = useState(initialAssessment);
  const [draft, setDraft] = useState<AssessmentDraft>(() => assessmentDraftFromRecord(initialAssessment));
  const [baseline, setBaseline] = useState(() => assessmentDraftSignature(assessmentDraftFromRecord(initialAssessment)));
  const [message, setMessage] = useState<Message>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const sections = sectionsFor(draft, questionOptions);
  const [section, setSection] = useState<SectionId>(() => initialSectionFrom(initialSection, sections));
  const activeSection = sections.some((entry) => entry.id === section) ? section : sections[0].id;
  const dirty = assessmentDraftSignature(draft) !== baseline;

  const questionsById = new Map(questionOptions.map((question) => [question.id, question]));
  const selectedQuestions = draft.questionIds
    .map((id) => questionsById.get(id))
    .filter((question): question is AssessmentQuestionOption => question !== undefined);
  const weightedQuestions = selectedQuestions.filter((question) => question.type !== "multiple_choice");
  const notReady = selectedQuestions.filter((question) => !question.ready);
  const examineeCount = assessmentDraftExamineeCount(draft, employeeOptions);
  const publishBlocker = assessmentDraftPublishBlocker(draft, questionOptions);

  // A section can disappear (Scoring with only Multiple choice Questions): move to
  // the first visible one instead of rendering nothing.
  useEffect(() => {
    if (!sections.some((entry) => entry.id === section)) setSection(sections[0].id);
  }, [sections, section]);

  // Deep links: the address bar carries the open section so back/forward and a
  // hand-edited hash land on the same page. The hash is read after mount so the
  // server and client render the same initial section (no hydration mismatch).
  useEffect(() => {
    const fromHash = window.location.hash.replace(/^#/, "") as SectionId;
    if (sections.some((entry) => entry.id === fromHash)) setSection(fromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const onHashChange = () => {
      const candidate = window.location.hash.replace(/^#/, "") as SectionId;
      if (sections.some((entry) => entry.id === candidate)) setSection(candidate);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [sections]);

  // A draft is only ever written by an explicit Save; warn before losing it.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function goTo(next: SectionId) {
    setSection(next);
    if (typeof window !== "undefined") {
      history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${next}`);
    }
    requestAnimationFrame(() => document.getElementById(`assessment-tab-${next}`)?.focus());
  }

  function hydrate(saved: AssessmentRecord) {
    setAssessment(saved);
    const next = assessmentDraftFromRecord(saved);
    setDraft(next);
    setBaseline(assessmentDraftSignature(next));
  }

  async function save(): Promise<boolean> {
    if (saving) return false;
    setMessage(null);
    const plan = assessmentDraftSavePayload(draft);
    if (!plan.ok) {
      setMessage({ kind: "error", text: plan.error });
      return false;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/assessments/${assessment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(plan.payload),
      });
      const data = (await response.json()) as { ok: boolean; error?: string; assessment?: AssessmentRecord };
      if (!response.ok || !data.ok || !data.assessment) {
        setMessage({ kind: "error", text: data.error ?? "Could not save the Assessment." });
        return false;
      }
      hydrate(data.assessment);
      setMessage({ kind: "ok", text: "Saved just now" });
      return true;
    } catch {
      setMessage({ kind: "error", text: "Could not reach the server." });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function publish(): Promise<void> {
    if (publishing) return;
    setPublishError(null);
    if (dirty) {
      const saved = await save();
      if (!saved) return;
    }
    setPublishing(true);
    try {
      const response = await fetch(`/api/admin/assessments/${assessment.id}/publish`, { method: "POST" });
      const data = (await response.json()) as {
        ok: boolean;
        error?: string;
        assessment?: AssessmentRecord;
        version?: { version: number };
      };
      if (!response.ok || !data.ok || !data.assessment) {
        setPublishError(data.error ?? "Could not publish the Assessment.");
        setMessage({ kind: "error", text: data.error ?? "Could not publish the Assessment." });
        return;
      }
      hydrate(data.assessment);
      setMessage({ kind: "ok", text: `Published as version ${data.version?.version ?? ""}`.trim() });
      goTo("publish");
    } catch {
      setPublishError("Could not reach the server.");
    } finally {
      setPublishing(false);
    }
  }

  const groups: { group: string; sections: Section[] }[] = [];
  for (const entry of sections) {
    const existing = groups.find((group) => group.group === entry.group);
    if (existing) existing.sections.push(entry);
    else groups.push({ group: entry.group, sections: [entry] });
  }
  // The Preview action follows the material-valid gate (#346): Ready gates
  // employees only. A published Assessment previews its latest published version
  // (the server gate); a Draft previews its saved Questions through the shared
  // draft preview gate without a reload.
  const activePreviewGate = assessmentDraftPreviewGate({ draft, questionOptions, previewGate });

  const position = sections.findIndex((entry) => entry.id === activeSection) + 1;

  const handleIndexKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = sections.findIndex((entry) => entry.id === activeSection);
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
    const nextIndex =
      event.key === "Home" ? 0 : event.key === "End" ? sections.length - 1 : (index + step + sections.length) % sections.length;
    goTo(sections[nextIndex].id);
  };

  const setField = <K extends keyof AssessmentDraft>(key: K, value: AssessmentDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const sectionContent: Record<SectionId, ReactNode> = {
    details: <DetailsSection draft={draft} setField={setField} />,
    questions: (
      <QuestionsSection
        assessmentId={assessment.id}
        draft={draft}
        setDraft={setDraft}
        questionOptions={questionOptions}
        selectedQuestions={selectedQuestions}
      />
    ),
    scoring: <ScoringSection draft={draft} setDraft={setDraft} weightedCount={weightedQuestions.length} />,
    examinees: (
      <ExamineesSection
        draft={draft}
        setDraft={setDraft}
        functionOptions={functionOptions}
        employeeOptions={employeeOptions}
        examineeCount={examineeCount}
      />
    ),
    "attempt-policy": <AttemptPolicySection draft={draft} setDraft={setDraft} />,
    publish: (
      <PublishSection
        draft={draft}
        assessment={assessment}
        selectedQuestions={selectedQuestions}
        notReady={notReady}
        weightedCount={weightedQuestions.length}
        examineeCount={examineeCount}
        publishBlocker={publishBlocker}
        publishError={publishError}
        publishing={publishing}
        onPublish={() => void publish()}
        onSave={() => void save()}
        saving={saving}
      />
    ),
  };

  return (
    <div>
      <div className="assessment-bar" id="assessment-bar">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/admin/assessments" className="btn btn-quiet text-[13px]">
            Assessments
          </Link>
          <span className="h-6 w-px bg-rule" aria-hidden="true" />
          <h1 className="truncate text-[19px] font-semibold text-ink" id="assessment-bar-title">
            {draft.name.trim() || "New assessment"}
          </h1>
          <span className="inline-flex items-center gap-2 whitespace-nowrap text-[12px] text-muted">
            <span
              className={`inline-block h-2 w-2 rounded-[1px] ${assessment.status === "published" ? "bg-ready" : "bg-orange"}`}
              aria-hidden="true"
            />
            {assessment.status === "published" ? "Published" : "Draft · not visible to Examinees"}
          </span>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {message ? (
            <span
              role="status"
              className={`text-[12px] ${message.kind === "ok" ? "text-ready" : message.kind === "error" ? "text-signal" : "text-muted"}`}
            >
              {message.text}
            </span>
          ) : dirty ? (
            <span className="text-[12px] text-muted" role="status">
              Unsaved changes
            </span>
          ) : null}
          {notReady.length > 0 ? (
            <span className="status status-blocked">
              {notReady.length} {notReady.length === 1 ? "Question" : "Questions"} not ready
            </span>
          ) : null}
          {activePreviewGate.ok ? (
            <Link
              href={`/admin/assessments/${assessment.id}/preview`}
              className="btn btn-secondary"
              title={
                dirty
                  ? "Preview uses the saved Assessment; save draft to preview your changes."
                  : "Preview the saved Assessment"
              }
            >
              Preview assessment
            </Link>
          ) : (
            <span
              className="btn btn-secondary cursor-not-allowed opacity-50"
              title={activePreviewGate.reason}
              aria-disabled="true"
            >
              Preview assessment
            </span>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save draft"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void publish()}
            disabled={publishing || publishBlocker !== null}
            title={publishBlocker ?? undefined}
          >
            {publishing ? "Publishing…" : "Publish"}
          </button>
          <AssessmentDeleteButton
            assessmentId={assessment.id}
            assessmentName={draft.name.trim() || assessment.name}
            redirectTo="/admin/assessments"
            className="btn btn-quiet text-[13px] text-signal"
          />
        </div>
      </div>

      <div className="config-workbench config-workbench--builder">
        <aside className="config-index" aria-label="Assessment sections">
          <div className="config-index-head">
            <span className="config-index-title">On this page</span>
            <span className="config-index-hint">
              {position} of {sections.length}
            </span>
          </div>
          <nav
            className="config-index-nav"
            role="tablist"
            aria-orientation="vertical"
            aria-label="Assessment sections"
            onKeyDown={handleIndexKeyDown}
          >
            {groups.map((entry) => (
              <div key={entry.group} className="config-index-group" role="presentation">
                <span className="config-index-group-label">{entry.group}</span>
                {entry.sections.map((item) => (
                  <button
                    key={item.id}
                    id={`assessment-tab-${item.id}`}
                    type="button"
                    role="tab"
                    aria-selected={activeSection === item.id}
                    aria-controls={activeSection === item.id ? "assessment-panel" : undefined}
                    tabIndex={activeSection === item.id ? 0 : -1}
                    className="config-index-link"
                    onClick={() => goTo(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <p className="config-index-foot">{draft.name.trim() || "New assessment"}</p>
        </aside>

        <div className="config-main">
          <div role="tabpanel" id="assessment-panel" aria-labelledby={`assessment-tab-${activeSection}`} className="min-w-0 space-y-6 pt-6">
            <p className="max-w-[76ch] text-[13px] leading-relaxed text-muted">{SECTION_LEDES[activeSection]}</p>
            {sectionContent[activeSection]}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function DetailsSection({
  draft,
  setField,
}: {
  draft: AssessmentDraft;
  setField: <K extends keyof AssessmentDraft>(key: K, value: AssessmentDraft[K]) => void;
}) {
  return (
    <section className="plate scroll-mt-20" id="details" aria-label="Assessment details">
      <div className="plate-head">
        <SectionHeading title="Details" subtitle="The Assessment name and description." />
      </div>
      <div className="plate-body grid gap-4">
        <div>
          <label className="label" htmlFor="assessment-name">
            Name
          </label>
          <input
            id="assessment-name"
            className="input"
            value={draft.name}
            onChange={(event) => setField("name", event.target.value)}
            placeholder="Assessment name"
          />
        </div>
        <div>
          <label className="label" htmlFor="assessment-type">
            Assessment type
          </label>
          <select
            id="assessment-type"
            className="select max-w-[280px]"
            value={draft.type}
            onChange={(event) => setField("type", event.target.value as AssessmentType)}
          >
            {ASSESSMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[12px] leading-snug text-muted">
            The Learning category this Assessment belongs to. It groups and filters Assessments and drives the
            employee dashboard&apos;s progress by type; it does not restrict delivery.
          </p>
        </div>
        <div>
          <label className="label" htmlFor="assessment-description">
            Description
          </label>
          <textarea
            id="assessment-description"
            className="textarea min-h-[120px]"
            value={draft.description}
            onChange={(event) => setField("description", event.target.value)}
            placeholder="What this Assessment covers and who it is for."
          />
        </div>
        <div>
          <label className="label" htmlFor="assessment-due-date">
            Due date
          </label>
          <input
            id="assessment-due-date"
            className="input max-w-[220px]"
            type="date"
            value={draft.dueDate}
            aria-describedby="assessment-due-date-hint"
            onChange={(event) => setField("dueDate", event.target.value)}
          />
          <p id="assessment-due-date-hint" className="mt-1 text-[12px] leading-snug text-muted">
            Optional. Display only: employees see this date on their Assessments list and on the Attempt, and can
            still start and submit after it.
          </p>
        </div>
      </div>
    </section>
  );
}

function QuestionsSection({
  assessmentId,
  draft,
  setDraft,
  questionOptions,
  selectedQuestions,
}: {
  assessmentId: number;
  draft: AssessmentDraft;
  setDraft: React.Dispatch<React.SetStateAction<AssessmentDraft>>;
  questionOptions: AssessmentQuestionOption[];
  selectedQuestions: AssessmentQuestionOption[];
}) {
  const router = useRouter();
  const [newType, setNewType] = useState<QuestionType>("open_ended");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const addQuestion = async (body: Record<string, unknown>) => {
    setAdding(true);
    setAddError(null);
    try {
      const response = await fetch(`/api/admin/assessments/${assessmentId}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; key?: string; error?: string };
      if (!response.ok || !data.ok || !data.key) {
        setAddError(data.error ?? "The Question could not be created.");
        return;
      }
      router.push(`/admin/questions/${encodeURIComponent(data.key)}/config`);
      router.refresh();
    } catch (error) {
      setAddError((error as Error).message);
    } finally {
      setAdding(false);
    }
  };
  const importConfig = async (file: File) => {
    let text: string;
    try {
      text = await file.text();
    } catch {
      setAddError("The configuration file could not be read.");
      return;
    }
    await addQuestion({ mode: "import", text, byteLength: file.size });
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.questionIds.length || from === to) return;
    setDraft((current) => {
      const next = [...current.questionIds];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return { ...current, questionIds: next };
    });
  };

  // Ticket T-20261214-001: one shared grip-only FLIP reorder, no arrows.
  const { containerRef, liveMessage } = useReorder<HTMLOListElement>({
    onMove: move,
    itemLabel: (index) => selectedQuestions[index]?.title ?? `Question ${index + 1}`,
  });

  return (
    <section className="plate scroll-mt-20" id="questions" aria-label="Assessment questions">
      <div className="plate-head">
        <SectionHeading
          title="Questions"
          subtitle="The Examinee answers these in order. Questions belong to this Assessment only; only Ready Questions can be published."
        />
      </div>
      <div className="plate-body">
        {selectedQuestions.length === 0 ? (
          <EmptyState title="No Questions yet" body="Use New question or Import config to add a Question owned by this Assessment." />
        ) : (
          <ol ref={containerRef} className="space-y-2" aria-label="Ordered Questions" data-reorder-list>
            {selectedQuestions.map((question) => (
              <li
                key={question.id}
                className="flex items-start gap-3 border border-rule bg-white px-3 py-2.5"
                data-reorder-item
                data-item-label={question.title}
              >
                <ReorderGrip label={question.title} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-[13px] font-semibold text-ink">{question.title}</span>
                    <TypeMark type={question.type} />
                    {question.ready ? (
                      <Stamp tone="ready">Ready</Stamp>
                    ) : (
                      <Stamp tone="pending" title={question.readyReason}>
                        Not ready
                      </Stamp>
                    )}
                  </div>
                  {question.ready ? null : <p className="mt-1 text-[12px] leading-snug text-muted">{question.readyReason}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Link href={`/admin/questions/${question.key}/config`} className="row-action">
                    Config
                  </Link>
                  <Link href={`/admin/questions/${question.key}/examinee`} className="row-action">
                    Preview
                  </Link>
                  <Link href={`/admin/questions/${question.key}/sessions`} className="row-action">
                    Sessions
                  </Link>
                  <button
                    type="button"
                    className="btn btn-quiet p-1 text-signal"
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        questionIds: current.questionIds.filter((id) => id !== question.id),
                      }))
                    }
                    aria-label={`Remove ${question.title}`}
                  >
                    <CloseIcon aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
            <span className="sr-only" role="status" aria-live="polite">
              {liveMessage}
            </span>
          </ol>
        )}

        <div className="mt-5 space-y-3 border-t border-rule pt-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-[220px]">
              <label className="label" htmlFor="assessment-new-question-type">
                New question type
              </label>
              <select
                id="assessment-new-question-type"
                className="select"
                value={newType}
                onChange={(event) => setNewType(event.target.value as QuestionType)}
              >
                <option value="open_ended">{QUESTION_TYPE_LABELS.open_ended}</option>
                <option value="multiple_choice">{QUESTION_TYPE_LABELS.multiple_choice}</option>
                <option value="conversation">{QUESTION_TYPE_LABELS.conversation}</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={adding}
              onClick={() => void addQuestion({ mode: "new", type: newType })}
            >
              <PlusIcon aria-hidden="true" />
              {adding ? "Creating…" : "New question"}
            </button>
            <label className="btn btn-secondary cursor-pointer">
              Import config
              <input
                type="file"
                accept=".json"
                className="sr-only"
                aria-label="Configuration file to import"
                disabled={adding}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void importConfig(file);
                }}
              />
            </label>
          </div>
          <p className="hint">
            New question asks only for the Question type and opens its Config View. Import config creates and owns a
            new Question from a saved configuration file.
          </p>
          {addError === null ? null : (
            <p role="alert" className="note note-danger micro">
              {addError}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function ScoringSection({
  draft,
  setDraft,
  weightedCount,
}: {
  draft: AssessmentDraft;
  setDraft: React.Dispatch<React.SetStateAction<AssessmentDraft>>;
  weightedCount: number;
}) {
  const validation = assessmentDraftWeightsValidation(draft.weights);
  const total = assessmentWeightTotal(draft.weights);
  const setWeight = (key: keyof DimensionWeights, raw: string) => {
    const value = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(value)) return;
    setDraft((current) => ({ ...current, weights: { ...current.weights, [key]: Math.round(value) } }));
  };
  return (
    <section className="plate scroll-mt-20" id="scoring" aria-label="Assessment scoring weights">
      <div className="plate-head">
        <SectionHeading
          title="Scoring"
          subtitle="One split for every Single prompt and Conversation Question in this Assessment."
          aside={
            <button
              type="button"
              className="btn btn-quiet text-[13px]"
              onClick={() => setDraft((current) => ({ ...current, weights: { ...DEFAULT_ASSESSMENT_WEIGHTS } }))}
            >
              Reset to defaults
            </button>
          }
        />
      </div>
      <div className="plate-body">
        <p className="mb-4 text-[12.5px] leading-relaxed text-muted">
          Applies to {weightedCount} weighted {weightedCount === 1 ? "Question" : "Questions"}. Multiple choice Questions
          are scored by their answer key and take no weight.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {ASSESSMENT_WEIGHT_KEYS.map((key) => (
            <div key={key} className="border border-rule px-3 py-3">
              <label className="label" htmlFor={`weight-${key}`}>
                {ASSESSMENT_WEIGHT_LABELS[key]}
              </label>
              <div className="flex items-baseline gap-1">
                <input
                  id={`weight-${key}`}
                  className="input w-[84px] text-right tabular-nums"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={draft.weights[key]}
                  onChange={(event) => setWeight(key, event.target.value)}
                />
                <span className="text-[12px] text-muted">%</span>
              </div>
              <p className="mt-2 text-[12px] leading-snug text-muted">{ASSESSMENT_WEIGHT_DESCRIPTIONS[key]}</p>
            </div>
          ))}
        </div>
        <div className="mt-4">
          <div className="flex h-3 w-full overflow-hidden border border-rule-strong" aria-hidden="true">
            {ASSESSMENT_WEIGHT_KEYS.map((key) => (
              <span
                key={key}
                className="h-full"
                style={{
                  width: `${Math.max(0, Math.min(100, draft.weights[key]))}%`,
                  background: key === "output" ? "var(--ink)" : key === "prompt" ? "var(--orange)" : "var(--series-3)",
                }}
              />
            ))}
          </div>
          <p className="mt-2 flex items-baseline justify-between text-[12.5px]" role="status">
            <span className={validation.ok ? "text-muted" : "text-signal"}>
              {validation.ok ? "The weights total 100." : validation.error}
            </span>
            <span className="tabular-nums text-muted">Total {total}%</span>
          </p>
        </div>
      </div>
    </section>
  );
}

function ExamineesSection({
  draft,
  setDraft,
  employeeOptions,
  examineeCount,
}: {
  draft: AssessmentDraft;
  setDraft: React.Dispatch<React.SetStateAction<AssessmentDraft>>;
  functionOptions: AssessmentFunctionOption[];
  employeeOptions: AssessmentEmployeeOption[];
  examineeCount: number;
}) {
  const [search, setSearch] = useState("");
  const [functionFilter, setFunctionFilter] = useState<string>("");
  const [departmentFilter, setDepartmentFilter] = useState<string>("");
  const namedEmployees = draft.examineeIds
    .map((id) => employeeOptions.find((employee) => employee.id === id))
    .filter((employee): employee is AssessmentEmployeeOption => employee !== undefined);
  const needle = search.trim().toLowerCase();
  const departments = [
    ...new Set(employeeOptions.map((employee) => employee.departmentName).filter((name): name is string => Boolean(name))),
  ].sort((left, right) => left.localeCompare(right));
  const filteredEmployees = employeeOptions
    .filter((employee) => functionFilter === "" || String(employee.functionId) === functionFilter)
    .filter((employee) => departmentFilter === "" || employee.departmentName === departmentFilter)
    .filter(
      (employee) =>
        needle === "" ||
        employee.name.toLowerCase().includes(needle) ||
        employee.email.toLowerCase().includes(needle) ||
        employee.functionName.toLowerCase().includes(needle) ||
        (employee.departmentName ?? "").toLowerCase().includes(needle),
    );
  const candidates = filteredEmployees.slice(0, 8);
  const selectAllMatching = () =>
    setDraft((current) => ({
      ...current,
      examineeIds: [...new Set([...current.examineeIds, ...filteredEmployees.map((employee) => employee.id)])],
    }));
  const clearMatching = () =>
    setDraft((current) => {
      const remove = new Set(filteredEmployees.map((employee) => employee.id));
      return { ...current, examineeIds: current.examineeIds.filter((id) => !remove.has(id)) };
    });

  return (
    <div className="space-y-6">
      <section className="plate" id="examinees-named" aria-label="Named Examinees">
        <div className="plate-head">
          <SectionHeading
            title="Named Examinees"
            subtitle="The selected employees are the exact audience, included in the published snapshot."
            aside={<span className="text-[12.5px] text-muted">{examineeCount} Examinees selected</span>}
          />
        </div>
        <div className="plate-body">
          <div className="grid gap-3 border border-rule bg-band px-3.5 py-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <label className="label" htmlFor="examinee-function-filter">
                Filter by Function (convenience)
              </label>
              <select
                id="examinee-function-filter"
                className="select"
                value={functionFilter}
                onChange={(event) => setFunctionFilter(event.target.value)}
              >
                <option value="">All Functions</option>
                {Array.from(new Map(employeeOptions.map((employee) => [employee.functionId, employee.functionName])).entries()).map(
                  ([id, name]) => (
                    <option key={id} value={String(id)}>
                      {name}
                    </option>
                  ),
                )}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="examinee-department-filter">
                Filter by Department (convenience)
              </label>
              <select
                id="examinee-department-filter"
                className="select"
                value={departmentFilter}
                onChange={(event) => setDepartmentFilter(event.target.value)}
              >
                <option value="">All Departments</option>
                {departments.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={selectAllMatching}
                disabled={filteredEmployees.length === 0}
              >
                Add all matching
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={clearMatching}
                disabled={filteredEmployees.length === 0}
              >
                Remove all matching
              </button>
            </div>
            <p className="hint sm:col-span-3">
              Bulk selection only adds or removes explicit named Examinees. Function and Department are not stored on the
              Assessment, and adding a newly-created employee later requires publishing a new version.
            </p>
          </div>

          <label className="label mt-5" htmlFor="examinee-search">
            Search the directory
          </label>
          <input
            id="examinee-search"
            className="input"
            type="search"
            placeholder="Search by name, email, Function or Department"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {needle === "" && functionFilter === "" && departmentFilter === "" ? null : (
            <ul className="mt-3 space-y-1.5" aria-label="Search results">
              {candidates.length === 0 ? (
                <li className="text-[12.5px] text-muted">No employees match.</li>
              ) : (
                candidates.map((employee) => {
                  const selected = draft.examineeIds.includes(employee.id);
                  return (
                    <li key={employee.id} className="flex items-baseline justify-between gap-4 border border-rule px-3 py-2">
                      <span className="min-w-0">
                        <span className="text-[13px] text-ink">{employee.name}</span>
                        <span className="ml-2 text-[12px] text-muted">
                          {employee.jobTitle} · {employee.functionName}
                          {employee.departmentName ? ` / ${employee.departmentName}` : ""} · {employee.email}
                        </span>
                      </span>
                      {selected ? (
                        <span className="text-[11.5px] uppercase tracking-wide text-faint">Selected</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary text-[12px]"
                          onClick={() => setDraft((current) => ({ ...current, examineeIds: [...current.examineeIds, employee.id] }))}
                        >
                          Add
                        </button>
                      )}
                    </li>
                  );
                })
              )}
            </ul>
          )}

          <h3 className="mt-6 text-[12px] font-semibold uppercase tracking-wide text-muted">Selected Examinees</h3>
          {namedEmployees.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-muted">No Examinees selected yet.</p>
          ) : (
            <ul className="mt-2 space-y-1.5" aria-label="Named Examinees">
              {namedEmployees.map((employee) => (
                <li key={employee.id} className="flex items-baseline justify-between gap-4 border border-rule px-3 py-2">
                  <span className="min-w-0">
                    <span className="text-[13px] text-ink">{employee.name}</span>
                    <span className="ml-2 text-[12px] text-muted">
                      {employee.jobTitle} · {employee.functionName}
                      {employee.departmentName ? ` / ${employee.departmentName}` : ""} · {employee.email}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-quiet p-1 text-signal"
                    aria-label={`Remove ${employee.name}`}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        examineeIds: current.examineeIds.filter((id) => id !== employee.id),
                      }))
                    }
                  >
                    <CloseIcon aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function AttemptPolicySection({
  draft,
  setDraft,
}: {
  draft: AssessmentDraft;
  setDraft: React.Dispatch<React.SetStateAction<AssessmentDraft>>;
}) {
  const policy = draft.attemptPolicy;
  const unlimited = policy.unlimitedAttempts === true;
  const timeLimitError = assessmentTimeLimitError(draft.timeLimitMinutes);
  return (
    <section className="plate scroll-mt-20" id="attempt-policy" aria-label="Attempt policy">
      <div className="plate-head">
        <SectionHeading
          title="Attempt policy"
          subtitle="One Attempt policy for the whole Assessment; each Attempt snapshots the policy it ran under."
        />
      </div>
      <div className="plate-body space-y-5">
        <div className="border-b border-rule pb-4">
          <label className="label" htmlFor="assessment-time-limit">
            Time limit (minutes) <span className="text-error">*</span>
          </label>
          <input
            id="assessment-time-limit"
            className="input w-[120px]"
            type="number"
            min={ASSESSMENT_TIME_LIMIT_MIN_MINUTES}
            max={ASSESSMENT_TIME_LIMIT_MAX_MINUTES}
            step={1}
            required
            value={draft.timeLimitMinutes}
            aria-invalid={timeLimitError !== null}
            aria-describedby={
              timeLimitError === null
                ? "assessment-time-limit-hint"
                : "assessment-time-limit-hint assessment-time-limit-error"
            }
            onChange={(event) =>
              setDraft((current) => ({ ...current, timeLimitMinutes: event.target.value }))
            }
          />
          <p id="assessment-time-limit-hint" className="mt-1 text-[12px] leading-snug text-muted">
            Required. One clock for the whole Attempt, from Start to Submit. Between{" "}
            {ASSESSMENT_TIME_LIMIT_MIN_MINUTES} and {ASSESSMENT_TIME_LIMIT_MAX_MINUTES} minutes.
          </p>
          {timeLimitError === null ? null : (
            <p id="assessment-time-limit-error" role="alert" className="mt-1 text-[12px] leading-snug text-signal">
              {timeLimitError}
            </p>
          )}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="max-attempts">
              Maximum attempts
            </label>
            <input
              id="max-attempts"
              className="input w-[120px]"
              type="number"
              min={0}
              step={1}
              value={unlimited ? "" : policy.maxAttempts}
              disabled={unlimited}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  attemptPolicy: {
                    ...current.attemptPolicy,
                    maxAttempts: Math.max(0, Math.round(Number(event.target.value) || 0)),
                  },
                }))
              }
            />
            <label className="mt-3 flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={unlimited}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    attemptPolicy: { ...current.attemptPolicy, unlimitedAttempts: event.target.checked },
                  }))
                }
              />
              Unlimited attempts
            </label>
            <p className="mt-2 text-[12px] leading-snug text-muted">
              Only finished Attempts count. The current policy is {attemptLimitText(policy)}.
            </p>
          </div>
          <div>
            <label className="label" htmlFor="aggregation">
              Final score
            </label>
            <select
              id="aggregation"
              className="select"
              value={policy.attemptAggregation}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  attemptPolicy: {
                    ...current.attemptPolicy,
                    attemptAggregation: event.target.value as AttemptPolicy["attemptAggregation"],
                  },
                }))
              }
            >
              {ATTEMPT_AGGREGATIONS.map((aggregation) => (
                <option key={aggregation} value={aggregation}>
                  {ATTEMPT_AGGREGATION_LABELS[aggregation]}
                </option>
              ))}
            </select>
            <p className="mt-2 text-[12px] leading-snug text-muted">
              The employee&apos;s Final Score for the Assessment is derived from their Attempts under this rule.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function PublishSection({
  draft,
  assessment,
  selectedQuestions,
  notReady,
  weightedCount,
  examineeCount,
  publishBlocker,
  publishError,
  publishing,
  onPublish,
  onSave,
  saving,
}: {
  draft: AssessmentDraft;
  assessment: AssessmentRecord;
  selectedQuestions: AssessmentQuestionOption[];
  notReady: AssessmentQuestionOption[];
  weightedCount: number;
  examineeCount: number;
  publishBlocker: string | null;
  publishError: string | null;
  publishing: boolean;
  onPublish: () => void;
  onSave: () => void;
  saving: boolean;
}) {
  const timeLimitError = assessmentTimeLimitError(draft.timeLimitMinutes);
  const dueDate = draft.dueDate.trim();
  return (
    <div className="space-y-6">
      <section className="plate" id="publish-summary" aria-label="Publish summary">
        <div className="plate-head">
          <SectionHeading
            title="Publish summary"
            subtitle="Every item below is frozen into an immutable version when you publish."
          />
        </div>
        <div className="plate-body">
          <dl className="grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-2">
            <SummaryItem label="Name">{draft.name.trim() || "Untitled assessment"}</SummaryItem>
            <SummaryItem label="Type">{draft.type}</SummaryItem>
            <SummaryItem label="Questions">
              {selectedQuestions.length} {selectedQuestions.length === 1 ? "Question" : "Questions"}
              {notReady.length > 0 ? ` · ${notReady.length} not ready` : ""}
            </SummaryItem>
            <SummaryItem label="Scoring">
              {weightedCount === 0
                ? "No weighted Questions — Multiple choice only"
                : `${ASSESSMENT_WEIGHT_LABELS.output} ${draft.weights.output}% · ${ASSESSMENT_WEIGHT_LABELS.prompt} ${draft.weights.prompt}% · ${ASSESSMENT_WEIGHT_LABELS.token_efficiency} ${draft.weights.token_efficiency}%`}
            </SummaryItem>
            <SummaryItem label="Attempt policy">
              {attemptLimitText(draft.attemptPolicy)} · {ATTEMPT_AGGREGATION_LABELS[draft.attemptPolicy.attemptAggregation]}
            </SummaryItem>
            <SummaryItem label="Time limit">
              {timeLimitError === null
                ? `${draft.timeLimitMinutes.trim()} minutes`
                : "Invalid — set 5–180 minutes"}
            </SummaryItem>
            <SummaryItem label="Due date">{dueDate === "" ? "No due date" : dueDate}</SummaryItem>
            <SummaryItem label="Examinees">{examineeCount} included</SummaryItem>
            <SummaryItem label="Status">
              {assessment.status === "published" ? (
                <Stamp tone="ready">Published{assessment.publishedVersion ? ` · version ${assessment.publishedVersion}` : ""}</Stamp>
              ) : (
                <Stamp tone="pending">Draft · not visible to Examinees</Stamp>
              )}
            </SummaryItem>
            <SummaryItem label="Last published">
              {assessment.publishedAt ? new Date(assessment.publishedAt).toLocaleString("en-GB") : "Never"}
            </SummaryItem>
          </dl>

          {publishBlocker === null ? null : (
            <p className="mt-5 border border-rule bg-band px-3.5 py-3 text-[12.5px] text-ink" role="status">
              <span className="note-title">Before you can publish</span>
              {publishBlocker}
            </p>
          )}
          {publishError === null ? null : (
            <p className="mt-3 border border-signal bg-signal-tint px-3.5 py-3 text-[12.5px] text-ink" role="alert">
              <span className="note-title">Publish failed</span>
              {publishError}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-secondary" onClick={onSave} disabled={saving}>
              {saving ? "Saving…" : "Save draft"}
            </button>
            <button type="button" className="btn btn-primary" onClick={onPublish} disabled={publishing || publishBlocker !== null}>
              {publishing ? "Publishing…" : assessment.status === "published" ? "Publish new version" : "Publish assessment"}
            </button>
          </div>
        </div>
      </section>

      <section className="plate" id="publish-freeze" aria-label="What publishing freezes">
        <div className="plate-head">
          <SectionHeading title="What publishing freezes" subtitle="A published version never changes under delivered work." />
        </div>
        <div className="plate-body">
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
            <li>The Questions and their order.</li>
            <li>
              The scoring weights (
              {weightedCount === 0
                ? "none: Multiple choice only, scored by its answer key"
                : "Deliverable / Prompting / Token Efficiency"}
              ).
            </li>
            <li>The Attempt policy: {attemptLimitText(draft.attemptPolicy)} · {ATTEMPT_AGGREGATION_LABELS[draft.attemptPolicy.attemptAggregation]}.</li>
            <li>
              The time limit ({timeLimitError === null ? `${draft.timeLimitMinutes.trim()} minutes` : "not set"}): one
              clock for the whole Attempt.
            </li>
            <li>
              The due date ({dueDate === "" ? "none" : dueDate}): display only, never enforced.
            </li>
            <li>The Examinee snapshot ({examineeCount} included).</li>
          </ul>
        </div>
      </section>
    </div>
  );
}

function SummaryItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-t border-rule pt-2.5">
      <dt className="text-[11px] uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  );
}
