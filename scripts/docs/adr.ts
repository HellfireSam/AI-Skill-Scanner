/**
 * Reads ADR front-matter for the generated decision index.
 *
 * Only facts the ADRs already record are read: the title, the `Status:` line and
 * the supersede/amend/extend links carried by the Status line and by the record's
 * meta lines (`**Supersedes:**`, `**Amended by:**`, …), which many ADRs use for
 * the same purpose. The status text is the authority; when a record has no Status
 * line the index reports it as missing rather than inventing one.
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

/** Relation phrases, most specific first so "superseded by" wins over "supersedes". */
const RELATION_PATTERNS: Array<{ kind: AdrRelationKind; pattern: RegExp }> = [
  { kind: "superseded-by", pattern: /superseded by/gi },
  { kind: "amended-by", pattern: /amended by/gi },
  { kind: "extended-by", pattern: /extended by/gi },
  { kind: "depends-on", pattern: /depends on/gi },
  { kind: "supersedes", pattern: /supersedes/gi },
  { kind: "amends", pattern: /\bamend(?:s|ed)?\b/gi },
  { kind: "extends", pattern: /\bextends\b/gi },
  { kind: "retires", pattern: /retires/gi },
];

/** Meta lines many records use instead of (or beside) a Status line. */
const META_PREFIXES = [
  "**Supersedes:**",
  "**Superseded by:**",
  "**Amends:**",
  "**Amended by:**",
  "**Extends:**",
  "**Extended by:**",
  "**Depends on:**",
  "**Retires:**",
  "**Replaced by:**",
];

/** Splits a status/meta sentence into clauses on semicolons and sentence ends. */
function clauses(text: string): string[] {
  return text
    .split(/;\s*|\.\s+(?=[A-Z[])/)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length > 0);
}

function relationsIn(texts: string[]): AdrRelation[] {
  const relations: AdrRelation[] = [];
  for (const text of texts) {
    for (const clause of clauses(text)) {
      const kinds = RELATION_PATTERNS.flatMap(({ kind, pattern }) =>
        [...clause.matchAll(pattern)].map((match) => ({ kind, index: match.index ?? 0 })),
      );
      for (const link of clause.matchAll(/\[?ADR-(\d{4})\]?/g)) {
        const linkIndex = link.index ?? 0;
        const preceding = kinds
          .filter((kind) => kind.index < linkIndex)
          .sort((left, right) => right.index - left.index)[0];
        if (!preceding) continue;
        const relation = { kind: preceding.kind, target: link[1] };
        if (!relations.some((entry) => entry.kind === relation.kind && entry.target === relation.target)) {
          relations.push(relation);
        }
      }
    }
  }
  return relations;
}

/** The first sentence of a status line, with links kept and long clauses elided. */
export function shortStatus(status: string): string {
  const text = status.trim();
  const sentence = /^(.*?[.!])(?:\s|$)/.exec(text)?.[1] ?? text;
  const clean = sentence.replace(/\s+/g, " ").trim();
  return clean.length > 150 ? `${clean.slice(0, 147).trimEnd()}…` : clean;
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
    const statusLine = lines.find((line) => line.startsWith("**Status:**"));
    const status = statusLine?.slice("**Status:**".length).trim() ?? null;
    const metaTexts = lines
      .filter((line) => META_PREFIXES.some((prefix) => line.startsWith(prefix)))
      .map((line) => line.replace(/^\*\*[^*]+:\*\*/, ""));
    const relationTexts = [...(status ? [status] : []), ...metaTexts];
    return {
      number: file.slice(0, 4),
      title,
      file,
      status,
      relations: relationsIn(relationTexts),
    };
  });
}
