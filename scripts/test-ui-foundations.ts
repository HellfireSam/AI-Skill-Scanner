/**
 * Shared UI foundations (#414): the authored icon additions, the icon-only row
 * action contract, and the global no-uppercase / table-header / width-stability
 * rules in the product stylesheet and DESIGN.md.
 *
 * No database, browser or network.
 *
 * Run with: npm run test:ui-foundations
 */

import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import {
  BinIcon,
  DocumentIcon,
  EditIcon,
  EyeIcon,
  ListIcon,
} from "../src/components/icons";
import { IconActionButton, IconActionLink } from "../src/components/ui";
import { assert, equal, renderToStaticMarkup, suite } from "../tests/harness/index";

function sourceFiles(directory: string, extension: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full, extension);
    return entry.name.endsWith(extension) ? [full] : [];
  });
}

function read(file: string): string {
  return fs.readFileSync(path.join(process.cwd(), file), "utf8");
}

suite("ui-foundations", async () => {
  console.log("Authored icon set additions");
  const icons = read("src/components/icons.tsx");
  for (const name of ["EyeIcon", "BinIcon", "ListIcon", "DocumentIcon", "EditIcon"]) {
    assert(icons.includes(`export function ${name}(`), `${name} is exported from the authored icon set`);
  }
  for (const [name, component] of [
    ["eye", EyeIcon],
    ["bin", BinIcon],
    ["list", ListIcon],
    ["document", DocumentIcon],
  ] as const) {
    const html = renderToStaticMarkup(createElement(component));
    assert(html.startsWith("<svg") && html.includes('aria-hidden="true"'), `${name} renders an aria-hidden SVG by default`);
    assert(html.includes("<path") || html.includes("<circle"), `${name} draws authored paths`);
  }

  console.log("Icon-only row action pattern");
  const buttonHtml = renderToStaticMarkup(
    createElement(
      IconActionButton,
      { label: "Delete Prompt foundations", icon: createElement(BinIcon) },
      null,
    ),
  );
  assert(buttonHtml.includes('class="icon-btn"'), "the icon action is the shared square icon-btn");
  assert(buttonHtml.includes('title="Delete Prompt foundations"'), "the icon action carries a title tooltip");
  assert(buttonHtml.includes('aria-label="Delete Prompt foundations"'), "the icon action carries an accessible name");
  assert(buttonHtml.includes('type="button"'), "an icon action button defaults to type=button");

  const linkHtml = renderToStaticMarkup(
    createElement(
      IconActionLink,
      { label: "Preview Prompt foundations", href: "/admin/assessments/1/preview", icon: createElement(EyeIcon) },
    ),
  );
  assert(linkHtml.includes('href="/admin/assessments/1/preview"'), "the link icon action keeps its href");
  assert(linkHtml.includes('title="Preview Prompt foundations"') && linkHtml.includes('aria-label="Preview Prompt foundations"'), "the link icon action carries tooltip and accessible name");
  assert(linkHtml.includes('class="icon-btn"'), "the link icon action shares the square treatment");

  const deleteSource = read("src/components/assessments/AssessmentDeleteButton.tsx");
  assert(deleteSource.includes("window.confirm"), "Delete keeps its confirmation dialog");
  assert(deleteSource.includes("IconActionButton") && deleteSource.includes("BinIcon"), "Delete uses the shared bin icon action");

  console.log("No uppercase or tracking-wide classes in product UI");
  const tsxFiles = sourceFiles(path.join(process.cwd(), "src"), ".tsx");
  const tsHits: string[] = [];
  for (const file of tsxFiles) {
    const content = fs.readFileSync(file, "utf8");
    if (/\buppercase\b|\btracking-wide\b/.test(content)) tsHits.push(path.relative(process.cwd(), file));
  }
  equal(tsHits, [], "no product tsx carries an uppercase or tracking-wide class");

  const cssFiles = sourceFiles(path.join(process.cwd(), "src"), ".css");
  const cssHits: string[] = [];
  for (const file of cssFiles) {
    const content = fs.readFileSync(file, "utf8");
    if (/text-transform:\s*uppercase/i.test(content)) cssHits.push(path.relative(process.cwd(), file));
  }
  equal(cssHits, [], "no product stylesheet uppercases text");

  console.log("Table headers, active state and width-stability rules");
  const base = read("src/app/styles/base.css");
  assert(base.includes("scrollbar-gutter: stable"), "the root reserves the vertical scrollbar gutter");
  const tableHeaderRole = base.slice(
    base.indexOf(".row-title,\n  table.data th"),
    base.indexOf(".section-title {\n    font-size: var(--text-section-title)"),
  );
  assert(
    tableHeaderRole.includes("font-weight: 500"),
    "table headers and row titles use the medium weight",
  );
  const filterActive = base.slice(
    base.indexOf(".filter-link-active {"),
    base.indexOf("}", base.indexOf(".filter-link-active {")) + 1,
  );
  assert(!filterActive.includes("font-weight"), "the active filter keeps the same weight as inactive filters");
  const emptyBlock = base.slice(base.indexOf("  .empty {"), base.indexOf("  .empty {") + 220);
  assert(emptyBlock.includes("width: 100%"), "the shared empty state fills the same content width as a table");

  const adminE2e = read("src/app/styles/admin.css");
  const indexActive = adminE2e.slice(
    adminE2e.indexOf('.config-index-link[aria-selected="true"] {'),
    adminE2e.indexOf("}", adminE2e.indexOf('.config-index-link[aria-selected="true"] {')) + 1,
  );
  assert(!indexActive.includes("font-weight"), "the active configuration index row keeps a constant weight");
  const sessionCss = read("src/app/styles/session.css");
  const sheetActive = sessionCss.slice(
    sessionCss.indexOf('.xl-sheet-tab[aria-selected="true"] {'),
    sessionCss.indexOf("}", sessionCss.indexOf('.xl-sheet-tab[aria-selected="true"] {')) + 1,
  );
  assert(!sheetActive.includes("font-weight"), "the active sheet tab keeps a constant weight");

  const listModule = read("src/components/employee-assessments/AssessmentsList.module.css");
  assert(
    !/\.emptyPanel\s*\{[^}]*max-width:\s*720px/.test(listModule),
    "the employee empty state matches the table content width",
  );

  console.log("DESIGN.md records the foundations");
  const design = read("DESIGN.md");
  assert(/sentence case at\s+medium\/500/.test(design), "DESIGN records sentence-case medium table headers");
  assert(design.includes("scrollbar-gutter: stable"), "DESIGN records the reserved scrollbar gutter");
  assert(design.includes("List controls") && design.includes("Sort by"), "DESIGN records the shared List controls toolbar");
  assert(
    design.includes("IconActionLink") && design.includes("IconActionButton"),
    "DESIGN records the shared icon action primitives",
  );
});
