/**
 * Sanitising markdown renderer (spec #63, Wave 2).
 *
 * Model output is untrusted input. This suite renders the shipping component
 * through `react-dom/server` and asserts external behaviour: GFM structures
 * render, while raw HTML, inline event handlers and `javascript:` / `data:` URLs
 * never reach the DOM. It is deterministic, so the same reply always renders the
 * same markup. No browser, database or network is needed.
 *
 * Run with: npm run test:markdown
 */

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown } from "../src/components/examinee/ChatMarkdown";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

function render(markdown: string): string {
  return renderToStaticMarkup(createElement(ChatMarkdown, null, markdown));
}

function main(): void {
  console.log("GFM structure renders");
  const reply = [
    "### Three highest-priority risks",
    "",
    "1. **Registration is late.** The renewal is not registered.",
    "2. **Coverage collapsed.** The sponsor left.",
    "",
    "> Treat the seat decline as the customer's claim.",
    "",
    "| Next step | Owner | When |",
    "| --- | --- | --- |",
    "| Register the contract | Account owner | This week |",
    "",
    "Use `create_document` to build the deliverable.",
    "",
    "```json",
    '{ "renewal": "at risk" }',
    "```",
    "",
    "See [the brief](https://example.com/brief).",
  ].join("\n");
  const html = render(reply);
  assert(html.includes("<h3>Three highest-priority risks</h3>"), "markdown headings render as real headings");
  assert(html.includes("<strong>Registration is late.</strong>"), "emphasis renders as strong text");
  assert(html.includes("<ol>") && html.includes("<li>"), "ordered lists render");
  assert(html.includes("<blockquote>"), "blockquotes render as tinted blocks, not raw text");
  assert(html.includes("<table>") && html.includes("<th>Next step</th>"), "GFM tables render with header cells");
  assert(html.includes("<code>create_document</code>"), "inline code renders as code");
  assert(html.includes("<pre><code"), "fenced code blocks render as preformatted code");
  assert(html.includes('href="https://example.com/brief"'), "safe external links render");
  assert(html.includes('rel="noopener noreferrer nofollow"'), "external links carry a safe rel");
  assert(html.includes('target="_blank"'), "external links open away from the app");

  console.log("Untrusted material does not execute");
  const script = render('<script>window.__pwned = true;</script>\n\nAfter the script.');
  assert(!script.includes("<script"), "a raw script tag is never rendered");
  assert(!script.includes("window.__pwned"), "the script body never reaches the document");
  assert(script.includes("After the script."), "plain text around raw HTML still renders");

  const handler = render('<img src="x" onerror="window.__pwned = true">');
  assert(!handler.includes("<img"), "a raw image tag is not rendered");
  assert(!handler.includes("onerror"), "an inline event handler never reaches the DOM");

  const javascriptUrl = render("[click me](javascript:alert(1))");
  assert(!javascriptUrl.includes("javascript:"), "a javascript: URL is dropped");
  assert(javascriptUrl.includes("click me"), "the link text is kept but inert");

  const dataUrl = render("[pay me](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)");
  assert(!dataUrl.includes("data:text/html"), "a data: link is dropped");

  const dataImage = render("![pixel](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+)");
  assert(!dataImage.includes("data:image"), "a data: image source is dropped");

  const htmlAnchor = render('<a href="javascript:alert(1)">raw anchor</a>');
  assert(!htmlAnchor.includes("javascript:"), "raw HTML anchors cannot smuggle a javascript: URL");

  console.log("Output is deterministic");
  assert(render(reply) === html, "the same reply renders the same markup every time");
  assert(!render("").includes("<p"), "an empty reply renders no paragraph");

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main();
