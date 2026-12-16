"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  EMPLOYEE_ASSESSMENT_TABS,
  groupEmployeeAssessmentViewsByTab,
  resolveEmployeeAssessmentsTab,
  type EmployeeAssessmentListView,
  type EmployeeAssessmentTab,
} from "@/lib/employee-assessments-list";
import { AssessmentTable } from "./AssessmentTable";
import styles from "./AssessmentsList.module.css";

const TAB_LIST_ID = "assessments-tabs";

function tabId(tab: EmployeeAssessmentTab): string {
  return `assessments-tab-${tab}`;
}

function panelId(tab: EmployeeAssessmentTab): string {
  return `assessments-panel-${tab}`;
}

/**
 * The three Assessments-list tabs and their per-tab panels.
 *
 * Tabs are real `tablist`/`tab` buttons with arrow-key navigation and URL sync
 * (`?tab=outstanding|scoring|completed`), so home and report deep links open the
 * matching tab on load. Every tab renders its own rows (or its honest empty
 * state) and never borrows rows from another tab.
 */
export function AssessmentsTabs({
  views,
  initialTab,
}: {
  views: EmployeeAssessmentListView[];
  initialTab: EmployeeAssessmentTab;
}) {
  const [activeTab, setActiveTab] = useState<EmployeeAssessmentTab>(initialTab);
  const tabRefs = useRef<Partial<Record<EmployeeAssessmentTab, HTMLButtonElement | null>>>({});
  const groups = groupEmployeeAssessmentViewsByTab(views);

  useEffect(() => {
    function syncFromLocation(): void {
      const params = new URLSearchParams(window.location.search);
      setActiveTab(
        resolveEmployeeAssessmentsTab({
          tab: params.get("tab") ?? undefined,
          expanded: params.get("expanded") ?? undefined,
          views,
        }),
      );
    }
    window.addEventListener("popstate", syncFromLocation);
    return () => window.removeEventListener("popstate", syncFromLocation);
  }, [views]);

  function selectTab(nextTab: EmployeeAssessmentTab, moveFocus = false): void {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", nextTab);
      url.searchParams.delete("expanded");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
    if (moveFocus) tabRefs.current[nextTab]?.focus();
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    current: EmployeeAssessmentTab,
  ): void {
    const currentIndex = EMPLOYEE_ASSESSMENT_TABS.findIndex((tab) => tab.id === current);
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % EMPLOYEE_ASSESSMENT_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (currentIndex - 1 + EMPLOYEE_ASSESSMENT_TABS.length) % EMPLOYEE_ASSESSMENT_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = EMPLOYEE_ASSESSMENT_TABS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = EMPLOYEE_ASSESSMENT_TABS[nextIndex]?.id;
    if (nextTab) selectTab(nextTab, true);
  }

  return (
    <>
      <div
        className={styles.tabs}
        role="tablist"
        aria-label="Assessment status"
        id={TAB_LIST_ID}
      >
        {EMPLOYEE_ASSESSMENT_TABS.map((tab) => {
          const selected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[tab.id] = element;
              }}
              type="button"
              role="tab"
              id={tabId(tab.id)}
              className={styles.tab}
              aria-selected={selected}
              aria-controls={panelId(tab.id)}
              tabIndex={selected ? 0 : -1}
              data-assessments-tab={tab.id}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleKeyDown(event, tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {EMPLOYEE_ASSESSMENT_TABS.map((tab) => {
        const rows = groups[tab.id];
        const active = tab.id === activeTab;
        return (
          <div
            key={tab.id}
            id={panelId(tab.id)}
            className={styles.panel}
            role="tabpanel"
            aria-labelledby={tabId(tab.id)}
            tabIndex={0}
            hidden={!active}
            data-tab-panel={tab.id}
          >
            <AssessmentTable tab={tab.id} rows={rows} />
          </div>
        );
      })}
    </>
  );
}
