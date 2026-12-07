"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * The Evidence Plate's section switcher (ticket #89).
 *
 * A stored record is long — a Conversation alone can hold a transcript, a
 * submission, guardrail verdicts and a full assessment — so the plate shows one
 * section at a time instead of one endless scroll. The section is deep-linkable
 * (`#scoring`), follows browser back/forward, and is a proper ARIA tab set with
 * roving focus and Left/Right/Home/End keyboard navigation.
 *
 * Only the selected section's node is mounted, so the transcript is never in the
 * DOM while the reader is on the scoring section.
 */

export interface EvidenceSectionDefinition {
  id: string;
  label: string;
  content: React.ReactNode;
}

const HASH_PREFIX = "evidence-";

function sectionFromHash(hash: string): string | null {
  const value = hash.replace(/^#/, "");
  if (!value) return null;
  return value.startsWith(HASH_PREFIX) ? value.slice(HASH_PREFIX.length) : value;
}

export function EvidenceSections({
  sections,
  ariaLabel = "Evidence sections",
}: {
  sections: EvidenceSectionDefinition[];
  ariaLabel?: string;
}) {
  const first = sections[0]?.id ?? "";
  const [activeId, setActiveId] = useState(first);
  const stripRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ids = useMemo(() => sections.map((section) => section.id), [sections]);

  // Adopt the deep link once mounted (the server render has no hash), and follow
  // browser back/forward between sections. A section click pushes a history
  // entry, so Back returns to the section the reader came from.
  useEffect(() => {
    const applyHash = () => {
      const requested = sectionFromHash(window.location.hash);
      if (requested && ids.includes(requested)) setActiveId(requested);
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    window.addEventListener("popstate", applyHash);
    return () => {
      window.removeEventListener("hashchange", applyHash);
      window.removeEventListener("popstate", applyHash);
    };
  }, [ids]);

  const scrollToSection = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
    panel.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  }, []);

  const activate = useCallback(
    (id: string, options: { scroll?: boolean; focus?: boolean } = {}) => {
      setActiveId(id);
      const nextHash = `#evidence-${id}`;
      if (window.location.hash !== nextHash) {
        window.history.pushState(null, "", nextHash);
      }
      if (options.scroll) scrollToSection();
      if (options.focus) tabRefs.current[id]?.focus();
    },
    [scrollToSection],
  );

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = ids.indexOf(activeId);
    if (index < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % ids.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + ids.length) % ids.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = ids.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextId = ids[nextIndex];
    if (nextId) activate(nextId, { focus: true });
  };

  const active = sections.find((section) => section.id === activeId) ?? sections[0];
  if (!active) return null;
  const activeIndex = ids.indexOf(active.id);

  return (
    <div className="scroll-mt-24">
      <div
        ref={stripRef}
        className="mode-strip"
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
      >
        {sections.map((section) => (
          <button
            key={section.id}
            ref={(node) => {
              tabRefs.current[section.id] = node;
            }}
            id={`evidence-tab-${section.id}`}
            type="button"
            role="tab"
            aria-selected={section.id === active.id}
            aria-controls={`evidence-panel-${section.id}`}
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
        id={`evidence-panel-${active.id}`}
        aria-labelledby={`evidence-tab-${active.id}`}
        className="pt-6"
        tabIndex={0}
      >
        {active.content}
      </div>
      <p className="sr-only" aria-live="polite">
        {`Section ${activeIndex + 1} of ${ids.length}: ${active.label}`}
      </p>
    </div>
  );
}
