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
import { ChatMarkdown } from "../src/components/examinee/ChatMarkdown";
import { ChatRail } from "../src/components/examinee/ChatRail";
import { materialViews, type ExamineeMaterialItem } from "../src/lib/examinee-view";
import { RubricFieldEditor } from "../src/components/config/RubricFieldEditor";
import type { MaterialItem, QuestionAssetRecord } from "../src/lib/types";
import { suite, assert, renderToStaticMarkup } from "../tests/harness/index";

suite("markdown", async () => {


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

  console.log("Report instructions and Deliverable share the one sanitising markdown renderer (#418)");
  const reportGuidance = [
    "## Guidance",
    "",
    "- **Check** `{{materials}}` stays verbatim",
    "",
    "| Field | Rule |",
    "| --- | --- |",
    "| Evidence | Yes / No |",
    "",
    "<script>window.__pwned = true;</script>",
  ].join("\n");
  const reportGuidanceHtml = render(reportGuidance);
  assert(reportGuidanceHtml.includes("<h2>Guidance</h2>"), "report instructions render markdown headings");
  assert(reportGuidanceHtml.includes("<li><strong>Check</strong> <code>{{materials}}</code> stays verbatim</li>"), "report instructions render lists and inline code with the template token left verbatim");
  assert(reportGuidanceHtml.includes("<table>") && reportGuidanceHtml.includes("<th>Field</th>"), "report instructions render GFM tables");
  assert(!reportGuidanceHtml.includes("<script"), "raw HTML in report instructions never executes");
  assert(!reportGuidanceHtml.includes("window.__pwned"), "a script body in report instructions never reaches the DOM");

  console.log("The Conversation brief rail lists Materials as file rows (#286)");
  const renderRail = (materials: ExamineeMaterialItem[]): string =>
    renderToStaticMarkup(
      createElement(ChatRail, {
        statement: "Read the case file.",
        desiredAnswer: "",
        materials,
        allowCopy: { problemStatement: true, expectedOutput: true, materials: true },
      }),
    );

  const textRail = renderRail([
    {
      id: "material-1",
      title: "Vendor policy",
      kind: "text",
      text: [
        "## Renewal terms",
        "",
        "The **registration** must be filed this week.",
        "",
        "| Step | Owner |",
        "| --- | --- |",
        "| Register | Account owner |",
        "",
        "Use `create_document` to prepare it.",
      ].join("\n"),
    },
  ]);
  assert(textRail.includes("Vendor policy"), "a legacy text Material is listed by its title");
  assert(textRail.includes("TXT"), "a legacy text Material gets a file-type badge");
  assert(!textRail.includes("<h2>Renewal terms</h2>"), "the brief rail no longer inlines Material Markdown");
  assert(!textRail.includes("## Renewal terms"), "the Material source never leaks through the rail");
  assert(!textRail.includes("<table>"), "the rail no longer renders Material tables");

  const untrustedMaterialText =
    '<script>window.__pwned = true;</script>\n\nSee [the brief](javascript:alert(1)).\n\n### Safe heading';
  const untrustedMaterial = renderRail([
    { id: "material-2", title: "Untrusted notes", kind: "text", text: untrustedMaterialText },
  ]);
  assert(!untrustedMaterial.includes("<script"), "raw HTML in Material content never enters the rail");
  assert(!untrustedMaterial.includes("window.__pwned"), "a Material script body never reaches the rail");
  assert(!untrustedMaterial.includes("javascript:"), "an unsafe URL in Material content never enters the rail");
  // The centre viewer still renders that body through the one sanitising pipeline.
  const untrustedMaterialBody = render(untrustedMaterialText);
  assert(!untrustedMaterialBody.includes("<script"), "the viewer's Markdown renderer drops raw HTML");
  assert(!untrustedMaterialBody.includes("javascript:"), "the viewer's Markdown renderer drops unsafe URLs");
  assert(untrustedMaterialBody.includes("<h3>Safe heading</h3>"), "the safe Markdown around raw HTML still renders");

  const markdownFileRail = renderRail([
    {
      id: "material-3",
      title: "Policy pack",
      kind: "file",
      filename: "policy.md",
      mimeType: "text/markdown",
      sizeBytes: 2048,
      downloadUrl: "https://example.com/policy.md",
      extractedText: "# Policy pack\n\n- **Register** the renewal\n- Cite the source",
    },
  ]);
  assert(!markdownFileRail.includes("View extracted text"), "the old extracted-text disclosure is removed");
  assert(!markdownFileRail.includes("<h1>Policy pack</h1>"), "the rail does not render the file body inline");
  assert(markdownFileRail.includes("policy.md"), "the file row shows the filename");
  assert(markdownFileRail.includes("Download policy.md"), "the file row keeps its download action");
  assert(markdownFileRail.includes("MD"), "the file row carries the extension badge");

  const pdfRail = renderRail([
    {
      id: "material-4",
      title: "Signed contract",
      kind: "file",
      filename: "contract.pdf",
      mimeType: "application/pdf",
      sizeBytes: 4096,
      downloadUrl: "https://example.com/contract.pdf",
    },
  ]);
  assert(!pdfRail.includes("View extracted text"), "a PDF Material keeps its filename-row presentation");
  assert(pdfRail.includes("contract.pdf"), "the PDF filename row is listed");
  assert(pdfRail.includes("PDF"), "the PDF row carries its extension badge");

  const imageRail = renderRail([
    {
      id: "material-5",
      title: "Floor plan",
      kind: "file",
      filename: "floor.png",
      mimeType: "image/png",
      sizeBytes: 1024,
      previewUrl: "https://example.com/floor.png",
    },
  ]);
  assert(!imageRail.includes("<img"), "an image Material is a file row, not an inline thumbnail");
  assert(imageRail.includes("floor.png"), "the image row shows its filename");
  assert(imageRail.includes("PNG"), "the image row carries its extension badge");

  console.log("The examinee view carries the extracted content each viewer renders (#211, #286)");
  const asset = (overrides: Partial<QuestionAssetRecord>): QuestionAssetRecord =>
    ({
      id: 1,
      organizationId: 1,
      questionId: 1,
      storageKey: "org/1/assets/1",
      filename: "file.md",
      mimeType: "text/markdown",
      sizeBytes: 10,
      contentHash: "hash",
      scanStatus: "clean",
      extractedText: "# Extracted",
      extraction: null,
      createdByUserId: null,
      createdByName: null,
      createdAt: "2026-12-09T00:00:00.000Z",
      ...overrides,
    }) as QuestionAssetRecord;
  const fileMaterial = (id: string, assetId: number): MaterialItem => ({
    id,
    kind: "file",
    title: "Material",
    assetId,
    disclosure: { shownToExaminee: true, inAgentContext: true, downloadable: true, forwardable: true },
  });
  const views = materialViews(
    [
      fileMaterial("markdown", 1),
      fileMaterial("pdf", 2),
      fileMaterial("infected", 3),
      fileMaterial("csv", 4),
      fileMaterial("xlsx", 5),
    ],
    [
      asset({ id: 1, mimeType: "text/markdown", extractedText: "# Extracted markdown" }),
      asset({ id: 2, mimeType: "application/pdf", extractedText: "PDF text" }),
      asset({ id: 3, mimeType: "text/plain", extractedText: "Infected text", scanStatus: "infected" }),
      asset({ id: 4, mimeType: "text/csv", extractedText: "Client,Value\nCalder,412600" }),
      asset({
        id: 5,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        extractedText: "--- Sheet: Jobs ---\nJob ID\tClient\nRM-1\tCalder",
      }),
    ],
    1,
  );
  assert(views[0]?.extractedText === "# Extracted markdown", "a clean Markdown file carries its extracted text");
  assert(views[1]?.extractedText === undefined, "a PDF file carries no viewer extracted text");
  assert(views[2]?.extractedText === undefined, "a non-clean file carries no extracted text");
  assert(
    views[3]?.extractedText?.startsWith("Client,Value") === true,
    "a CSV file carries its extracted text for the data grid",
  );
  assert(
    views[4]?.extractedText?.includes("--- Sheet: Jobs ---") === true,
    "an XLSX file carries its sheet extraction text",
  );

  console.log("Assessment-criteria identifier chips and warning render (#216)");
  const rubricField = {
    label: "Uses the brief",
    description: "The Submission must use the facts in {{Vendor policy}}.",
    kind: "boolean" as const,
    target: 1,
    weight: 1,
    dimension: "output" as const,
  };
  const criteriaAssist = {
    chips: ["Vendor policy"],
    values: { "Vendor policy": "--- Vendor policy ---\nQuarterly report." },
    context: {
      available: ["Vendor policy"],
      known: ["Vendor policy", "Hidden notes"],
      availableAliases: ["material_1"],
    },
  };
  const withAssist = renderToStaticMarkup(
    createElement(RubricFieldEditor, { field: rubricField, onChange: () => undefined, criteriaTemplate: criteriaAssist }),
  );
  assert(
    withAssist.includes("Insert a template identifier into Rubric field assessment criteria"),
    "a Conversation field's Assessment criteria renders the shared identifier chip row",
  );
  assert(withAssist.includes("{{Vendor policy}}"), "the criteria chip is labelled with the exact Material title");
  assert(!withAssist.includes('role="alert"'), "a resolving criteria reference shows no warning");
  const unresolved = renderToStaticMarkup(
    createElement(RubricFieldEditor, {
      field: { ...rubricField, description: "Uses {{Not a material}}." },
      onChange: () => undefined,
      criteriaTemplate: criteriaAssist,
    }),
  );
  assert(
    unresolved.includes("Unknown template variable {{Not a material}}"),
    "an unresolvable criteria reference warns inline with the save path's wording",
  );
  const withoutAssist = renderToStaticMarkup(
    createElement(RubricFieldEditor, { field: rubricField, onChange: () => undefined }),
  );
  assert(
    !withoutAssist.includes("Insert a template identifier into Rubric field assessment criteria"),
    "a field with no Material context (Open-Ended Prompt, Multiple Choice or the New Question form) renders no chips",
  );

  console.log("Output is deterministic");
  assert(render(reply) === html, "the same reply renders the same markup every time");
  assert(!render("").includes("<p"), "an empty reply renders no paragraph");

}

await main();
});
