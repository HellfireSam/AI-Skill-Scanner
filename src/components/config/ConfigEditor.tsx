"use client";

/**
 * The per-Question config workbench shell (#181).
 *
 * The one large client component is split: the draft hook owns every authored
 * value and the save seam, the per-tab modules render the four task surfaces, and
 * this shell is the page-level client component that owns the active tab. The
 * Validation rail is passed in as children and rendered in the aside beside the
 * workbench, so the aside and the workbench can share the tab state — the
 * replay-log edit links (#183) use `useConfigTabNavigation` to close the log,
 * switch to the matching tab and scroll its section into view.
 *
 * A Question's Type is fixed at creation, so there is no type-change state, dialog
 * or warning: the tab list is the pure, type-dependent `configTabsFor` helper.
 */

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  configTabsFor,
  initialConfigTab,
  type ConfigTab,
} from "@/lib/question-config";
import { Dialog } from "@/components/Dialog";
import { DangerZone } from "@/components/config/DangerZone";
import { AgentTab } from "@/components/config/AgentTab";
import { QuestionTab } from "@/components/config/QuestionTab";
import { ReferenceTab } from "@/components/config/ReferenceTab";
import { ScoringTabPanel } from "@/components/config/ScoringTabPanel";
import { useConfigurationDraft } from "@/components/config/useConfigurationDraft";
import type { EditableField } from "@/components/config/scoring/types";
import type { ConfigurationWorkbench } from "@/lib/configuration-service";

/** The tab navigation seam the Validation rail and replay log share (#183). */
export interface ConfigTabNavigation {
  activeTab: ConfigTab;
  /** Switch to a tab and, when given, scroll that section into view. */
  navigateToConfigTab: (tab: ConfigTab, sectionId?: string) => void;
}

const ConfigTabNavigationContext = createContext<ConfigTabNavigation | null>(null);

/** Read the page-level tab ownership; safe to call outside the workbench shell. */
export function useConfigTabNavigation(): ConfigTabNavigation {
  return (
    useContext(ConfigTabNavigationContext) ?? {
      activeTab: "question",
      navigateToConfigTab: () => undefined,
    }
  );
}

interface Props {
  workbench: ConfigurationWorkbench;
  functions: { id: number; slug: string; name: string }[];
  /** Deployment allowlist; the Agent tab may only choose from these models. */
  approvedModels: string[];
  /** Recorded Attempt count, so the archive / delete dialog can warn. */
  attempts: number;
  /** Every field of the constant Conversation catalogue, for the Scoring default library. */
  defaultConversationLibraryFields: EditableField[];
  /** The constant catalogue's provenance label, shown in the default library. */
  conversationInstrumentVersion: string;
  /** The Validation rail, rendered in the aside beside the workbench. */
  children?: ReactNode;
}

interface TabRequest {
  tab: ConfigTab;
  sectionId?: string;
}

export function ConfigEditor({
  workbench,
  functions,
  approvedModels,
  attempts,
  defaultConversationLibraryFields,
  conversationInstrumentVersion,
  children,
}: Props) {
  const question = workbench.question;
  const tabs = configTabsFor(question.type);
  const draft = useConfigurationDraft({ workbench, approvedModels });
  const [tabRequest, setTabRequest] = useState<TabRequest>(() => ({ tab: initialConfigTab(question.type) }));
  const activeTab = tabs.some((tab) => tab.id === tabRequest.tab) ? tabRequest.tab : tabs[0].id;

  const navigateToConfigTab = (tab: ConfigTab, sectionId?: string) => setTabRequest({ tab, sectionId });
  // Scrolling happens after the tab panel has mounted, so the section exists.
  useEffect(() => {
    if (!tabRequest.sectionId) return;
    const sectionId = tabRequest.sectionId;
    requestAnimationFrame(() => document.getElementById(sectionId)?.scrollIntoView({ block: "start" }));
  }, [tabRequest]);

  return (
    <ConfigTabNavigationContext.Provider value={{ activeTab, navigateToConfigTab }}>
      <div className="grid items-start gap-6 xl:grid-cols-12">
        <div className="order-2 min-w-0 xl:order-1 xl:col-span-8">
          <div className="min-w-0 space-y-6">
            <div
              className="mode-strip"
              role="tablist"
              aria-label="Configuration sections"
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const index = tabs.findIndex((tab) => tab.id === activeTab);
                const next =
                  event.key === "ArrowRight" ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
                navigateToConfigTab(tabs[next].id);
                requestAnimationFrame(() => document.getElementById(`mode-tab-${tabs[next].id}`)?.focus());
              }}
            >
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  id={`mode-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  tabIndex={activeTab === tab.id ? 0 : -1}
                  className="mode-tab"
                  onClick={() => navigateToConfigTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-plate px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void draft.save()}
                  disabled={draft.saving}
                >
                  {draft.saving ? "Saving…" : "Save"}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void draft.saveAndValidate()}
                  disabled={draft.saving}
                >
                  {draft.saving ? "Saving…" : "Save & validate"}
                </button>
                <button
                  ref={draft.dangerTriggerRef}
                  type="button"
                  className="btn btn-quiet text-[13px]"
                  onClick={draft.openDanger}
                >
                  Archive / delete
                </button>
              </div>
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

            {draft.message ? (
              <div
                // The save-bar cluster: a refusal (including the goal/limit rule,
                // #144) is announced as an alert beside the save actions; a success
                // is status.
                role={draft.message.kind === "ok" ? "status" : "alert"}
                className={`border px-3.5 py-3 text-[12px] leading-relaxed ${
                  draft.message.kind === "ok"
                    ? "border-ready bg-ready-tint text-ink"
                    : "border-signal bg-signal-tint text-ink"
                }`}
              >
                <span className="note-title">{draft.message.kind === "ok" ? "Saved" : "Not saved"}</span>
                {draft.message.text}
              </div>
            ) : null}

            <div
              role="tabpanel"
              id={`mode-panel-${activeTab}`}
              aria-labelledby={`mode-tab-${activeTab}`}
              className="space-y-6"
            >
              {activeTab === "question" ? <QuestionTab draft={draft} functions={functions} /> : null}
              {activeTab === "assessment" ? (
                <ScoringTabPanel
                  draft={draft}
                  defaultConversationLibraryFields={defaultConversationLibraryFields}
                  conversationInstrumentVersion={conversationInstrumentVersion}
                />
              ) : null}
              {activeTab === "agent" ? <AgentTab draft={draft} approvedModels={approvedModels} /> : null}
              {activeTab === "validation" ? <ReferenceTab draft={draft} /> : null}
            </div>
          </div>
        </div>

        <aside className="order-1 min-w-0 lg:mb-2 xl:order-2 xl:col-span-4">
          <div className="space-y-6">{children}</div>
        </aside>
      </div>
    </ConfigTabNavigationContext.Provider>
  );
}
