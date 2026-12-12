"use client";

/**
 * The per-Question config workbench shell (#181, T-R1-273 #318).
 *
 * The page is a three-column workbench: the **Index** on the left groups the
 * Question's surfaces and opens exactly one at a time, the active section renders
 * in the middle, and the **Validation** rail is the sticky third column. The old
 * top tab strip and full-width save bar are gone; Save and Save & validate live in
 * the Validation panel, and the configuration-file actions and Archive / delete
 * sit in the Configuration plate at the end of Question design.
 *
 * The one large client component is split: the draft hook owns every authored
 * value and the save seam, the section modules render one surface each, and this
 * shell owns the open section. Two small contexts share the shell with its
 * children: the navigation seam the Validation replay log uses to jump to a
 * section, and the save seam the Validation panel uses for its Save actions.
 */

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  CONFIG_SECTION_GROUP_LABELS,
  configSectionsFor,
  initialConfigSection,
  type ConfigSectionGroup,
  type ConfigSectionId,
} from "@/lib/question-config";
import { Dialog } from "@/components/Dialog";
import { DangerZone } from "@/components/config/DangerZone";
import { AgentSection } from "@/components/config/AgentTab";
import { QuestionSection } from "@/components/config/QuestionTab";
import { ReferenceSection } from "@/components/config/ReferenceTab";
import { ScoringSection } from "@/components/config/ScoringTabPanel";
import { useConfigurationDraft, type DraftMessage } from "@/components/config/useConfigurationDraft";
import {
  exportConfigUnavailableReason,
  parseQuestionConfigFile,
  questionConfigFileName,
} from "@/lib/question-config-file";
import type { EditableField } from "@/components/config/scoring/types";
import type { ConfigurationWorkbench } from "@/lib/configuration-service";

/** The Index navigation seam the Validation replay log shares (#183, #318). */
export interface ConfigNavigation {
  activeSection: ConfigSectionId;
  /** Switch the workbench to a section and, when given, scroll its plate into view. */
  navigateToConfigSection: (section: ConfigSectionId, plateId?: string) => void;
}

const ConfigNavigationContext = createContext<ConfigNavigation | null>(null);

/** Read the page-level section ownership; safe to call outside the workbench shell. */
export function useConfigNavigation(): ConfigNavigation {
  return (
    useContext(ConfigNavigationContext) ?? {
      activeSection: "question-design",
      navigateToConfigSection: () => undefined,
    }
  );
}

/** The save seam the Validation panel renders its Save actions from (#318). */
export interface ConfigSave {
  save: () => Promise<void>;
  saveAndValidate: () => Promise<void>;
  saving: boolean;
}

const ConfigSaveContext = createContext<ConfigSave | null>(null);

export function useConfigSave(): ConfigSave {
  return (
    useContext(ConfigSaveContext) ?? {
      save: async () => undefined,
      saveAndValidate: async () => undefined,
      saving: false,
    }
  );
}

interface Props {
  workbench: ConfigurationWorkbench;
  functions: { id: number; slug: string; name: string }[];
  /** Deployment allowlist; the Agent section may only choose from these models. */
  approvedModels: string[];
  /** Recorded Attempt count, so the archive / delete dialog can warn. */
  attempts: number;
  /** The one global 4D rubric-field library, for the Scoring default library (#188). */
  libraryFields: EditableField[];
  /** The Validation rail, rendered in the sticky third column. */
  children?: ReactNode;
}

interface SectionRequest {
  section: ConfigSectionId;
  plateId?: string;
}

