"use client";

/**
 * The Evidence Plate's section switcher (ticket #89).
 *
 * A stored record is long — a Conversation alone can hold a transcript, a
 * confirmed final response, guardrail verdicts and a full assessment — so the
 * plate shows one section at a time instead of one endless scroll. The section is
 * deep-linkable (`#scoring`, `#evidence-scoring`), follows browser back/forward between sections
 * selected with the pointer, and is a proper ARIA tab set with roving focus and
 * Left/Right/Home/End keyboard navigation.
 *
 * The mechanism itself is the shared `SectionSwitcher` (#139); this adapter is the
 * plate's configuration of it — hash syncing on, its own id namespace and the
 * click-to-scroll behaviour — so the three sectioned surfaces never diverge.
 */

import { SectionSwitcher, type SectionDefinition } from "@/components/SectionSwitcher";

export type EvidenceSectionDefinition = SectionDefinition;

export function EvidenceSections({
  sections,
  ariaLabel = "Evidence sections",
}: {
  sections: EvidenceSectionDefinition[];
  ariaLabel?: string;
}) {
  return (
    <SectionSwitcher
      sections={sections}
      ariaLabel={ariaLabel}
      idPrefix="evidence"
      className="scroll-mt-24"
      panelClassName="pt-6"
      hashSync
      hashAliasPrefix="evidence-"
      scrollOnSelect
    />
  );
}
