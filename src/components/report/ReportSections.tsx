"use client";

/**
 * The Session report's section switcher (#89, restructured in #178).
 *
 * A stored record is long — a Conversation alone can hold a transcript, a
 * confirmed final response, guardrail verdicts and a full assessment — so the
 * report shows one section at a time instead of one endless scroll. The section is
 * deep-linkable (`#scoring`, `#report-scoring`, and the retired `#evidence-scoring`),
 * follows browser back/forward between sections
 * selected with the pointer, and is a proper ARIA tab set with roving focus and
 * Left/Right/Home/End keyboard navigation. The retired Overview section's deep
 * link (`#overview`) falls back to the report's first rendered section.
 *
 * The mechanism itself is the shared `SectionSwitcher` (#139); this adapter is the
 * report's configuration of it — hash syncing on, its own id namespace and the
 * click-to-scroll behaviour — so the three sectioned surfaces never diverge.
 */

import { useEffect } from "react";
import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";
import { retiredSectionFallbackHash } from "@/lib/section-switcher";

export type ReportSectionDefinition = SectionDefinition;

const HASH_ALIAS_PREFIXES = ["report-", "evidence-"] as const;

/** Sections the report used to render; their deep links fall back (#178). */
const RETIRED_SECTION_IDS = ["overview"] as const;

export function ReportSections({
  sections,
  ariaLabel = "Report sections",
}: {
  sections: ReportSectionDefinition[];
  ariaLabel?: string;
}) {
  // A deep link written before the Overview retired (#178) lands on the first
  // section the record renders — Scoring, or Transcript for an unscored
  // Conversation. The address is rewritten to that section; the shared switcher
  // is told the address moved, so Back/Forward onto a retired link lands there
  // too rather than leaving the URL naming a section the report no longer has.
  const sectionIds = sections.map((section) => section.id);
  useEffect(() => {
    const applyFallback = () => {
      const replacement = retiredSectionFallbackHash(
        window.location.hash,
        sectionIds,
        RETIRED_SECTION_IDS,
        HASH_ALIAS_PREFIXES,
      );
      if (replacement === null) return;
      window.history.replaceState(null, "", replacement);
      window.dispatchEvent(new Event("hashchange"));
    };
    applyFallback();
    window.addEventListener("hashchange", applyFallback);
    window.addEventListener("popstate", applyFallback);
    return () => {
      window.removeEventListener("hashchange", applyFallback);
      window.removeEventListener("popstate", applyFallback);
    };
  }, [sectionIds]);

  return (
    <SectionSwitcher
      sections={sections}
      ariaLabel={ariaLabel}
      idPrefix="report"
      className="scroll-mt-24"
      panelClassName="pt-6"
      hashSync
      // The switcher writes the plain `#scoring` form; `report-` matches the panel
      // ids, and `evidence-` keeps deep links written before the rename working.
      hashAliasPrefixes={HASH_ALIAS_PREFIXES}
      scrollOnSelect
    />
  );
}
