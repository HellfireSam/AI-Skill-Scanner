"use client";

/**
 * The shared section switcher (generalised from the Session report, ticket #89 →
 * #139).
 *
 * A stored record or a long instrument is read one section at a time instead of
 * as one endless scroll: an ARIA tab set with a roving tab index, Left/Right/
 * Home/End keyboard operation, exactly one mounted section and a polite
 * announcement of the change. Hash syncing is opt-in — the Session report
 * deep-links (`#scoring`) and follows browser back/forward, while the Scoring tab
 * and the Validation replay log switch without touching the URL.
 *
 * `idPrefix` namespaces the tab and panel ids so two switchers on one screen
 * never collide.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { nextSectionId, sectionAnnouncement, sectionFromHash } from "@/lib/section-switcher";

export interface SectionDefinition {
  id: string;
  label: string;
  content: ReactNode;
}

export function SectionSwitcher({
  sections,
  ariaLabel = "Sections",
  idPrefix = "section",
  className = "",
  panelClassName = "",
  hashSync = false,
  hashAliasPrefixes,
  scrollOnSelect = false,
}: {
  sections: SectionDefinition[];
  /** The ARIA name of the tab set. */
  ariaLabel?: string;
  /** Namespace for the `*-tab-*` and `*-panel-*` element ids. */
  idPrefix?: string;
  /** Wrapper classes for the caller's spacing/scroll-margin needs. */
  className?: string;
  /** Extra classes for the active panel. */
  panelClassName?: string;
  /** When true, a picked section deep-links to `#id` and browser history follows. */
  hashSync?: boolean;
  /** Optional namespaced hash aliases accepted on read (`#report-scoring`, `#evidence-scoring`). */
  hashAliasPrefixes?: string | readonly string[];
  /** When true, a pointer pick scrolls the panel into view (a pick is a jump). */
  scrollOnSelect?: boolean;
}) {
  const first = sections[0]?.id ?? "";
  const [activeId, setActiveId] = useState(first);
  const panelRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ids = sections.map((section) => section.id);

  // Adopt the deep link once mounted (the server render has no hash), and follow
  // browser back/forward between sections. A section click pushes a history
  // entry, so Back returns to the section the reader came from. The dependency on
  // `sections` keeps the listener reading the current tab set.
  useEffect(() => {
    if (!hashSync) return;
    const applyHash = () => {
      const requested = sectionFromHash(window.location.hash, hashAliasPrefixes);
      if (requested && sections.some((section) => section.id === requested)) {
        setActiveId(requested);
      }
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    window.addEventListener("popstate", applyHash);
    return () => {
      window.removeEventListener("hashchange", applyHash);
      window.removeEventListener("popstate", applyHash);
    };
  }, [hashAliasPrefixes, hashSync, sections]);

  const scrollToSection = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    panel.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  }, []);

  const activate = useCallback(
    (
      id: string,
      options: { scroll?: boolean; focus?: boolean; history?: "push" | "replace" } = {},
    ) => {
      setActiveId(id);
      if (hashSync) {
        const nextHash = `#${id}`;
        if (window.location.hash !== nextHash) {
          // A pointer pick is a navigation step (Back returns to the previous
          // section); moving with the keyboard updates the address without filling
          // the history trail with focus traversal.
          const method = options.history ?? "push";
          window.history[method === "push" ? "pushState" : "replaceState"](null, "", nextHash);
        }
      }
      if (options.scroll && scrollOnSelect) scrollToSection();
      if (options.focus) tabRefs.current[id]?.focus();
    },
    [hashSync, scrollOnSelect, scrollToSection],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const nextId = nextSectionId(ids, activeId, event.key);
    if (nextId === null) return;
    event.preventDefault();
    activate(nextId, { focus: true, history: "replace" });
  };

  const active = sections.find((section) => section.id === activeId) ?? sections[0];
  if (!active) return null;
  const activeIndex = ids.indexOf(active.id);

  return (
    <div className={className}>
      <div className="mode-strip" role="tablist" aria-label={ariaLabel} onKeyDown={onKeyDown}>
        {sections.map((section) => (
          <button
            key={section.id}
            ref={(node) => {
              tabRefs.current[section.id] = node;
            }}
            id={`${idPrefix}-tab-${section.id}`}
            type="button"
            role="tab"
            aria-selected={section.id === active.id}
            {...(section.id === active.id ? { "aria-controls": `${idPrefix}-panel-${section.id}` } : {})}
            tabIndex={section.id === active.id ? 0 : -1}
            className="mode-tab"
            onClick={() => activate(section.id, { scroll: true })}
          >
            {section.label}
          </button>
        ))}
      </div>
      <div
        ref={panelRef}
        role="tabpanel"
        id={`${idPrefix}-panel-${active.id}`}
        aria-labelledby={`${idPrefix}-tab-${active.id}`}
        className={panelClassName}
        tabIndex={0}
      >
        {active.content}
      </div>
      <p className="sr-only" aria-live="polite">
        {sectionAnnouncement(activeIndex, ids.length, active.label)}
      </p>
    </div>
  );
}
