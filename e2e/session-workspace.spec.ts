import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Browser coverage for the Conversation session's material workspace (#288).
 *
 * The journey prepares its own Conversation Question so it never depends on the
 * pilot bank's state: create the Question, author one Reference conversation Turn
 * and one Deliverable field (so the configuration gate passes), upload three real
 * files (Markdown, CSV, PDF), then open the admin Examinee preview.
 *
 * It covers, at desktop and narrow widths:
 * - the three-column workspace: file rows open tabs, the viewer renders the file,
 *   a tab closes with × and with a middle-click;
 * - collapsing to the centred two-column chat when the last tab closes, and
 *   reopening the workspace from a brief file row (the retired "Materials viewer
 *   closed" chat note must not render);
 * - pointer tab reorder, including focusing a tab that was not focused;
 * - persisted split widths and the double-click reset;
 * - the PDF fallback (no in-browser renderer, download only);
 * - the narrow layout: no horizontal overflow and the materials viewer opens as a
 *   full-screen sheet.
 *
 * No console errors may appear in the covered flows.
 */

const ADMIN_EMAIL = "admin@hk.pwc.com";
const ADMIN_PASSWORD = "admin";

const MATERIAL_FILES = {
  markdown: path.join(
    process.cwd(),
    "questions",
    "operations-fix-prioritisation-evidence",
    "cases",
    "01-q2-feedback-export.md",
  ),
  csv: path.join(
    process.cwd(),
    "questions",
    "sales-pipeline-commit-model-workbook",
    "cases",
    "01_crm_pipeline_export.csv",
  ),
  pdf: path.join(process.cwd(), "data", "extraction-fixtures", "sample.pdf"),
};

test.use({ viewport: { width: 1600, height: 950 } });

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/dashboard/, { timeout: 120_000 });
}

