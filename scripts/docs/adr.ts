/**
 * Reads ADR front-matter for the generated decision index.
 *
 * Only facts the ADRs already record are read: the title, the `Status:` block and
 * the supersede/amend/extend links carried by the Status block and by the
 * record's meta paragraphs (`**Supersedes:**`, `**Amended by:**`, …), which many
 * ADRs use for the same purpose. The status text is the authority; when a record
 * has no Status line the index reports it as missing rather than inventing one.
 *
 * Relation direction matters and is read from grammar, not from position alone:
 * "amended by ADR-0053" (passive, possibly with intervening words) is an
 * `amended-by` link, while "amends ADR-0012" is an `amends` link in the other
 * direction. Meta paragraphs name their own direction in their prefix.
 */

import fs from "node:fs";
import path from "node:path";

export type AdrRelationKind =
  | "supersedes"
  | "superseded-by"
  | "amends"
  | "amended-by"
  | "extends"
  | "extended-by"
  | "depends-on"
  | "retires";

export interface AdrRelation {
  kind: AdrRelationKind;
  target: string;
}

export interface AdrRecord {
  number: string;
  title: string;
  file: string;
  status: string | null;
  relations: AdrRelation[];
}

/**
 * Relation phrases, most specific first. Passive phrases allow a few intervening
 * words ("amended operationally by") so the direction is not inverted; active
 * phrases are anchored to the present-tense verb so "amended" never matches
 * "amends".
 */
const RELATION_PATTERNS: Array<{ kind: AdrRelationKind; pattern: RegExp }> = [
  { kind: "superseded-by", pattern: /\bsuperseded\b(?:\s+[A-Za-z0-9#()/–-]+){0,4}\s+by\b/gi },
  { kind: "amended-by", pattern: /\bamended\b(?:\s+[A-Za-z0-9#()/–-]+){0,4}\s+by\b/gi },
  { kind: "extended-by", pattern: /\bextended\b(?:\s+[A-Za-z0-9#()/–-]+){0,4}\s+by\b/gi },
  { kind: "depends-on", pattern: /\bdepends\s+on\b/gi },
  { kind: "supersedes", pattern: /\bsupersedes\b/gi },
  { kind: "amends", pattern: /\bamends\b/gi },
  { kind: "extends", pattern: /\bextends\b/gi },
  { kind: "retires", pattern: /\bretires\b/gi },
];

/** Meta paragraphs many records use instead of (or beside) a Status line. */
const META_PREFIX =
  /^\*\*(?:Also\s+)?(Supersedes|Superseded by|Amends|Amended by|Extends|Extended by|Depends on|Retires|Replaced by)\b[^*]*:\*\*/i;

const META_KINDS: Readonly<Record<string, AdrRelationKind>> = {
  supersedes: "supersedes",
  "superseded by": "superseded-by",
  amends: "amends",
  "amended by": "amended-by",
  extends: "extends",
  "extended by": "extended-by",
  "depends on": "depends-on",
  retires: "retires",
  "replaced by": "superseded-by",
};

interface RelationText {
  text: string;
  /** Direction named by the container (meta prefix), used when the text has no phrase before the link. */
  defaultKind?: AdrRelationKind;
}

/** Splits a status/meta sentence into clauses on semicolons and sentence ends. */
function clauses(text: string): string[] {
  return text
    .split(/;\s*|\.\s+(?=[A-Z[])/)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length > 0);
}

function relationsIn(texts: RelationText[], selfNumber?: string): AdrRelation[] {
  const relations: AdrRelation[] = [];
  for (const { text, defaultKind } of texts) {
    const parts = clauses(text);
    for (const [clauseIndex, clause] of parts.entries()) {
      const kinds = RELATION_PATTERNS.flatMap(({ kind, pattern }) =>
        [...clause.matchAll(pattern)].map((match) => ({ kind, index: match.index ?? 0 })),
      );
      for (const link of clause.matchAll(/\[?ADR-(\d{4})\]?/g)) {
        const linkIndex = link.index ?? 0;
        // A record cannot relate to itself: a prose mention of "ADR-0044 decision 1"
        // inside ADR-0044's own amendment is a reference, not a relation.
        if (link[1] === selfNumber) continue;
        const preceding = kinds
          .filter((kind) => kind.index < linkIndex)
          .sort((left, right) => right.index - left.index)[0];
        // A meta prefix names the direction for the paragraph's opening clause, but only
        // for real markdown links; bare ADR numbers need their own relation phrase.
        const isMarkdownLink = link[0].startsWith("[");
        const kind = preceding?.kind ?? (clauseIndex === 0 && isMarkdownLink ? defaultKind : undefined);
        if (!kind) continue;
        const relation = { kind, target: link[1] };
        if (!relations.some((entry) => entry.kind === relation.kind && entry.target === relation.target)) {
          relations.push(relation);
        }
      }
    }
  }
  return relations;
}

/** The first sentence of a status block, with links kept and long clauses elided at a word boundary. */
export function shortStatus(status: string): string {
  const text = status.trim();
  const sentence = /^(.*?[.!])(?:\s|$)/.exec(text)?.[1] ?? text;
  const clean = sentence.replace(/\s+/g, " ").trim();
  if (clean.length <= 150) return clean;
  let cut = clean.slice(0, 147);
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > 80) cut = cut.slice(0, lastSpace);
  cut = cut.replace(/[\s,;:.(\-–—]+$/u, "");
  const closers = ")".repeat(Math.max(0, (cut.match(/\(/g) ?? []).length - (cut.match(/\)/g) ?? []).length))
    + "]".repeat(Math.max(0, (cut.match(/\[/g) ?? []).length - (cut.match(/\]/g) ?? []).length));
  return `${cut}…${closers}`;
}

/** Joins a status paragraph that Markdown line-wraps onto its continuation lines. */
function statusBlock(lines: string[], start: number): string {
  const parts = [lines[start].slice("**Status:**".length).trim()];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === "" || /^#{1,6}\s/.test(line) || line.startsWith("**")) break;
    parts.push(line.trim());
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function readAdrs(repositoryRoot = process.cwd()): AdrRecord[] {
  const directory = path.join(repositoryRoot, "docs", "adr");
  const files = fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".md") && /^\d{4}-/.test(name))
    .sort();
  return files.map((file) => {
    const text = fs.readFileSync(path.join(directory, file), "utf8");
    const lines = text.split("\n");
    const title = lines.find((line) => line.startsWith("# "))?.slice(2).trim() ?? file;
    const statusIndex = lines.findIndex((line) => line.startsWith("**Status:**"));
    const status = statusIndex === -1 ? null : statusBlock(lines, statusIndex);
    const metaTexts: RelationText[] = lines.flatMap((line) => {
      const match = META_PREFIX.exec(line);
      if (!match) return [];
      const kind = META_KINDS[match[1].toLowerCase()];
      // Keep the paragraph text (including any ADR link inside the bold prefix);
      // only the bold markers are formatting.
      return [{ text: line.replace(/^\*\*/, "").replace(/\*\*$/, ""), defaultKind: kind }];
    });
    const relationTexts: RelationText[] = [...(status ? [{ text: status }] : []), ...metaTexts];
    return {
      number: file.slice(0, 4),
      title,
      file,
      status,
      relations: relationsIn(relationTexts, file.slice(0, 4)),
    };
  });
}
