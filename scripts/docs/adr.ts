/**
 * Reads ADR front-matter for the generated decision index.
 *
 * Only the facts the ADRs already record are read: the title, the `Status:` line
 * and the ADR links that line carries. The status line is the authority; when a
 * record has none the index reports it as missing rather than inventing one.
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

const RELATION_PATTERNS: Array<{ kind: AdrRelationKind; pattern: RegExp }> = [
  { kind: "superseded-by", pattern: /superseded by[^.;]*$/i },
  { kind: "supersedes", pattern: /supersedes[^.;]*$/i },
  { kind: "amended-by", pattern: /amended by[^.;]*$/i },
  { kind: "amends", pattern: /amend(?:s|ed)[^.;]*$/i },
  { kind: "extended-by", pattern: /extended by[^.;]*$/i },
  { kind: "extends", pattern: /extends[^.;]*$/i },
  { kind: "depends-on", pattern: /depends on[^.;]*$/i },
  { kind: "retires", pattern: /retires[^.;]*$/i },
];

function relationsIn(status: string): AdrRelation[] {
  const relations: AdrRelation[] = [];
  const linkPattern = /\[?ADR-(\d{4})\]?/g;
  for (const match of status.matchAll(linkPattern)) {
    const target = match[1];
    const before = status.slice(0, match.index ?? 0).slice(-90);
    const kind = RELATION_PATTERNS.find((candidate) => candidate.pattern.test(before))?.kind;
    if (kind) relations.push({ kind, target });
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
    return {
      number: file.slice(0, 4),
      title,
      file,
      status,
      relations: status ? relationsIn(status) : [],
    };
  });
}