async function save(page: Page, key: string): Promise<void> {
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/questions/${key}/configuration`) &&
        response.request().method() === "PUT",
      { timeout: 120_000 },
    ),
    page.getByRole("button", { name: "Save", exact: true }).first().click(),
  ]);
}

/** Waits until the workbench has re-rendered from the saved version. */
async function settle(page: Page, key: string): Promise<void> {
  await page.goto(`/admin/questions/${key}/config?settled=${Date.now()}`);
  await expect(page.locator("#validation")).toBeVisible({ timeout: 120_000 });
}

/** Creates a structurally valid Conversation and returns its key. */
async function createConversation(page: Page): Promise<string> {
  // Strict Question ownership (#394): a fresh Conversation is created inside an
  // Assessment from the builder; the retired global New question page is gone.
  await page.goto("/admin/assessments");
  await page.getByRole("link", { name: "Q3 customer insight", exact: true }).click();
  await page.getByRole("tab", { name: /^Questions/ }).click();
  await page.getByLabel("New question type").selectOption("conversation");
  await page.getByRole("button", { name: "New question", exact: true }).click();
  await page.waitForURL(/\/admin\/questions\/([^/]+)\/config/, { timeout: 120_000 });
  const key = page.url().match(/\/admin\/questions\/([^/]+)\/config/)?.[1] ?? "";
  expect(key).not.toBe("");

  // The Conversation needs its Problem statement and task-relevance scope before
  // a save can post (the builder creates the shell only).
  await page.getByRole("textbox", { name: "Problem statement", exact: true }).fill(
    "Prioritise the open engineering fixes and brief the engineering manager who owns the plan.",
  );
  await page.getByRole("tab", { name: "Guardrails", exact: true }).click();
  await page
    .locator("#guardrails")
    .getByLabel(/task-relevant/i)
    .fill("Prioritise the open engineering fixes and brief the engineering manager who owns the plan.");

  // One Reference conversation Turn and one Deliverable field satisfy the ready gate.
  await page.getByRole("tab", { name: "Reference conversation" }).click();
  await page.getByRole("button", { name: "Add turn" }).click();
  await page.getByLabel("Turn 1 input").fill("List the open defects that block the checkout flow, with counts.");
  await save(page, key);
  await settle(page, key);

  await page.getByRole("tab", { name: "Rubric fields", exact: true }).click();
  const rubric = page.locator("#rubric");
  await rubric.getByRole("tab", { name: /^Deliverable \(0\)$/ }).click();
  await rubric.getByRole("button", { name: "Add field" }).click();
  await page
    .getByRole("textbox", { name: /assessment criteria$/ })
    .fill("The submission delivers the requested prioritised list, in the requested form.");
  await page.getByRole("textbox", { name: / title$/ }).fill("Prioritised fix list");
  await save(page, key);
  await settle(page, key);
  return key;
}

/** Uploads the three workspace files through the Materials plate and saves. */
async function uploadMaterials(page: Page, key: string): Promise<void> {
  await page.getByRole("tab", { name: "Question design", exact: true }).click();
  const materials = page.locator("#materials");
  await expect(materials).toBeVisible();
  for (const file of [MATERIAL_FILES.markdown, MATERIAL_FILES.csv, MATERIAL_FILES.pdf]) {
    const response = page.waitForResponse(
      (candidate) =>
        candidate.url().includes(`/questions/${key}/materials/assets`) &&
        candidate.request().method() === "POST",
      { timeout: 180_000 },
    );
    await materials.locator('input[type="file"]').setInputFiles(file);
    const uploaded = await response;
    expect([200, 201], `upload ${path.basename(file)}`).toContain(uploaded.status());
  }
  // #389: Allow download defaults off; enable it on the PDF so the viewer proves
  // the download-only fallback for a non-previewable file.
  const downloadToggles = materials.getByRole("checkbox", { name: "Allow download" });
  await expect(downloadToggles).toHaveCount(3);
  await downloadToggles.last().check();
  await save(page, key);
}

function openMaterials(page: Page) {
  return page.locator('section[aria-label="Material viewer"]');
}

function tabs(page: Page) {
  return openMaterials(page).locator('[role="tablist"][aria-label="Open materials"] [role="tab"]');
}

function fileRows(page: Page) {
  return page.locator(".file-row-open");
}

async function openPreview(page: Page, key: string): Promise<void> {
  await page.goto(`/admin/questions/${key}/examinee`);
  await expect(page.getByText("Session started")).toBeVisible({ timeout: 180_000 });
  await expect(page.locator(".chat-shell")).toBeVisible({ timeout: 60_000 });
}

/** A pointer drag of one tab onto the position of another (the strip's drag maths). */
async function dragTab(page: Page, fromIndex: number, toIndex: number): Promise<void> {
  const strip = tabs(page);
  const from = strip.nth(fromIndex);
  const to = strip.nth(toIndex);
  const fromBox = await from.boundingBox();
  const toBox = await to.boundingBox();
  if (!fromBox || !toBox) throw new Error("A tab has no bounding box to drag.");
  await page.mouse.move(fromBox.x + fromBox.width / 2, fromBox.y + fromBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(fromBox.x + fromBox.width / 2 - 10, fromBox.y + fromBox.height / 2, { steps: 4 });
  await page.mouse.move(toBox.x + 4, toBox.y + toBox.height / 2, { steps: 12 });
  await page.mouse.up();
}

test("three-column workspace: tabs, reorder, collapse, resize, PDF fallback and narrow layout", async ({ page }) => {
  test.setTimeout(540_000);
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await signIn(page);
  const key = await createConversation(page);
  await uploadMaterials(page, key);
  await openPreview(page, key);

  // -------------------------------------------------------------------------
  await test.step("file rows open viewer tabs and the three-column workspace has no overflow", async () => {
    await expect(fileRows(page)).toHaveCount(3);
    // The first shown material opens a tab automatically.
    await expect(tabs(page)).toHaveCount(1);
    await expect(openMaterials(page)).toBeVisible();
    await expect(page.locator(".chat-shell.is-two-col")).toHaveCount(0);

    // Each row opens its own tab; the tab carries the extension badge and name.
    for (const filename of ["01-q2-feedback-export.md", "01_crm_pipeline_export.csv", "sample.pdf"]) {
      await fileRows(page).filter({ hasText: filename }).click();
      await expect(tabs(page).filter({ hasText: filename })).toHaveCount(1);
      await expect(openMaterials(page).locator(".tab").filter({ hasText: filename })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    }
    await expect(tabs(page)).toHaveCount(3);
    // The viewer renders the currently active (PDF) file with its fallback.
    await expect(openMaterials(page).getByText("No preview for this file type")).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth, "desktop horizontal overflow").toBeLessThanOrEqual(overflow.clientWidth + 1);
  });

  // -------------------------------------------------------------------------
  await test.step("a tab closes with × and with a middle-click", async () => {
    const markdownTab = tabs(page).filter({ hasText: "01-q2-feedback-export.md" });
    await markdownTab.getByRole("button", { name: /^Close / }).click();
    await expect(tabs(page)).toHaveCount(2);

    const csvTab = tabs(page).filter({ hasText: "01_crm_pipeline_export.csv" });
    await csvTab.click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(1);
    await expect(tabs(page).first()).toContainText("sample.pdf");
  });

  // -------------------------------------------------------------------------
  await test.step("closing the last tab collapses to the centred two-column chat, and a brief row reopens it", async () => {
    await tabs(page).first().getByRole("button", { name: /^Close / }).click();
    await expect(tabs(page)).toHaveCount(0);
    const shell = page.locator(".chat-shell");
    await expect(shell).toHaveClass(/is-two-col/);
    // The chat column stays copy-free: the brief file rows are the reopen
    // affordance, so the retired "Materials viewer closed" note is gone.
    await expect(page.locator(".viewer-closed-note")).toHaveCount(0);
    await expect(page.getByText("Materials viewer closed.")).toHaveCount(0);
    // The chat keeps a readable centred cap in the freed width.
    const chat = page.locator(".chat-main");
    const chatBox = await chat.boundingBox();
    expect(chatBox?.width ?? 0).toBeLessThanOrEqual(722);
    // Reopen from a brief file row.
    await fileRows(page).filter({ hasText: "01_crm_pipeline_export.csv" }).click();
    await expect(shell).not.toHaveClass(/is-two-col/);
    await expect(tabs(page).filter({ hasText: "01_crm_pipeline_export.csv" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  // -------------------------------------------------------------------------
  await test.step("pointer reorder moves a non-focused tab and focuses it", async () => {
    // Establish [csv, md, pdf] with the last tab active via file rows.
    await fileRows(page).filter({ hasText: "01-q2-feedback-export.md" }).click();
    await fileRows(page).filter({ hasText: "sample.pdf" }).click();
    await expect(tabs(page)).toHaveCount(3);
    const before = (await tabs(page).allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
    expect(before[before.length - 1]).toContain("sample.pdf");
    // Drag the last (active PDF) tab to the front; it must stay focused.
    const pdfIndex = before.findIndex((text) => text.includes("sample.pdf"));
    await dragTab(page, pdfIndex, 0);
    const after = (await tabs(page).allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
    expect(after[0]).toContain("sample.pdf");
    await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
    // Dragging a non-focused tab also focuses it: activate the first tab, then drag
    // the second one to the front.
    await tabs(page).first().click();
    const secondText = (await tabs(page).nth(1).innerText()).replace(/\s+/g, " ").trim();
    await dragTab(page, 1, 0);
    const reordered = (await tabs(page).allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
    expect(reordered[0]).toBe(secondText);
    await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
  });

  // -------------------------------------------------------------------------
  await test.step("the split widths persist across reload and double-click resets them", async () => {
    const rail = page.locator(".rail");
    const separator = page.getByRole("separator", { name: "Brief rail width" });
    const initial = (await rail.boundingBox())?.width ?? 0;
    await expect(separator).toBeVisible();
    await separator.focus();
    for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowRight");
    await expect
      .poll(async () => (await rail.boundingBox())?.width ?? 0)
      .toBeGreaterThan(initial + 12);
    const widened = (await rail.boundingBox())?.width ?? 0;
    const stored = await page.evaluate(() => window.localStorage.getItem("pfe.split.conversation-brief-v2"));
    expect(Number(stored)).toBeGreaterThanOrEqual(Math.round(widened) - 2);

    await page.reload();
    await expect(page.getByText("Session started")).toBeVisible({ timeout: 120_000 });
    await expect
      .poll(async () => (await page.locator(".rail").boundingBox())?.width ?? 0)
      .toBeGreaterThan(initial + 12);

    await page.getByRole("separator", { name: "Brief rail width" }).dblclick();
    await expect
      .poll(async () => Math.round((await page.locator(".rail").boundingBox())?.width ?? 0))
      .toBe(340);
  });

  // -------------------------------------------------------------------------
  await test.step("a PDF opens the download-only fallback", async () => {
    await fileRows(page).filter({ hasText: "sample.pdf" }).click();
    await expect(tabs(page).filter({ hasText: "sample.pdf" })).toHaveAttribute("aria-selected", "true");
    await expect(openMaterials(page).getByText("No preview for this file type")).toBeVisible();
    await expect(openMaterials(page).getByRole("link", { name: /^Download / })).toBeVisible();
  });

  // -------------------------------------------------------------------------
  await test.step("narrow width: no horizontal overflow and the viewer is a sheet", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByText("Session started")).toBeVisible({ timeout: 120_000 });
    // The materials viewer is closed on a narrow first paint; open it as a sheet.
    await page.getByRole("button", { name: "Materials", exact: true }).click();
    const viewer = openMaterials(page);
    await expect(viewer).toBeVisible();
    await expect(viewer).toHaveClass(/viewer-open/);
    await expect(page.getByRole("button", { name: "Close materials viewer" })).toBeVisible();
    await page.getByRole("button", { name: "Close materials viewer" }).click();
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth, "narrow horizontal overflow").toBeLessThanOrEqual(overflow.clientWidth + 1);
  });

  expect(consoleErrors, `console errors:\n${consoleErrors.join("\n")}`).toEqual([]);
});