export function ConfigEditor({
  workbench,
  functions,
  approvedModels,
  attempts,
  libraryFields,
  children,
}: Props) {
  const question = workbench.question;
  const sections = configSectionsFor(question.type);
  const draft = useConfigurationDraft({ workbench, approvedModels });
  const [request, setRequest] = useState<SectionRequest>(() => ({
    section: initialConfigSection(question.type),
  }));
  const activeSection = sections.some((section) => section.id === request.section)
    ? request.section
    : sections[0].id;

  // Export config (#208) reads the saved version server-side; Import config
  // (#209) parses the picked file against the same contract and loads it as an
  // unsaved draft, so Save stays the only writer. Interim (#318): both live in the
  // Configuration plate until the file-actions ticket moves Export to the head and
  // Import to the New question page.
  const configurationVersion = question.configurationVersion;
  const exportReason = exportConfigUnavailableReason(configurationVersion);
  const [importError, setImportError] = useState<string | null>(null);
  const importConfigurationFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clearing the value lets the Admin pick the same file again after a refusal.
    event.target.value = "";
    if (!file) return;
    setImportError(null);
    if (draft.hasUnsavedEdits) {
      const discard = window.confirm(
        "Importing this file replaces the unsaved changes in the editor. Continue?",
      );
      if (!discard) return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      setImportError("The configuration file could not be read.");
      return;
    }
    const parsed = parseQuestionConfigFile(text, {
      questionKey: question.key,
      questionType: question.type,
      byteLength: file.size,
    });
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    draft.loadImportedConfiguration(parsed.file.snapshot);
  };

  const navigateToConfigSection = (section: ConfigSectionId, plateId?: string) =>
    setRequest({ section, plateId });

  // Scrolling happens after the requested plate has mounted, so the section exists.
  useEffect(() => {
    if (!request.plateId) return;
    const plateId = request.plateId;
    requestAnimationFrame(() => document.getElementById(plateId)?.scrollIntoView({ block: "start" }));
  }, [request]);

  // One ordered group per group value, for the Index headings.
  const groups: { group: ConfigSectionGroup; sections: typeof sections }[] = [];
  for (const section of sections) {
    const existing = groups.find((entry) => entry.group === section.group);
    if (existing) existing.sections.push(section);
    else groups.push({ group: section.group, sections: [section] });
  }
  const position = sections.findIndex((section) => section.id === activeSection) + 1;

  const activeTabId = `config-tab-${activeSection}`;
  const activePanelId = `config-panel-${activeSection}`;

  const handleIndexKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = sections.findIndex((section) => section.id === activeSection);
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? sections.length - 1
          : (index + step + sections.length) % sections.length;
    const next = sections[nextIndex];
    navigateToConfigSection(next.id);
    requestAnimationFrame(() => document.getElementById(`config-tab-${next.id}`)?.focus());
  };

  const sectionContent = (() => {
    if (activeSection === "question-design" || activeSection === "capabilities" || activeSection === "guardrails" || activeSection === "attempt-policy") {
      return <QuestionSection draft={draft} functions={functions} section={activeSection} />;
    }
    if (activeSection === "scoring-dimensions" || activeSection === "rubric-fields" || activeSection === "answer-options") {
      return <ScoringSection draft={draft} libraryFields={libraryFields} section={activeSection} />;
    }
    if (activeSection === "agent-configuration" || activeSection === "limits") {
      return <AgentSection draft={draft} approvedModels={approvedModels} section={activeSection} />;
    }
    return <ReferenceSection draft={draft} section={activeSection} />;
  })();

  const configurationPlate = (
    <section className="plate scroll-mt-20" id="configuration">
      <div className="plate-head">
        <div>
          <h2 className="section-title">Configuration</h2>
          <p className="section-sub">
            Export the configuration from the page-head download icon once the file-actions ticket lands; import a
            configuration file on the New question page. Archive or delete this Question here.
          </p>
        </div>
      </div>
      <div className="plate-body flex flex-wrap items-center gap-2">
        <label className="btn btn-secondary cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ink">
          Import config
          <input
            type="file"
            accept=".json"
            className="sr-only"
            aria-label="Configuration file to import"
            onChange={(event) => void importConfigurationFile(event)}
          />
        </label>
        {exportReason === null && configurationVersion !== null ? (
          <a
            className="btn btn-secondary"
            href={`/api/admin/questions/${encodeURIComponent(question.key)}/configuration/export`}
            download={questionConfigFileName(question.key, configurationVersion)}
          >
            Export config
          </a>
        ) : (
          <>
            <button type="button" className="btn btn-secondary" disabled aria-describedby="export-config-reason">
              Export config
            </button>
            <span id="export-config-reason" className="text-[12px] leading-snug text-muted">
              {exportReason}
            </span>
          </>
        )}
        <span className="flex-1" />
        <button
          ref={draft.dangerTriggerRef}
          type="button"
          className="btn btn-quiet text-[13px] text-signal"
          onClick={draft.openDanger}
        >
          Archive / delete
        </button>
      </div>
      {importError === null ? null : (
        <div role="alert" className="mx-4 mb-4 border border-signal bg-signal-tint px-3.5 py-3 text-[12px] leading-relaxed text-ink sm:mx-5">
          <span className="note-title">Import failed</span>
          {importError}
        </div>
      )}
    </section>
  );

  const messageBlock = draft.message ? <DraftMessageBlock message={draft.message} /> : null;

  return (
    <ConfigNavigationContext.Provider value={{ activeSection, navigateToConfigSection }}>
      <ConfigSaveContext.Provider
        value={{ save: draft.save, saveAndValidate: draft.saveAndValidate, saving: draft.saving }}
      >
        <div className="config-workbench">
          <aside className="config-index" aria-label="Question configuration sections">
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
              aria-label="Configuration sections"
              onKeyDown={handleIndexKeyDown}
            >
              {groups.map((entry) => (
                <div key={entry.group} className="config-index-group" role="presentation">
                  <span className="config-index-group-label">{CONFIG_SECTION_GROUP_LABELS[entry.group]}</span>
                  {entry.sections.map((section) => (
                    <button
                      key={section.id}
                      id={`config-tab-${section.id}`}
                      type="button"
                      role="tab"
                      aria-selected={activeSection === section.id}
                      aria-controls={activeSection === section.id ? activePanelId : undefined}
                      tabIndex={activeSection === section.id ? 0 : -1}
                      className="config-index-link"
                      onClick={() => navigateToConfigSection(section.id)}
                    >
                      {section.label}
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            <p className="config-index-foot">One section at a time. Save &amp; validate lives in Validation.</p>
          </aside>

          <div className="config-main">
            <div
              role="tabpanel"
              id={activePanelId}
              aria-labelledby={activeTabId}
              className="min-w-0 space-y-6"
            >
              {sectionContent}
              {activeSection === "question-design" ? configurationPlate : null}
            </div>
          </div>

          <aside className="config-rail" aria-label="Validation">
            {messageBlock}
            <div className="space-y-6">{children}</div>
          </aside>
        </div>

        {draft.dangerOpen ? (
          <Dialog labelledBy="lifecycle-title" onClose={draft.closeDanger}>
            <DangerZone
              questionKey={question.key}
              archived={question.archived}
              attempts={attempts}
              onClose={draft.closeDanger}
            />
          </Dialog>
        ) : null}
      </ConfigSaveContext.Provider>
    </ConfigNavigationContext.Provider>
  );
}

/** The save-bar message, now shown above the Validation rail (#318). */
function DraftMessageBlock({ message }: { message: DraftMessage }) {
  return (
    <div
      role={message.kind === "error" ? "alert" : "status"}
      className={`border px-3.5 py-3 text-[12px] leading-relaxed ${
        message.kind === "ok"
          ? "border-ready bg-ready-tint text-ink"
          : message.kind === "info"
            ? "border-rule bg-band text-ink"
            : "border-signal bg-signal-tint text-ink"
      }`}
    >
      <span className="note-title">
        {message.kind === "ok" ? "Saved" : message.kind === "info" ? "Imported" : "Not saved"}
      </span>
      {message.text}
    </div>
  );
}
