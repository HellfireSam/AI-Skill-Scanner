"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ListControls } from "@/components/ListControls";
import {
  EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC,
  EMPLOYEE_ASSESSMENT_TABS,
  applyEmployeeAssessmentListControls,
  groupEmployeeAssessmentViewsByTab,
  resolveEmployeeAssessmentsTab,
  type EmployeeAssessmentListView,
  type EmployeeAssessmentListSort,
  type EmployeeAssessmentTab,
} from "@/lib/employee-assessments-list";
import {
  listControlsHref,
  parseListControls,
  type ListControlsState,
} from "@/lib/list-controls";
import { AssessmentTable } from "./AssessmentTable";
import styles from "./AssessmentsList.module.css";

const TAB_LIST_ID = "assessments-tabs";
const PATHNAME = "/employee/assessments";

function tabId(tab: EmployeeAssessmentTab): string {
  return `assessments-tab-${tab}`;
}

function panelId(tab: EmployeeAssessmentTab): string {
  return `assessments-panel-${tab}`;
}

function sameFacets(
  left: Readonly<Record<string, string>>,
  right: Readonly<Record<string, string>>,
): boolean {
  return EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC.facets.every(
    (facet) => (left[facet.name] ?? "") === (right[facet.name] ?? ""),
  );
}

/**
 * The two Assessments-list tabs, the shared List controls toolbar and the
 * per-tab tables (#417).
 *
 * Tabs are real `tablist`/`tab` buttons with arrow-key navigation and URL sync
 * (`?tab=outstanding|completed`; legacy `?tab=scoring` resolves to Completed).
 * The toolbar's keyword, Assessment type, Status and Sort by state is URL-held
 * (`q`, `type`, `status`, `sort`) but filters and sorts the loaded views
 * client-side, so the count and empty state update live and browser Back or a
 * copied URL restores the view.
 */
export function AssessmentsTabs({
  views,
  initialTab,
  initialControls,
}: {
  views: EmployeeAssessmentListView[];
  initialTab: EmployeeAssessmentTab;
  initialControls: ListControlsState<EmployeeAssessmentListSort>;
}) {
  const [activeTab, setActiveTab] = useState<EmployeeAssessmentTab>(initialTab);
  const [controls, setControls] = useState(initialControls);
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
      setControls(parseListControls(params, EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC));
    }
    syncFromLocation();
    window.addEventListener("popstate", syncFromLocation);
    return () => window.removeEventListener("popstate", syncFromLocation);
  }, [views]);

  function writeUrl(
    nextTab: EmployeeAssessmentTab,
    nextControls: ListControlsState<EmployeeAssessmentListSort>,
    mode: "push" | "replace",
  ): void {
    if (typeof window === "undefined") return;
    const href = listControlsHref(PATHNAME, nextControls, EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC, [
      { name: "tab", value: nextTab },
    ]);
    const hash = window.location.hash;
    const state = window.history.state;
    if (mode === "push") {
      window.history.pushState(state, "", `${href}${hash}`);
    } else {
      window.history.replaceState(state, "", `${href}${hash}`);
    }
  }

  function commitControls(next: ListControlsState<EmployeeAssessmentListSort>): void {
    // Typing in the keyword holds the URL without flooding the history; facet,
    // sort and tab changes each add an entry so Back steps through the views.
    const keywordOnly =
      next.keyword !== controls.keyword &&
      next.sort === controls.sort &&
      sameFacets(next.filters, controls.filters);
    setControls(next);
    writeUrl(activeTab, next, keywordOnly ? "replace" : "push");
  }

  function selectTab(nextTab: EmployeeAssessmentTab, moveFocus = false): void {
    setActiveTab(nextTab);
    writeUrl(nextTab, controls, "push");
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

  const filteredByTab: Record<EmployeeAssessmentTab, EmployeeAssessmentListView[]> = {
    outstanding: applyEmployeeAssessmentListControls(groups.outstanding, controls),
    completed: applyEmployeeAssessmentListControls(groups.completed, controls),
  };
  const activeTotal = groups[activeTab].length;
  const activeFiltered = filteredByTab[activeTab].length;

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

      <ListControls<EmployeeAssessmentListSort>
        spec={EMPLOYEE_ASSESSMENT_LIST_CONTROLS_SPEC}
        value={controls}
        onChange={commitControls}
        resultCount={activeFiltered}
        totalCount={activeFiltered === activeTotal ? undefined : activeTotal}
        resultNoun="assessment"
        resultNounPlural="assessments"
        className={styles.toolbar}
      />

      {EMPLOYEE_ASSESSMENT_TABS.map((tab) => {
        const rows = filteredByTab[tab.id];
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
            <AssessmentTable tab={tab.id} rows={rows} tabTotal={groups[tab.id].length} />
          </div>
        );
      })}
    </>
  );
}
