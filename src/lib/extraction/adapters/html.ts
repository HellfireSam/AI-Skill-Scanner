/**
 * HTML → readable text adapter for the extraction port (ADR-0037, ticket #52).
 *
 * Governed `fetch_page` receives bytes from the egress port after the transport
 * has enforced HTTPS, DNS/IP denial, redirects, size and content-type rules; the
 * bytes then become text here, through the same extraction port that serves
 * uploaded documents. No new HTML parser dependency: tags, comments, script/style
 * blocks and entities are handled with bounded regular expressions, then the
 * port's existing byte/character/time limits and provenance apply.
 *
 * This adapter never touches the network: the egress port stays network-only and
 * the extraction port stays network-free because bytes are handed over after
 * retrieval.
 */

import { decodeXmlEntities } from "../ooxml";
import { ExtractionError } from "../types";
import type { AdapterExtraction, ExtractionAdapter, ExtractionInput } from "../types";

/** Elements whose entire content is not readable text. */
const DROPPED_ELEMENTS = "script|style|noscript|template|svg|canvas|iframe|object|embed|head";

/** Upper bound on the raw markup handed to the tokeniser (the egress byte cap is lower). */
const MAX_HTML_CHARS = 1_000_000;

const DROPPED = new Set(["script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed", "head"]);
const VOID_ELEMENTS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const BLOCK_ELEMENTS = new Set([
  "address", "article", "aside", "blockquote", "br", "dd", "div", "dl", "dt", "fieldset", "figcaption",
  "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav",
  "ol", "p", "pre", "section", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
]);

const TAG_TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[!?][^>]*>|<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g;

/**
 * Converts an HTML document to bounded, readable text (pure and deterministic).
 *
 * One linear tokeniser pass: each match consumes the markup or text exactly once,
 * so attacker-supplied markup cannot trigger the superlinear backtracking that
 * nested `[\s\S]*?` removal regexes allow. Dropped elements are tracked with an
 * explicit depth counter rather than matched by a spanning pattern.
 */
export function htmlToText(html: string): string {
  const bounded = html.length > MAX_HTML_CHARS ? html.slice(0, MAX_HTML_CHARS) : html;
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(bounded);
  const title = titleMatch ? decodeXmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : "";
  let text = "";
  let dropDepth = 0;
  let dropTag = "";
  let cursor = 0;
  TAG_TOKEN.lastIndex = 0;
  for (;;) {
    const match = TAG_TOKEN.exec(bounded);
    const endOfText = match ? match.index : bounded.length;
    if (endOfText > cursor && dropDepth === 0) text += bounded.slice(cursor, endOfText);
    if (!match) break;
    const tagText = match[0];
    const tagName = (match[1] ?? "").toLowerCase();
    cursor = TAG_TOKEN.lastIndex;
    if (tagText.startsWith("<!--") || tagText.startsWith("<!")) {
      if (dropDepth === 0) text += " ";
      continue;
    }
    const closing = tagText.startsWith("</");
    if (dropDepth > 0) {
      // An unclosed dropped element (a raw-text <script>/<style>, a malformed
      // <svg>, …) drops to the end of the document — the safe direction for
      // attacker-supplied markup. An unclosed <head> ends at <body>.
      if (!closing && tagName === "body" && dropTag === "head") {
        dropDepth = 0;
        text += "\n";
        continue;
      }
      if (!closing && DROPPED.has(tagName) && !VOID_ELEMENTS.has(tagName)) dropDepth += 1;
      if (closing && tagName === dropTag) dropDepth -= 1;
      if (dropDepth === 0) text += " ";
      continue;
    }
    if (!closing && DROPPED.has(tagName) && !VOID_ELEMENTS.has(tagName)) {
      dropDepth = 1;
      dropTag = tagName;
      continue;
    }
    if (closing || !VOID_ELEMENTS.has(tagName)) {
      text += BLOCK_ELEMENTS.has(tagName) ? "\n" : " ";
    }
  }
  text = decodeXmlEntities(text)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (title !== "" && !text.startsWith(title)) return `${title}\n\n${text}`;
  return text;
}

export const htmlExtractionAdapter: ExtractionAdapter = {
  name: "regex-html",
  version: "1.0.0",
  async extract(input: ExtractionInput): Promise<AdapterExtraction> {
    const raw = new TextDecoder("utf-8").decode(input.bytes);
    const text = htmlToText(raw);
    if (text.trim() === "") {
      throw new ExtractionError("empty_text", "The page contains no readable text.");
    }
    return { text };
  },
};
