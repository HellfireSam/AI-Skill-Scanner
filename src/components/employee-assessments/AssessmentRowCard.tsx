"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Stamp } from "@/components/ui";
import {
  parseExpandedAssessmentIds,
  type EmployeeAssessmentListView,
} from "@/lib/employee-assessments-list";
import styles from "./AssessmentsList.module.css";

/**
 * One delivered Assessment on `/employee/assessments` (#342, T-20261214-006).
 *
 * The view is mapped on the server from the canonical read model; this client
 * component only owns the Attempts expansion (keyboard button with
 * `aria-expanded`/`aria-controls`, Escape collapses). It never recomputes the
 * Final Score, Attempt state or Questions done.
 */
export function AssessmentRowCard({
  view,
  defaultExpanded,
}: {
  view: EmployeeAssessmentListView;
  defaultExpanded: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // The page honours `?expanded=<assessmentId>` on load (the View Attempts
  // target). Keep the state in sync if the query changes on a client navigation.
  useEffect(() => {
    setExpanded(defaultExpanded);
  }, [defaultExpanded]);

  function syncExpandedInUrl(nextExpanded: boolean): void {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      const current = new Set(parseExpandedAssessmentIds(url.searchParams.get("expanded") ?? undefined));
      if (nextExpanded) current.add(view.assessmentId);
      else current.delete(view.assessmentId);
      if (current.size === 0) url.searchParams.delete("expanded");
      else url.searchParams.set("expanded", [...current].sort((left, right) => left - right).join(","));
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    } catch {
      // URL sync is a convenience; the expansion itself still works.
    }
  }

  function toggleExpanded(): void {
    setExpanded((current) => {
      const next = !current;
      syncExpandedInUrl(next);
      return next;
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== "Escape" || !expanded) return;
    event.stopPropagation();
    setExpanded(false);
    syncExpandedInUrl(false);
    toggleRef.current?.focus();
  }

  const headingId = `${view.rowId}-title`;

  return (
    <article
      id={view.rowId}
      className={styles.row}
      aria-labelledby={headingId}
      data-assessment-row
      data-assessment-id={view.assessmentId}
      data-state={view.state}
      onKeyDown={handleKeyDown}
    >
      <div className={styles.titleLine}>
        <h2 id={headingId} className="row-title">
          {view.name}
        </h2>
        <Stamp tone={view.stateTone}>{view.stateLabel}</Stamp>
      </div>

      {view.description ? <p className={styles.description}>{view.description}</p> : null}

      {view.finalScore ? (
        <p className={styles.finalScore} data-final-score>
          <span className={styles.finalScoreLabel}>{view.finalScore.label}</span>
          {view.finalScore.numeric ? (
            <>
              {" "}
              <strong className={styles.finalScoreValue} data-final-score-value>
                {view.finalScore.value}
              </strong>
            </>
          ) : (
            <>
              {" · "}
              <span className={styles.finalScoreValue} data-final-score-value>
                {view.finalScore.value}
              </span>
            </>
          )}
          <span className={styles.finalScoreContext}> · {view.finalScore.context}</span>
        </p>
      ) : null}

      <dl className={styles.metaGrid}>
        <div className={styles.metaItem}>
          <dt className={styles.metaLabel}>Questions done</dt>
          <dd className={styles.metaValue} data-questions-done>
            {view.progressValue}
          </dd>
        </div>
        <div className={styles.metaItem}>
          <dt className={styles.metaLabel}>Attempts used</dt>
          <dd className={styles.metaValue} data-attempts-used>
            {view.attemptsValue}
          </dd>
        </div>
        <div className={styles.metaItem}>
          <dt className={styles.metaLabel}>Due date</dt>
          <dd
            className={`${styles.metaValue} ${styles.dueMuted}`}
            data-due-date
            data-due-status={view.dueDateStatus}
          >
            {view.dueDateLabel}
          </dd>
        </div>
      </dl>

      <div className={styles.actions}>
        {view.actions.map((action) => (
          <Link
            key={action.kind}
            href={action.href}
            className={`btn ${action.primary ? "btn-primary" : "btn-secondary"} ${styles.action}`}
            aria-label={action.ariaLabel}
          >
            {action.label}
          </Link>
        ))}
        {view.canExpand ? (
          <button
            ref={toggleRef}
            type="button"
            className={`btn btn-secondary btn-sm ${styles.toggle}`}
            aria-expanded={expanded}
            aria-controls={view.expandedId}
            aria-label={
              expanded ? view.attemptsToggleAriaLabelExpanded : view.attemptsToggleAriaLabel
            }
            onClick={toggleExpanded}
          >
            {expanded ? view.attemptsToggleLabelExpanded : view.attemptsToggleLabel}
          </button>
        ) : null}
        {view.actionNotice ? <span className="helper">{view.actionNotice}</span> : null}
      </div>

      {view.canExpand ? (
        <div
          id={view.expandedId}
          className={styles.attemptsRegion}
          role="region"
          aria-label={view.attemptsRegionLabel}
          data-attempts-region
          hidden={!expanded}
        >
          <div className={styles.attemptsHead}>
            <h3 className={styles.attemptsTitle}>{view.attemptsRegionLabel}</h3>
            {view.remainingLabel ? (
              <span className="helper" data-attempts-remaining>
                {view.remainingLabel}
              </span>
            ) : null}
          </div>
          <ul className={styles.attemptList}>
            {view.attempts.map((attempt) => (
              <li
                key={attempt.attemptId}
                className={styles.attempt}
                data-attempt-number={attempt.attemptNumber}
                data-attempt-kind={attempt.kind}
              >
                <div className={styles.attemptMain}>
                  <span className={styles.attemptLabel}>{attempt.label}</span>
                  {attempt.isFinalScoreSource ? (
                    <span className="helper" data-final-score-source>
                      Final Score source
                    </span>
                  ) : null}
                  {attempt.kind === "completed" ? (
                    <>
                      {attempt.scoreLabel ? (
                        <span className={styles.attemptScore} data-attempt-score>
                          {attempt.scoreLabel}
                        </span>
                      ) : null}
                      {attempt.dateLabel ? (
                        <span className="helper" data-attempt-date>
                          {attempt.dateLabel}
                        </span>
                      ) : null}
                    </>
                  ) : attempt.kind === "scoring" ? (
                    <>
                      <span className={styles.attemptStatus} data-attempt-status>
                        {attempt.statusLabel}
                      </span>
                      {attempt.dateLabel ? (
                        <span className="helper" data-attempt-date>
                          {attempt.dateLabel}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <span className={styles.attemptStatus} data-attempt-status>
                        {attempt.statusLabel}
                      </span>
                      {attempt.progressLabel ? (
                        <span className="helper" data-attempt-progress>
                          {attempt.progressLabel}
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
                <div className={styles.attemptActions}>
                  {attempt.reportHref ? (
                    <Link
                      href={attempt.reportHref}
                      className="btn btn-secondary btn-sm"
                      aria-label={attempt.viewReportAriaLabel}
                    >
                      View report
                    </Link>
                  ) : null}
                  {attempt.resumeHref ? (
                    <Link
                      href={attempt.resumeHref}
                      className="btn btn-primary btn-sm"
                      aria-label={attempt.resumeAriaLabel}
                    >
                      Resume
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}
