"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Dialog } from "@/components/Dialog";
import { CloseIcon } from "@/components/icons";
import styles from "./Dashboard.module.css";
import {
  ASSIGNMENT_STATUS_COPY,
  EMPLOYEE_TABS,
  type AssignmentState,
  type Employee,
} from "./demo-data";

/**
 * The Employees card is the only client surface of the dashboard: the status
 * tabs and the assigned-work window must genuinely work. It holds no data of
 * its own — rows and assignments come from the static demo-data module — and it
 * keeps the proposal's interactions: selecting any row (the level badge is part
 * of the row button) opens the window; Escape, the backdrop and Close dismiss
 * it and the row regains focus; tabs are a roving-tabindex tablist.
 */

const STATUS_CLASS: Record<AssignmentState, string> = {
  done: styles.statusDone,
  progress: styles.statusProgress,
  todo: styles.statusTodo,
};

function EmployeeWorkDialog({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const nameId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const counts = {
    done: employee.assignments.filter((assignment) => assignment.state === "done").length,
    progress: employee.assignments.filter((assignment) => assignment.state === "progress").length,
    todo: employee.assignments.filter((assignment) => assignment.state === "todo").length,
  };

  return (
    <Dialog
      labelledBy={nameId}
      onClose={onClose}
      initialFocus={closeRef}
      panelClassName={styles.modalWindow}
    >
      <div className={styles.modalHead}>
        <span className={`${styles.avatar} ${styles.avatarLg}`} aria-hidden="true">
          {employee.initials}
        </span>
        <div className={styles.modalIdent}>
          <h2 className={styles.modalName} id={nameId}>
            {employee.name}
          </h2>
          <p className={styles.modalMeta}>{employee.meta}</p>
        </div>
        <span className={styles.levelPill}>{employee.level}</span>
        <button
          type="button"
          ref={closeRef}
          className={styles.modalClose}
          onClick={onClose}
          aria-label="Close assigned work"
        >
          <CloseIcon />
        </button>
      </div>

      <div className={styles.modalSummary}>
        <div className={styles.sum}>
          <span className={styles.sumLabel}>Assignments finished</span>
          <strong>
            {counts.done} of {employee.assignments.length}
          </strong>
        </div>
        <div className={styles.sum}>
          <span className={styles.sumLabel}>In progress</span>
          <strong>{counts.progress}</strong>
        </div>
        <div className={styles.sum}>
          <span className={styles.sumLabel}>Not started</span>
          <strong>{counts.todo}</strong>
        </div>
      </div>

      <div className={styles.assignWrap}>
        <table className={styles.assignTable}>
          <caption className="sr-only">Assigned work progress for {employee.name}</caption>
          <thead>
            <tr>
              <th scope="col">Assignment</th>
              <th scope="col">Type</th>
              <th scope="col">Due</th>
              <th scope="col">Status</th>
              <th scope="col" style={{ textAlign: "right" }}>
                Score
              </th>
            </tr>
          </thead>
          <tbody>
            {employee.assignments.map((assignment) => (
              <tr key={assignment.name}>
                <td>{assignment.name}</td>
                <td className={styles.assignType}>{assignment.type}</td>
                <td className={styles.assignDue}>{assignment.due}</td>
                <td>
                  <span className={`${styles.status} ${STATUS_CLASS[assignment.state]}`}>
                    <i aria-hidden="true" />
                    {ASSIGNMENT_STATUS_COPY[assignment.state]}
                  </span>
                </td>
                <td
                  className={`${styles.assignScore} ${
                    assignment.score === null ? styles.assignScoreEmpty : ""
                  }`}
                >
                  {assignment.score ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={styles.modalFoot}>
        <p>Live assignment progress for the Q4 2026 programme. Scores are the Final Score of a completed assignment.</p>
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

export function EmployeesCard() {
  const [activeTabId, setActiveTabId] = useState(EMPLOYEE_TABS[0].id);
  const [selected, setSelected] = useState<Employee | null>(null);
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);

  const activeTab = EMPLOYEE_TABS.find((tab) => tab.id === activeTabId) ?? EMPLOYEE_TABS[0];

  // Returning focus happens after the window unmounts, so the trigger is still
  // on screen and focus never falls back to <body>.
  useEffect(() => {
    if (selected === null && returnFocusRef.current) {
      const trigger = returnFocusRef.current;
      returnFocusRef.current = null;
      trigger.focus();
    }
  }, [selected]);

  function selectTab(index: number) {
    const tab = EMPLOYEE_TABS[index];
    if (!tab) return;
    setActiveTabId(tab.id);
    tabRefs.current[index]?.focus();
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = EMPLOYEE_TABS.findIndex((tab) => tab.id === activeTabId);
    switch (event.key) {
      case "ArrowRight":
        selectTab((current + 1) % EMPLOYEE_TABS.length);
        break;
      case "ArrowLeft":
        selectTab((current - 1 + EMPLOYEE_TABS.length) % EMPLOYEE_TABS.length);
        break;
      case "Home":
        selectTab(0);
        break;
      case "End":
        selectTab(EMPLOYEE_TABS.length - 1);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  function openEmployee(employee: Employee, trigger: HTMLButtonElement) {
    returnFocusRef.current = trigger;
    setSelected(employee);
  }

  return (
    <section className={styles.card} aria-labelledby="employees-title">
      <div className={styles.cardHead}>
        <h2 id="employees-title" className={styles.cardTitle}>
          Employees
        </h2>
      </div>

      <div
        className={styles.tabstrip}
        role="tablist"
        aria-label="Employee assessment status"
        onKeyDown={onTabKeyDown}
      >
        {EMPLOYEE_TABS.map((tab, index) => {
          const selectedTab = tab.id === activeTabId;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selectedTab}
              aria-controls={`${baseId}-panel`}
              tabIndex={selectedTab ? 0 : -1}
              className={styles.tab}
              onClick={() => setActiveTabId(tab.id)}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeTab.id}`}
        className={styles.employeePanel}
      >
        {activeTab.employees.map((employee) => (
          <button
            key={employee.id}
            type="button"
            className={styles.employee}
            aria-haspopup="dialog"
            onClick={(event) => openEmployee(employee, event.currentTarget)}
          >
            <span className={styles.avatar} aria-hidden="true">
              {employee.initials}
            </span>
            <span className={styles.employeeMain}>
              <span className={styles.pName}>{employee.name}</span>
              <span className={styles.pMeta}>{employee.meta}</span>
            </span>
            <span className={styles.levelBadge}>{employee.level}</span>
          </button>
        ))}
      </div>

      {selected ? <EmployeeWorkDialog employee={selected} onClose={() => setSelected(null)} /> : null}
    </section>
  );
}
