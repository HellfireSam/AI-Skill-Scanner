/**
 * The pure logic behind the shared section switcher (ticket #139).
 *
 * `SectionSwitcher` owns the surface: an ARIA tab set, a roving tab index, one
 * mounted section and a polite change announcement. The three decisions it makes
 * that are worth pinning without a browser live here — which section a deep-link
 * hash asks for, which section a keyboard traversal key moves to, and the sentence
 * announced after the change. The Session report, the Scoring tab's rubric groups
 * and the Validation replay log all read from these.
 */

/**
 * The section id a URL hash requests, or null when the hash names no section.
 *
 * A caller may accept namespaced deep links beside the plain one: the Session
 * report supports `#report-scoring` and its retired `#evidence-scoring` alias as
 * well as `#scoring`, and writes the plain form. A hash without an alias prefix
 * is returned as-is so plain links keep working for every caller.
 */
export function sectionFromHash(hash: string, aliasPrefixes?: string | readonly string[]): string | null {
  const value = hash.replace(/^#/, "");
  if (!value) return null;
  const prefixes = typeof aliasPrefixes === "string" ? [aliasPrefixes] : (aliasPrefixes ?? []);
  for (const prefix of prefixes) {
    if (value.startsWith(prefix)) return value.slice(prefix.length);
  }
  return value;
}

/**
 * The hash to rewrite when a deep link names a section this surface has retired —
 * the Session report's `#overview` (#178). A retired name falls back to the first
 * rendered section, which is also the section the record opens on; a live (or
 * aliased) link and an unknown one are left alone. Returns null when there is
 * nothing to rewrite, including when no section is rendered.
 */
export function retiredSectionFallbackHash(
  hash: string,
  sectionIds: readonly string[],
  retiredIds: readonly string[],
  aliasPrefixes?: string | readonly string[],
): string | null {
  const requested = sectionFromHash(hash, aliasPrefixes);
  if (requested === null || !retiredIds.includes(requested)) return null;
  const first = sectionIds[0];
  return first ? `#${first}` : null;
}

/**
 * The section a Left/Right/Home/End press moves to, or null for any other key.
 *
 * Left and Right wrap around the tab set; Home and End jump to the first and last
 * sections. Returns null when the active section is not in the list, so a stale
 * selection never throws the reader somewhere arbitrary.
 */
export function nextSectionId(ids: readonly string[], activeId: string, key: string): string | null {
  const index = ids.indexOf(activeId);
  if (index < 0) return null;
  let nextIndex: number | null = null;
  if (key === "ArrowRight") nextIndex = (index + 1) % ids.length;
  else if (key === "ArrowLeft") nextIndex = (index - 1 + ids.length) % ids.length;
  else if (key === "Home") nextIndex = 0;
  else if (key === "End") nextIndex = ids.length - 1;
  if (nextIndex === null) return null;
  return ids[nextIndex] ?? null;
}

/** The polite live-region sentence announced after a section change. */
export function sectionAnnouncement(index: number, total: number, label: string): string {
  return `Section ${index + 1} of ${total}: ${label}`;
}
