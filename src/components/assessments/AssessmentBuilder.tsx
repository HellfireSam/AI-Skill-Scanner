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

import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { assessmentConfigFileName } from "@/lib/assessment-config-file";
import {
  ASSESSMENT_TYPES,
  type AssessmentType,
} from "@/lib/classification-taxonomy";
import {
  BUILDER_QUESTION_TYPE_OPTIONS,
  builderFrozenWeightsText,
  builderScoringSummaryText,
  builderWeightingAppliesText,
} from "@/lib/assessment-builder-copy";
import {
  ATTEMPT_AGGREGATIONS,
  ATTEMPT_AGGREGATION_LABELS,
  attemptLimitText,
  isWeightedQuestionType,
  type AssessmentRecord,
  type AttemptPolicy,
  type DimensionWeights,
  type QuestionType,
} from "@/lib/types";
import { EmptyState, IconActionButton, IconActionLink, SectionHeading, Stamp, TypeMark } from "@/components/ui";
import { CloseIcon, EditIcon, EyeIcon, ListIcon, PlusIcon } from "@/components/icons";
import { Dialog } from "@/components/Dialog";
import { ListControls } from "@/components/ListControls";
import {
  clearExamineeIds,
  defaultExamineeDirectoryControls,
  examineeDirectorySpec,
  filterExamineeDirectoryRows,
  normalizeExamineeDirectoryControls,
  selectExamineeIds,
  sortExamineeDirectoryRows,
  toggleExamineeSelection,
  type ExamineeDirectorySort,
} from "@/lib/examinee-directory";
import type { ListControlsState } from "@/lib/list-controls";
import { AssessmentDeleteButton } from "@/components/assessments/AssessmentDeleteButton";
import styles from "@/components/assessments/AssessmentExaminees.module.css";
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
  questionOptions: initialQuestionOptions,
  functionOptions,
  employeeOptions,
  previewGate,
}: Props) {
  const [assessment, setAssessment] = useState(initialAssessment);
  const [questionOptions, setQuestionOptions] = useState(initialQuestionOptions);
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
  const weightedQuestions = selectedQuestions.filter((question) => isWeightedQuestionType(question.type));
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

  // User edits clear the last save/publish message and show Unsaved changes:
  // the status line never keeps claiming "Saved just now" over a changed draft.
  const editDraft: typeof setDraft = (action) => {
    setMessage(null);
    setDraft(action);
  };

  const setField = <K extends keyof AssessmentDraft>(key: K, value: AssessmentDraft[K]) =>
    editDraft((current) => ({ ...current, [key]: value }));

  const addQuestionOption = (question: AssessmentQuestionOption) => {
    setQuestionOptions((current) =>
      current.some((entry) => entry.id === question.id) ? current : [...current, question],
    );
    editDraft((current) =>
      current.questionIds.includes(question.id)
        ? current
        : { ...current, questionIds: [...current.questionIds, question.id] },
    );
  };

  const sectionContent: Record<SectionId, ReactNode> = {
    details: <DetailsSection draft={draft} setField={setField} />,
    questions: (
      <QuestionsSection
        assessmentId={assessment.id}
        draft={draft}
        setDraft={editDraft}
        questionOptions={questionOptions}
        selectedQuestions={selectedQuestions}
        onQuestionAdded={addQuestionOption}
      />
    ),
    scoring: <ScoringSection draft={draft} setDraft={editDraft} weightedCount={weightedQuestions.length} />,
    examinees: (
      <ExamineesSection
        draft={draft}
        setDraft={editDraft}
        functionOptions={functionOptions}
        employeeOptions={employeeOptions}
        examineeCount={examineeCount}
      />
    ),
    "attempt-policy": <AttemptPolicySection draft={draft} setDraft={editDraft} />,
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
          <a
            className="btn btn-secondary"
            href={`/api/admin/assessments/${assessment.id}/configuration/export`}
            download={assessmentConfigFileName(assessment.name)}
            title={
              dirty
                ? "Export uses the saved Assessment; save draft to export your changes."
                : "Export the saved Assessment and its Questions as a configuration file"
            }
          >
            Export config
          </a>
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
            className="text-signal"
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
        <SectionHeading title="Details" />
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
  onQuestionAdded,
}: {
  assessmentId: number;
  draft: AssessmentDraft;
  setDraft: React.Dispatch<React.SetStateAction<AssessmentDraft>>;
  questionOptions: AssessmentQuestionOption[];
  selectedQuestions: AssessmentQuestionOption[];
  onQuestionAdded: (question: AssessmentQuestionOption) => void;
}) {
  const router = useRouter();
  const [newType, setNewType] = useState<QuestionType>("open_ended");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const addQuestion = async (body: Record<string, unknown>, openConfig: boolean) => {
    setAdding(true);
    setAddError(null);
    try {
      const response = await fetch(`/api/admin/assessments/${assessmentId}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        key?: string;
        error?: string;
        question?: {
          id: number;
          key: string;
          title: string;
          type: QuestionType;
          functionName: string;
          functionSlug: string;
          ready: boolean;
          readyReason: string;
          materialValid: boolean;
          materialReason: string;
        };
      };
      if (!response.ok || !data.ok || !data.key) {
        setAddError(data.error ?? "The Question could not be created.");
        return;
      }
      if (openConfig) {
        router.push(`/admin/questions/${encodeURIComponent(data.key)}/config`);
        router.refresh();
        return;
      }
      if (!data.question) {
        setAddError("The Question was created, but it could not be added to this Assessment.");
        return;
      }
      onQuestionAdded(data.question);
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
    await addQuestion({ mode: "import", text, byteLength: file.size }, true);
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
        <SectionHeading title="Questions" />
      </div>
      <div className="plate-body">
        {selectedQuestions.length === 0 ? (
          <EmptyState title="No Questions yet" body="Use Add question or Import config to add a Question owned by this Assessment." />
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
                    <Link
                      href={`/admin/questions/${question.key}/config`}
                      className="row-title text-ink underline-offset-2 hover:underline"
                    >
                      {question.title}
                    </Link>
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
                  <IconActionLink
                    href={`/admin/questions/${question.key}/config`}
                    label={`Config ${question.title}`}
                    icon={<EditIcon aria-hidden="true" />}
                  />
                  <IconActionLink
                    href={`/admin/questions/${question.key}/examinee`}
                    label={`Preview ${question.title}`}
                    icon={<EyeIcon aria-hidden="true" />}
                  />
                  <IconActionLink
                    href={`/admin/questions/${question.key}/sessions`}
                    label={`Sessions for ${question.title}`}
                    icon={<ListIcon aria-hidden="true" />}
                  />
                  <IconActionButton
                    label={`Remove ${question.title}`}
                    icon={<CloseIcon aria-hidden="true" />}
                    className="text-signal"
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        questionIds: current.questionIds.filter((id) => id !== question.id),
                      }))
                    }
                  />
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
                {BUILDER_QUESTION_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={adding}
              onClick={() => void addQuestion({ mode: "new", type: newType }, false)}
            >
              <PlusIcon aria-hidden="true" />
              {adding ? "Adding…" : "Add question"}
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
            Add question creates a placeholder Question of the chosen type in this Assessment; open its row to
            configure it. Import config creates and owns a new Question from a saved configuration file.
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
          {builderWeightingAppliesText(weightedCount)}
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
  functionOptions,
  employeeOptions,
  examineeCount,
}: {
  draft: AssessmentDraft;
  setDraft: React.Dispatch<React.SetStateAction<AssessmentDraft>>;
  functionOptions: AssessmentFunctionOption[];
  employeeOptions: AssessmentEmployeeOption[];
  examineeCount: number;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [controls, setControls] = useState<ListControlsState<ExamineeDirectorySort>>(() =>
    defaultExamineeDirectoryControls(),
  );
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  const selectedIds = new Set(draft.examineeIds);
  const namedEmployees = draft.examineeIds
    .map((id) => employeeOptions.find((employee) => employee.id === id))
    .filter((employee): employee is AssessmentEmployeeOption => employee !== undefined);
  const spec = examineeDirectorySpec(functionOptions, employeeOptions, controls.filters.function ?? "");
  const filteredEmployees = sortExamineeDirectoryRows(
    filterExamineeDirectoryRows(employeeOptions, controls),
    controls.sort,
  );
  const matchingIds = filteredEmployees.map((employee) => employee.id);

  function openDrawer(): void {
    setDrawerOpen(true);
  }

  function closeDrawer(): void {
    setDrawerOpen(false);
  }

  function changeControls(next: ListControlsState<ExamineeDirectorySort>): void {
    setControls(normalizeExamineeDirectoryControls(next, functionOptions, employeeOptions));
  }

  function toggleEmployee(employeeId: number): void {
    setDraft((current) => ({
      ...current,
      examineeIds: toggleExamineeSelection(current.examineeIds, employeeId),
    }));
  }

  function removeEmployee(employeeId: number): void {
    setDraft((current) => ({
      ...current,
      examineeIds: current.examineeIds.filter((id) => id !== employeeId),
    }));
  }

  function selectAllMatching(): void {
    setDraft((current) => ({
      ...current,
      examineeIds: selectExamineeIds(current.examineeIds, matchingIds),
    }));
  }

  function clearMatching(): void {
    setDraft((current) => ({
      ...current,
      examineeIds: clearExamineeIds(current.examineeIds, matchingIds),
    }));
  }

  // The shared Dialog owns focus-on-open, the Tab trap, Escape/backdrop close
  // and the page scroll lock. The caller returns focus to Add examinee on close;
  // the frame retry keeps focus on the trigger after a backdrop pointer click.
  useEffect(() => {
    if (!wasOpen.current || drawerOpen) {
      wasOpen.current = drawerOpen;
      return undefined;
    }
    wasOpen.current = false;
    openButtonRef.current?.focus();
    const frame = requestAnimationFrame(() => openButtonRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [drawerOpen]);

  return (
    <>
      <section className="plate scroll-mt-20" id="examinees-selected" aria-label="Selected Examinees">
        <div className="plate-head">
          <SectionHeading
            title="Selected Examinees"
            aside={
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[12.5px] text-muted">{examineeCount} Examinees selected</span>
                <button
                  ref={openButtonRef}
                  type="button"
                  className="btn btn-primary btn-sm"
                  aria-haspopup="dialog"
                  aria-controls="examinee-drawer"
                  aria-expanded={drawerOpen}
                  onClick={openDrawer}
                >
                  <PlusIcon className="icon" aria-hidden="true" />
                  Add examinee
                </button>
              </div>
            }
          />
        </div>
        <div className="plate-body">
          {namedEmployees.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-muted">No Examinees selected yet.</p>
          ) : (
            <div className={`table-wrap ${styles.selectedTableWrap}`}>
              <table className="data" aria-label="Selected Examinees">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Job title</th>
                    <th>Function</th>
                    <th>Department</th>
                    <th>Remove</th>
                  </tr>
                </thead>
                <tbody>
                  {namedEmployees.map((employee) => (
                    <tr key={employee.id}>
                      <td>
                        <span className={styles.rowName}>{employee.name}</span>
                      </td>
                      <td className="muted">{employee.email}</td>
                      <td>{employee.jobTitle}</td>
                      <td>{employee.functionName}</td>
                      <td>{employee.departmentName ?? "—"}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-quiet btn-sm text-signal"
                          aria-label={`Remove ${employee.name}`}
                          onClick={() => removeEmployee(employee.id)}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {drawerOpen ? (
        <Dialog
          id="examinee-drawer"
          labelledBy="examinee-drawer-title"
          onClose={closeDrawer}
          panelClassName={styles.drawer}
        >
          <div className="replay-head">
            <div className="min-w-0">
              <h2 className="replay-title" id="examinee-drawer-title">
                Add examinee
              </h2>
              <p className="section-sub">
                Select employees from the directory. Changes apply to the builder draft; save the draft to keep them
              </p>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={closeDrawer}>
              <CloseIcon className="icon" aria-hidden="true" />
              Close
            </button>
          </div>

          <div className={styles.drawerBody}>
            <ListControls
              mode="controlled"
              spec={spec}
              value={controls}
              onChange={changeControls}
              resultCount={filteredEmployees.length}
              totalCount={employeeOptions.length}
              resultNoun="employee"
              resultNounPlural="employees"
            />
            <div className={styles.bulkRow}>
              <p role="status" aria-live="polite" className={styles.selectedCount}>
                {examineeCount} Examinees selected
              </p>
              <div className={styles.bulkActions}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={selectAllMatching}
                  disabled={filteredEmployees.length === 0}
                >
                  Select all matching
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={clearMatching}
                  disabled={filteredEmployees.length === 0}
                >
                  Clear matching
                </button>
              </div>
            </div>
            <div className={styles.tableScroll}>
              <table className="data" aria-label="Employee directory">
                <thead>
                  <tr>
                    <th className={styles.checkCell}>
                      <span className="sr-only">Select</span>
                    </th>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Job title</th>
                    <th>Function</th>
                    <th>Department</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEmployees.map((employee) => (
                    <tr key={employee.id}>
                      <td className={styles.checkCell}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(employee.id)}
                          aria-label={`Select ${employee.name}`}
                          onChange={() => toggleEmployee(employee.id)}
                        />
                      </td>
                      <td>
                        <span className={styles.rowName}>{employee.name}</span>
                      </td>
                      <td className="muted">{employee.email}</td>
                      <td>{employee.jobTitle}</td>
                      <td>{employee.functionName}</td>
                      <td>{employee.departmentName ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredEmployees.length === 0 ? (
                <p className={styles.emptyMatch}>No employees match those filters</p>
              ) : null}
            </div>
          </div>

          <div className={styles.drawerFoot}>
            <button type="button" className="btn btn-primary" onClick={closeDrawer}>
              Done
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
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
        <SectionHeading title="Attempt policy" />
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
          <SectionHeading title="Publish summary" />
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
              {builderScoringSummaryText(weightedCount, draft.weights)}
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
          <SectionHeading title="What publishing freezes" />
        </div>
        <div className="plate-body">
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
            <li>The Questions and their order.</li>
            <li>
              The scoring weights ({builderFrozenWeightsText(weightedCount)}).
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
      <dt className="text-[12px] font-medium text-muted">{label}</dt>
      <dd className="mt-0.5 text-ink">{children}</dd>
    </div>
  );
}
